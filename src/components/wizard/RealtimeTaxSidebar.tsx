import React, { useState, useEffect } from 'react';
import { 
  Calculator, 
  CheckCircle2, 
  ShieldCheck, 
  Check, 
  AlertTriangle, 
  Info 
} from 'lucide-react';
import { useTaxFiling } from '../../contexts/TaxFilingContext';
import { adminApi } from '../../services/admin.api';
import {
  resolveTaxSettlement,
  resolvePersonalUnitRate,
  calculateEligibleDependentDeduction,
} from '../../utils/taxSettlementUtils';

interface RealtimeTaxSidebarProps {
  onViewTaxFormula?: () => void;
}

const LEGACY_2025_BRACKETS = [
  { bracket: 1, min: 0, max: 5000000, rate: 5 },
  { bracket: 2, min: 5000000, max: 10000000, rate: 10 },
  { bracket: 3, min: 10000000, max: 18000000, rate: 15 },
  { bracket: 4, min: 18000000, max: 32000000, rate: 20 },
  { bracket: 5, min: 32000000, max: 52000000, rate: 25 },
  { bracket: 6, min: 52000000, max: 80000000, rate: 30 },
  { bracket: 7, min: 80000000, max: null, rate: 35 },
];

const DEFAULT_2026_BRACKETS = [
  { bracket: 1, min: 0, max: 10000000, rate: 5 },
  { bracket: 2, min: 10000000, max: 30000000, rate: 10 },
  { bracket: 3, min: 30000000, max: 60000000, rate: 20 },
  { bracket: 4, min: 60000000, max: 100000000, rate: 30 },
  { bracket: 5, min: 100000000, max: null, rate: 35 },
];

