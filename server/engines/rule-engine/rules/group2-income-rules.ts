import { BaseRule } from '../rule.interface';
import { AuditContext, RuleExecutionResult, AuditSeverity, AuditStatus } from '../../../types/audit.types';

function formatVnPct(value: number): string {
  return value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
}

function resolveInsuredMonthsWorked(context: AuditContext): number {
  const insuredSources = context.incomeSources.filter((s) => Number(s.insuranceDeduction || 0) > 0);
  const targetSources = insuredSources.length > 0 ? insuredSources : context.incomeSources;
  if (targetSources.length === 0) {
    return 12;
  }
  const hasExplicitMonths = targetSources.some(
    (s) => s.monthsWorked !== undefined && s.monthsWorked !== null && Number(s.monthsWorked) > 0
  );
  if (!hasExplicitMonths) {
    return 12;
  }
  const summed = targetSources.reduce(
    (sum, s) => sum + Math.min(12, Math.max(1, Number(s.monthsWorked || 12))),
    0
  );
  return Math.min(12, Math.max(1, summed));
}

export class RuleR04MandatoryInsuranceRate implements BaseRule {
  public readonly code = 'R04';
  public readonly name = 'Kiểm tra tỷ lệ đóng bảo hiểm bắt buộc của NLĐ (10,5%)';
  public readonly defaultSeverity = AuditSeverity.WARNING;
  public readonly category = 'INSURANCE';

