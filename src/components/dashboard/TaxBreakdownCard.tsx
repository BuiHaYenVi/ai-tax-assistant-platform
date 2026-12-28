import React, { useState, useEffect } from 'react';
import { TrendingUp, ChevronRight } from 'lucide-react';
import { useTaxFiling } from '../../contexts/TaxFilingContext';
import { adminApi } from '../../services/admin.api';
import type { DynamicTaxBracket } from '../../types/business.types';
import {
  resolveProfileObligation,
  resolvePersonalUnitRate,
  calculateEligibleDependentDeduction,
} from '../../utils/taxSettlementUtils';

interface TaxBreakdownCardProps {
  onShowFullBrackets?: () => void;
}

const LEGACY_2025_BRACKETS: DynamicTaxBracket[] = [
  { bracket: 1, min: 0, max: 5000000, rate: 5 },
  { bracket: 2, min: 5000000, max: 10000000, rate: 10 },
  { bracket: 3, min: 10000000, max: 18000000, rate: 15 },
  { bracket: 4, min: 18000000, max: 32000000, rate: 20 },
  { bracket: 5, min: 32000000, max: 52000000, rate: 25 },
  { bracket: 6, min: 52000000, max: 80000000, rate: 30 },
  { bracket: 7, min: 80000000, max: null, rate: 35 },
];

const DEFAULT_2026_BRACKETS: DynamicTaxBracket[] = [
  { bracket: 1, min: 0, max: 10000000, rate: 5 },
  { bracket: 2, min: 10000000, max: 30000000, rate: 10 },
  { bracket: 3, min: 30000000, max: 60000000, rate: 20 },
  { bracket: 4, min: 60000000, max: 100000000, rate: 30 },
  { bracket: 5, min: 100000000, max: null, rate: 35 },
];