export const RealtimeTaxSidebar: React.FC<RealtimeTaxSidebarProps> = ({
  onViewTaxFormula
}) => {
  const { activeProfile, selectedTaxYear, incomeSources, dependents } = useTaxFiling();
  const [taxConfig, setTaxConfig] = useState({
    personalMonthly: 15500000,
    personalYearly: 186000000,
    dependentMonthly: 6200000,
    dependentYearly: 74400000,
    baseSalary: 2530000,
    regionalMinWageZone1: 5310000,
    maxInsuranceMultiplier: 20,
    socialRate: 8.0,
    healthRate: 1.5,
    unemploymentRate: 1.0,
    totalInsuranceRate: 10.5,
    maxPensionYearly: 12000000,
    exemptionThreshold: 50000,
    brackets: DEFAULT_2026_BRACKETS as Array<{ bracket: number; min: number; max: number | null; rate: number }>,
  });

  useEffect(() => {
    let isMounted = true;
    adminApi.getPublicSettings()
      .then((res) => {
        if (isMounted && res.success && res.data) {
          const dynamicBrackets =
            Array.isArray(res.data.progressiveTaxBrackets) && res.data.progressiveTaxBrackets.length > 0
              ? res.data.progressiveTaxBrackets
              : Array.isArray(res.data.taxBrackets) && res.data.taxBrackets.length > 0
                ? res.data.taxBrackets.map((tb) => ({
                    bracket: tb.bracketLevel,
                    min: tb.monthlyMin,
                    max: tb.monthlyMax,
                    rate: tb.taxRate,
                  }))
                : DEFAULT_2026_BRACKETS;
          const pMonthly = Number(res.data.personalDeductionMonthly) || 15500000;
          const dMonthly = Number(res.data.dependentDeductionMonthly) || 6200000;
          const rates = res.data.insuranceRates;
          const socialRate = rates ? Number(rates.social ?? 8.0) : 8.0;
          const healthRate = rates ? Number(rates.health ?? 1.5) : 1.5;
          const unemploymentRate = rates ? Number(rates.unemployment ?? 1.0) : 1.0;
          const sumRate = socialRate + healthRate + unemploymentRate;
          setTaxConfig({
            personalMonthly: pMonthly,
            personalYearly: Number(res.data.personalDeductionYearly) || pMonthly * 12,
            dependentMonthly: dMonthly,
            dependentYearly: Number(res.data.dependentDeductionYearly) || dMonthly * 12,
            baseSalary: Number(res.data.baseSalary) || 2530000,
            regionalMinWageZone1: Number(res.data.regionalMinWageZone1) || 5310000,
            maxInsuranceMultiplier: Number(res.data.maxInsuranceBaseMultiplier) || 20,
            socialRate,
            healthRate,
            unemploymentRate,
            totalInsuranceRate: sumRate > 0 ? sumRate : 10.5,
            maxPensionYearly: Number(res.data.maxVoluntaryPensionYearly) || 12000000,
            exemptionThreshold: Number(res.data.exemptionThreshold) || 50000,
            brackets: dynamicBrackets,
          });
        }
      })
      .catch(() => {});
    return () => { isMounted = false; };
  }, []);

  const formatCurrency = (val: number | string | undefined | null) => {
    const num = Math.round(Number(val) || 0);
    return new Intl.NumberFormat('vi-VN').format(num);
  };

  const formatCompactRate = (val: number) => {
    if (val >= 1000000 && val % 100000 === 0) {
      const millions = val / 1000000;
      return `${Number.isInteger(millions) ? millions : millions.toLocaleString('vi-VN')}tr`;
    }
    return formatCurrency(val);
  };

  const effectiveTaxYear = Number(activeProfile?.taxYear || selectedTaxYear || new Date().getFullYear());
  const isLegacyYear = effectiveTaxYear <= 2025;

  const effectivePersonalMonthly = resolvePersonalUnitRate(effectiveTaxYear, taxConfig.personalMonthly);
  const effectivePersonalYearly = effectivePersonalMonthly * 12;
  const depSummary = calculateEligibleDependentDeduction(
    dependents,
    effectiveTaxYear,
    taxConfig.dependentMonthly,
    activeProfile?.id
  );
  const effectiveDependentMonthly = depSummary.monthlyRate;
  const effectiveBrackets = isLegacyYear ? LEGACY_2025_BRACKETS : taxConfig.brackets;

  const totalIncomeToDate = incomeSources.length > 0
    ? incomeSources.reduce((sum, s) => sum + (Number(s.totalTaxableIncome || s.totalIncomeGross) || 0), 0)
    : 0;

  const totalTaxWithheldToDate = incomeSources.length > 0
    ? incomeSources.reduce((sum, s) => sum + (Number(s.taxWithheld) || 0), 0)
    : 0;

  const personalDeduction = effectivePersonalYearly;

  const dependentsDeduction = depSummary.totalDeduction;

  const effectiveBaseSalary = isLegacyYear ? 2340000 : taxConfig.baseSalary;
  const effectiveRegionalMinWage = isLegacyYear ? 4960000 : taxConfig.regionalMinWageZone1;
  const insuredSources = incomeSources.filter((s) => Number(s.insuranceDeduction || 0) > 0);
  const insuranceMonthsSource = insuredSources.length > 0 ? insuredSources : incomeSources;
  const insuredMonthsWorked =
    insuranceMonthsSource.length > 0
      ? Math.min(
          12,
          Math.max(
            1,
            insuranceMonthsSource.reduce(
              (sum, s) => sum + Math.min(12, Math.max(1, Number(s.workingMonthsCount || 12))),
              0
            )
          )
        )
      : 12;
  const maxBhxhBhytYearly = Math.round(
    effectiveBaseSalary *
      taxConfig.maxInsuranceMultiplier *
      insuredMonthsWorked *
      ((taxConfig.socialRate + taxConfig.healthRate) / 100)
  );
  const maxBhtnYearly = Math.round(
    effectiveRegionalMinWage *
      taxConfig.maxInsuranceMultiplier *
      insuredMonthsWorked *
      (taxConfig.unemploymentRate / 100)
  );
  const maxInsuranceYearly = maxBhxhBhytYearly + maxBhtnYearly;
  const rawInsuranceDeduction = incomeSources.length > 0
    ? incomeSources.reduce((sum, s) => sum + (Number(s.insuranceDeduction) || 0), 0)
    : 0;
  const insuranceDeduction =
    maxInsuranceYearly > 0 ? Math.min(rawInsuranceDeduction, maxInsuranceYearly) : rawInsuranceDeduction;

  const charityDeduction = Math.max(0, Number(activeProfile?.financialSummary?.charityDeductionAmount || 0));
  const rawPensionDeduction = Math.max(0, Number(activeProfile?.financialSummary?.voluntaryPensionDeduction || 0));
  const voluntaryPensionDeduction = Math.min(rawPensionDeduction, taxConfig.maxPensionYearly);

  const totalDeductions =
    personalDeduction +
    dependentsDeduction +
    insuranceDeduction +
    charityDeduction +
    voluntaryPensionDeduction;
  const assessableIncome = Math.max(0, totalIncomeToDate - totalDeductions);

  const calculateProgressiveTax = (assessable: number): number => {
    if (assessable <= 0) return 0;
    let totalTax = 0;
    for (const b of effectiveBrackets) {
      const yearlyMin = Number(b.min || 0) * 12;
      const yearlyMax = b.max !== null && b.max !== undefined ? Number(b.max) * 12 : null;
      if (assessable > yearlyMin) {
        const portion = yearlyMax === null ? assessable - yearlyMin : Math.min(assessable, yearlyMax) - yearlyMin;
        totalTax += (portion * Number(b.rate || 0)) / 100;
      }
    }
    return Math.round(totalTax);
  };

  const taxPayable = calculateProgressiveTax(assessableIncome);
  const payableDiff = Math.max(0, taxPayable - totalTaxWithheldToDate);
  const obligation = resolveTaxSettlement({
    taxLiability: taxPayable,
    taxDeducted: totalTaxWithheldToDate,
    isExemptUnder50k: payableDiff > 0 && payableDiff <= taxConfig.exemptionThreshold,
  });
  const isRefund = obligation.status === 'refund';
  const isExempt = obligation.status === 'exempt';
  const isPayMore = obligation.status === 'payable';
  const isBalanced = obligation.status === 'balanced';
  const displayAmount = isRefund ? obligation.taxRefund : isPayMore ? obligation.taxPayable : 0;

  return (
    <div className="space-y-4">
      {/* 1. Main Calculation Card */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-xs space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Calculator className="w-4 h-4 text-[#046a4e]" />
            <h3 className="font-extrabold text-slate-900 text-sm tracking-tight">
              Ước tính số liệu sau Bước 2
            </h3>
          </div>
          <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse"></span>
            <span>Real-time DB</span>
          </span>
        </div>

        {/* Highlight Result Card */}
        <div 
          onClick={onViewTaxFormula}
          className={`border rounded-2xl p-4 text-center shadow-2xs space-y-1.5 cursor-pointer transition-colors ${
            isRefund 
              ? 'bg-[#f0fbf7] border-emerald-200/90 hover:border-emerald-300' 
              : isPayMore
                ? 'bg-amber-50/50 border-amber-200 hover:border-amber-300'
                : 'bg-slate-50 border-slate-200 hover:border-slate-300'
          }`}
        >
          <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block">
            DỰ KIẾN TRẠNG THÁI QUYẾT TOÁN
          </span>

          <div className={`text-2xl sm:text-3xl font-extrabold tracking-tight font-mono ${
            isRefund 
              ? 'text-[#046a4e]' 
              : isPayMore 
                ? 'text-amber-700' 
                : 'text-slate-800'
          }`}>
            {formatCurrency(displayAmount)} VNĐ
          </div>

          <div>
            {isRefund && (
              <span className="bg-[#046a4e] text-white text-[10px] font-bold px-3 py-1 rounded-full uppercase tracking-wider inline-flex items-center gap-1 shadow-2xs">
                <Check className="w-3 h-3 stroke-[3]" />
                <span>Ước tính hoàn thuế</span>
              </span>
            )}
            {isPayMore && (
              <span className="bg-amber-600 text-white text-[10px] font-bold px-3 py-1 rounded-full uppercase tracking-wider inline-flex items-center gap-1 shadow-2xs">
                <AlertTriangle className="w-3 h-3 stroke-[2.5]" />
                <span>Cần nộp thêm</span>
              </span>
            )}
            {isExempt && (
              <div className="space-y-1">
                <span className="bg-emerald-600 text-white text-[10px] font-bold px-3 py-1 rounded-full uppercase tracking-wider inline-flex items-center gap-1 shadow-2xs">
                  <Check className="w-3 h-3 stroke-[2.5]" />
                  <span>Miễn nộp thêm (≤ {formatCurrency(taxConfig.exemptionThreshold)} đ)</span>
                </span>
                <p className="text-[10.5px] text-emerald-700 font-medium">
                  Phát sinh thêm {formatCurrency(obligation.exemptTaxAmount)} VNĐ được miễn nộp theo quy định.
                </p>
              </div>
            )}
            {isBalanced && (
              <span className="bg-slate-700 text-white text-[10px] font-bold px-3 py-1 rounded-full uppercase tracking-wider inline-flex items-center gap-1 shadow-2xs">
                <Check className="w-3 h-3 stroke-[2]" />
                <span>Đã khấu trừ đủ</span>
              </span>
            )}
          </div>
        </div>

        {/* Breakdown Items List */}
        <div className="space-y-2 text-xs pt-1 border-t border-slate-100">
          <div className="flex items-center justify-between text-slate-600">
            <span>Tổng thu nhập tính đến hiện tại:</span>
            <span className="font-bold text-slate-900 font-mono">
              {formatCurrency(totalIncomeToDate)} VNĐ
            </span>
          </div>

          <div className="flex items-center justify-between text-slate-600">
            <span>Tổng thuế TNCN đã tạm nộp:</span>
            <span className="font-bold text-emerald-700 font-mono">
              {formatCurrency(totalTaxWithheldToDate)} VNĐ
            </span>
          </div>

          <div className="flex items-center justify-between text-slate-600">
            <span>Giảm trừ bản thân ({formatCompactRate(effectivePersonalMonthly)} × 12th):</span>
            <span className="font-bold text-slate-700 font-mono">
              - {formatCurrency(personalDeduction)} VNĐ
            </span>
          </div>

          <div className="flex items-center justify-between text-slate-600">
            <span>Giảm trừ người phụ thuộc ({depSummary.eligibleDependents.length} người, {depSummary.totalMonths} tháng × {formatCompactRate(effectiveDependentMonthly)}):</span>
            <span className="font-bold text-slate-700 font-mono">
              - {formatCurrency(dependentsDeduction)} VNĐ
            </span>
          </div>

          <div className="flex items-center justify-between text-slate-600">
            <span>BHXH, BHYT, BHTN bắt buộc đã trừ:</span>
            <span className="font-bold text-slate-700 font-mono">
              - {formatCurrency(insuranceDeduction)} VNĐ
            </span>
          </div>

          {charityDeduction > 0 && (
            <div className="flex items-center justify-between text-slate-600">
              <span>Giảm trừ từ thiện, nhân đạo:</span>
              <span className="font-bold text-slate-700 font-mono">
                - {formatCurrency(charityDeduction)} VNĐ
              </span>
            </div>
          )}

          {voluntaryPensionDeduction > 0 && (
            <div className="flex items-center justify-between text-slate-600">
              <span>Quỹ hưu trí tự nguyện:</span>
              <span className="font-bold text-slate-700 font-mono">
                - {formatCurrency(voluntaryPensionDeduction)} VNĐ
              </span>
            </div>
          )}

          <div className="flex items-center justify-between text-slate-800 pt-1.5 border-t border-slate-100 font-semibold">
            <span>Thu nhập tính thuế:</span>
            <span className="font-bold font-mono">
              {formatCurrency(assessableIncome)} VNĐ
            </span>
          </div>

          <div className="flex items-center justify-between text-slate-800 font-semibold">
            <span>Thuế TNCN thực tế phải nộp:</span>
            <span className="font-bold text-blue-700 font-mono">
              {formatCurrency(taxPayable)} VNĐ
            </span>
          </div>
        </div>

        <div className="bg-slate-50 border border-slate-200/90 rounded-xl p-3 flex items-start gap-2.5 text-[11px] leading-relaxed text-slate-600">
          <Info className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <p>
            {isLegacyYear
              ? 'Theo Điều 22 Luật Thuế TNCN 04/2007/QH12: Các khoản thu nhập được quyết toán gộp chung theo biểu thuế lũy tiến từng phần; thuế đã tạm khấu trừ 10% tại các nguồn vãng lai sẽ được bù trừ hoàn trả nếu chưa đến mức chịu thuế.'
              : 'Theo Điều 9 Luật Thuế TNCN 109/2025/QH15 & Nghị định 253/2026/NĐ-CP: Thu nhập từ tiền lương, tiền công được quyết toán gộp theo biểu thuế lũy tiến rút gọn 5 bậc; số thuế đã khấu trừ tại nguồn được đối trừ trực tiếp khi quyết toán.'}
          </p>
        </div>
      </div>

      {/* 2. Preparation for Step 3 Box */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex items-center gap-2 text-slate-900 font-bold text-xs pb-2 border-b border-slate-100">
          <ShieldCheck className="w-4 h-4 text-emerald-700" />
          <span>Chuẩn bị cho Bước 3</span>
        </div>

        <div className="space-y-2 text-[11px]">
          <div className="flex items-start gap-2 text-slate-700">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
            <span>Tự động đối soát mã số thuế bên chi trả trên cơ sở dữ liệu TCT</span>
          </div>

          <div className="flex items-start gap-2 text-slate-700">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
            <span>Kiểm tra trùng lặp chứng từ khấu trừ thuế điện tử TT78</span>
          </div>

          <div className="flex items-start gap-2 text-slate-700">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
            <span>Kích hoạt 15 quy tắc Rule Engine chuẩn hóa hồ sơ hoàn thuế</span>
          </div>
        </div>
      </div>
    </div>
  );
};
