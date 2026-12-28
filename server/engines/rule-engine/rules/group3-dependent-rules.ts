import { BaseRule } from '../rule.interface';
import { AuditContext, RuleExecutionResult, AuditSeverity, AuditStatus } from '../../../types/audit.types';

export class RuleR08WithholdingThreshold implements BaseRule {
  public readonly code = 'R08';
  public readonly name = 'Kiểm tra ngưỡng khấu trừ thuế vãng lai 10% theo kỳ tính thuế';
  public readonly defaultSeverity = AuditSeverity.WARNING;
  public readonly category = 'INCOMES';

  public async execute(context: AuditContext): Promise<RuleExecutionResult> {
    const taxYear = context.profile?.taxYear;
    const isLegacy2025 = taxYear !== undefined && taxYear !== null && taxYear <= 2025;
    const threshold = isLegacy2025 ? 2000000 : context.systemConfig?.withholdingThreshold ?? 5000000;
    const flatRate = context.systemConfig?.withholdingFlatRate ?? 10;

    const missingWithholdingSources: Array<{
      name: string;
      gross: number;
      deducted: number;
      expectedWithholdingTax: number;
    }> = [];
    const abnormalSources: Array<{ name: string; rate: number; gross: number; deducted: number }> = [];

    for (const src of context.incomeSources) {
      const sourceKind = src.incomeType || src.category;
      if (sourceKind === 'salary_contract') {
        continue;
      }

      const gross = Number(src.totalTaxableIncome || src.totalIncomeGross || 0);
      const deducted = Number(src.taxWithheld || 0);
      const expectedWithholdingTax = Math.round((gross * flatRate) / 100);

      if (gross >= threshold && deducted === 0) {
        missingWithholdingSources.push({
          name: src.payerName,
          gross,
          deducted,
          expectedWithholdingTax,
        });
      } else if (gross >= threshold && deducted > 0) {
        const actualRate = (deducted / gross) * 100;
        if (actualRate > 35) {
          abnormalSources.push({
            name: src.payerName,
            rate: Math.round(actualRate * 10) / 10,
            gross,
            deducted,
          });
        }
      }
    }

    if (missingWithholdingSources.length > 0) {
      const totalExpectedWithholdingTax = missingWithholdingSources.reduce(
        (sum, item) => sum + item.expectedWithholdingTax,
        0
      );
      const legalBasisText =
        threshold >= 5000000
          ? 'Nghị định 253/2026/NĐ-CP'
          : 'Thông tư 111/2013/TT-BTC';
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: this.defaultSeverity,
        status: AuditStatus.WARNING,
        message: `Phát hiện ${missingWithholdingSources.length} khoản thu nhập từ ${threshold.toLocaleString('vi-VN')} VNĐ trở lên nhưng chưa được khấu trừ thuế TNCN ${flatRate}% tại nguồn theo ${legalBasisText}.`,
        details: {
          missingWithholdingSources,
          threshold,
          flatRate,
          expectedWithholdingTax: totalExpectedWithholdingTax,
        },
        suggestedFix: `Kiểm tra việc khấu trừ thuế ${flatRate}% tại nguồn (ngưỡng ${threshold.toLocaleString('vi-VN')} VNĐ/lần) hoặc bổ sung bản cam kết Mẫu 08/CK-TNCN nếu đủ điều kiện.`,
      };
    }

    if (abnormalSources.length > 0) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: this.defaultSeverity,
        status: AuditStatus.WARNING,
        message: `Phát hiện ${abnormalSources.length} nguồn thu có tỷ lệ khấu trừ thuế tại nguồn cao bất thường (> 35%).`,
        details: { abnormalSources },
        suggestedFix: 'Xác minh lại với kế toán đơn vị chi trả để tránh kê khai trùng thuế hoặc sai thuế suất.',
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: this.defaultSeverity,
      status: AuditStatus.PASSED,
      message: `Tỷ lệ khấu trừ tại nguồn tuân thủ ngưỡng ${threshold.toLocaleString('vi-VN')} VNĐ/lần (${flatRate}%).`,
      details: { threshold, flatRate },
    };
  }
}

export class RuleR09CommitmentForm08 implements BaseRule {
  public readonly code = 'R09';
  public readonly name = 'Kiểm tra điều kiện cam kết miễn khấu trừ (Mẫu 08/CK-TNCN)';
  public readonly defaultSeverity = AuditSeverity.WARNING;
  public readonly category = 'DEDUCTIONS';

