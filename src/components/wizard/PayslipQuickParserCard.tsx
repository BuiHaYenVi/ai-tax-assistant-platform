import React, { useState } from 'react';
import { Sparkles, CheckCircle2, FileText } from 'lucide-react';
import { capstoneApi, type ParsedPayslipDto } from '../../services/capstone.api';

interface PayslipQuickParserCardProps {
  onApplyParsed?: (parsed: ParsedPayslipDto) => Promise<void> | void;
}

export const PayslipQuickParserCard: React.FC<PayslipQuickParserCardProps> = ({ onApplyParsed }) => {
  const [rawText, setRawText] = useState('');
  const [parsed, setParsed] = useState<ParsedPayslipDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [applied, setApplied] = useState(false);

  const handleParse = async () => {
    if (rawText.trim().length < 10) {
      setError('Vui lòng dán nội dung email payslip hoặc chứng từ (tối thiểu 10 ký tự).');
      return;
    }
    setLoading(true);
    setError('');
    setApplied(false);
    try {
      const res = await capstoneApi.parsePayslipText(rawText);
      if (res.success && res.data) {
        setParsed(res.data);
      }
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'Không thể bóc tách nội dung.');
    } finally {
      setLoading(false);
    }
  };

  const handleApply = async () => {
    if (!parsed || !onApplyParsed) return;
    await onApplyParsed(parsed);
    setApplied(true);
  };

  return (
    <div className="bg-white border border-emerald-200/80 rounded-2xl p-4 shadow-2xs space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-emerald-700" />
          <h3 className="text-xs font-bold text-slate-800">
            Nhập nhanh từ Email Payslip / Chứng từ (OCR Text Parser)
          </h3>
        </div>
        <button
          type="button"
          onClick={() =>
            setRawText(
              'Công ty: Công ty TNHH Công nghệ Alpha\nMST: 0312345678\nTổng thu nhập: 240.000.000 đ\nThuế TNCN đã khấu trừ: 14.500.000 đ\nBảo hiểm bắt buộc: 18.000.000 đ\nThời gian: 12 tháng năm 2024'
            )
          }
          className="text-[11px] font-medium text-emerald-700 hover:underline cursor-pointer"
        >
          Dán mẫu thử
        </button>
      </div>

      <textarea
        rows={3}
        value={rawText}
        onChange={(e) => setRawText(e.target.value)}
        placeholder="Dán nội dung email bảng lương hoặc chứng từ khấu trừ thuế tại đây..."
        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
      />

      {error && <p className="text-xs text-rose-600">{error}</p>}

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={loading}
          onClick={handleParse}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#046a4e] hover:bg-[#03543e] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {loading ? 'Đang bóc tách...' : 'Bóc tách tự động'}
        </button>

        {parsed && (
          <span className="text-[11px] font-medium text-emerald-700">
            Độ tin cậy: {parsed.confidenceScore}% ({parsed.category === 'freelance_10pct' ? 'Vãng lai 10%' : 'HĐLĐ'})
          </span>
        )}
      </div>

      {parsed && (
        <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-3 text-xs space-y-1.5">
          <div className="grid grid-cols-2 gap-2 text-slate-700">
            <div>Đơn vị: <strong>{parsed.payerName}</strong></div>
            <div>MST: <strong>{parsed.payerMst || 'Chưa rõ'}</strong></div>
            <div>Thu nhập: <strong>{parsed.grossIncome.toLocaleString('vi-VN')} đ</strong></div>
            <div>Thuế đã khấu trừ: <strong>{parsed.taxWithheld.toLocaleString('vi-VN')} đ</strong></div>
          </div>
          {onApplyParsed && (
            <div className="pt-1">
              <button
                type="button"
                onClick={handleApply}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {applied ? 'Đã thêm vào Nguồn thu nhập!' : 'Áp dụng vào Nguồn thu nhập'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
