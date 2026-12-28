// ==============================================================================
// Tầng Truy cập Dữ liệu Thẩm tra & Quyết toán (Audit Repository / DAO)
// Hệ thống: ThuTra TNCN - Giai đoạn 3
// ==============================================================================

import { PoolClient } from 'pg';
import { 
  TaxCalculationBreakdown, 
  RuleExecutionResult, 
  AuditStatus 
} from '../types/audit.types';
import type { TaxDocumentDbEntity } from '../types/document.types';

export class AuditRepository {
  /**
   * Lấy toàn bộ dữ liệu hồ sơ thuế (Profile, Income Sources, Documents, Dependents)
   * Tuân thủ triệt để RLS Context của PostgreSQL
   */
  public async getTaxProfileFullData(
    client: PoolClient,
    profileId: string
  ): Promise<{
    profile: any | null;
    incomeSources: any[];
    documents: TaxDocumentDbEntity[];
    dependents: any[];
  } | null> {
    // 1. Lấy thông tin Tax Profile (RLS bảo đảm chỉ lấy được hồ sơ của mình)
    const profileQuery = `
      SELECT 
        p.id,
        p.user_id,
        p.tax_year,
        p.period_title,
        p.filing_status,
        p.tax_department_code,
        p.tax_department_name,
        p.is_tax_resident,
        p.stay_days_in_year,
        p.is_authorized_finalization,
        p.total_taxable_income,
        p.personal_deduction_amount,
        p.dependent_deduction_amount,
        p.insurance_deduction_amount,
        p.charity_deduction_amount,
        p.voluntary_pension_deduction,
        p.assessable_income,
        p.tax_payable,
        p.tax_withheld_total,
        p.tax_balance,
        p.is_exempt_under_50k,
        u.cccd AS user_cccd,
        u.mst AS user_mst,
        u.full_name AS user_full_name,
        u.email AS user_email
      FROM tax_profiles p
      LEFT JOIN users u ON p.user_id = u.id
      WHERE p.id = $1 AND (p.user_id = current_app_user_id() OR is_super_admin())
      LIMIT 1;
    `;
    const profileRes = await client.query(profileQuery, [profileId]);
    const profile = profileRes.rows[0];

    if (!profile) {
      return null;
    }

    // 2. Lấy danh sách Nguồn thu nhập (income_sources)
    const incomeQuery = `
      SELECT 
        id,
        category,
        payer_name,
        payer_mst,
        working_months_count,
        total_income_gross,
        total_taxable_income,
        tax_withheld,
        withholding_rate,
        insurance_deduction,
        apply_personal_deduction,
        personal_deduction_months,
        e_certificate_code,
        is_e_certificate_verified
      FROM income_sources
      WHERE profile_id = $1 AND (user_id = current_app_user_id() OR is_super_admin());
    `;
    const incomeRes = await client.query(incomeQuery, [profileId]);

    // 3. Lấy danh sách Chứng từ thuế đính kèm (tax_documents) thuộc hồ sơ hoặc chưa gắn hồ sơ
    const docsQuery = `
      SELECT *
      FROM tax_documents
      WHERE (profile_id = $1 OR (profile_id IS NULL AND user_id = $2))
        AND (user_id = current_app_user_id() OR is_super_admin());
    `;
    const docsRes = await client.query<TaxDocumentDbEntity>(docsQuery, [profileId, profile.user_id]);

    // 4. Lấy danh sách Người phụ thuộc (dependents)
    const depQuery = `
      SELECT 
        id,
        full_name,
        relation_type,
        relation_title,
        cccd,
        mst,
        has_mst,
        months_applied,
        monthly_deduction,
        total_deduction,
        is_valid_cqt,
        proof_document_id
      FROM dependents
      WHERE profile_id = $1 AND (user_id = current_app_user_id() OR is_super_admin());
    `;
    const depRes = await client.query(depQuery, [profileId]);

    return {
      profile,
      incomeSources: incomeRes.rows,
      documents: docsRes.rows,
      dependents: depRes.rows,
    };
  }

  /**
   * Ghi nhận một phiên chạy thẩm tra vào bảng audit_runs
   */
  public async createAuditRun(
    client: PoolClient,
    data: {
      profileId: string;
      userId: string;
      status: AuditStatus;
      totalRulesScanned: number;
      rulesPassedCount: number;
      rulesWarningCount: number;
      rulesFailedCount: number;
      calculation: TaxCalculationBreakdown;
    }
  ): Promise<string> {
    const query = `
      INSERT INTO audit_runs (
        profile_id,
        user_id,
        status,
        total_rules_scanned,
        rules_passed_count,
        rules_warning_count,
        rules_failed_count,
        gross_income,
        total_deductions,
        taxable_income,
        tax_liability,
        tax_deducted,
        tax_refund,
        tax_payable,
        calculation_breakdown
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15
      )
      RETURNING id;
    `;

    const values = [
      data.profileId,
      data.userId,
      data.status,
      data.totalRulesScanned,
      data.rulesPassedCount,
      data.rulesWarningCount,
      data.rulesFailedCount,
      data.calculation.grossIncome,
      data.calculation.totalDeductions,
      data.calculation.taxableIncome,
      data.calculation.taxLiability,
      data.calculation.taxDeducted,
      data.calculation.taxRefund,
      data.calculation.taxPayable,
      JSON.stringify(data.calculation),
    ];

    const result = await client.query<{ id: string }>(query, values);
    return result.rows[0].id;
  }

