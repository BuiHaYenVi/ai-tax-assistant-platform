import React, { useState } from 'react';
import { 
  X, 
  FileText, 
  CheckCircle2, 
  ShieldCheck,
  ExternalLink 
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

interface BaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}

export const WizardBaseModal: React.FC<BaseModalProps> = ({
  isOpen,
  onClose,
  title,
  children,
  maxWidth = 'max-w-lg'
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs transition-opacity animate-in fade-in duration-150">
      <div 
        className={`bg-white rounded-2xl shadow-xl border border-slate-200 w-full ${maxWidth} max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70 shrink-0">
          <h3 className="font-bold text-slate-900 text-sm">{title}</h3>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};

import { IncomeFormModal } from '../modals/IncomeFormModal';
import { TaxpayerSyncModal, type TaxpayerSyncModalProps } from './TaxpayerSyncModal';
import type { ExtractedOcrData } from '../../types/business.types';
import { UserCheck } from 'lucide-react';
export { IncomeFormModal, TaxpayerSyncModal, type TaxpayerSyncModalProps };

// 1. Modal Thêm nguồn thủ công (Hợp nhất sử dụng IncomeFormModal)
export const AddManualIncomeModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({
  isOpen,
  onClose
}) => {
  return (
    <IncomeFormModal
      isOpen={isOpen}
      onClose={onClose}
      onSave={(data) => {
        alert(`Đã thêm nguồn thu nhập: ${data.companyName} (${new Intl.NumberFormat('vi-VN').format(data.totalIncome)} VNĐ)`);
      }}
    />
  );
};

export interface ViewScanModalProps {
  isOpen: boolean;
  onClose: () => void;
  fileName?: string;
  payerName?: string;
  payerMst?: string;
  grossIncome?: number;
  taxWithheld?: number;
  fileUrl?: string;
  previewUrl?: string;
  mimeType?: string;
  documentId?: string;
  extractedData?: ExtractedOcrData | null;
}

// 2. Modal Xem bản scan chứng từ gốc thực tế
export const ViewScanModal: React.FC<ViewScanModalProps> = ({
  isOpen,
  onClose,
  fileName = 'Chung_Tu_Khau_Tru.pdf',
  payerName = '',
  payerMst = '',
  grossIncome = 0,
  taxWithheld = 0,
  fileUrl,
  previewUrl,
  mimeType,
  documentId,
  extractedData,
}) => {
  const { user } = useAuth();
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const formatCurrency = (val: number) => new Intl.NumberFormat('vi-VN').format(val);

  const apiBase = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/api\/?$/, '');
  let effectiveUrl = previewUrl || '';
  if (!effectiveUrl && fileUrl) {
    effectiveUrl = fileUrl.startsWith('http') ? fileUrl : `${apiBase}${fileUrl.startsWith('/') ? '' : '/'}${fileUrl}`;
  } else if (!effectiveUrl && documentId) {
    effectiveUrl = `${apiBase}/api/documents/${documentId}/file`;
  }

  const isImage = (mimeType && mimeType.startsWith('image/')) || 
                  /\.(jpg|jpeg|png|webp)$/i.test(fileName || '') || 
                  Boolean(effectiveUrl && !fileName?.toLowerCase().endsWith('.pdf') && (effectiveUrl.startsWith('blob:') || effectiveUrl.match(/\.(jpg|jpeg|png)$/i)));
  const isPdf = mimeType === 'application/pdf' || (fileName && fileName.toLowerCase().endsWith('.pdf'));

  return (
    <WizardBaseModal 
      isOpen={isOpen} 
      onClose={onClose} 
      title={`Xem tệp chứng từ gốc: ${fileName}`}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4 text-xs">
        {/* 1. Vùng hiển thị trực quan tệp scan gốc */}
        {effectiveUrl ? (
          <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-900/5">
            <div className="bg-slate-100 px-3 py-1.5 border-b border-slate-200 flex items-center justify-between text-[11px] text-slate-600">
              <span className="font-semibold truncate max-w-[320px]">Tệp hiển thị: {fileName}</span>
              <a
                href={effectiveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-700 hover:text-emerald-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Mở trong tab mới</span>
              </a>
            </div>

            {isImage ? (
              <div className="p-3 flex items-center justify-center bg-slate-950/5 min-h-[220px] max-h-[380px] overflow-auto">
                <img
                  src={effectiveUrl}
                  alt={fileName}
                  className="max-h-[360px] max-w-full object-contain rounded-lg shadow-xs"
                  onError={(e) => {
                    console.warn('Không tải được ảnh từ đường dẫn:', effectiveUrl);
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
              </div>
            ) : isPdf ? (
              <div className="h-[380px] w-full bg-slate-100">
                <iframe
                  src={effectiveUrl}
                  title={fileName}
                  className="w-full h-full border-0"
                />
              </div>
            ) : (
              <div className="p-6 text-center text-slate-500">
                <FileText className="w-10 h-10 mx-auto text-slate-400 mb-2" />
                <span>Định dạng tệp: {mimeType || 'Không xác định'}</span>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 text-center">
            <FileText className="w-10 h-10 text-slate-400 mx-auto mb-2" />
            <h4 className="font-bold text-slate-900 text-sm">{fileName || 'Tài liệu chứng từ'}</h4>
            <p className="text-slate-500 text-[11px] mt-1">
              Đang đối soát số liệu bóc tách được từ tệp chứng từ này.
            </p>
          </div>
        )}

        {/* 2. Bảng đối chiếu số liệu trích xuất */}
        <div className="border border-slate-200 rounded-xl p-3 space-y-1.5 bg-white text-[11px]">
          <div className="flex justify-between py-1 border-b border-slate-100">
            <span className="text-slate-500">Đơn vị chi trả thu nhập:</span>
            <span className="font-bold text-slate-800">{payerName || 'Chưa xác định'}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-slate-100">
            <span className="text-slate-500">Mã số thuế tổ chức chi trả:</span>
            <span className="font-mono font-bold text-slate-800">{payerMst || 'Chưa có'}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-slate-100">
            <span className="text-slate-500">Người nộp thuế:</span>
            <span className="font-bold text-slate-800">{user?.fullName || 'Người nộp thuế'} (MST: {user?.mst || 'Chưa cập nhật'})</span>
          </div>
          <div className="flex justify-between py-1 border-b border-slate-100">
            <span className="text-slate-500">Mục [10] Tổng thu nhập chịu thuế:</span>
            <span className="font-mono font-bold text-slate-800">{formatCurrency(grossIncome)} VNĐ</span>
          </div>
          <div className="flex justify-between py-1">
            <span className="text-slate-500">Mục [14] Số thuế TNCN đã khấu trừ:</span>
            <span className="font-mono font-bold text-emerald-700">{formatCurrency(taxWithheld)} VNĐ</span>
          </div>
        </div>

        <div className="flex justify-between items-center pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setIsSyncModalOpen(true)}
            className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 text-[11px] font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs"
          >
            <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
            <span>Đối chiếu thông tin cá nhân NNT</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-[#046a4e] text-white font-semibold rounded-xl hover:bg-[#03543e] cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>

      <TaxpayerSyncModal
        isOpen={isSyncModalOpen}
        onClose={() => setIsSyncModalOpen(false)}
        documentId={documentId}
        extractedData={extractedData}
      />
    </WizardBaseModal>
  );
};

// 3. Modal Kiểm tra Rule Engine Bước 3
export const RuleEngineCheckModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({
  isOpen,
  onClose
}) => {
  return (
    <WizardBaseModal isOpen={isOpen} onClose={onClose} title="Chạy Rule Engine &amp; So khớp CSDL Tổng Cục Thuế">
      <div className="space-y-4 text-xs">
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 flex items-start gap-2.5">
          <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          <div>
            <h4 className="font-bold text-emerald-950">Kiểm tra hợp lệ 100%</h4>
            <p className="text-emerald-800 text-[11px] mt-0.5 leading-relaxed">
              Dữ liệu thu nhập từ Công ty ABC và Hợp đồng Freelance đã được đối soát thành công, không phát hiện trùng lặp mã chứng từ hoặc khai sai mức giảm trừ.
            </p>
          </div>
        </div>

        <div className="space-y-2 border border-slate-200 rounded-xl p-3 bg-white text-[11px]">
          <div className="flex items-center gap-2 text-slate-700">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>Chứng từ khấu trừ e-Chungtu đã được cấp mã hợp lệ CQT</span>
          </div>
          <div className="flex items-center gap-2 text-slate-700">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>Mức giảm trừ bản thân 11tr/tháng áp dụng đúng 01 đơn vị</span>
          </div>
          <div className="flex items-center gap-2 text-slate-700">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>Đủ điều kiện xuất XML nộp qua cổng Thuế điện tử eTax</span>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1 border-t border-slate-100">
          <button
            onClick={onClose}
            className="px-3.5 py-2 border border-slate-200 text-slate-600 rounded-xl hover:bg-slate-50 font-medium cursor-pointer"
          >
            Đóng
          </button>
          <button
            onClick={() => {
              alert('Đang tiến hành tạo tờ khai Quyết toán thuế 02/QTT-TNCN và mã hồ sơ eTax Mobile...');
              onClose();
            }}
            className="px-4 py-2 bg-[#046a4e] text-white font-semibold rounded-xl hover:bg-[#03543e] cursor-pointer"
          >
            Tiến hành Xuất hồ sơ
          </button>
        </div>
      </div>
    </WizardBaseModal>
  );
};
