import React from 'react';
import { AlertTriangle, Wrench, ShieldCheck, CheckCircle2 } from 'lucide-react';
import type { RuleExecutionResult } from '../../types/business.types';

interface RiskAlertWidgetProps {
  findings?: RuleExecutionResult[];
  incomeSourcesCount?: number;
  dependentsCount?: number;
  onFixRisk?: () => void;
}

export const RiskAlertWidget: React.FC<RiskAlertWidgetProps> = ({ 
  findings = [], 
  incomeSourcesCount = 0,
  dependentsCount: _dependentsCount = 0,
  onFixRisk 
}) => {
  const warningFinding = findings.find((f) => f.status === 'FAILED' || f.status === 'WARNING');
  const isAudited = findings.length > 0;
  const isAllSafe = isAudited && !warningFinding;

  if (isAllSafe) {
    return (
      <div className="bg-[#f0fdf4] border-2 border-emerald-300 rounded-2xl p-4 shadow-xs flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-2.5 pb-2.5 border-b border-emerald-200">
            <div className="w-8 h-8 rounded-lg bg-emerald-100 border border-emerald-300 flex items-center justify-center text-emerald-800 shrink-0">
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
            </div>
            <div>
              <h3 className="font-extrabold text-emerald-950 text-xs tracking-tight">
                Hồ sơ an toàn pháp lý
              </h3>
              <p className="text-[10px] text-emerald-800 font-medium">
                Đạt chuẩn 15/15 quy tắc thẩm tra
              </p>
            </div>
          </div>

          <div className="pt-2.5 space-y-1.5 text-xs">
            <div className="flex items-start gap-1.5 text-slate-800 font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
              <span>Không phát hiện rủi ro trùng lặp hoặc thiếu chứng từ.</span>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed pl-5 font-normal">
              Số liệu kê khai khớp hoàn toàn với chứng từ điện tử và biểu thuế lũy tiến từng phần.
            </p>
          </div>
        </div>

        <button
          onClick={onFixRisk}
          className="mt-3.5 w-full bg-emerald-700 hover:bg-emerald-800 active:scale-[0.99] text-white font-semibold text-xs py-2 px-3 rounded-xl transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-200" />
          <span>Xem báo cáo thẩm định 15 Rules</span>
        </button>
      </div>
    );
  }

  const title = warningFinding
    ? (warningFinding.ruleName || `Cảnh báo ${warningFinding.ruleCode}`)
    : (incomeSourcesCount > 1 ? 'Lưu ý: Có từ 2 nguồn thu nhập trở lên' : 'Rà soát điều kiện quyết toán');
  
  const level = warningFinding?.severity === 'CRITICAL'
    ? 'Rủi ro pháp lý cao (Nghiêm trọng)'
    : isAudited
    ? 'Cảnh báo cần đối soát chứng từ'
    : 'Chưa kích hoạt kiểm tra 15 Rules';

  const issueText = warningFinding
    ? warningFinding.message
    : (incomeSourcesCount > 1
        ? 'Theo quy định, doanh nghiệp không thể quyết toán thay. Người nộp thuế phải tự trực tiếp quyết toán.'
        : 'Cần thẩm tra hồ sơ tự động để phát hiện trùng lặp giảm trừ và chứng từ chưa hợp thức.');

  const legalNotice = warningFinding?.suggestedFix || 'Cần bổ sung chứng từ khấu trừ hoặc điều chỉnh lại hồ sơ kê khai để đảm bảo số thuế hoàn chính xác.';

  return (
    <div className="bg-[#fffbeb] border-2 border-amber-400/90 rounded-2xl p-4 shadow-xs flex flex-col justify-between relative overflow-hidden">
      <div>
        {/* Header */}
        <div className="flex items-center gap-2.5 pb-2.5 border-b border-amber-200/80">
          <div className="w-8 h-8 rounded-lg bg-amber-100 border border-amber-300 flex items-center justify-center text-amber-800 shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-extrabold text-amber-950 text-xs tracking-tight">
              {title}
            </h3>
            <p className="text-[10px] text-amber-800 font-medium">
              {level}
            </p>
          </div>
        </div>

        {/* Content */}
        <div className="pt-2.5 space-y-1.5">
          <div className="flex items-start gap-1.5 text-xs font-bold text-slate-900">
            <span className="text-amber-600 font-bold">•</span>
            <span>{issueText}</span>
          </div>

          <p className="text-[11px] text-slate-600 leading-relaxed pl-3 font-normal">
            {legalNotice}
          </p>
        </div>
      </div>

      {/* Button CTA */}
      <button
        onClick={onFixRisk}
        className="mt-3.5 w-full bg-[#d97706] hover:bg-[#b45309] active:scale-[0.99] text-white font-semibold text-xs py-2 px-3 rounded-xl transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <Wrench className="w-3.5 h-3.5 text-amber-100" />
        <span>{isAudited ? 'Khắc phục rủi ro ngay' : 'Kích hoạt Thẩm tra 15 Rules'}</span>
      </button>
    </div>
  );
};
