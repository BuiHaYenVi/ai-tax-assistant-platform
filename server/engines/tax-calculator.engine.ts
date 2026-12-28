// ==============================================================================
// Động cơ Tính toán Biểu thuế Lũy tiến từng phần (Tax Calculator Engine)
// Hệ thống: ThuTra TNCN - Giai đoạn 3
// ==============================================================================

import { TaxBracketDetail, TaxCalculationBreakdown } from '../types/audit.types';

export const TAX_CONSTANTS = {
  PERSONAL_DEDUCTION_MONTHLY: 11000000.0,
  PERSONAL_DEDUCTION_YEARLY: 132000000.0,
  DEPENDENT_DEDUCTION_MONTHLY: 4400000.0,
  DEPENDENT_DEDUCTION_YEARLY: 52800000.0,
  MAX_VOLUNTARY_PENSION_YEARLY: 12000000.0,
  EXEMPTION_THRESHOLD_UNDER_50K: 50000.0,
  BASE_SALARY: 2340000.0,
  MAX_INSURANCE_BASE_MULTIPLIER: 20.0,
  DEFAULT_TOTAL_INSURANCE_RATE: 10.5,
};

export interface DynamicTaxBracket {
  bracket: number;
  min: number;
  max: number | null;
  rate: number;
}

export const DEFAULT_DYNAMIC_TAX_BRACKETS: DynamicTaxBracket[] = [
  { bracket: 1, min: 0, max: 5000000, rate: 5 },
  { bracket: 2, min: 5000000, max: 10000000, rate: 10 },
  { bracket: 3, min: 10000000, max: 18000000, rate: 15 },
  { bracket: 4, min: 18000000, max: 32000000, rate: 20 },
  { bracket: 5, min: 32000000, max: 52000000, rate: 25 },
  { bracket: 6, min: 52000000, max: 80000000, rate: 30 },
  { bracket: 7, min: 80000000, max: null, rate: 35 },
];

export interface DynamicTaxConfig {
  personalMonthly?: number;
  dependentMonthly?: number;
  maxPensionYearly?: number;
  exemptionThreshold?: number;
  baseSalary?: number;
  regionalMinWageZone1?: number;
  maxInsuranceBaseMultiplier?: number;
  totalInsuranceRate?: number;
  socialInsuranceRate?: number;
  healthInsuranceRate?: number;
  unemploymentInsuranceRate?: number;
  withholdingThreshold?: number;
  withholdingFlatRate?: number;
  taxBrackets?: DynamicTaxBracket[];
}

/**
 * Định nghĩa chi tiết bậc lũy tiến tính toán nội bộ
 */
export interface BracketDefinition {
  bracket: number;
  monthlyRange: string;
  yearlyRange: string;
  min: number;
  max: number | null;
  rate: number;
  quickCalcFormula: string;
}

/**
 * Định dạng chuỗi nhãn khoảng thu nhập động theo triệu đồng hoặc VNĐ
 */
export function formatBracketRange(min: number, max: number | null, multiplier: number = 1): string {
  const scaledMin = min * multiplier;
  const scaledMax = max !== null ? max * multiplier : null;

  const formatM = (v: number) => {
    const tr = v / 1000000;
    return Number.isInteger(tr) ? `${tr} triệu VNĐ` : `${new Intl.NumberFormat('vi-VN').format(v)} VNĐ`;
  };

  if (scaledMin === 0 && scaledMax !== null) {
    return `Đến ${formatM(scaledMax)}`;
  }
  if (scaledMax === null) {
    return `Trên ${formatM(scaledMin)}`;
  }
  return `Trên ${formatM(scaledMin)} - ${formatM(scaledMax)}`;
}

/**
 * Xây dựng danh sách BracketDefinition từ cấu hình động (hoặc mặc định)
 */
