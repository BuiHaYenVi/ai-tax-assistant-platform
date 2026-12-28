import React, { useState, useEffect } from 'react';
import { 
  X, 
  FileText, 
  CheckCircle2, 
  ShieldCheck,
  ExternalLink 
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTaxFiling } from '../../contexts/TaxFilingContext';
import { documentApi } from '../../services/document.api';
import { adminApi } from '../../services/admin.api';
import { resolvePersonalUnitRate } from '../../utils/taxSettlementUtils';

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
  fileName = '',
  payerName = '',
  payerMst = '',
  grossIncome = 0,
  taxWithheld = 0,
  previewUrl,
  mimeType,
  documentId,
  extractedData,
}) => {
  const { user } = useAuth();
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [blobUrl, setBlobUrl] = useState<string>('');
  const [xmlText, setXmlText] = useState<string>('');
  const [isLoadingFile, setIsLoadingFile] = useState<boolean>(false);
  const [fileLoadError, setFileLoadError] = useState<string | null>(null);
  const formatCurrency = (val: number) => new Intl.NumberFormat('vi-VN').format(val);

  const isXml = (mimeType && mimeType.toLowerCase().includes('xml')) ||
                Boolean(fileName && /\.xml$/i.test(fileName));

  useEffect(() => {
    if (!isOpen) {
      setFileLoadError(null);
      setIsLoadingFile(false);
      setXmlText('');
      return;
    }
    if (previewUrl) {
      setBlobUrl(previewUrl);
      setFileLoadError(null);
      setXmlText('');
      return;
    }
    if (!documentId) {
      setBlobUrl('');
      setFileLoadError(null);
      setXmlText('');
      return;
    }
    let active = true;
    let createdUrl = '';
    setIsLoadingFile(true);
    setFileLoadError(null);
    setXmlText('');
    documentApi.getDocumentFileBlob(documentId)
      .then(async (blob) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setBlobUrl(createdUrl);
        if (isXml) {
          const text = await blob.text();
          if (active) setXmlText(text);
        }
      })
      .catch(() => {
        if (!active) return;
        setBlobUrl('');
        setXmlText('');
        setFileLoadError('Không tìm thấy tệp tin vật lý trong kho lưu trữ bảo mật cho bản ghi này.');
      })
      .finally(() => {
        if (active) setIsLoadingFile(false);
      });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [isOpen, documentId, previewUrl, isXml]);

  const effectiveUrl = previewUrl || blobUrl;

  const isImage = (mimeType && mimeType.startsWith('image/')) || 
                  /\.(jpg|jpeg|png|webp)$/i.test(fileName || '');
  const isPdf = mimeType === 'application/pdf' || Boolean(fileName && fileName.toLowerCase().endsWith('.pdf'));

  return (
    <WizardBaseModal 
      isOpen={isOpen} 
      onClose={onClose} 
      title={fileName ? `Xem tệp chứng từ gốc: ${fileName}` : 'Chi tiết chứng từ & đối soát'}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4 text-xs">
        {isLoadingFile ? (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 text-center text-slate-600">
            <span>Đang tải tệp chứng từ từ kho lưu trữ bảo mật...</span>
          </div>
        ) : effectiveUrl ? (
          <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-900/5">
            <div className="bg-slate-100 px-3 py-1.5 border-b border-slate-200 flex items-center justify-between text-[11px] text-slate-600">
              <span className="font-semibold truncate max-w-[320px]">Tệp hiển thị: {fileName || 'Chứng từ'}</span>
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
            ) : isXml && xmlText ? (
              <div className="bg-slate-900 text-emerald-300 font-mono text-[11px] p-3.5 max-h-[380px] overflow-auto">
                <pre className="whitespace-pre-wrap break-all">{xmlText}</pre>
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
            <h4 className="font-bold text-slate-900 text-sm">{fileName || 'Chưa có tệp chứng từ đính kèm'}</h4>
            <p className="text-slate-500 text-[11px] mt-1">
              {fileLoadError || 'Nguồn thu nhập này chưa đính kèm tệp PDF/Ảnh chứng từ gốc từ kho lưu trữ.'}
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

export const RuleEngineCheckModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({
  isOpen,
  onClose
}) => {
  const { activeProfile, selectedTaxYear, incomeSources, documents, dependents } = useTaxFiling();
  const [personalMonthlyConfig, setPersonalMonthlyConfig] = useState<number>(15500000);

  useEffect(() => {
    if (!isOpen) return;
    let mounted = true;
    adminApi.getPublicSettings()
      .then((res) => {
        if (mounted && res.success && res.data?.personalDeductionMonthly) {
          setPersonalMonthlyConfig(Number(res.data.personalDeductionMonthly));
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [isOpen]);

  const taxYear = activeProfile?.taxYear ?? selectedTaxYear ?? new Date().getFullYear();
  const personalMonthly = resolvePersonalUnitRate(taxYear, personalMonthlyConfig);
  const verifiedDocsCount = documents.filter((d) => d.verificationStatus !== 'unverified').length;
  const personalClaimCount = incomeSources.filter((s) => s.applyPersonalDeduction).length;
  const bracketsLabel = taxYear <= 2025 ? '7 bậc (5%–35%)' : '5 bậc (5%–35%)';

  return (
    <WizardBaseModal isOpen={isOpen} onClose={onClose} title={`Tổng quan đối soát & Công thức tính thuế (${taxYear})`}>
      <div className="space-y-4 text-xs">
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 flex items-start gap-2.5">
          <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          <div>
            <h4 className="font-bold text-emerald-950">Dữ liệu đồng bộ trực tiếp từ PostgreSQL</h4>
            <p className="text-emerald-800 text-[11px] mt-0.5 leading-relaxed">
              Kỳ quyết toán {taxYear} đang ghi nhận {incomeSources.length} nguồn thu nhập, {documents.length} chứng từ ({verifiedDocsCount} đã đối soát) và {dependents.length} người phụ thuộc.
            </p>
          </div>
        </div>

        <div className="space-y-2 border border-slate-200 rounded-xl p-3 bg-white text-[11px]">
          <div className="flex items-center gap-2 text-slate-700">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>Biểu thuế áp dụng: Lũy tiến từng phần {bracketsLabel}</span>
          </div>
          <div className="flex items-center gap-2 text-slate-700">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>
              Giảm trừ bản thân: {new Intl.NumberFormat('vi-VN').format(personalMonthly)} đ/tháng (đang bật tại {personalClaimCount} nguồn)
            </span>
          </div>
          <div className="flex items-center gap-2 text-slate-700">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>Chuyển sang Bước 3 để chạy đầy đủ 15 quy tắc Rule Engine trước khi xuất XML 02/QTT-TNCN</span>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-[#046a4e] text-white font-semibold rounded-xl hover:bg-[#03543e] cursor-pointer"
          >
            Đã hiểu &amp; Đóng
          </button>
        </div>
      </div>
    </WizardBaseModal>
  );
};
