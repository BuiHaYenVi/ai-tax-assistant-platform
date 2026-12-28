// ==============================================================================
// Tầng Dịch vụ Nghiệp vụ Thẩm tra & Quyết toán Thuế (Audit Service)
// Hệ thống: ThuTra TNCN - Giai đoạn 3
// ==============================================================================

import { PoolClient } from 'pg';
import { auditRepository } from '../repositories/audit.repository';
import { adminRepository } from '../repositories/admin.repository';
import { settingRepository } from '../repositories/setting.repository';
import { settingService } from './setting.service';
import { pool } from '../config/database';
import { maskCccd, maskMst } from '../utils/data-masking.util';
import { TaxCalculatorEngine, DynamicTaxConfig } from '../engines/tax-calculator.engine';
import { ruleEngine } from '../engines/rule-engine';
import { 
  AuditContext, 
  AuditRunResponseDto, 
  QuickCalculationRequestDto, 
  TaxCalculationBreakdown,
  AuditStatus 
} from '../types/audit.types';
import type { UserContext } from '../types/auth.types';
import { 
  NotFoundError, 
  ForbiddenError, 
  ValidationError 
} from '../errors/app-error';

export class AuditService {
  /**
   * Tải bộ cấu hình tham số thuế và biểu lũy tiến động mới nhất từ CSDL thông qua settingService
   */
  private async loadActiveTaxConfig(client?: PoolClient): Promise<DynamicTaxConfig | undefined> {
    let dbClient = client;
    let shouldRelease = false;
    try {
      if (!dbClient || typeof dbClient.query !== 'function') {
        try {
          dbClient = await pool.connect();
          shouldRelease = true;
        } catch {
          dbClient = {
            query: async () => ({ rows: [] }),
            release: () => {},
          } as unknown as PoolClient;
        }
      }

      const publicSettings = await settingService.getPublicSettings(dbClient);
      const socialRate = publicSettings.insuranceRates?.social ?? 8.0;
      const healthRate = publicSettings.insuranceRates?.health ?? 1.5;
      const unempRate = publicSettings.insuranceRates?.unemployment ?? 1.0;
      const totalInsuranceRate = socialRate + healthRate + unempRate;

      return {
        personalMonthly: publicSettings.personalDeductionMonthly,
        dependentMonthly: publicSettings.dependentDeductionMonthly,
        maxPensionYearly: publicSettings.maxVoluntaryPensionYearly,
        exemptionThreshold: publicSettings.exemptionThreshold,
        baseSalary: publicSettings.baseSalary,
        regionalMinWageZone1: publicSettings.regionalMinWageZone1 ?? 5310000,
        maxInsuranceBaseMultiplier: publicSettings.maxInsuranceBaseMultiplier,
        totalInsuranceRate,
        socialInsuranceRate: socialRate,
        healthInsuranceRate: healthRate,
        unemploymentInsuranceRate: unempRate,
        withholdingThreshold: publicSettings.withholdingThreshold,
        withholdingFlatRate: publicSettings.withholdingFlatRate,
        taxBrackets: publicSettings.progressiveTaxBrackets,
      };
    } catch (err: unknown) {
      console.warn('[AuditService] Không thể nạp active settings từ settingService, sử dụng fallback constants:', err);
      return undefined;
    } finally {
      if (shouldRelease && dbClient && typeof dbClient.release === 'function') {
        dbClient.release();
      }
    }
  }