export function buildBracketDefinitions(
  dynamicBrackets?: DynamicTaxBracket[],
  period: 'monthly' | 'yearly' = 'yearly'
): BracketDefinition[] {
  const source = dynamicBrackets && dynamicBrackets.length > 0
    ? dynamicBrackets
    : DEFAULT_DYNAMIC_TAX_BRACKETS;

  const multiplier = period === 'yearly' ? 12 : 1;

  return source.map((b) => {
    const min = b.min * multiplier;
    const max = b.max !== null ? b.max * multiplier : null;
    const monthlyRange = formatBracketRange(b.min, b.max, 1);
    const yearlyRange = formatBracketRange(b.min, b.max, 12);
    const quickCalcFormula = `TNTT x ${b.rate}%`;

    return {
      bracket: b.bracket,
      monthlyRange,
      yearlyRange,
      min,
      max,
      rate: b.rate,
      quickCalcFormula,
    };
  });
}

export const MONTHLY_BRACKET_DEFINITIONS: BracketDefinition[] = buildBracketDefinitions(DEFAULT_DYNAMIC_TAX_BRACKETS, 'monthly');
export const YEARLY_BRACKET_DEFINITIONS: BracketDefinition[] = buildBracketDefinitions(DEFAULT_DYNAMIC_TAX_BRACKETS, 'yearly');
export const BRACKET_DEFINITIONS = YEARLY_BRACKET_DEFINITIONS;

export class TaxCalculatorEngine {
  /**
   * Làm tròn số tiền chính xác chuẩn NUMERIC(15, 2)
   */
  public static roundCurrency(value: number): number {
    return Math.round(Number(value || 0) * 100) / 100;
  }

  /**
   * Tính chi tiết từng bậc trong biểu thuế lũy tiến (hỗ trợ cấu hình động từ tham số)
   */
  public static calculateBrackets(
    taxableIncome: number,
    period: 'monthly' | 'yearly' = 'yearly',
    customBrackets?: DynamicTaxBracket[]
  ): {
    totalTax: number;
    highestBracket: number;
    details: TaxBracketDetail[];
  } {
    const definitions = buildBracketDefinitions(customBrackets, period);

    if (
      typeof taxableIncome !== 'number' ||
      isNaN(taxableIncome) ||
      !isFinite(taxableIncome) ||
      taxableIncome <= 0
    ) {
      return {
        totalTax: 0,
        highestBracket: 0,
        details: definitions.map((def) => ({
          bracket: def.bracket,
          monthlyRange: def.monthlyRange,
          yearlyRange: def.yearlyRange,
          taxableAmountInBracket: 0,
          rate: def.rate,
          taxAmount: 0,
          quickCalcFormula: def.quickCalcFormula,
        })),
      };
    }

    const tntt = this.roundCurrency(taxableIncome);
    let totalTax = 0;
    let highestBracket = 0;
    const details: TaxBracketDetail[] = [];

    for (const def of definitions) {
      let amountInBracket = 0;

      if (tntt > def.min) {
        if (def.max === null) {
          // Bậc cao nhất: Không giới hạn trên
          amountInBracket = tntt - def.min;
        } else {
          amountInBracket = Math.min(tntt, def.max) - def.min;
        }
      }

      const bracketTax = this.roundCurrency((amountInBracket * def.rate) / 100);
      if (amountInBracket > 0) {
        highestBracket = def.bracket;
        totalTax += bracketTax;
      }

      details.push({
        bracket: def.bracket,
        monthlyRange: def.monthlyRange,
        yearlyRange: def.yearlyRange,
        taxableAmountInBracket: this.roundCurrency(amountInBracket),
        rate: def.rate,
        taxAmount: bracketTax,
        quickCalcFormula: def.quickCalcFormula,
      });
    }

    return {
      totalTax: this.roundCurrency(totalTax),
      highestBracket,
      details,
    };
  }

  /**
   * Tính lũy tiến 7 bậc theo tháng (hỗ trợ cấu hình động)
   */
  public static calculateMonthlyBrackets(
    taxableIncome: number,
    customBrackets?: DynamicTaxBracket[]
  ) {
    return this.calculateBrackets(taxableIncome, 'monthly', customBrackets);
  }

  /**
   * Tính lũy tiến 7 bậc theo năm (hỗ trợ cấu hình động)
   */
  public static calculateYearlyBrackets(
    taxableIncome: number,
    customBrackets?: DynamicTaxBracket[]
  ) {
    return this.calculateBrackets(taxableIncome, 'yearly', customBrackets);
  }