  /**
   * Lưu danh sách các phát hiện vi phạm/cảnh báo vào bảng audit_findings
   */
  public async createAuditFindings(
    client: PoolClient,
    auditRunId: string,
    profileId: string,
    userId: string,
    findings: RuleExecutionResult[]
  ): Promise<void> {
    if (findings.length === 0) return;

    for (const f of findings) {
      const query = `
        INSERT INTO audit_findings (
          audit_run_id,
          profile_id,
          user_id,
          rule_code,
          rule_name,
          severity,
          status,
          message,
          details,
          suggested_fix
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10
        );
      `;

      await client.query(query, [
        auditRunId,
        profileId,
        userId,
        f.ruleCode,
        f.ruleName,
        f.severity,
        f.status,
        f.message,
        JSON.stringify(f.details || {}),
        f.suggestedFix || null,
      ]);
    }
  }

  /**
   * Cập nhật kết quả chiết tính nghĩa vụ thuế và trạng thái vào tax_profiles
   */
  public async updateTaxProfileCalculation(
    client: PoolClient,
    profileId: string,
    calc: TaxCalculationBreakdown,
    auditStatus: AuditStatus
  ): Promise<void> {
    // Trạng thái hồ sơ tương ứng: PASSED -> ready_to_file, WARNING -> validating, FAILED -> draft
    let filingStatus = 'draft';
    if (auditStatus === AuditStatus.PASSED) filingStatus = 'ready_to_file';
    else if (auditStatus === AuditStatus.WARNING) filingStatus = 'validating';

    // tax_balance: Dương nếu nộp thêm, Âm nếu hoàn tiền
    const taxBalance = calc.taxPayable > 0 ? calc.taxPayable : -calc.taxRefund;

    const query = `
      UPDATE tax_profiles
      SET 
        total_taxable_income = $2,
        personal_deduction_amount = $3,
        dependent_deduction_amount = $4,
        insurance_deduction_amount = $5,
        charity_deduction_amount = $6,
        voluntary_pension_deduction = $7,
        assessable_income = $8,
        tax_payable = $9,
        tax_withheld_total = $10,
        tax_balance = $11,
        is_exempt_under_50k = $12,
        filing_status = $13,
        updated_at = CLOCK_TIMESTAMP()
      WHERE id = $1 AND (user_id = current_app_user_id() OR is_super_admin());
    `;

    await client.query(query, [
      profileId,
      calc.grossIncome,
      calc.personalDeduction,
      calc.dependentDeduction,
      calc.insuranceDeduction,
      calc.charityDeduction,
      calc.voluntaryPensionDeduction,
      calc.taxableIncome,
      calc.taxLiability,
      calc.taxDeducted,
      taxBalance,
      calc.isExemptUnder50k,
      filingStatus,
    ]);
  }

  private normalizeFindingRow(row: any) {
    const rawDetails =
      typeof row.details === 'string'
        ? (() => {
            try {
              return JSON.parse(row.details);
            } catch {
              return {};
            }
          })()
        : row.details || {};
    return {
      ruleCode: row.ruleCode || row.rule_code,
      ruleName: row.ruleName || row.rule_name,
      severity: String(row.severity || 'INFO').toUpperCase(),
      status: String(row.status || 'PASSED').toUpperCase(),
      message: row.message || '',
      details: rawDetails,
      suggestedFix: row.suggestedFix ?? row.suggested_fix ?? undefined,
      isResolved: row.isResolved ?? row.is_resolved ?? false,
      createdAt: row.createdAt ?? row.created_at,
    };
  }