  /**
   * Tính thử nhanh số thuế TNCN và bảng kê 7 bậc (không lưu database)
   * Hỗ trợ nạp dữ liệu gốc từ profileId (nếu có client) và cộng dồn các tham số mô phỏng động
   */
  public async calculateQuickTax(
    dto: QuickCalculationRequestDto,
    client?: PoolClient
  ): Promise<TaxCalculationBreakdown> {
    let grossIncome = dto.grossIncome;
    let taxWithheld = dto.taxWithheld || 0;
    let insuranceAmount = dto.insuranceAmount || 0;
    let charityAmount = dto.charityAmount || 0;
    let voluntaryPension = dto.voluntaryPensionDeduction || 0;
    let depMonths = dto.dependentMonthsTotal !== undefined 
      ? dto.dependentMonthsTotal 
      : ((dto.dependentsCount || 0) * 12);

    let resolvedTaxYear: number | undefined = dto.taxYear;
    if (dto.profileId && client) {
      try {
        const profileData = await auditRepository.getTaxProfileFullData(client, dto.profileId);
        if (profileData && profileData.profile) {
          const { profile, incomeSources, dependents } = profileData;
          if (resolvedTaxYear === undefined && profile.tax_year) {
            resolvedTaxYear = Number(profile.tax_year);
          }
          let dbGross = 0;
          let dbTaxWithheld = 0;
          let dbInsurance = 0;

          if (incomeSources.length > 0) {
            for (const source of incomeSources) {
              dbGross += Number(source.total_taxable_income || source.total_income_gross || 0);
              dbTaxWithheld += Number(source.tax_withheld || 0);
              dbInsurance += Number(source.insurance_deduction || 0);
            }
          } else {
            dbGross = Number(profile.total_taxable_income || 0);
            dbTaxWithheld = Number(profile.tax_withheld_total || 0);
            dbInsurance = Number(profile.insurance_deduction_amount || 0);
          }

          const dbDepMonths = TaxCalculatorEngine.calculateEligibleDependentSummary(
            dependents,
            dto.profileId
          ).totalMonths;

          if (grossIncome === undefined || grossIncome === null) {
            grossIncome = dbGross;
          }
          if (dto.taxWithheld === undefined || dto.taxWithheld === null) {
            taxWithheld = dbTaxWithheld;
          }
          if (dto.insuranceAmount === undefined || dto.insuranceAmount === null) {
            insuranceAmount = dbInsurance;
          }
          if (dto.charityAmount === undefined || dto.charityAmount === null) {
            charityAmount = Number(profile.charity_deduction_amount || 0);
          }
          if (dto.voluntaryPensionDeduction === undefined || dto.voluntaryPensionDeduction === null) {
            voluntaryPension = Number(profile.voluntary_pension_deduction || 0);
          }
          if (dto.dependentMonthsTotal === undefined && dto.dependentsCount === undefined) {
            depMonths = dbDepMonths;
          }
        }
      } catch (err) {
        console.warn('[calculateQuickTax] Không thể nạp hồ sơ từ DB, chuyển sang fallback dữ liệu DTO:', err);
      }
    }

    if (grossIncome === undefined || grossIncome === null || isNaN(grossIncome)) {
      throw new ValidationError('Tổng thu nhập chịu thuế (grossIncome) là bắt buộc hoặc cần cung cấp profileId hợp lệ.');
    }

    if (grossIncome < 0) {
      throw new ValidationError('Tổng thu nhập chịu thuế không được là số âm.');
    }

    const monthsInYear = dto.monthsInYear !== undefined ? dto.monthsInYear : 12;
    if (monthsInYear < 1 || monthsInYear > 12) {
      throw new ValidationError('Số tháng trong năm tính thuế phải từ 1 đến 12 tháng.');
    }

    const extraDependents = Math.max(0, Number(dto.additionalDependents || 0));
    depMonths += extraDependents * 12;

    const extraPension = Math.max(0, Number(dto.additionalPension || 0));
    voluntaryPension += extraPension;

    const baseConfig = await this.loadActiveTaxConfig(client);
    const config = TaxCalculatorEngine.resolveConfigForTaxYear(baseConfig, resolvedTaxYear);

    return TaxCalculatorEngine.calculate({
      grossIncome,
      personalDeductionMonths: monthsInYear,
      dependentsTotalMonths: Math.max(0, depMonths || 0),
      insuranceDeduction: Math.max(0, insuranceAmount),
      charityDeduction: Math.max(0, charityAmount),
      voluntaryPensionDeduction: Math.max(0, voluntaryPension),
      taxDeducted: Math.max(0, taxWithheld),
      config,
    });
  }