  public static resolveConfigForTaxYear(
    baseConfig?: DynamicTaxConfig,
    taxYear?: number | null
  ): DynamicTaxConfig {
    const resolved: DynamicTaxConfig = { ...(baseConfig || {}) };
    if (taxYear !== undefined && taxYear !== null && taxYear <= 2025) {
      return {
        ...resolved,
        personalMonthly: 11000000,
        dependentMonthly: 4400000,
        withholdingThreshold: 2000000,
        baseSalary: 2340000,
        regionalMinWageZone1: 4960000,
        taxBrackets: DEFAULT_DYNAMIC_TAX_BRACKETS,
      };
    }
    return {
      ...resolved,
      personalMonthly:
        taxYear !== undefined && taxYear !== null && taxYear >= 2026
          ? resolved.personalMonthly ?? 15500000
          : resolved.personalMonthly,
      dependentMonthly:
        taxYear !== undefined && taxYear !== null && taxYear >= 2026
          ? resolved.dependentMonthly ?? 6200000
          : resolved.dependentMonthly,
      baseSalary:
        taxYear !== undefined && taxYear !== null && taxYear >= 2026
          ? resolved.baseSalary ?? 2530000
          : resolved.baseSalary,
      regionalMinWageZone1:
        taxYear !== undefined && taxYear !== null && taxYear >= 2026
          ? 5310000
          : resolved.regionalMinWageZone1 ?? 5310000,
    };
  }

  public static calculateEligibleDependentSummary(
    dependents: Array<{
      profile_id?: string | null;
      profileId?: string | null;
      cccd?: string | null;
      mst?: string | null;
      is_valid_cqt?: boolean | null;
      isValidCqt?: boolean | null;
      months_applied?: number | string | null;
      monthsApplied?: number | string | null;
    }>,
    profileId?: string | null
  ): { totalMonths: number; eligibleCount: number; excludedCount: number } {
    if (!Array.isArray(dependents) || dependents.length === 0) {
      return { totalMonths: 0, eligibleCount: 0, excludedCount: 0 };
    }

    const seenCccd = new Set<string>();
    const seenMst = new Set<string>();
    let totalMonths = 0;
    let eligibleCount = 0;
    let excludedCount = 0;

    for (const dep of dependents) {
      const depProfileId = dep.profile_id ?? dep.profileId ?? null;
      if (profileId && depProfileId && depProfileId !== profileId) {
        excludedCount++;
        continue;
      }

      const validCqt = dep.is_valid_cqt !== undefined ? dep.is_valid_cqt : dep.isValidCqt;
      if (validCqt === false) {
        excludedCount++;
        continue;
      }

      const cleanCccd = String(dep.cccd || '').trim().replace(/\s/g, '');
      const cleanMst = String(dep.mst || '').trim().replace(/[-\s]/g, '');

      if ((cleanCccd && seenCccd.has(cleanCccd)) || (cleanMst && seenMst.has(cleanMst))) {
        excludedCount++;
        continue;
      }

      if (cleanCccd) seenCccd.add(cleanCccd);
      if (cleanMst) seenMst.add(cleanMst);

      const rawMonths = Number(dep.months_applied ?? dep.monthsApplied ?? 0);
      const clampedMonths = Number.isNaN(rawMonths)
        ? 0
        : Math.min(12, Math.max(0, Math.round(rawMonths)));

      if (clampedMonths <= 0) {
        excludedCount++;
        continue;
      }

      totalMonths += clampedMonths;
      eligibleCount++;
    }

    return { totalMonths, eligibleCount, excludedCount };
  }

