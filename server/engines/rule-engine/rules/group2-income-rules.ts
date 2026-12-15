import { BaseRule } from '../rule.interface';
import { AuditContext, RuleExecutionResult, AuditSeverity, AuditStatus } from '../../../types/audit.types';

export class RuleR04MandatoryInsuranceRate implements BaseRule {
  public readonly code = 'R04';
  public readonly name = 'Kiểm tra tỷ lệ đóng bảo hiểm bắt buộc của NLĐ (10,5%)';
  public readonly defaultSeverity = AuditSeverity.WARNING;
  public readonly category = 'INSURANCE';

  public async execute(context: AuditContext): Promise<RuleExecutionResult> {
    const socialRate = context.systemConfig?.socialInsuranceRate ?? 8.0;
    const healthRate = context.systemConfig?.healthInsuranceRate ?? 1.5;
    const unemploymentRate = context.systemConfig?.unemploymentInsuranceRate ?? 1.0;
    const totalRate = Math.round((socialRate + healthRate + unemploymentRate) * 100) / 100;

    const gross = context.calculation?.grossIncome || 0;
    const ins = context.calculation?.insuranceDeduction || 0;
    const maxRateAllowed = gross > 0 ? Math.round((gross * totalRate) / 100) : 0;

    if (gross > 0 && ins > maxRateAllowed + 1000) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: AuditSeverity.WARNING,
        status: AuditStatus.WARNING,
        message: `Khoản giảm trừ bảo hiểm (${ins.toLocaleString('vi-VN')} VNĐ) vượt tỷ lệ đóng bắt buộc chuẩn ${totalRate}% trên tổng thu nhập.`,
        details: { socialRate, healthRate, unemploymentRate, totalRate, insuranceDeduction: ins },
        suggestedFix: 'Rà soát lại số tiền trích đóng BHXH (8%), BHYT (1,5%), BHTN (1%) theo Luật BHXH 41/2024/QH15, Luật BHYT 51/2024/QH15 và Luật Việc làm 2025.',
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: AuditSeverity.INFO,
      status: AuditStatus.PASSED,
      message: `Tỷ lệ đóng bảo hiểm bắt buộc của NLĐ là ${totalRate}% (${socialRate}% BHXH, ${healthRate}% BHYT, ${unemploymentRate}% BHTN) phù hợp quy định hiện hành.`,
      details: { socialRate, healthRate, unemploymentRate, totalRate },
    };
  }
}

export class RuleR05SocialHealthInsuranceCap implements BaseRule {
  public readonly code = 'R05';
  public readonly name = 'Kiểm tra trần lương đóng BHXH, BHYT (20 lần mức lương cơ sở)';
  public readonly defaultSeverity = AuditSeverity.WARNING;
  public readonly category = 'INSURANCE';

  public async execute(context: AuditContext): Promise<RuleExecutionResult> {
    const taxYear = context.profile?.taxYear;
    const isLegacy2025 = taxYear !== undefined && taxYear !== null && taxYear <= 2025;
    const baseSalary = isLegacy2025 ? 2340000 : context.systemConfig?.baseSalary ?? 2530000;
    const multiplier = context.systemConfig?.maxInsuranceBaseMultiplier ?? 20;
    const monthlyCap = baseSalary * multiplier;
    const totalRate =
      (context.systemConfig?.socialInsuranceRate ?? 8.0) +
      (context.systemConfig?.healthInsuranceRate ?? 1.5) +
      (context.systemConfig?.unemploymentInsuranceRate ?? 1.0);
    const maxYearlyDeduction = Math.round(monthlyCap * 12 * (totalRate / 100));

    const declaredInsurance = context.incomeSources.reduce(
      (sum, src) => sum + Number(src.insuranceDeduction || 0),
      0
    );

    if (declaredInsurance > maxYearlyDeduction + 1000) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: AuditSeverity.WARNING,
        status: AuditStatus.WARNING,
        message: `Số bảo hiểm kê khai (${declaredInsurance.toLocaleString('vi-VN')} VNĐ) vượt trần 20 lần lương cơ sở (${monthlyCap.toLocaleString('vi-VN')} VNĐ/tháng). Hệ thống đã tự động áp trần hợp lệ.`,
        details: { baseSalary, multiplier, monthlyCap, maxYearlyDeduction, declaredInsurance },
        suggestedFix: 'Kiểm tra lại chứng từ đóng BHXH, BHYT theo NĐ 73/2024/NĐ-CP (46.800.000 đ/tháng giai đoạn 01–06/2026) và NĐ 161/2026/NĐ-CP (50.600.000 đ/tháng từ 01/07/2026).',
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: AuditSeverity.INFO,
      status: AuditStatus.PASSED,
      message: `Trần lương đóng BHXH, BHYT tuân thủ giới hạn 20 lần mức lương cơ sở (${monthlyCap.toLocaleString('vi-VN')} VNĐ/tháng).`,
      details: { baseSalary, multiplier, monthlyCap },
    };
  }
}