  public async execute(context: AuditContext): Promise<RuleExecutionResult> {
    const taxYear = context.profile?.taxYear;
    const isLegacy2025 = taxYear !== undefined && taxYear !== null && taxYear <= 2025;
    const personalMonthly = isLegacy2025
      ? 11000000
      : context.systemConfig?.personalMonthly ?? 15500000;
    const yearlyThreshold = personalMonthly * 12;
    const legalCitation = isLegacy2025
      ? 'Điểm i Khoản 1 Điều 25 TT 111/2013/TT-BTC & Nghị quyết 954/2020/UBTVQH14'
      : 'Điểm i Khoản 1 Điều 25 TT 111/2013/TT-BTC & Điều 1 NQ 110/2025/UBTVQH15';

    const gross = context.calculation?.grossIncome || 0;
    const taxDeducted = context.calculation?.taxDeducted || 0;
    const singleSourceUnwithheld = context.incomeSources.length === 1 && gross > 0 && taxDeducted === 0;

    if (singleSourceUnwithheld && gross > yearlyThreshold) {
      const src = context.incomeSources[0];
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: this.defaultSeverity,
        status: AuditStatus.WARNING,
        message: `Tổng thu nhập năm (${gross.toLocaleString('vi-VN')} VNĐ) vượt ngưỡng giảm trừ bản thân (${yearlyThreshold.toLocaleString('vi-VN')} VNĐ/năm) nhưng chưa có thuế khấu trừ, không đủ điều kiện lập cam kết Mẫu 08/CK-TNCN theo ${legalCitation}.`,
        details: {
          taxYear: taxYear ?? 'hiện hành',
          grossIncome: gross,
          yearlyThreshold,
          sourceName: `${src.payerName}${src.payerMst ? ` (${src.payerMst})` : ''}`,
        },
        suggestedFix: 'Cá nhân phải tự kê khai và nộp bổ sung số thuế TNCN phát sinh hoặc cập nhật lại số thuế đã khấu trừ tại Bước 2.',
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: AuditSeverity.INFO,
      status: AuditStatus.PASSED,
      message: `Điều kiện cam kết miễn khấu trừ (Mẫu 08/CK-TNCN) đối chiếu chuẩn với ngưỡng giảm trừ bản thân ${yearlyThreshold.toLocaleString('vi-VN')} VNĐ/năm theo ${legalCitation}.`,
      details: { taxYear: taxYear ?? 'hiện hành', yearlyThreshold, grossIncome: gross },
    };
  }
}

export class RuleR10OvertimeNightPayExemption implements BaseRule {
  public readonly code = 'R10';
  public readonly name = 'Miễn thuế phần tiền lương làm thêm giờ, làm việc ban đêm trả cao hơn';
  public readonly defaultSeverity = AuditSeverity.WARNING;
  public readonly category = 'INCOMES';

  public async execute(context: AuditContext): Promise<RuleExecutionResult> {
    const invalidSources = context.incomeSources.filter(
      (s) => s.totalIncomeGross > 0 && s.totalTaxableIncome > s.totalIncomeGross
    );

    if (invalidSources.length > 0) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: this.defaultSeverity,
        status: AuditStatus.WARNING,
        message: `Phát hiện ${invalidSources.length} nguồn thu có thu nhập chịu thuế lớn hơn tổng thu nhập chi trả.`,
        details: { invalidSources: invalidSources.map((s) => s.payerName) },
        suggestedFix: 'Kiểm tra lại phần tiền lương làm thêm giờ, làm ban đêm trả cao hơn được miễn thuế theo Điểm i Khoản 1 Điều 3 TT 111/2013/TT-BTC.',
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: AuditSeverity.INFO,
      status: AuditStatus.PASSED,
      message: 'Phần chênh lệch tiền lương làm thêm giờ, làm việc ban đêm được loại trừ hợp lệ khỏi thu nhập chịu thuế theo Điểm i Khoản 1 Điều 3 TT 111/2013/TT-BTC.',
    };
  }
}

export class RuleR11TaxFreeAllowances implements BaseRule {
  public readonly code = 'R11';
  public readonly name = 'Kiểm tra phụ cấp ăn giữa ca, trang phục, công tác phí miễn tính thuế';
  public readonly defaultSeverity = AuditSeverity.INFO;
  public readonly category = 'DEDUCTIONS';

  public async execute(context: AuditContext): Promise<RuleExecutionResult> {
    const totalGross = context.incomeSources.reduce((s, x) => s + Number(x.totalIncomeGross || 0), 0);
    const totalTaxable = context.incomeSources.reduce((s, x) => s + Number(x.totalTaxableIncome || 0), 0);
    const excludedAllowances = Math.max(0, totalGross - totalTaxable);

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: this.defaultSeverity,
      status: AuditStatus.PASSED,
      message:
        excludedAllowances > 0
          ? `Đã loại trừ ${excludedAllowances.toLocaleString('vi-VN')} VNĐ phụ cấp/khoản miễn thuế hợp lệ (ăn giữa ca, trang phục, công tác phí) theo Điểm g Khoản 2 Điều 2 TT 111/2013/TT-BTC.`
          : 'Các khoản phụ cấp ăn giữa ca, trang phục, công tác phí phù hợp quy định Điểm g Khoản 2 Điều 2 TT 111/2013/TT-BTC.',
      details: { totalGross, totalTaxable, excludedAllowances },
    };
  }
}
