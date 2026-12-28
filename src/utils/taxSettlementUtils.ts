export interface SettlementObligationResult {
  taxLiability: number;
  taxDeducted: number;
  taxRefund: number;
  taxPayable: number;
  isExemptUnder50k: boolean;
  exemptTaxAmount: number;
  status: 'refund' | 'payable' | 'exempt' | 'balanced';
}

export function roundCurrency(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function resolveTaxSettlement(params: {
  taxLiability?: number | null;
  taxDeducted?: number | null;
  isExemptUnder50k?: boolean | null;
}): SettlementObligationResult {
  const liability = Math.max(0, roundCurrency(Number(params.taxLiability) || 0));
  const deducted = Math.max(0, roundCurrency(Number(params.taxDeducted) || 0));

  if (deducted > liability) {
    const taxRefund = roundCurrency(deducted - liability);
    return {
      taxLiability: liability,
      taxDeducted: deducted,
      taxRefund,
      taxPayable: 0,
      isExemptUnder50k: false,
      exemptTaxAmount: 0,
      status: 'refund',
    };
  }

  if (liability > deducted) {
    const diff = roundCurrency(liability - deducted);
    const isExempt = Boolean(params.isExemptUnder50k);
    return {
      taxLiability: liability,
      taxDeducted: deducted,
      taxRefund: 0,
      taxPayable: isExempt ? 0 : diff,
      isExemptUnder50k: isExempt,
      exemptTaxAmount: isExempt ? diff : 0,
      status: isExempt ? 'exempt' : 'payable',
    };
  }

  return {
    taxLiability: liability,
    taxDeducted: deducted,
    taxRefund: 0,
    taxPayable: 0,
    isExemptUnder50k: false,
    exemptTaxAmount: 0,
    status: 'balanced',
  };
}

export function resolveProfileObligation(
  calc?: {
    taxLiability?: number | null;
    taxDeducted?: number | null;
    taxRefund?: number | null;
    taxPayable?: number | null;
    isExemptUnder50k?: boolean | null;
  } | null,
  financial?: {
    taxPayable?: number | null;
    taxWithheldTotal?: number | null;
    isExemptUnder50k?: boolean | null;
  } | null
): SettlementObligationResult {
  if (calc) {
    return resolveTaxSettlement({
      taxLiability: calc.taxLiability,
      taxDeducted: calc.taxDeducted,
      isExemptUnder50k: calc.isExemptUnder50k,
    });
  }

  return resolveTaxSettlement({
    taxLiability: financial?.taxPayable ?? 0,
    taxDeducted: financial?.taxWithheldTotal ?? 0,
    isExemptUnder50k: financial?.isExemptUnder50k ?? false,
  });
}

export function resolvePersonalUnitRate(
  taxYear?: number | null,
  dynamicMonthlyRate?: number | null
): number {
  if (taxYear !== undefined && taxYear !== null && taxYear <= 2025) {
    return 11000000;
  }
  const rate = Number(dynamicMonthlyRate || 0);
  return rate > 0 ? rate : 15500000;
}

export function resolveDependentUnitRate(
  taxYear?: number | null,
  dynamicMonthlyRate?: number | null
): number {
  if (taxYear !== undefined && taxYear !== null && taxYear <= 2025) {
    return 4400000;
  }
  const rate = Number(dynamicMonthlyRate || 0);
  return rate > 0 ? rate : 6200000;
}

export interface EligibleDependentInput {
  id?: string;
  profileId?: string | null;
  cccd?: string | null;
  mst?: string | null;
  isValidCqt?: boolean | null;
  monthsApplied?: number | string | null;
}

export function calculateEligibleDependentDeduction<T extends EligibleDependentInput>(
  dependents: T[],
  taxYear?: number | null,
  dynamicMonthlyRate?: number | null,
  activeProfileId?: string | null
): {
  eligibleDependents: T[];
  totalMonths: number;
  monthlyRate: number;
  totalDeduction: number;
  excludedCount: number;
} {
  const monthlyRate = resolveDependentUnitRate(taxYear, dynamicMonthlyRate);
  if (!Array.isArray(dependents) || dependents.length === 0) {
    return {
      eligibleDependents: [],
      totalMonths: 0,
      monthlyRate,
      totalDeduction: 0,
      excludedCount: 0,
    };
  }

  const seenCccd = new Set<string>();
  const seenMst = new Set<string>();
  const eligibleDependents: T[] = [];
  let totalMonths = 0;
  let excludedCount = 0;

  for (const dep of dependents) {
    if (activeProfileId && dep.profileId && dep.profileId !== activeProfileId) {
      excludedCount++;
      continue;
    }
    if (dep.isValidCqt === false) {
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

    const rawMonths = Number(dep.monthsApplied ?? 0);
    const clampedMonths = Number.isNaN(rawMonths)
      ? 0
      : Math.min(12, Math.max(0, Math.round(rawMonths)));
    if (clampedMonths <= 0) {
      excludedCount++;
      continue;
    }

    totalMonths += clampedMonths;
    eligibleDependents.push(dep);
  }

  return {
    eligibleDependents,
    totalMonths,
    monthlyRate,
    totalDeduction: Math.round(totalMonths * monthlyRate),
    excludedCount,
  };
}