  public async execute(context: AuditContext): Promise<RuleExecutionResult> {
    const taxYear = context.profile?.taxYear;
    const isLegacy2025 = taxYear !== undefined && taxYear !== null && taxYear <= 2025;
    const legalCitation = isLegacy2025
      ? 'Luật BHXH 58/2014/QH13 & Luật BHYT'
      : 'Luật BHXH 41/2024/QH15, Luật BHYT 51/2024/QH15 và Luật Việc làm 2025';

    const socialRate = context.systemConfig?.socialInsuranceRate ?? 8.0;
    const healthRate = context.systemConfig?.healthInsuranceRate ?? 1.5;
    const unemploymentRate = context.systemConfig?.unemploymentInsuranceRate ?? 1.0;
    const totalRate = Math.round((socialRate + healthRate + unemploymentRate) * 100) / 100;

    const gross = context.calculation?.grossIncome || 0;
    const declaredInsurance =
      context.incomeSources.length > 0
        ? context.incomeSources.reduce((sum, src) => sum + Number(src.insuranceDeduction || 0), 0)
        : context.calculation?.insuranceDeduction || 0;
    const maxInsuranceAllowed = gross > 0 ? Math.round((gross * totalRate) / 100) : 0;
    const excessAmount = Math.max(0, Math.round(declaredInsurance - maxInsuranceAllowed));

    const totalRateText = formatVnPct(totalRate);
    const socialRateText = formatVnPct(socialRate);
    const healthRateText = formatVnPct(healthRate);
    const unemploymentRateText = formatVnPct(unemploymentRate);

    if (gross > 0 && declaredInsurance > maxInsuranceAllowed + 1000) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: AuditSeverity.WARNING,
        status: AuditStatus.WARNING,
        message: `Khoản giảm trừ bảo hiểm (${declaredInsurance.toLocaleString('vi-VN')} VNĐ) vượt tỷ lệ đóng bắt buộc chuẩn ${totalRateText}% trên tổng thu nhập.`,
        details: {
          grossIncome: gross,
          declaredInsurance,
          maxInsuranceAllowed,
          excessAmount,
          socialRate,
          healthRate,
          unemploymentRate,
          totalRate,
          insuranceDeduction: declaredInsurance,
          insuranceSources: context.incomeSources
            .filter((s) => Number(s.insuranceDeduction || 0) > 0)
            .map((s) => `${s.payerName}${s.payerMst ? ` (${s.payerMst})` : ''}`),
        },
        suggestedFix: `Rà soát lại số tiền trích đóng BHXH (${socialRateText}%), BHYT (${healthRateText}%), BHTN (${unemploymentRateText}%) tại Bước 2 theo ${legalCitation}.`,
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: AuditSeverity.INFO,
      status: AuditStatus.PASSED,
      message: `Tỷ lệ đóng bảo hiểm bắt buộc của NLĐ là ${totalRateText}% (${socialRateText}% BHXH, ${healthRateText}% BHYT, ${unemploymentRateText}% BHTN) phù hợp ${legalCitation}.`,
      details: {
        grossIncome: gross,
        declaredInsurance,
        maxInsuranceAllowed,
        excessAmount: 0,
        socialRate,
        healthRate,
        unemploymentRate,
        totalRate,
      },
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
    const regionalMinWage = isLegacy2025 ? 4960000 : context.systemConfig?.regionalMinWageZone1 ?? 5310000;
    const multiplier = context.systemConfig?.maxInsuranceBaseMultiplier ?? 20;
    const monthlyCap = baseSalary * multiplier;
    const monthsWorked = resolveInsuredMonthsWorked(context);

    const socialRate = context.systemConfig?.socialInsuranceRate ?? 8.0;
    const healthRate = context.systemConfig?.healthInsuranceRate ?? 1.5;
    const unemploymentRate = context.systemConfig?.unemploymentInsuranceRate ?? 1.0;
    const bhxhBhytRate = socialRate + healthRate;
    const totalRate = bhxhBhytRate + unemploymentRate;

    const maxBhxhBhytDeduction = Math.round(monthlyCap * monthsWorked * (bhxhBhytRate / 100));
    const maxBhtnDeduction = Math.round(regionalMinWage * multiplier * monthsWorked * (unemploymentRate / 100));

    const declaredInsurance =
      context.incomeSources.length > 0
        ? context.incomeSources.reduce((sum, src) => sum + Number(src.insuranceDeduction || 0), 0)
        : context.calculation?.insuranceDeduction || 0;
    const gross = context.calculation?.grossIncome || 0;
    const estimatedBhtn =
      gross > 0
        ? Math.min(maxBhtnDeduction, Math.round(gross * (unemploymentRate / 100)))
        : totalRate > 0
        ? Math.min(maxBhtnDeduction, Math.round(declaredInsurance * (unemploymentRate / totalRate)))
        : 0;
    const declaredBhxhBhyt = Math.max(0, Math.round(declaredInsurance - estimatedBhtn));
    const excessAmount = Math.max(0, declaredBhxhBhyt - maxBhxhBhytDeduction);
    const cappedInsurance = Math.min(declaredBhxhBhyt, maxBhxhBhytDeduction);

    const legalCitation = isLegacy2025
      ? 'Nghị định 73/2024/NĐ-CP (lương cơ sở 2.340.000 đ/tháng, trần 46.800.000 đ/tháng)'
      : 'Nghị định 73/2024/NĐ-CP & Nghị định 161/2026/NĐ-CP (trần 50.600.000 đ/tháng từ 01/07/2026)';

    if (declaredBhxhBhyt > maxBhxhBhytDeduction + 1000) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: AuditSeverity.WARNING,
        status: AuditStatus.WARNING,
        message: `Phần BHXH, BHYT ước tính (${declaredBhxhBhyt.toLocaleString('vi-VN')} VNĐ / ${monthsWorked} tháng) vượt trần ${maxBhxhBhytDeduction.toLocaleString('vi-VN')} VNĐ (20 lần lương cơ sở ${monthlyCap.toLocaleString('vi-VN')} VNĐ/tháng). Hệ thống đã tự động áp trần hợp lệ.`,
        details: {
          taxYear: taxYear ?? 'hiện hành',
          baseSalary,
          multiplier,
          monthlyCap,
          monthsWorked,
          bhxhBhytRate,
          maxYearlyDeduction: maxBhxhBhytDeduction,
          declaredInsurance,
          cappedInsurance,
          excessAmount,
          insuranceSources: context.incomeSources
            .filter((s) => Number(s.insuranceDeduction || 0) > 0)
            .map((s) => `${s.payerName}${s.payerMst ? ` (${s.payerMst})` : ''}`),
        },
        suggestedFix: `Kiểm tra lại chứng từ đóng BHXH, BHYT (${formatVnPct(bhxhBhytRate)}%) trong ${monthsWorked} tháng tại Bước 2 theo ${legalCitation}.`,
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: AuditSeverity.INFO,
      status: AuditStatus.PASSED,
      message: `Trần lương đóng BHXH, BHYT (${formatVnPct(bhxhBhytRate)}%) tuân thủ giới hạn 20 lần mức lương cơ sở (${monthlyCap.toLocaleString('vi-VN')} VNĐ/tháng · tối đa ${maxBhxhBhytDeduction.toLocaleString('vi-VN')} VNĐ / ${monthsWorked} tháng) theo ${legalCitation}.`,
      details: {
        taxYear: taxYear ?? 'hiện hành',
        baseSalary,
        multiplier,
        monthlyCap,
        monthsWorked,
        bhxhBhytRate,
        maxYearlyDeduction: maxBhxhBhytDeduction,
        cappedInsurance,
        excessAmount: 0,
      },
    };
  }
}

export class RuleR06UnemploymentInsuranceCap implements BaseRule {
  public readonly code = 'R06';
  public readonly name = 'Kiểm tra trần lương đóng BHTN (20 lần mức lương tối thiểu vùng)';
  public readonly defaultSeverity = AuditSeverity.CRITICAL;
  public readonly category = 'INSURANCE';