export const TaxBreakdownCard: React.FC<TaxBreakdownCardProps> = ({ onShowFullBrackets }) => {
  const { activeProfile, selectedTaxYear, dependents } = useTaxFiling();
  const [brackets, setBrackets] = useState<DynamicTaxBracket[]>(DEFAULT_2026_BRACKETS);
  const [publicPersonalMonthly, setPublicPersonalMonthly] = useState<number>(15500000);
  const [publicDependentMonthly, setPublicDependentMonthly] = useState<number>(6200000);

  useEffect(() => {
    let isMounted = true;
    adminApi.getPublicSettings()
      .then((res) => {
        const loaded = res?.data?.progressiveTaxBrackets || (res as any)?.progressiveTaxBrackets;
        if (isMounted && loaded && Array.isArray(loaded) && loaded.length > 0) {
          setBrackets(loaded);
        }
        if (isMounted && res?.data) {
          if (res.data.personalDeductionMonthly) {
            setPublicPersonalMonthly(Number(res.data.personalDeductionMonthly));
          }
          if (res.data.dependentDeductionMonthly) {
            setPublicDependentMonthly(Number(res.data.dependentDeductionMonthly));
          }
        }
      })
      .catch((err) => {
        console.warn('[TaxBreakdownCard] Không thể nạp biểu thuế:', err);
      });
    return () => {
      isMounted = false;
    };
  }, []);

  const financial = activeProfile?.financialSummary;
  const taxYear = Number(activeProfile?.taxYear || selectedTaxYear || new Date().getFullYear());
  const isLegacyYear = taxYear <= 2025;
  const effectiveBrackets = isLegacyYear
    ? LEGACY_2025_BRACKETS
    : brackets.length > 0
      ? brackets
      : DEFAULT_2026_BRACKETS;
  const depSummary = calculateEligibleDependentDeduction(
    dependents,
    taxYear,
    publicDependentMonthly,
    activeProfile?.id
  );

  const totalTaxableIncome = financial?.totalTaxableIncome ?? 0;
  const personalDeduction =
    financial?.personalDeductionAmount ?? resolvePersonalUnitRate(taxYear, publicPersonalMonthly) * 12;
  const dependentDeduction = financial?.dependentDeductionAmount ?? depSummary.totalDeduction;
  const insuranceDeduction = financial?.insuranceDeductionAmount ?? 0;
  const totalDeductions = personalDeduction + dependentDeduction + insuranceDeduction + (financial?.charityDeductionAmount ?? 0);
  const taxableIncome = financial?.assessableIncome ?? Math.max(0, totalTaxableIncome - totalDeductions);
  const obligation = resolveProfileObligation(null, financial);
  const taxPayable = obligation.taxLiability;
  const taxOverpaid = obligation.taxRefund;
  const taxUnderpaid = obligation.taxPayable;

  const formatVND = (num: number) => new Intl.NumberFormat('vi-VN').format(Math.round(num));

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-sm flex flex-col justify-between">
      <div>
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#046a4e]" />
            <h2 className="font-bold text-slate-900 text-sm tracking-tight">
              Biểu thuế lũy tiến từng phần
            </h2>
          </div>
          <span className="text-[11px] text-slate-400 font-mono uppercase bg-slate-100 px-2 py-0.5 rounded">
            TNCN-{taxYear}
          </span>
        </div>

        {/* Calculation summary rows */}
        <div className="py-3.5 space-y-2.5 text-xs">
          <div className="flex items-center justify-between text-slate-600">
            <span>Tổng thu nhập chịu thuế:</span>
            <span className="font-bold text-slate-900">
              {formatVND(totalTaxableIncome)} đ
            </span>
          </div>

          <div className="flex items-center justify-between text-slate-600">
            <span>Tổng các khoản giảm trừ:</span>
            <span className="font-bold text-slate-900">
              - {formatVND(totalDeductions)} đ
            </span>
          </div>

          {/* Divider */}
          <div className="border-t border-dashed border-slate-200 my-2 pt-2">
            <div className="flex items-baseline justify-between">
              <span className="font-semibold text-slate-700">
                Thu nhập tính thuế (TNTT):
              </span>
              <div className="flex items-baseline gap-1 text-right">
                <span className="text-xl font-extrabold text-[#046a4e] tracking-tight">
                  {formatVND(taxableIncome)}
                </span>
                <span className="text-xs text-slate-500 font-normal">đ</span>
              </div>
            </div>
          </div>
        </div>

        {/* Mini Progressive Tax Brackets Preview */}
        <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 space-y-2 mt-1">
          <div className="flex items-center justify-between text-[11px] text-slate-500 font-medium">
            <span>Biểu thuế lũy tiến ({effectiveBrackets.length} bậc):</span>
            <span className="text-emerald-700 font-semibold">Theo Luật Thuế TNCN</span>
          </div>

          <div className="space-y-1.5 text-[11px]">
            {effectiveBrackets.map((b) => {
              const minYear = b.min * 12;
              const maxYear = b.max !== null ? b.max * 12 : null;
              const inBracket =
                maxYear !== null
                  ? Math.min(Math.max(0, taxableIncome - minYear), maxYear - minYear)
                  : Math.max(0, taxableIncome - minYear);
              if (b.bracket > 1 && taxableIncome <= minYear) {
                return null;
              }
              const rangeLabel =
                minYear === 0 && maxYear !== null
                  ? `Đến ${formatVND(maxYear / 1000000)}tr/năm`
                  : maxYear !== null
                    ? `${formatVND(minYear / 1000000)}tr - ${formatVND(maxYear / 1000000)}tr`
                    : `Trên ${formatVND(minYear / 1000000)}tr`;
              return (
                <div key={b.bracket} className="flex items-center justify-between">
                  <span className="text-slate-600">
                    Bậc {b.bracket} ({rangeLabel} - {b.rate}%):
                  </span>
                  <span className="font-mono font-medium text-slate-800">
                    {formatVND(inBracket * (b.rate / 100))} đ
                  </span>
                </div>
              );
            })}
          </div>

          <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between text-xs font-semibold">
            <span className="text-slate-700">Thuế TNCN thực tế:</span>
            <span className="text-[#046a4e]">{formatVND(taxPayable)} đ</span>
          </div>
        </div>
      </div>

      {/* Footer details toggle */}
      <div className="pt-3 mt-3 border-t border-slate-100 flex items-center justify-between text-[11px]">
        <span className="text-slate-500">
          Chênh lệch:{' '}
          <strong className={taxOverpaid > 0 ? 'text-emerald-700' : taxUnderpaid > 0 ? 'text-amber-700' : 'text-slate-700'}>
            {taxOverpaid > 0 
              ? `${formatVND(taxOverpaid)} đ (Hoàn)` 
              : taxUnderpaid > 0 
              ? `${formatVND(taxUnderpaid)} đ (Nộp thêm)` 
              : '0 đ'}
          </strong>
        </span>
        <button
          type="button"
          onClick={onShowFullBrackets}
          className="text-[#046a4e] font-semibold hover:underline flex items-center gap-0.5 cursor-pointer"
        >
          <span>Chi tiết bảng tính</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