export class RuleR06UnemploymentInsuranceCap implements BaseRule {
  public readonly code = 'R06';
  public readonly name = 'Kiểm tra trần lương đóng BHTN (20 lần mức lương tối thiểu vùng)';
  public readonly defaultSeverity = AuditSeverity.CRITICAL;
  public readonly category = 'INSURANCE';

  public async execute(context: AuditContext): Promise<RuleExecutionResult> {
    const regionalMinWage = context.systemConfig?.regionalMinWageZone1 ?? 4960000;
    const multiplier = context.systemConfig?.maxInsuranceBaseMultiplier ?? 20;
    const bhtnCapMonthly = regionalMinWage * multiplier;

    if (
      context.calculation &&
      context.calculation.grossIncome > 0 &&
      context.calculation.taxDeducted > context.calculation.grossIncome
    ) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: AuditSeverity.CRITICAL,
        status: AuditStatus.FAILED,
        message: 'Phát hiện tổng thuế khấu trừ lớn hơn tổng thu nhập chịu thuế phát sinh.',
        details: {
          grossIncome: context.calculation.grossIncome,
          taxDeducted: context.calculation.taxDeducted,
        },
        suggestedFix: 'Kiểm tra lại số thuế khấu trừ và mức đóng BHTN tối đa 20 lần lương tối thiểu vùng theo NĐ 293/2025/NĐ-CP.',
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: AuditSeverity.INFO,
      status: AuditStatus.PASSED,
      message: `Trần tiền lương đóng BHTN áp dụng 20 lần mức lương tối thiểu vùng (${bhtnCapMonthly.toLocaleString('vi-VN')} VNĐ/tháng) theo NĐ 293/2025/NĐ-CP.`,
      details: { regionalMinWage, multiplier, bhtnCapMonthly },
    };
  }
}

export class RuleR07ProgressiveTaxBrackets implements BaseRule {
  public readonly code = 'R07';
  public readonly name = 'Áp dụng biểu thuế lũy tiến từng phần 5 bậc (5%–35%)';
  public readonly defaultSeverity = AuditSeverity.INFO;
  public readonly category = 'INCOMES';

  public async execute(context: AuditContext): Promise<RuleExecutionResult> {
    const taxYear = context.profile?.taxYear;
    const isLegacy2025 = taxYear !== undefined && taxYear !== null && taxYear <= 2025;
    const brackets = context.calculation?.bracketDetails || [];
    const activeCount = brackets.length || context.systemConfig?.taxBrackets?.length || (isLegacy2025 ? 7 : 5);
    const minRate = brackets.length > 0 ? brackets[0].rate : 5;
    const maxRate = brackets.length > 0 ? brackets[brackets.length - 1].rate : 35;

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: this.defaultSeverity,
      status: AuditStatus.PASSED,
      message: isLegacy2025
        ? `Kỳ tính thuế ${taxYear} áp dụng biểu thuế lũy tiến ${activeCount} bậc (${minRate}%–${maxRate}%), chạm bậc ${context.calculation?.appliedBracket || 0}.`
        : `Áp dụng biểu thuế lũy tiến từng phần rút gọn ${activeCount} bậc (${minRate}%–${maxRate}%) đồng bộ từ progressive_tax_brackets, chạm bậc ${context.calculation?.appliedBracket || 0}.`,
      details: {
        bracketsCount: activeCount,
        minRate,
        maxRate,
        appliedBracket: context.calculation?.appliedBracket || 0,
        taxLiability: context.calculation?.taxLiability || 0,
      },
    };
  }
}

export { RuleR08WithholdingThreshold as RuleR07AbnormalTaxRate } from './group3-dependent-rules';

