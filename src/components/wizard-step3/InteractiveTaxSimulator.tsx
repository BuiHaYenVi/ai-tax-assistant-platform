import React, { useState, useEffect, useMemo } from 'react';
import { 
  SlidersHorizontal, 
  Sparkles, 
  UserPlus, 
  RotateCcw, 
  Loader2, 
  ChevronDown, 
  ChevronUp,
  CheckCircle2,
  Info,
  Coins,
  Banknote
} from 'lucide-react';
import { useTaxFiling } from '../../contexts/TaxFilingContext';
import {
  calculateEligibleDependentDeduction,
  resolveDependentUnitRate,
  resolvePersonalUnitRate,
} from '../../utils/taxSettlementUtils';
import { useDebounce } from '../../hooks/useDebounce';
import { auditApi } from '../../services/audit.api';
import { adminApi } from '../../services/admin.api';
import type { TaxCalculationBreakdown, AuditCalculationDto, DynamicTaxBracket } from '../../types/business.types';

const formatMoneyVND = (amount?: number): string => {
  return new Intl.NumberFormat('vi-VN').format(Math.round(amount || 0)) + ' đ';
};

export const InteractiveTaxSimulator: React.FC = () => {
  const { activeProfile, selectedTaxYear, incomeSources, dependents, latestAuditResult } = useTaxFiling();
  const effectiveTaxYear = Number(activeProfile?.taxYear || selectedTaxYear || new Date().getFullYear());
  const isLegacyYear = effectiveTaxYear <= 2025;

  // 1. Tính toán số liệu cơ sở (Baseline từ thu nhập thực tế)
  const baseGrossIncome = useMemo(() => {
    if (incomeSources.length > 0) {
      return incomeSources.reduce(
        (sum, s) => sum + (Number(s.totalTaxableIncome) || Number(s.totalIncomeGross) || 0),
        0
      );
    }
    return Number(activeProfile?.financialSummary?.totalTaxableIncome || 0);
  }, [incomeSources, activeProfile?.financialSummary?.totalTaxableIncome]);

  const baseTaxWithheld = useMemo(() => {
    if (incomeSources.length > 0) {
      return incomeSources.reduce((sum, s) => sum + (Number(s.taxWithheld) || 0), 0);
    }
    return Number(activeProfile?.financialSummary?.taxWithheldTotal || 0);
  }, [incomeSources, activeProfile?.financialSummary?.taxWithheldTotal]);

  const baseInsurance = useMemo(() => {
    if (incomeSources.length > 0) {
      return incomeSources.reduce((sum, s) => sum + (Number(s.insuranceDeduction) || 0), 0);
    }
    return Number(activeProfile?.financialSummary?.insuranceDeductionAmount || 0);
  }, [incomeSources, activeProfile?.financialSummary?.insuranceDeductionAmount]);

  // 2. Local State cho các tham số mô phỏng
  const [activeSettings, setActiveSettings] = useState<{
    dependentMonthly: number;
    personalMonthly: number;
    maxPensionYearly: number;
    baseSalary: number;
    exemptionThreshold: number;
    progressiveTaxBrackets?: DynamicTaxBracket[];
  }>({
    dependentMonthly: 4400000,
    personalMonthly: 11000000,
    maxPensionYearly: 12000000,
    baseSalary: 2340000,
    exemptionThreshold: 50000,
  });

  const [simulatedGrossIncome, setSimulatedGrossIncome] = useState<number>(baseGrossIncome);
  const [additionalDependents, setAdditionalDependents] = useState<number>(0);
  const [additionalPension, setAdditionalPension] = useState<number>(0);
  const [isDetailsExpanded, setIsDetailsExpanded] = useState<boolean>(false);
  const [isCalculating, setIsCalculating] = useState<boolean>(false);

  // State lưu kết quả tính toán động: baseline (hiện trạng live) và simulated (sau tối ưu live)
  const [baselineCalc, setBaselineCalc] = useState<TaxCalculationBreakdown | null>(
    latestAuditResult?.calculation ?? null
  );
  const [simulatedCalc, setSimulatedCalc] = useState<TaxCalculationBreakdown | null>(
    latestAuditResult?.calculation ?? null
  );

  // Cập nhật simulatedGrossIncome khi baseGrossIncome thay đổi
  useEffect(() => {
    setSimulatedGrossIncome(baseGrossIncome);
  }, [baseGrossIncome]);

  // Nạp tham số thuế công khai mới nhất từ CSDL khi mount hoặc F5
  useEffect(() => {
    let isMounted = true;
    adminApi.getPublicSettings()
      .then((res) => {
        if (isMounted && res.success && res.data) {
          setActiveSettings({
            dependentMonthly: Number(res.data.dependentDeductionMonthly) || 4400000,
            personalMonthly: Number(res.data.personalDeductionMonthly) || 11000000,
            maxPensionYearly: Number(res.data.maxVoluntaryPensionYearly) || 12000000,
            baseSalary: Number(res.data.baseSalary) || 2340000,
            exemptionThreshold: Number(res.data.exemptionThreshold) || 50000,
            progressiveTaxBrackets: res.data.progressiveTaxBrackets,
          });
        }
      })
      .catch((err) => {
        console.warn('[InteractiveTaxSimulator] Không thể nạp tham số thuế công khai:', err);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const effectiveDependentMonthly = resolveDependentUnitRate(
    effectiveTaxYear,
    activeSettings.dependentMonthly
  );
  const effectivePersonalMonthly = resolvePersonalUnitRate(
    effectiveTaxYear,
    activeSettings.personalMonthly
  );
  const bracketCountLabel = `${
    simulatedCalc?.bracketDetails?.length || (isLegacyYear ? 7 : 5)
  } bậc`;

  const depMonthsTotal = useMemo(() => {
    return calculateEligibleDependentDeduction(
      dependents,
      activeProfile?.taxYear,
      activeSettings.dependentMonthly,
      activeProfile?.id
    ).totalMonths;
  }, [dependents, activeProfile?.taxYear, activeProfile?.id, activeSettings.dependentMonthly]);

  useEffect(() => {
    let isMounted = true;
    if (baseGrossIncome <= 0 && (!incomeSources || incomeSources.length === 0)) return;

    const baselinePayload: AuditCalculationDto = {
      profileId: activeProfile?.id,
      taxYear: activeProfile?.taxYear,
      grossIncome: baseGrossIncome,
      taxWithheld: baseTaxWithheld,
      dependentMonthsTotal: depMonthsTotal,
      insuranceAmount: baseInsurance,
      additionalDependents: 0,
      additionalPension: 0,
    };

    auditApi.calculateTaxFast(baselinePayload)
      .then((res) => {
        if (!isMounted) return;
        if (res.success && res.data) {
          setBaselineCalc(res.data);
          if (additionalDependents === 0 && additionalPension === 0 && simulatedGrossIncome === baseGrossIncome) {
            setSimulatedCalc(res.data);
          }
        }
      })
      .catch((err) => {
        console.warn('[InteractiveTaxSimulator] Không thể nạp baseline động:', err);
      });

    return () => {
      isMounted = false;
    };
  }, [activeProfile?.id, activeProfile?.taxYear, baseGrossIncome, baseTaxWithheld, depMonthsTotal, baseInsurance]);

  const debouncedInputs = useDebounce({ 
    additionalDependents, 
    additionalPension, 
    simulatedGrossIncome 
  }, 400);

  useEffect(() => {
    const isBaseline = 
      debouncedInputs.additionalDependents === 0 && 
      debouncedInputs.additionalPension === 0 && 
      debouncedInputs.simulatedGrossIncome === baseGrossIncome;

    if (isBaseline && baselineCalc) {
      setSimulatedCalc(baselineCalc);
      setIsCalculating(false);
      return;
    }

    let isMounted = true;
    setIsCalculating(true);

    const payload: AuditCalculationDto = {
      profileId: activeProfile?.id,
      taxYear: activeProfile?.taxYear,
      grossIncome: debouncedInputs.simulatedGrossIncome,
      taxWithheld: baseTaxWithheld,
      dependentMonthsTotal: depMonthsTotal,
      insuranceAmount: baseInsurance,
      additionalDependents: debouncedInputs.additionalDependents,
      additionalPension: debouncedInputs.additionalPension,
    };

    auditApi.calculateTaxFast(payload)
      .then((res) => {
        if (!isMounted) return;
        if (res.success && res.data) {
          setSimulatedCalc(res.data);
        }
      })
      .catch((err) => {
        console.warn('[InteractiveTaxSimulator] Lỗi khi gọi API mô phỏng thuế:', err);
      })
      .finally(() => {
        if (isMounted) setIsCalculating(false);
      });

    return () => {
      isMounted = false;
    };
  }, [debouncedInputs, activeProfile?.id, activeProfile?.taxYear, baseGrossIncome, baseTaxWithheld, depMonthsTotal, baseInsurance, baselineCalc]);

  // 4. Tính toán mức độ tiết kiệm (Delta giữa Hiện trạng và Sau tối ưu)
  const currentLiability = baselineCalc?.taxLiability ?? latestAuditResult?.calculation?.taxLiability ?? 0;
  const currentWithheld = baselineCalc?.taxDeducted ?? baseTaxWithheld;
  const currentRefund = baselineCalc ? baselineCalc.taxRefund : (latestAuditResult?.calculation?.taxRefund ?? 0);
  const currentPayable = baselineCalc ? baselineCalc.taxPayable : (latestAuditResult?.calculation?.taxPayable ?? 0);

  const simulatedLiability = simulatedCalc?.taxLiability ?? currentLiability;
  const taxSavings = Math.max(0, currentLiability - simulatedLiability);

  const hasModifications = 
    additionalDependents > 0 || 
    additionalPension > 0 || 
    simulatedGrossIncome !== baseGrossIncome;

  const handleReset = () => {
    setAdditionalDependents(0);
    setAdditionalPension(0);
    setSimulatedGrossIncome(baseGrossIncome);
  };

  return (
    <div className="bg-white border-2 border-emerald-500/30 rounded-2xl p-5 shadow-xs transition-all relative overflow-hidden">
      {/* Background Accent Gradient */}
      <div className="absolute -top-16 -right-16 w-48 h-48 bg-emerald-100/40 rounded-full blur-2xl pointer-events-none" />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 relative z-10">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-600 to-teal-700 flex items-center justify-center text-white shadow-xs shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-extrabold text-slate-900 tracking-tight">
                Mô phỏng & Tối ưu Thuế Tương tác
              </h2>
              <span className="bg-emerald-50 border border-emerald-200 text-[#046a4e] text-[10px] font-bold px-2 py-0.5 rounded-full uppercase">
                Real-Time Live Engine
              </span>
              {isCalculating && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full animate-pulse">
                  <Loader2 className="w-3 h-3 animate-spin text-emerald-600" />
                  Đang tính...
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Thử nghiệm các kịch bản giảm trừ và thu nhập theo quy định hiện hành để tối ưu số thuế TNCN
            </p>
          </div>
        </div>

        {hasModifications && (
          <button
            onClick={handleReset}
            className="self-start sm:self-auto inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Đặt lại mặc định</span>
          </button>
        )}
      </div>

      {/* Control Inputs */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 py-4 border-b border-slate-100">
        {/* Control 1: Điều chỉnh Thu nhập chịu thuế / Lương */}
        <div className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Banknote className="w-4 h-4 text-emerald-600" />
                <span>Thu nhập chịu thuế (Năm):</span>
              </label>
              <span className="text-xs font-mono font-bold text-emerald-700 bg-emerald-100/60 px-2 py-0.5 rounded-md">
                {formatMoneyVND(simulatedGrossIncome)}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 leading-snug">
              Tương đương {formatMoneyVND(Math.round(simulatedGrossIncome / 12))}/tháng.
            </p>
          </div>

          <div className="mt-3 space-y-2">
            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() => setSimulatedGrossIncome(Math.max(0, baseGrossIncome - 60000000))}
                className="text-[10px] font-semibold py-1 px-1 rounded-md border bg-white border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors"
              >
                -5 tr/tháng
              </button>
              <button
                type="button"
                onClick={() => setSimulatedGrossIncome(baseGrossIncome)}
                className={`text-[10px] font-semibold py-1 px-1 rounded-md border transition-colors ${
                  simulatedGrossIncome === baseGrossIncome
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                Gốc
              </button>
              <button
                type="button"
                onClick={() => setSimulatedGrossIncome(baseGrossIncome + 60000000)}
                className="text-[10px] font-semibold py-1 px-1 rounded-md border bg-white border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors"
              >
                +5 tr/tháng
              </button>
            </div>

            <input
              type="range"
              min={Math.max(0, Math.round(baseGrossIncome * 0.5))}
              max={Math.max(baseGrossIncome * 2, 600000000)}
              step="10000000"
              value={simulatedGrossIncome}
              onChange={(e) => setSimulatedGrossIncome(Number(e.target.value))}
              className="w-full accent-emerald-600 cursor-pointer h-2 bg-slate-200 rounded-lg"
            />
          </div>
        </div>

        {/* Control 2: Người phụ thuộc chưa khai báo */}
        <div className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <UserPlus className="w-4 h-4 text-emerald-600" />
                <span>Thêm NPT:</span>
              </label>
              <span className="text-xs font-mono font-bold text-emerald-700 bg-emerald-100/60 px-2 py-0.5 rounded-md">
                +{additionalDependents} người ({formatMoneyVND(additionalDependents * effectiveDependentMonthly * 12)}/năm)
              </span>
            </div>
            <p className="text-[11px] text-slate-500 leading-snug">
              Giảm trừ {formatMoneyVND(effectiveDependentMonthly)}/tháng/người theo luật áp dụng kỳ {effectiveTaxYear} (cấu hình bản thân {formatMoneyVND(effectivePersonalMonthly)}/tháng).
            </p>
          </div>

          <div className="mt-3 space-y-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAdditionalDependents(prev => Math.max(0, prev - 1))}
                disabled={additionalDependents <= 0}
                className="w-7 h-7 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-bold text-sm flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                -
              </button>
              
              <input
                type="range"
                min="0"
                max="5"
                step="1"
                value={additionalDependents}
                onChange={(e) => setAdditionalDependents(Number(e.target.value))}
                className="w-full accent-emerald-600 cursor-pointer h-2 bg-slate-200 rounded-lg"
              />

              <button
                type="button"
                onClick={() => setAdditionalDependents(prev => Math.min(5, prev + 1))}
                disabled={additionalDependents >= 5}
                className="w-7 h-7 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-bold text-sm flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                +
              </button>
            </div>

            <div className="flex justify-between text-[10px] text-slate-400 font-mono px-0.5">
              <span>0</span>
              <span>1</span>
              <span>2</span>
              <span>3</span>
              <span>4</span>
              <span>5 người</span>
            </div>
          </div>
        </div>

        {/* Control 3: Đóng quỹ hưu trí tự nguyện */}
        <div className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Coins className="w-4 h-4 text-emerald-600" />
                <span>Hưu trí tự nguyện:</span>
              </label>
              <span className="text-xs font-mono font-bold text-emerald-700 bg-emerald-100/60 px-2 py-0.5 rounded-md">
                {formatMoneyVND(additionalPension)}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 leading-snug">
              Trừ tối đa {formatMoneyVND(activeSettings.maxPensionYearly)}/năm vào TNTT.
            </p>
          </div>

          <div className="mt-3 space-y-2">
            <div className="grid grid-cols-4 gap-1">
              {[0, 3000000, 6000000, activeSettings.maxPensionYearly].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setAdditionalPension(val)}
                  className={`text-[10px] font-semibold py-1 px-0.5 rounded-md border transition-all cursor-pointer truncate ${
                    additionalPension === val
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {val === 0 ? '0' : val === activeSettings.maxPensionYearly ? `${Math.round(activeSettings.maxPensionYearly / 1000000)}tr(Max)` : `${val / 1000000}tr`}
                </button>
              ))}
            </div>

            <input
              type="range"
              min="0"
              max={activeSettings.maxPensionYearly}
              step="1000000"
              value={additionalPension}
              onChange={(e) => setAdditionalPension(Number(e.target.value))}
              className="w-full accent-emerald-600 cursor-pointer h-2 bg-slate-200 rounded-lg"
            />
          </div>
        </div>
      </div>

      {/* Comparison: Before vs After */}
      <div className="pt-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Card Hiện tại */}
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200/60">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                1. Hiện trạng hồ sơ
              </span>
              <span className="text-[10px] bg-slate-200 text-slate-700 px-2 py-0.5 rounded-full font-semibold">
                Kê khai gốc (Live)
              </span>
            </div>

            <div className="space-y-2 py-3 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Thuế TNCN phát sinh:</span>
                <span className="font-mono font-bold text-slate-800">
                  {formatMoneyVND(currentLiability)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Đã tạm khấu trừ:</span>
                <span className="font-mono font-semibold text-slate-700">
                  {formatMoneyVND(currentWithheld)}
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                {currentRefund > 0 ? 'Được hoàn lại:' : currentPayable > 0 ? 'Cần nộp thêm:' : 'Cân bằng:'}
              </span>
              <span className={`text-base font-extrabold font-mono ${
                currentRefund > 0 ? 'text-[#046a4e]' : currentPayable > 0 ? 'text-amber-700' : 'text-slate-800'
              }`}>
                {currentRefund > 0 
                  ? `+${formatMoneyVND(currentRefund)}` 
                  : currentPayable > 0 
                  ? `-${formatMoneyVND(currentPayable)}` 
                  : '0 đ'}
              </span>
            </div>
          </div>

          {/* Card Sau Mô Phỏng */}
          <div className={`border rounded-xl p-4 flex flex-col justify-between transition-all ${
            hasModifications 
              ? 'bg-[#f0fbf7] border-emerald-300 shadow-2xs' 
              : 'bg-slate-50/50 border-slate-200'
          }`}>
            <div className="flex items-center justify-between pb-2 border-b border-emerald-200/60">
              <span className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                <span>2. Kết quả sau tối ưu</span>
              </span>
              <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                hasModifications 
                  ? 'bg-emerald-600 text-white' 
                  : 'bg-slate-200 text-slate-600'
              }`}>
                {hasModifications ? 'Đã áp dụng mô phỏng' : 'Chưa chọn'}
              </span>
            </div>

            <div className="space-y-2 py-3 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Thuế TNCN mô phỏng:</span>
                <span className="font-mono font-bold text-slate-900">
                  {formatMoneyVND(simulatedCalc?.taxLiability)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Tổng giảm trừ mới:</span>
                <span className="font-mono font-semibold text-emerald-700">
                  {formatMoneyVND(simulatedCalc?.totalDeductions)}
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-emerald-200/60 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                {simulatedCalc && simulatedCalc.taxRefund > 0 
                  ? 'Dự kiến hoàn lại:' 
                  : simulatedCalc && simulatedCalc.taxPayable > 0 
                  ? 'Dự kiến nộp thêm:' 
                  : 'Dự kiến cân bằng:'}
              </span>
              <span className={`text-base font-extrabold font-mono ${
                simulatedCalc && simulatedCalc.taxRefund > 0 
                  ? 'text-[#046a4e]' 
                  : simulatedCalc && simulatedCalc.taxPayable > 0 
                  ? 'text-amber-700' 
                  : 'text-slate-800'
              }`}>
                {simulatedCalc && simulatedCalc.taxRefund > 0 
                  ? `+${formatMoneyVND(simulatedCalc.taxRefund)}` 
                  : simulatedCalc && simulatedCalc.taxPayable > 0 
                  ? `-${formatMoneyVND(simulatedCalc.taxPayable)}` 
                  : '0 đ'}
              </span>
            </div>
          </div>
        </div>

        {/* Delta Callout Banner */}
        {taxSavings > 0 ? (
          <div className="bg-gradient-to-r from-emerald-600 to-teal-700 rounded-xl p-4 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs animate-fadeIn">
            <div className="flex items-start sm:items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
                <CheckCircle2 className="w-5 h-5 text-white" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-white">
                  🎉 Bạn sẽ tiết kiệm được {formatMoneyVND(taxSavings)} tiền thuế TNCN!
                </h4>
                <p className="text-xs text-emerald-100 mt-0.5 leading-relaxed">
                  {additionalDependents > 0 && `Đăng ký thêm ${additionalDependents} người phụ thuộc giúp bạn được giảm thêm ${formatMoneyVND(additionalDependents * effectiveDependentMonthly * 12)} thu nhập tính thuế. `}
                  {additionalPension > 0 && `Đóng ${formatMoneyVND(additionalPension)} quỹ hưu trí tự nguyện được trừ trực tiếp trước khi tính biểu ${bracketCountLabel}.`}
                </p>
              </div>
            </div>

            <div className="self-end sm:self-auto text-right shrink-0">
              <span className="text-[11px] text-emerald-100 block">Số tiền tối ưu</span>
              <span className="text-lg font-black font-mono text-white tracking-tight">
                +{formatMoneyVND(taxSavings)}
              </span>
            </div>
          </div>
        ) : (
          <div className="bg-slate-50 border border-slate-200/90 rounded-xl p-3 flex items-center gap-2.5 text-xs text-slate-500">
            <Info className="w-4 h-4 text-slate-400 shrink-0" />
            <span>
              💡 Điều chỉnh thanh trượt số người phụ thuộc hoặc mức đóng hưu trí tự nguyện ở trên để xem ngay số tiền thuế bạn có thể tiết kiệm hợp pháp.
            </span>
          </div>
        )}

        {/* Accordion: Xem chi tiết biểu 7 bậc mô phỏng */}
        {simulatedCalc && simulatedCalc.bracketDetails && simulatedCalc.bracketDetails.length > 0 && (
          <div className="border border-slate-200/80 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setIsDetailsExpanded(!isDetailsExpanded)}
              className="w-full bg-white hover:bg-slate-50 p-3 text-xs font-semibold text-slate-700 flex items-center justify-between transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
                <span>Xem phân bổ {bracketCountLabel} thuế lũy tiến theo số liệu mô phỏng</span>
              </div>
              {isDetailsExpanded ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>

            {isDetailsExpanded && (
              <div className="p-3 bg-slate-50/50 border-t border-slate-100 space-y-3">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="text-[10px] text-slate-500 uppercase border-b border-slate-200">
                        <th className="py-2 px-2">Bậc</th>
                        <th className="py-2 px-2">Khung thu nhập tính thuế/năm</th>
                        <th className="py-2 px-2 text-center">Thuế suất</th>
                        <th className="py-2 px-2 text-right">Thu nhập tính thuế</th>
                        <th className="py-2 px-2 text-right">Thuế phát sinh</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {simulatedCalc.bracketDetails.map((b) => (
                        <tr key={b.bracket} className={b.taxAmount > 0 ? 'bg-emerald-50/50 font-semibold' : ''}>
                          <td className="py-2 px-2 font-bold text-slate-700">Bậc {b.bracket}</td>
                          <td className="py-2 px-2 text-slate-600 font-sans">{b.yearlyRange} ({b.monthlyRange})</td>
                          <td className="py-2 px-2 text-center font-bold text-emerald-700">{b.rate}%</td>
                          <td className="py-2 px-2 text-right text-slate-700">{formatMoneyVND(b.taxableAmountInBracket)}</td>
                          <td className="py-2 px-2 text-right font-bold text-slate-900">{formatMoneyVND(b.taxAmount)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t-2 border-slate-300 font-mono font-extrabold bg-slate-100/70">
                      <tr>
                        <td className="py-2 px-2 font-bold text-slate-900 font-sans" colSpan={2}>
                          Tổng cộng nghĩa vụ {bracketCountLabel}
                        </td>
                        <td className="py-2 px-2 text-center font-sans text-slate-500">-</td>
                        <td className="py-2 px-2 text-right text-slate-900">
                          {formatMoneyVND(simulatedCalc.taxableIncome)}
                        </td>
                        <td className="py-2 px-2 text-right text-emerald-800 text-sm">
                          {formatMoneyVND(simulatedCalc.taxLiability)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Box chú thích chi tiết mối quan hệ giữa các chỉ số thuế */}
                <div className="bg-white border border-slate-200 rounded-xl p-3 text-[11px] space-y-1.5 text-slate-600">
                  <div className="flex items-center gap-1.5 font-bold text-slate-800">
                    <Info className="w-3.5 h-3.5 text-[#046a4e]" />
                    <span>Giải thích cơ chế tính và quyết toán thuế:</span>
                  </div>
                  <ul className="list-disc list-inside space-y-1 text-slate-600 pl-1 leading-relaxed">
                    <li>
                      <strong>Thuế TNCN phát sinh cả năm ({formatMoneyVND(simulatedCalc.taxLiability)}):</strong> Là tổng nghĩa vụ thuế lũy tiến cộng dồn từ {bracketCountLabel} theo Luật Thuế TNCN.
                    </li>
                    <li>
                      <strong>Thuế TNCN đã khấu trừ tại nguồn ({formatMoneyVND(simulatedCalc.taxDeducted)}):</strong> Là tổng số thuế các đơn vị chi trả đã trích nộp Kho Bạc trong năm.
                    </li>
                    <li>
                      <strong>Kết quả quyết toán ({simulatedCalc.taxRefund > 0 ? `Được hoàn ${formatMoneyVND(simulatedCalc.taxRefund)}` : simulatedCalc.taxPayable > 0 ? `Nộp thêm ${formatMoneyVND(simulatedCalc.taxPayable)}` : 'Cân bằng'}):</strong> Bằng chênh lệch giữa số thuế đã khấu trừ và nghĩa vụ thực tế cả năm.
                    </li>
                  </ul>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default InteractiveTaxSimulator;