  /**
   * Chạy toàn bộ quy trình Thẩm tra 15 Quy tắc và Chiết tính Thuế trên Hồ sơ thuế
   * Tuân thủ bảo mật RLS và lưu vết vào audit_runs, audit_findings, tax_profiles
   */
  public async runAudit(
    user: UserContext,
    profileId: string,
    client: PoolClient
  ): Promise<AuditRunResponseDto> {
    // 1. Phân quyền: Cán bộ quản lý (admin_manager) chỉ được xem ở chế độ chỉ đọc
    if (user.role === 'admin_manager') {
      throw new ForbiddenError(
        'Cán bộ quản lý (admin_manager) chỉ có quyền xem báo cáo thẩm tra ở chế độ chỉ đọc, không thể kích hoạt chạy lại hoặc sửa đổi kết quả thẩm tra tự động.'
      );
    }

    // 2. Truy vấn dữ liệu đầy đủ của hồ sơ thuế (RLS kiểm soát trực tiếp)
    const profileData = await auditRepository.getTaxProfileFullData(client, profileId);
    if (!profileData || !profileData.profile) {
      // Chống lộ danh tính (Anti-ID Enumeration): Không tìm thấy hoặc không thuộc quyền sở hữu đều trả về 404
      throw new NotFoundError('Không tìm thấy hồ sơ thuế hoặc bạn không có quyền truy cập vào hồ sơ này.');
    }

    const { profile, incomeSources, documents, dependents } = profileData;

    // 2.1. Bảo vệ tính bất biến của Hồ sơ đã chốt/nộp chính thức (Immutable Historical Records)
    const IMMUTABLE_FILING_STATUSES = ['submitted', 'accepted', 'refund_processed'];
    if (IMMUTABLE_FILING_STATUSES.includes(profile.filing_status)) {
      throw new ValidationError(
        `Hồ sơ quyết toán thuế năm ${profile.tax_year} đã nộp hoặc tiếp nhận chính thức (trạng thái: '${profile.filing_status}'). Toàn bộ số liệu và báo cáo thẩm tra đã được khóa bất biến (Immutable Record) theo quy định của Luật Quản lý Thuế, không thể tính toán lại.`
      );
    }

    // 3. Tổng hợp số liệu đầu vào từ các nguồn thu nhập, người phụ thuộc và chứng từ
    let totalGrossIncome = 0;
    let totalTaxDeducted = 0;
    let totalInsurance = 0;

    if (incomeSources.length > 0) {
      for (const source of incomeSources) {
        totalGrossIncome += Number(source.total_taxable_income || source.total_income_gross || 0);
        totalTaxDeducted += Number(source.tax_withheld || 0);
        totalInsurance += Number(source.insurance_deduction || 0);
      }
    } else {
      // Nếu chưa kê khai income_sources riêng, lấy từ thông tin tổng hợp trong tax_profiles
      totalGrossIncome = Number(profile.total_taxable_income || 0);
      totalTaxDeducted = Number(profile.tax_withheld_total || 0);
      totalInsurance = Number(profile.insurance_deduction_amount || 0);
    }

    const dependentsTotalMonths = TaxCalculatorEngine.calculateEligibleDependentSummary(
      dependents,
      profileId
    ).totalMonths;

    const charityDeduction = Number(profile.charity_deduction_amount || 0);
    const voluntaryPensionDeduction = Number(profile.voluntary_pension_deduction || 0);

    const profileTaxYear = Number(profile.tax_year);
    const baseConfig = await this.loadActiveTaxConfig(client);
    const config = TaxCalculatorEngine.resolveConfigForTaxYear(baseConfig, profileTaxYear);

    const insuredSources = incomeSources.filter((s) => Number(s.insurance_deduction || 0) > 0);
    const monthsSourceList = insuredSources.length > 0 ? insuredSources : incomeSources;
    const monthsWorkedForInsurance =
      monthsSourceList.length > 0
        ? Math.min(
            12,
            Math.max(
              1,
              monthsSourceList.reduce(
                (sum, s) =>
                  sum +
                  Math.min(
                    12,
                    Math.max(1, Number(s.working_months_count || s.personal_deduction_months || 12))
                  ),
                0
              )
            )
          )
        : 12;

    const calculation = TaxCalculatorEngine.calculate({
      grossIncome: totalGrossIncome,
      personalDeductionMonths: 12,
      dependentsTotalMonths,
      insuranceDeduction: totalInsurance,
      charityDeduction,
      voluntaryPensionDeduction,
      taxDeducted: totalTaxDeducted,
      monthsWorked: monthsWorkedForInsurance,
      config,
    });

    const context: AuditContext = {
      userId: user.id,
      profile: {
        id: profile.id,
        userId: profile.user_id,
        fullName: profile.user_full_name || null,
        userMst: profile.user_mst || null,
        taxYear: profileTaxYear,
        periodTitle: profile.period_title || `Quyết toán thuế TNCN năm ${profile.tax_year}`,
        taxDepartmentCode: profile.tax_department_code || '',
        taxDepartmentName: profile.tax_department_name || '',
        isTaxResident: profile.is_tax_resident ?? true,
        stayDaysInYear: Number(profile.stay_days_in_year || 365),
        isAuthorizedFinalization: Boolean(profile.is_authorized_finalization),
      },
      incomeSources: incomeSources.map((s) => ({
        id: s.id,
        payerName: s.payer_name || '',
        payerMst: s.payer_mst || '',
        incomeType: s.category || 'salary_contract',
        category: s.category || 'salary_contract',
        monthsWorked: Math.min(
          12,
          Math.max(1, Number(s.working_months_count || s.personal_deduction_months || 12))
        ),
        totalIncomeGross: Number(s.total_income_gross || 0),
        totalTaxableIncome: Number(s.total_taxable_income || 0),
        taxWithheld: Number(s.tax_withheld || 0),
        withholdingRate: Number(s.withholding_rate || 0),
        insuranceDeduction: Number(s.insurance_deduction || 0),
        applyPersonalDeduction: Boolean(s.apply_personal_deduction),
        eCertificateCode: s.e_certificate_code || null,
        isECertificateVerified: Boolean(s.is_e_certificate_verified),
      })),
      documents,
      dependents: dependents.map((d) => {
        const clampedMonths = Math.min(12, Math.max(0, Number(d.months_applied || 0)));
        const resolvedRate = Number(config.dependentMonthly || 6200000);
        return {
          id: d.id,
          fullName: d.full_name,
          relationType: d.relation_type,
          cccd: d.cccd,
          mst: d.mst || null,
          hasMst: Boolean(d.has_mst),
          monthsApplied: clampedMonths,
          monthlyDeduction: resolvedRate,
          totalDeduction: clampedMonths * resolvedRate,
          isValidCqt: Boolean(d.is_valid_cqt),
          proofDocumentId: d.proof_document_id || null,
        };
      }),
      calculation,
      systemConfig: {
        personalMonthly: config.personalMonthly ?? 15500000,
        dependentMonthly: config.dependentMonthly ?? 6200000,
        maxPensionYearly: config.maxPensionYearly ?? 12000000,
        exemptionThreshold: config.exemptionThreshold ?? 50000,
        withholdingThreshold: config.withholdingThreshold ?? 5000000,
        withholdingFlatRate: config.withholdingFlatRate ?? 10.0,
        baseSalary: config.baseSalary ?? 2530000,
        regionalMinWageZone1: config.regionalMinWageZone1 ?? 5310000,
        maxInsuranceBaseMultiplier: config.maxInsuranceBaseMultiplier ?? 20,
        socialInsuranceRate: config.socialInsuranceRate ?? 8.0,
        healthInsuranceRate: config.healthInsuranceRate ?? 1.5,
        unemploymentInsuranceRate: config.unemploymentInsuranceRate ?? 1.0,
        taxBrackets: config.taxBrackets,
      },
      activeRuleCodes: await (async () => {
        try {
          const ruleRes = await client.query<{ code: string }>('SELECT code FROM tax_rules WHERE is_active = true');
          return ruleRes.rows.map((r) => r.code);
        } catch {
          return undefined;
        }
      })(),
    };

    // 6. Thực thi Bộ máy Thẩm tra 15 Quy tắc (Rule Engine R01 - R15)
    const findings = await ruleEngine.executeAll(context);
    const overallStatus = ruleEngine.evaluateOverallStatus(findings);
    const counts = ruleEngine.getCounts(findings);

    // 7. Mở Database Savepoint để ghi dữ liệu bảo đảm toàn vẹn giao dịch
    await client.query('SAVEPOINT audit_run_sp;');
    try {
      const auditRunId = await auditRepository.createAuditRun(client, {
        profileId,
        userId: profile.user_id,
        status: overallStatus,
        totalRulesScanned: counts.total,
        rulesPassedCount: counts.passed,
        rulesWarningCount: counts.warning,
        rulesFailedCount: counts.failed,
        calculation: {
          ...calculation,
          legalConfigSnapshot: config || {
            personalMonthly: 11000000,
            dependentMonthly: 4400000,
            maxPensionYearly: 12000000,
            exemptionThreshold: 50000,
            baseSalary: 2340000,
            maxInsuranceBaseMultiplier: 20,
            totalInsuranceRate: 10.5,
            withholdingThreshold: 2000000,
            snapshotTimestamp: new Date().toISOString(),
          },
        } as any,
      });

      await auditRepository.createAuditFindings(
        client,
        auditRunId,
        profileId,
        profile.user_id,
        findings
      );

      await auditRepository.updateTaxProfileCalculation(
        client,
        profileId,
        calculation,
        overallStatus
      );

      // 8. Ghi nhận vết kiểm toán vào audit_logs (Tuân thủ Data Minimization theo NĐ 13/2023)
      const flaggedFindings = findings.filter(
        (f) => f.status === 'FAILED' || f.status === 'WARNING'
      );
      const flaggedRuleCodes = flaggedFindings.map((f) => f.ruleCode);
      const triggeredRules = flaggedRuleCodes.length > 0
        ? flaggedRuleCodes
        : findings.map((f) => f.ruleCode).slice(0, 5);

      const violationDetailsPayload = {
        auditRunId,
        overallStatus,
        rulesScanned: counts.total,
        rulesFailed: counts.failed,
        rulesWarning: counts.warning,
        taxBalance: calculation.taxBalance,
        findings: (flaggedFindings.length > 0 ? flaggedFindings : findings).map((f) => ({
          rule: f.ruleCode,
          ruleName: f.ruleName,
          message: f.message,
          severity: f.severity,
          status: f.status,
        })),
      };

      await adminRepository.createAuditLog(
        {
          id: auditRunId,
          profileId,
          userId: profile.user_id,
          operator: 'RuleEngine_Audit_Worker',
          purpose: 'Thẩm tra tự động điều kiện quyết toán TNCN (Điều 9 NĐ 13/2023)',
          actionType: 'RULE_EVALUATION',
          maskedCccd: maskCccd(profile.user_cccd || '079000000000'),
          maskedMst: maskMst(profile.user_mst || incomeSources[0]?.payer_mst || '8000000000'),
          triggeredRules,
          violationDetails: violationDetailsPayload,
          minimizationStatus: 'Tuân thủ 100%',
        },
        client
      );

      await client.query('RELEASE SAVEPOINT audit_run_sp;');

      return {
        auditRunId,
        profileId,
        taxYear: Number(profile.tax_year),
        status: overallStatus,
        totalRulesScanned: counts.total,
        rulesPassedCount: counts.passed,
        rulesWarningCount: counts.warning,
        rulesFailedCount: counts.failed,
        calculation,
        findings,
        createdAt: new Date().toISOString(),
      };
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT audit_run_sp;');
      throw error;
    }
  }

  /**
   * Lấy lịch sử các phiên thẩm tra của một hồ sơ thuế
   */
  public async getAuditHistory(
    user: UserContext,
    profileId: string,
    client: PoolClient
  ): Promise<any[]> {
    const profileData = await auditRepository.getTaxProfileFullData(client, profileId);
    if (!profileData || !profileData.profile) {
      throw new NotFoundError('Không tìm thấy hồ sơ thuế hoặc bạn không có quyền truy cập vào hồ sơ này.');
    }

    return await auditRepository.getAuditRunsByProfileId(client, profileId);
  }

  /**
   * Lấy báo cáo chi tiết của một phiên thẩm tra cụ thể
   */
  public async getAuditReport(
    user: UserContext,
    auditRunId: string,
    client: PoolClient
  ): Promise<{ auditRun: any; findings: any[] }> {
    const report = await auditRepository.getAuditRunById(client, auditRunId);
    if (!report) {
      throw new NotFoundError('Không tìm thấy báo cáo thẩm tra hoặc bạn không có quyền truy cập vào báo cáo này.');
    }

    return report;
  }
}

export const auditService = new AuditService();