  /**
   * Lấy lịch sử các phiên thẩm tra của hồ sơ thuế (kèm calculation & findings chuẩn hóa)
   */
  public async getAuditRunsByProfileId(client: PoolClient, profileId: string): Promise<any[]> {
    const query = `
      SELECT 
        ar.id,
        ar.profile_id,
        tp.tax_year,
        ar.status,
        ar.total_rules_scanned,
        ar.rules_passed_count,
        ar.rules_warning_count,
        ar.rules_failed_count,
        ar.gross_income,
        ar.total_deductions,
        ar.taxable_income,
        ar.tax_liability,
        ar.tax_deducted,
        ar.tax_refund,
        ar.tax_payable,
        ar.calculation_breakdown,
        ar.created_at
      FROM audit_runs ar
      LEFT JOIN tax_profiles tp ON ar.profile_id = tp.id
      WHERE ar.profile_id = $1 AND (ar.user_id = current_app_user_id() OR is_super_admin())
      ORDER BY ar.created_at DESC;
    `;

    const result = await client.query(query, [profileId]);
    if (result.rows.length === 0) return [];

    const runIds = result.rows.map((r: any) => r.id);
    const findingsRes = await client.query(
      `SELECT 
         audit_run_id,
         rule_code AS "ruleCode",
         rule_name AS "ruleName",
         severity,
         status,
         message,
         details,
         suggested_fix AS "suggestedFix",
         is_resolved AS "isResolved",
         created_at AS "createdAt"
       FROM audit_findings
       WHERE audit_run_id = ANY($1::uuid[])
       ORDER BY 
         CASE status WHEN 'FAILED' THEN 1 WHEN 'WARNING' THEN 2 ELSE 3 END,
         rule_code ASC;`,
      [runIds]
    );

    const findingsByRunId = new Map<string, any[]>();
    for (const fRow of findingsRes.rows) {
      const normalized = this.normalizeFindingRow(fRow);
      const list = findingsByRunId.get(fRow.audit_run_id) || [];
      list.push(normalized);
      findingsByRunId.set(fRow.audit_run_id, list);
    }

    return result.rows.map((row: any) => {
      const breakdown =
        typeof row.calculation_breakdown === 'string'
          ? (() => {
              try {
                return JSON.parse(row.calculation_breakdown);
              } catch {
                return null;
              }
            })()
          : row.calculation_breakdown || null;

      return {
        ...row,
        auditRunId: row.id,
        profileId: row.profile_id,
        taxYear: row.tax_year ? Number(row.tax_year) : undefined,
        status: String(row.status || 'PASSED').toUpperCase(),
        totalRulesScanned: Number(row.total_rules_scanned || 15),
        rulesPassedCount: Number(row.rules_passed_count || 0),
        rulesWarningCount: Number(row.rules_warning_count || 0),
        rulesFailedCount: Number(row.rules_failed_count || 0),
        calculation: breakdown || {
          grossIncome: Number(row.gross_income || 0),
          personalDeduction: 0,
          dependentDeduction: 0,
          insuranceDeduction: 0,
          charityDeduction: 0,
          voluntaryPensionDeduction: 0,
          totalDeductions: Number(row.total_deductions || 0),
          taxableIncome: Number(row.taxable_income || 0),
          taxLiability: Number(row.tax_liability || 0),
          taxDeducted: Number(row.tax_deducted || 0),
          taxRefund: Number(row.tax_refund || 0),
          taxPayable: Number(row.tax_payable || 0),
          appliedBracket: 1,
          isExemptUnder50k: false,
          bracketDetails: [],
        },
        findings: findingsByRunId.get(row.id) || [],
        createdAt: row.created_at,
      };
    });
  }

  /**
   * Lấy chi tiết báo cáo của một phiên thẩm tra (audit_run + findings)
   */
  public async getAuditRunById(
    client: PoolClient,
    auditRunId: string
  ): Promise<{ auditRun: any; findings: any[] } | null> {
    const runQuery = `
      SELECT 
        ar.*,
        tp.tax_year,
        tp.period_title,
        tp.tax_department_name
      FROM audit_runs ar
      JOIN tax_profiles tp ON ar.profile_id = tp.id
      WHERE ar.id = $1 AND (ar.user_id = current_app_user_id() OR is_super_admin())
      LIMIT 1;
    `;
    const runResult = await client.query(runQuery, [auditRunId]);
    const auditRun = runResult.rows[0];

    if (!auditRun) {
      return null;
    }

    const findingsQuery = `
      SELECT 
        rule_code AS "ruleCode",
        rule_name AS "ruleName",
        severity,
        status,
        message,
        details,
        suggested_fix AS "suggestedFix",
        is_resolved AS "isResolved",
        created_at AS "createdAt"
      FROM audit_findings
      WHERE audit_run_id = $1
      ORDER BY 
        CASE status 
          WHEN 'FAILED' THEN 1 
          WHEN 'WARNING' THEN 2 
          ELSE 3 
        END, rule_code ASC;
    `;
    const findingsResult = await client.query(findingsQuery, [auditRunId]);

    return {
      auditRun: {
        ...auditRun,
        status: String(auditRun.status || 'PASSED').toUpperCase(),
      },
      findings: findingsResult.rows.map((row) => this.normalizeFindingRow(row)),
    };
  }
}

export const auditRepository = new AuditRepository();
