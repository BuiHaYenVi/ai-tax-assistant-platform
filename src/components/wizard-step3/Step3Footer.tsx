import React from 'react';
import { ArrowLeft, ArrowRight, Lock } from 'lucide-react';

interface Step3FooterProps {
  onBackStep?: () => void;
  onSubmitEtax?: () => void;
  isSubmitted?: boolean;
  failedRulesCount?: number;
}

export const Step3Footer: React.FC<Step3FooterProps> = ({
  onBackStep,
  onSubmitEtax,
  isSubmitted = false,
  failedRulesCount = 0,
}) => {
  return (
    <footer className="bg-white border-t border-slate-200/90 py-3.5 sticky bottom-0 z-20 shadow-sm">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3">
        <button
          onClick={onBackStep}
          className="w-full sm:w-auto bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold px-4 py-2.5 rounded-xl transition-all shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-slate-500" />
          <span>Quay lại: Bước 2 (Thu nhập &amp; Chứng từ)</span>
        </button>

        <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
          <Lock className="w-3.5 h-3.5 text-emerald-600" />
          <span>Bảo mật chuẩn ngân hàng 256-bit &nbsp;•&nbsp; Dữ liệu mã hóa cục bộ</span>
        </div>

        <button
          type="button"
          onClick={onSubmitEtax}
          disabled={isSubmitted}
          className={`w-full sm:w-auto text-white text-xs font-bold px-5 py-2.5 rounded-xl transition-all shadow-xs flex items-center justify-center gap-1.5 ${
            isSubmitted
              ? 'bg-slate-400 cursor-not-allowed'
              : failedRulesCount > 0
              ? 'bg-rose-600 hover:bg-rose-700 cursor-pointer'
              : 'bg-[#046a4e] hover:bg-[#03543e] active:scale-[0.99] cursor-pointer'
          }`}
        >
          <span>
            {isSubmitted
              ? 'Đã Nộp Tờ Khai eTax (Đã Khóa)'
              : failedRulesCount > 0
              ? `Chặn nộp: Còn ${failedRulesCount} lỗi vi phạm`
              : 'Nộp Tờ Khai Lên eTax Ngay'}
          </span>
          {!isSubmitted && <ArrowRight className="w-3.5 h-3.5 text-emerald-200" />}
        </button>
      </div>
    </footer>
  );
};
