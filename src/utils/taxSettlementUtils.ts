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