  public static calculate(params: {
    grossIncome: number;
    personalDeductionMonths?: number;
    dependentsTotalMonths?: number;
    insuranceDeduction?: number;
    charityDeduction?: number;
    voluntaryPensionDeduction?: number;
    taxDeducted?: number;
    monthsWorked?: number;
    config?: DynamicTaxConfig;
  }): TaxCalculationBreakdown {
    const personalMonthlyRate = params.config?.personalMonthly ?? TAX_CONSTANTS.PERSONAL_DEDUCTION_MONTHLY;
    const dependentMonthlyRate = params.config?.dependentMonthly ?? TAX_CONSTANTS.DEPENDENT_DEDUCTION_MONTHLY;
    const maxPensionRate = params.config?.maxPensionYearly ?? TAX_CONSTANTS.MAX_VOLUNTARY_PENSION_YEARLY;
    const exemptionThreshold = params.config?.exemptionThreshold ?? TAX_CONSTANTS.EXEMPTION_THRESHOLD_UNDER_50K;

    const grossIncome = Math.max(0, this.roundCurrency(params.grossIncome));
    const personalMonths = params.personalDeductionMonths !== undefined ? params.personalDeductionMonths : 12;
    const personalDeduction = this.roundCurrency(personalMonths * personalMonthlyRate);

    const depMonths = Math.max(0, params.dependentsTotalMonths || 0);
    const dependentDeduction = this.roundCurrency(depMonths * dependentMonthlyRate);

    const baseSalary = params.config?.baseSalary ?? TAX_CONSTANTS.BASE_SALARY;
    const regionalMinWageZone1 = params.config?.regionalMinWageZone1 ?? 5310000;
    const maxInsuranceMultiplier = params.config?.maxInsuranceBaseMultiplier ?? TAX_CONSTANTS.MAX_INSURANCE_BASE_MULTIPLIER;
    const socialRate = params.config?.socialInsuranceRate ?? 8.0;
    const healthRate = params.config?.healthInsuranceRate ?? 1.5;
    const unemploymentRate = params.config?.unemploymentInsuranceRate ?? 1.0;
    const insuranceMonths = Math.min(
      12,
      Math.max(1, params.monthsWorked ?? (params.personalDeductionMonths !== undefined ? params.personalDeductionMonths : 12))
    );
    const maxBhxhBhytYearly = this.roundCurrency(
      baseSalary * maxInsuranceMultiplier * insuranceMonths * ((socialRate + healthRate) / 100)
    );
    const maxBhtnYearly = this.roundCurrency(
      regionalMinWageZone1 * maxInsuranceMultiplier * insuranceMonths * (unemploymentRate / 100)
    );
    const maxInsuranceYearly = this.roundCurrency(maxBhxhBhytYearly + maxBhtnYearly);

    const rawInsurance = Math.max(0, this.roundCurrency(params.insuranceDeduction || 0));
    const insuranceDeduction = maxInsuranceYearly > 0 ? Math.min(rawInsurance, maxInsuranceYearly) : rawInsurance;

    const charityDeduction = Math.max(0, this.roundCurrency(params.charityDeduction || 0));

    const rawPension = Math.max(0, this.roundCurrency(params.voluntaryPensionDeduction || 0));
    const voluntaryPensionDeduction = Math.min(rawPension, maxPensionRate);

    const totalDeductions = this.roundCurrency(
      personalDeduction +
      dependentDeduction +
      insuranceDeduction +
      charityDeduction +
      voluntaryPensionDeduction
    );

    const taxableIncome = Math.max(0, this.roundCurrency(grossIncome - totalDeductions));

    const { totalTax: taxLiability, highestBracket, details: bracketDetails } = this.calculateBrackets(
      taxableIncome,
      'yearly',
      params.config?.taxBrackets
    );

    const taxDeducted = Math.max(0, this.roundCurrency(params.taxDeducted || 0));

    let taxRefund = 0;
    let taxPayable = 0;
    let isExemptUnder50k = false;

    if (taxDeducted >= taxLiability) {
      taxRefund = this.roundCurrency(taxDeducted - taxLiability);
      taxPayable = 0;
    } else {
      const payableDiff = this.roundCurrency(taxLiability - taxDeducted);
      taxRefund = 0;

      if (payableDiff > 0 && payableDiff <= exemptionThreshold) {
        isExemptUnder50k = true;
        taxPayable = 0;
      } else {
        taxPayable = payableDiff;
      }
    }

    return {
      grossIncome,
      personalDeduction,
      dependentDeduction,
      insuranceDeduction,
      charityDeduction,
      voluntaryPensionDeduction,
      totalDeductions,
      taxableIncome,
      taxLiability,
      taxDeducted,
      taxRefund,
      taxPayable,
      appliedBracket: highestBracket,
      isExemptUnder50k,
      bracketDetails,
    };
  }
}
