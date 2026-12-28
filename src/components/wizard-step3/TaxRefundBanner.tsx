import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, 
  Building2, 
  Check, 
  AlertCircle, 
  HelpCircle, 
  Copy 
} from 'lucide-react';
import { adminApi } from '../../services/admin.api';
import { useTaxFiling } from '../../contexts/TaxFilingContext';
import { resolveProfileObligation } from '../../utils/taxSettlementUtils';

const formatVndMoney = (num?: number | null): string => {
  if (num === undefined || num === null || isNaN(num)) return '0 đ';
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(num))} đ`;
};

interface TaxRefundBannerProps {
  auditRunId?: string | null;
}

export const TaxRefundBanner: React.FC<TaxRefundBannerProps> = ({ auditRunId: propAuditRunId }) => {
  const { activeProfile, latestAuditResult } = useTaxFiling();
  const [copied, setCopied] = useState(false);
  const [exemptionThreshold, setExemptionThreshold] = useState<number>(50000);

  useEffect(() => {
    let isMounted = true;
    adminApi.getPublicSettings()
      .then((res) => {
        if (isMounted && res.success && res.data?.exemptionThreshold) {
          setExemptionThreshold(Number(res.data.exemptionThreshold));
        }
      })
      .catch((err) => {
        console.warn('[TaxRefundBanner] Không thể nạp ngưỡng miễn thuế:', err);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const effectiveAuditRunId = propAuditRunId || latestAuditResult?.auditRunId || null;

  const handleCopyAuditId = () => {
    if (!effectiveAuditRunId) return;
    navigator.clipboard.writeText(effectiveAuditRunId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const calc = latestAuditResult?.calculation;
  const financial = activeProfile?.financialSummary;

  const obligation = resolveProfileObligation(calc, financial);
  const taxWithheld = obligation.taxDeducted;
  const taxPayable = obligation.taxLiability;
  const taxOverpaid = obligation.taxRefund;
  const taxUnderpaid = obligation.taxPayable;
  const isBalanced = taxOverpaid === 0 && taxUnderpaid === 0;

  const rulesScanned = latestAuditResult?.totalRulesScanned ?? 15;
  const taxYear = activeProfile?.taxYear ?? 2025;

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-xs space-y-4">
      {/* 1. Top Title & Scanner Badge */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1 border-b border-slate-100">
        <div>
          <span className="text-[11px] text-slate-400 font-normal block leading-tight">
            Thẩm định hồ sơ quyết toán thuế năm {taxYear}
          </span>
          <h2 className="font-extrabold text-slate-900 text-base tracking-tight mt-0.5">
            Kết quả quyết toán thuế năm {taxYear} của bạn
          </h2>
        </div>

        <span className="bg-emerald-50 text-emerald-800 border border-emerald-200/80 text-[10px] font-semibold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1 shrink-0 self-start sm:self-center">
          <ShieldCheck className="w-3 h-3 text-emerald-700" />
          <span>Đã chạy Rule Engine kiểm tra {rulesScanned}/15 quy tắc</span>
        </span>
      </div>

      {/* 2. Main Verdict Split Card */}
      <div className={`border rounded-2xl p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-2xs ${
        taxUnderpaid > 0 
          ? 'bg-rose-50/70 border-rose-300' 
          : isBalanced
          ? 'bg-slate-50 border-slate-200'
          : 'bg-[#f0fbf7] border-emerald-200/90'
      }`}>
        {/* Left Side: Estimated Refund / Underpaid */}
        <div className="space-y-1 max-w-md">
          <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider inline-flex items-center gap-1 ${
            taxUnderpaid > 0 
              ? 'bg-rose-100 text-rose-800' 
              : isBalanced
              ? 'bg-slate-200 text-slate-800'
              : 'bg-emerald-100 text-emerald-800'
          }`}>
            {taxUnderpaid > 0 ? (
              <>
                <AlertCircle className="w-3 h-3 text-rose-600" />
                <span>CẦN NỘP THÊM THUẾ TNCN</span>
              </>
            ) : isBalanced ? (
              <>
                <HelpCircle className="w-3 h-3 text-slate-600" />
                <span>CÂN BẰNG NGHĨA VỤ THUẾ</span>
              </>
            ) : (
              <>
                <Check className="w-3 h-3 stroke-[3] text-emerald-700" />
                <span>ĐỦ ĐIỀU KIỆN NHẬN HOÀN THUẾ</span>
              </>
            )}
          </span>

          <div className={`text-3xl font-extrabold tracking-tight ${
            taxUnderpaid > 0 ? 'text-rose-600' : isBalanced ? 'text-slate-800' : 'text-[#046a4e]'
          }`}>
            {taxUnderpaid > 0 
              ? `${new Intl.NumberFormat('vi-VN').format(taxUnderpaid)} VNĐ` 
              : isBalanced
              ? '0 VNĐ'
              : `${new Intl.NumberFormat('vi-VN').format(taxOverpaid)} VNĐ`}
          </div>

          <p className="text-[11px] text-slate-600 leading-relaxed">
            {taxUnderpaid > 0 
              ? 'Vui lòng hoàn thành nộp số thuế còn thiếu vào tài khoản Thu Ngân sách Nhà nước để tránh tiền chậm nộp 0.03%/ngày theo quy định tại Luật Quản lý Thuế.' 
              : isBalanced
              ? 'Số thuế đã khấu trừ tại nguồn hoàn toàn trùng khớp với nghĩa vụ phát sinh trong năm. Bạn không phát sinh số tiền phải nộp thêm hoặc hoàn trả.'
              : 'Kho Bạc Nhà nước sẽ hoàn trả trực tiếp vào tài khoản ngân hàng thụ hưởng đã đăng ký eTax của bạn sau khi Cơ quan Thuế duyệt hồ sơ điện tử.'}
          </p>
        </div>

        {/* Right Side: Quick Stats Box */}
        <div className="bg-white/80 border border-slate-200/80 rounded-xl p-3 px-4 min-w-[220px] space-y-1 self-stretch md:self-auto flex flex-col justify-center shadow-2xs">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="text-slate-500 text-[11px]">Tổng thuế đã khấu trừ:</span>
            <span className="font-bold text-slate-900 font-mono">
              {formatVndMoney(taxWithheld)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="text-slate-500 text-[11px]">Nghĩa vụ thuế thực tế:</span>
            <span className="font-semibold text-slate-700 font-mono">
              {formatVndMoney(taxPayable)}
            </span>
          </div>

          {calc?.isExemptUnder50k && (
            <div className="pt-1 text-[10px] text-emerald-700 font-semibold">
              ✓ Miễn nộp thêm (số thuế ≤ {formatVndMoney(exemptionThreshold)} theo NĐ 126)
            </div>
          )}
        </div>
      </div>

      {/* 3. Tax Authority Location Box */}
      <div className="bg-slate-50/80 border border-slate-200/90 rounded-xl p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-[#046a4e] shrink-0 mt-0.5">
            <Building2 className="w-4 h-4" />
          </div>

          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-600 font-medium">
                Cơ quan thuế tiếp nhận hồ sơ:
              </span>
              <span className="bg-slate-200/90 text-slate-700 text-[10px] font-bold font-mono px-1.5 py-0.2 rounded">
                Mã CQT: {activeProfile?.taxDepartmentCode || '105'}
              </span>
            </div>

            <h4 className="font-extrabold text-slate-900 text-xs">
              {activeProfile?.taxDepartmentName || 'Cục Thuế TP Hồ Chí Minh'}
            </h4>

            <p className="text-[10px] text-slate-400 leading-tight">
              {activeProfile?.routingLegalBasis ||
                (taxYear <= 2025
                  ? 'Xác định nơi nộp hồ sơ theo Nơi cư trú và làm việc (Nghị định 126/2020/NĐ-CP)'
                  : 'Xác định nơi nộp hồ sơ theo nơi cư trú/làm việc (Luật QLT 108/2025/QH15 & NĐ 252/2026/NĐ-CP)')}
            </p>
          </div>
        </div>

        <div className="shrink-0 self-end sm:self-center">
          <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold px-2.5 py-1 rounded-full inline-flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse"></span>
            <span>Cổng eTax sẵn sàng tiếp nhận</span>
          </span>
        </div>
      </div>

      {/* 4. Support Audit Code (Mã tra cứu hỗ trợ) */}
      {effectiveAuditRunId && (
        <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 font-mono">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-slate-500 font-sans font-medium text-xs">Mã tra cứu hỗ trợ:</span>
            <span className="text-slate-800 bg-slate-100 border border-slate-200/90 px-2 py-0.5 rounded font-mono text-xs select-all">
              {effectiveAuditRunId}
            </span>
            <button
              type="button"
              onClick={handleCopyAuditId}
              className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 px-1.5 py-0.5 rounded hover:bg-slate-100 transition-colors cursor-pointer text-[11px] font-sans"
              title="Sao chép mã tra cứu hỗ trợ"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700 text-[10px] font-semibold">Đã chép</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                  <span className="text-slate-500 text-[10px]">Sao chép</span>
                </>
              )}
            </button>
          </div>
          <span className="text-[11px] text-slate-400 font-sans italic">
            * Cung cấp mã này cho cán bộ quản trị khi cần hỗ trợ hoặc tra cứu nhật ký audit.
          </span>
        </div>
      )}
    </div>
  );
};