  public async execute(context: AuditContext): Promise<RuleExecutionResult> {
    const taxYear = context.profile?.taxYear;
    const isLegacy2025 = taxYear !== undefined && taxYear !== null && taxYear <= 2025;
    const regionalMinWage = isLegacy2025 ? 4960000 : context.systemConfig?.regionalMinWageZone1 ?? 5310000;
    const baseSalary = isLegacy2025 ? 2340000 : context.systemConfig?.baseSalary ?? 2530000;
    const multiplier = context.systemConfig?.maxInsuranceBaseMultiplier ?? 20;
    const bhtnCapMonthly = regionalMinWage * multiplier;
    const monthsWorked = resolveInsuredMonthsWorked(context);

    const socialRate = context.systemConfig?.socialInsuranceRate ?? 8.0;
    const healthRate = context.systemConfig?.healthInsuranceRate ?? 1.5;
    const bhtnRate = context.systemConfig?.unemploymentInsuranceRate ?? 1.0;

    const maxBhxhBhytYearly = Math.round(baseSalary * multiplier * monthsWorked * ((socialRate + healthRate) / 100));
    const maxBhtnYearly = Math.round(bhtnCapMonthly * monthsWorked * (bhtnRate / 100));
    const maxTotalInsuranceYearly = maxBhxhBhytYearly + maxBhtnYearly;

    const declaredInsurance =
      context.incomeSources.length > 0
        ? context.incomeSources.reduce((sum, src) => sum + Number(src.insuranceDeduction || 0), 0)
        : context.calculation?.insuranceDeduction || 0;
    const estimatedBhtn = Math.max(0, Math.round(declaredInsurance - maxBhxhBhytYearly));
    const excessAmount = Math.max(0, Math.round(declaredInsurance - maxTotalInsuranceYearly));

    const legalCitation = isLegacy2025
      ? 'Nghị định 74/2024/NĐ-CP & Luật Việc làm 38/2013/QH13'
      : 'Nghị định 293/2025/NĐ-CP & Luật Việc làm 2025';

    if (declaredInsurance > maxTotalInsuranceYearly + 1000) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: AuditSeverity.CRITICAL,
        status: AuditStatus.FAILED,
        message: `Khoản đóng BHTN/bảo hiểm kê khai vượt trần 20 lần mức lương tối thiểu vùng (${bhtnCapMonthly.toLocaleString('vi-VN')} VNĐ/tháng · tối đa ${maxBhtnYearly.toLocaleString('vi-VN')} VNĐ BHTN trong ${monthsWorked} tháng) theo ${legalCitation}.`,
        details: {
          taxYear: taxYear ?? 'hiện hành',
          regionalMinWage,
          multiplier,
          bhtnCapMonthly,
          monthsWorked,
          bhtnRate,
          maxBhtnYearly,
          maxBhxhBhytYearly,
          maxTotalInsuranceYearly,
          declaredInsurance,
          estimatedBhtn,
          excessAmount,
          insuranceSources: context.incomeSources
            .filter((s) => Number(s.insuranceDeduction || 0) > 0)
            .map((s) => `${s.payerName}${s.payerMst ? ` (${s.payerMst})` : ''}`),
        },
        suggestedFix: `Kiểm tra lại mức đóng BHTN (${formatVnPct(bhtnRate)}%) tối đa 20 lần lương tối thiểu vùng (${bhtnCapMonthly.toLocaleString('vi-VN')} VNĐ/tháng) trong ${monthsWorked} tháng theo ${legalCitation}.`,
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: AuditSeverity.INFO,
      status: AuditStatus.PASSED,
      message: `Trần tiền lương đóng BHTN áp dụng 20 lần mức lương tối thiểu vùng (${bhtnCapMonthly.toLocaleString('vi-VN')} VNĐ/tháng · tối đa ${maxBhtnYearly.toLocaleString('vi-VN')} VNĐ / ${monthsWorked} tháng) theo ${legalCitation}.`,
      details: {
        taxYear: taxYear ?? 'hiện hành',
        regionalMinWage,
        multiplier,
        bhtnCapMonthly,
        monthsWorked,
        bhtnRate,
        maxBhtnYearly,
        declaredInsurance,
        excessAmount: 0,
      },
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

    const dynamicRuleName = isLegacy2025
      ? 'Áp dụng biểu thuế lũy tiến từng phần 7 bậc (5%–35%)'
      : 'Áp dụng biểu thuế lũy tiến từng phần rút gọn 5 bậc (5%–35%)';

    return {
      ruleCode: this.code,
      ruleName: dynamicRuleName,
      severity: this.defaultSeverity,
      status: AuditStatus.PASSED,
      message: isLegacy2025
        ? `Kỳ tính thuế ${taxYear} áp dụng biểu thuế lũy tiến ${activeCount} bậc (${minRate}%–${maxRate}%) theo Luật Thuế TNCN 04/2007/QH12 & TT 111/2013/TT-BTC, chạm bậc ${context.calculation?.appliedBracket || 0}.`
        : `Áp dụng biểu thuế lũy tiến từng phần rút gọn ${activeCount} bậc (${minRate}%–${maxRate}%) đồng bộ từ progressive_tax_brackets theo Luật Thuế TNCN (sửa đổi), chạm bậc ${context.calculation?.appliedBracket || 0}.`,
      details: {
        taxYear: taxYear ?? 'hiện hành',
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

