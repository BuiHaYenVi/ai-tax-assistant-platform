import React from 'react';
import { 
  Code, 
  Download, 
  PlayCircle, 
  FileSpreadsheet, 
  FileText, 
  CheckCircle2, 
  Clock,
  Loader2,
  Printer,
  ShieldCheck,
  AlertTriangle,
  UserCog
} from 'lucide-react';

interface ExportXmlSectionProps {
  onDownloadXml?: () => void;
  onWatchVideoGuide?: () => void;
  onDownloadSchedule?: () => void;
  onDownloadPdfReport?: () => void;
  onPrintPdfReport?: () => void;
  isExportingXml?: boolean;
  isExportingPdf?: boolean;
  isExportingSchedule?: boolean;
  missingPersonalFields?: string[];
  onUpdatePersonalInfo?: () => void;
  failedRuleCodes?: string[];
  warningRulesCount?: number;
}

export const ExportXmlSection: React.FC<ExportXmlSectionProps> = ({
  onDownloadXml,
  onWatchVideoGuide,
  onDownloadSchedule,
  onDownloadPdfReport,
  onPrintPdfReport,
  isExportingXml = false,
  isExportingPdf = false,
  isExportingSchedule = false,
  missingPersonalFields = [],
  onUpdatePersonalInfo,
  failedRuleCodes = [],
  warningRulesCount = 0,
}) => {
  const hasCriticalFailures = failedRuleCodes.length > 0;
  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-xs space-y-4">
      {/* 1. Header */}
      <div className="pb-2 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-[#046a4e] shrink-0">
            <Code className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-extrabold text-slate-900 text-sm tracking-tight">
              Xuất hồ sơ quyết toán &amp; Nộp trực tuyến lên Cổng Thuế
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Chuẩn hóa dữ liệu tờ khai 02/QTT-TNCN tương thích 100% với hệ thống Tổng cục Thuế Việt Nam
            </p>
          </div>
        </div>
      </div>

      {hasCriticalFailures && (
        <div className="bg-rose-50 border border-rose-300 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-rose-900">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-bold text-rose-950">
              Đang chặn xuất tờ khai XML chính thức ({failedRuleCodes.join(', ')})
            </div>
            <p className="text-[11px] leading-relaxed text-rose-800">
              Hồ sơ còn {failedRuleCodes.length} quy tắc vi phạm nghiêm trọng. Vui lòng quay lại bước tương ứng để khắc phục và bấm &quot;Quét lại&quot; trước khi xuất tệp XML hoặc nộp lên eTax.
            </p>
          </div>
        </div>
      )}

      {!hasCriticalFailures && warningRulesCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-start gap-2.5 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <p className="text-[11px] leading-relaxed">
            Hồ sơ còn <strong>{warningRulesCount} cảnh báo cần lưu ý</strong>. Bạn vẫn có thể tải XML/PDF và nộp tờ khai sau khi xác nhận đã rà soát kỹ số liệu.
          </p>
        </div>
      )}

      {missingPersonalFields.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-bold text-amber-950">
                Thiếu thông tin cá nhân người nộp thuế trên hồ sơ
              </div>
              <p className="text-amber-900 text-[11px] leading-relaxed">
                Các trường đang trống: <strong>{missingPersonalFields.join(', ')}</strong>. Những trường chưa cập nhật sẽ để trống trong file XML/PDF xuất ra. Vui lòng cập nhật hoặc đối chiếu từ chứng từ trước khi nộp chính thức.
              </p>
            </div>
          </div>
          {onUpdatePersonalInfo && (
            <button
              type="button"
              onClick={onUpdatePersonalInfo}
              className="px-3 py-1.5 bg-amber-700 hover:bg-amber-800 text-white font-semibold rounded-lg text-[11px] flex items-center gap-1.5 shrink-0 self-start sm:self-center cursor-pointer transition-colors"
            >
              <UserCog className="w-3.5 h-3.5" />
              <span>Cập nhật thông tin NNT</span>
            </button>
          )}
        </div>
      )}

      {/* 2. Grid 2 Functional Boxes: XML File & PDF Report */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Box 1: Official XML File */}
        <div className="border-2 border-emerald-400/90 bg-[#f4fbf8] rounded-2xl p-4 flex flex-col justify-between space-y-3 shadow-2xs">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <h4 className="font-extrabold text-slate-900 text-xs flex items-center gap-1.5">
                <span className="font-mono text-emerald-700 bg-emerald-100/70 px-1.5 py-0.5 rounded text-[11px]">&lt;XML&gt;</span>
                <span>Tờ Khai Chính Thức (.XML)</span>
              </h4>
              <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full">
                Mẫu 02/QTT-TNCN
              </span>
            </div>

            <p className="text-[11px] text-slate-600 leading-relaxed">
              Tải file dữ liệu tờ khai 02/QTT-TNCN (.XML) chuẩn định dạng XSD của Tổng cục Thuế Việt Nam để nộp trực tuyến lên Cổng Thuế hoặc eTax Mobile.
            </p>

            <span className="text-[10px] text-emerald-800 font-semibold flex items-center gap-1 pt-0.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span>Tương thích thuedientu.gdt.gov.vn &amp; eTax Mobile</span>
            </span>
          </div>

          <button
            onClick={onDownloadXml}
            disabled={isExportingXml || hasCriticalFailures}
            className="w-full bg-[#046a4e] hover:bg-[#03543e] active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-bold py-2.5 px-3 rounded-xl transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer"
          >
            {isExportingXml ? (
              <>
                <Loader2 className="w-3.5 h-3.5 text-emerald-200 animate-spin" />
                <span>Đang trích xuất dữ liệu XML...</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5 text-emerald-200" />
                <span>Tải file dữ liệu tờ khai 02/QTT-TNCN (.XML)</span>
              </>
            )}
          </button>
        </div>

        {/* Box 2: Official Settlement PDF Report */}
        <div className="border-2 border-indigo-200/90 bg-[#f8f9ff] rounded-2xl p-4 flex flex-col justify-between space-y-3 shadow-2xs">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <h4 className="font-extrabold text-slate-900 text-xs flex items-center gap-1.5 text-indigo-950">
                <FileText className="w-3.5 h-3.5 text-indigo-600" />
                <span>Báo Cáo Giải Trình Quyết Toán (PDF)</span>
              </h4>
              <span className="text-[10px] bg-indigo-100 text-indigo-800 font-bold px-2 py-0.5 rounded-full">
                Chuẩn A4
              </span>
            </div>

            <p className="text-[11px] text-slate-600 leading-relaxed">
              Xuất phiếu tổng hợp số liệu chi tiết (biểu thuế lũy tiến, chứng từ khấu trừ, người phụ thuộc và kết quả 15 quy tắc thẩm tra) kèm dấu xác thực điện tử.
            </p>

            <span className="text-[10px] text-indigo-700 font-semibold flex items-center gap-1 pt-0.5">
              <ShieldCheck className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <span>Bản in giải trình nộp kèm hồ sơ quyết toán hoặc lưu trữ</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onDownloadPdfReport}
              disabled={isExportingPdf}
              className="flex-1 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] disabled:opacity-75 disabled:cursor-not-allowed text-white text-xs font-bold py-2.5 px-3 rounded-xl transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {isExportingPdf ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 text-indigo-200 animate-spin" />
                  <span>Đang khởi tạo PDF...</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5 text-indigo-200" />
                  <span>Xuất báo cáo giải trình (PDF)</span>
                </>
              )}
            </button>

            {onPrintPdfReport && (
              <button
                onClick={onPrintPdfReport}
                className="bg-white hover:bg-slate-50 border border-indigo-200 text-indigo-700 text-xs font-semibold py-2.5 px-2.5 rounded-xl transition-all shadow-2xs flex items-center justify-center gap-1 cursor-pointer shrink-0"
                title="Mở xem trước & In ấn trực tiếp khổ A4"
              >
                <Printer className="w-3.5 h-3.5 text-indigo-600" />
                <span className="hidden sm:inline">In A4</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 3. Auxiliary Submissions & Guides Footer */}
      <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
        <div className="flex items-center gap-2 text-slate-500 text-[11px]">
          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>Thời gian nộp điện tử: chỉ từ 2 đến 3 phút</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onWatchVideoGuide}
            className="bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[11px] font-medium px-3 py-1.5 rounded-xl transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer"
          >
            <PlayCircle className="w-3.5 h-3.5 text-blue-600" />
            <span>Hướng dẫn nộp 30s</span>
          </button>

          <button
            onClick={onDownloadSchedule}
            disabled={isExportingSchedule}
            className="bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[11px] font-medium px-3 py-1.5 rounded-xl transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed"
          >
            {isExportingSchedule ? (
              <Loader2 className="w-3.5 h-3.5 text-slate-500 animate-spin" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            )}
            <span>Tờ Bảng kê 02-1/BK-TNCN</span>
          </button>
        </div>
      </div>
    </div>
  );
};
