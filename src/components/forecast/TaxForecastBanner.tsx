import React, { useState, useEffect } from 'react';
import { 
  TrendingUp, 
  Landmark, 
  ShieldCheck, 
  Receipt, 
  CreditCard, 
  Coins, 
  ArrowRight, 
  Calculator,
  AlertCircle
} from 'lucide-react';
import { adminApi } from '../../services/admin.api';
import { resolveTaxSettlement, resolvePersonalUnitRate } from '../../utils/taxSettlementUtils';

interface TaxForecastBannerProps {
  taxYear?: number;
  taxPeriod?: string;
  estimatedRefund: number;
  realTaxPayable: number;
  totalIncomeRecorded: number;
  totalTaxWithheld: number;
  sourcesCount: number;
  isAudited?: boolean;
  onStartSettlement?: () => void;
  onViewFormula?: () => void;
  onOpenEtaxPortal?: () => void;
}

const formatMoneyVND = (num: number, withSign = false) => {
  const rounded = Math.round(num || 0);
  const formatted = new Intl.NumberFormat('vi-VN').format(Math.abs(rounded)) + ' đ';
  if (!withSign) return formatted;
  return rounded > 0 ? `+${formatted}` : rounded < 0 ? `-${formatted}` : formatted;
};

export const TaxForecastBanner: React.FC<TaxForecastBannerProps> = ({
  taxYear = 2025,
  taxPeriod = 'Kỳ quyết toán thuế TNCN',
  estimatedRefund,
  realTaxPayable,
  totalIncomeRecorded,
  totalTaxWithheld,
  sourcesCount,
  isAudited = false,
  onStartSettlement,
  onViewFormula,
  onOpenEtaxPortal
}) => {
  const isLegacyYear = taxYear <= 2025;
  const [dynamicPersonalMonthly, setDynamicPersonalMonthly] = useState<number | null>(null);

  useEffect(() => {
    let isMounted = true;
    adminApi.getPublicSettings()
      .then((res) => {
        if (isMounted && res.success && res.data?.personalDeductionMonthly) {
          setDynamicPersonalMonthly(Number(res.data.personalDeductionMonthly));
        }
      })
      .catch(() => {});
    return () => { isMounted = false; };
  }, []);

  const effectivePersonalMonthly = resolvePersonalUnitRate(taxYear, dynamicPersonalMonthly);
  const personalConfig = {
    monthly: effectivePersonalMonthly,
    yearly: effectivePersonalMonthly * 12,
  };
  const bracketLabel = isLegacyYear ? '7 bậc' : '5 bậc';

  const obligation = resolveTaxSettlement({
    taxLiability: realTaxPayable,
    taxDeducted: totalTaxWithheld,
  });
  const hasRefund = obligation.status === 'refund' || (estimatedRefund > 0 && totalTaxWithheld >= realTaxPayable);
  const isPayable = obligation.status === 'payable' || obligation.status === 'exempt';
  const payableAmount = isPayable ? (realTaxPayable - totalTaxWithheld) : 0;

  const currentMonth = new Date().getMonth() + 1;
  const progressPercent = Math.min(100, Math.round((currentMonth / 12) * 100));

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-xs">
      {/* 1. Header: Title, Tags & Progress */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200/80 flex items-center justify-center text-[#046a4e] shrink-0 mt-0.5">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-extrabold text-slate-900 text-base tracking-tight">
                Dự báo nghĩa vụ thuế TNCN năm {taxYear}
              </h1>
              <span className="bg-slate-100 text-slate-600 text-[10px] font-semibold px-2 py-0.5 rounded-full">
                {taxPeriod}
              </span>
              <span className="bg-emerald-100 text-emerald-800 text-[10px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 text-emerald-700" />
                <span>{isAudited ? 'Kho Bạc Nhà Nước Xác Thực (15 Rules)' : 'Dữ liệu kê khai ban đầu'}</span>
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5 leading-tight">
              Dữ liệu được tổng hợp tự động từ {sourcesCount} nguồn thu nhập và chứng từ thuế điện tử e-Chungtu
            </p>
          </div>
        </div>

        {/* Progress Bar (Tháng trong năm) */}
        <div className="flex flex-col items-end gap-1.5 self-start lg:self-center">
          <span className="text-[11px] font-semibold text-slate-600">
            Tiến độ năm tính thuế: Tháng {currentMonth}/12 ({progressPercent}%)
          </span>
          <div className="w-48 h-2 bg-slate-100 rounded-full overflow-hidden">
            <div 
              className="h-full bg-[#046a4e] rounded-full transition-all duration-500"
              style={{ width: `${progressPercent}%` }}
            ></div>
          </div>
        </div>
      </div>

      {/* 2. Body: Two columns (1/3 Left, 2/3 Right) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 my-4">
        {/* Left Column: Result Card */}
        <div className={`md:col-span-1 border rounded-2xl p-5 flex flex-col justify-between shadow-2xs ${
          hasRefund 
            ? 'bg-[#f0fbf7] border-emerald-200/90' 
            : isPayable 
            ? 'bg-amber-50/70 border-amber-300' 
            : 'bg-slate-50 border-slate-200'
        }`}>
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider shadow-2xs whitespace-nowrap ${
                hasRefund 
                  ? 'bg-[#046a4e] text-white' 
                  : isPayable 
                  ? 'bg-amber-600 text-white' 
                  : 'bg-slate-600 text-white'
              }`}>
                KẾT QUẢ DỰ BÁO TỰ ĐỘNG
              </span>
              <div className={`w-9 h-9 rounded-full flex items-center justify-center shadow-xs shrink-0 ${
                hasRefund ? 'bg-[#046a4e] text-white' : isPayable ? 'bg-amber-600 text-white' : 'bg-slate-600 text-white'
              }`}>
                <Landmark className="w-4 h-4 text-emerald-100" />
              </div>
            </div>

            <div className="space-y-1">
              <span className="text-xs font-bold text-slate-700 tracking-wide uppercase block whitespace-nowrap">
                {hasRefund 
                  ? 'DỰ KIẾN ĐƯỢC NHÀ NƯỚC HOÀN LẠI:' 
                  : isPayable 
                  ? 'DỰ KIẾN SỐ THUẾ CẦN NỘP THÊM:' 
                  : 'CÂN BẰNG NGHĨA VỤ THUẾ:'}
              </span>
              <div className={`text-2xl sm:text-3xl font-extrabold tracking-tight whitespace-nowrap ${
                hasRefund ? 'text-[#046a4e]' : isPayable ? 'text-amber-700' : 'text-slate-800'
              }`}>
                {hasRefund 
                  ? formatMoneyVND(obligation.taxRefund || estimatedRefund) 
                  : isPayable 
                  ? formatMoneyVND(payableAmount) 
                  : '0 đ'}
              </div>
            </div>
          </div>

          <div className={`pt-4 mt-3 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            hasRefund ? 'border-emerald-200/60' : isPayable ? 'border-amber-200' : 'border-slate-200'
          }`}>
            <div className="flex items-start sm:items-center gap-1.5 text-slate-600 font-medium">
              {hasRefund ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5 sm:mt-0" />
                  <span>Đủ điều kiện hoàn thuế tự động vào tài khoản ngân hàng</span>
                </>
              ) : isPayable ? (
                <>
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
                  <span>Cần nộp trước hạn để tránh tiền phạt chậm nộp 0.03%/ngày</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 text-slate-600 shrink-0 mt-0.5 sm:mt-0" />
                  <span>Đã hoàn thành đầy đủ nghĩa vụ thuế, không phát sinh chênh lệch</span>
                </>
              )}
            </div>
            <span className="text-slate-400 font-normal whitespace-nowrap shrink-0">
              Cập nhật từ CSDL hồ sơ
            </span>
          </div>
        </div>

        {/* Right Column: Breakdown Card */}
        <div className="md:col-span-2 bg-white border border-slate-200/90 rounded-2xl p-5 flex flex-col justify-between shadow-2xs">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider whitespace-nowrap">
                TỔNG HỢP QUYẾT TOÁN KỲ
              </span>
              <span className="bg-slate-100 text-slate-600 text-[10px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap">
                ★ {sourcesCount} nguồn thu nhập hợp lệ
              </span>
            </div>

            <div className="space-y-2.5 text-xs">
              {/* Line 1: Tax withheld */}
              <div className="flex items-center justify-between text-slate-600 gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Receipt className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="whitespace-nowrap">Tổng thuế đã tạm khấu trừ:</span>
                </div>
                <span className="font-bold text-slate-900 font-mono whitespace-nowrap">
                  {formatMoneyVND(totalTaxWithheld)}
                </span>
              </div>

              {/* Line 2: Total income */}
              <div className="flex items-center justify-between text-slate-600 gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <CreditCard className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="whitespace-nowrap">Tổng thu nhập ghi nhận:</span>
                </div>
                <span className="font-bold text-slate-900 font-mono whitespace-nowrap">
                  {formatMoneyVND(totalIncomeRecorded)}
                </span>
              </div>

              {/* Line 3: Real tax payable */}
              <div className="flex items-center justify-between text-slate-600 gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Coins className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="whitespace-nowrap">Thuế TNCN thực tế theo {bracketLabel}:</span>
                </div>
                <span className="font-bold text-slate-900 font-mono whitespace-nowrap">
                  {formatMoneyVND(realTaxPayable)}
                </span>
              </div>
            </div>
          </div>

          <div className="pt-3 mt-3 border-t border-slate-100 text-[11px] text-slate-400">
            (i) Đã tính trừ {formatMoneyVND(personalConfig.yearly)} giảm trừ bản thân ({personalConfig.monthly >= 1000000 && personalConfig.monthly % 1000000 === 0 ? `${personalConfig.monthly / 1000000}tr` : formatMoneyVND(personalConfig.monthly)}/tháng) theo quy định hiện hành
          </div>
        </div>
      </div>

      {/* 3. Footer Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
        <div className="flex items-center gap-2.5">
          <button
            onClick={onStartSettlement}
            className="bg-[#046a4e] hover:bg-[#03543e] active:scale-[0.99] text-white text-xs font-semibold px-4 py-2.5 rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
          >
            <span>Bắt đầu quyết toán 3 bước</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onViewFormula}
            className="bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold px-3.5 py-2.5 rounded-xl transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer"
          >
            <Calculator className="w-3.5 h-3.5 text-slate-500" />
            <span>Xem công thức tính chi tiết</span>
          </button>
        </div>

        <button
          onClick={onOpenEtaxPortal}
          className="text-xs text-[#046a4e] hover:underline font-semibold flex items-center gap-1 cursor-pointer self-start sm:self-auto"
        >
          <span>Kết nối eTax Mobile Tổng cục Thuế</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
