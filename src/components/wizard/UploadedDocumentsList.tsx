import React, { useState } from 'react';
import {
  FileText,
  FileImage,
  FileCode2,
  Eye,
  Trash2,
  AlertTriangle,
  Link2,
  Clock,
  FolderOpen
} from 'lucide-react';
import { useTaxFiling } from '../../contexts/TaxFilingContext';
import { useToast } from '../../contexts/ToastContext';
import { WizardBaseModal } from './WizardModals';
import type { TaxDocumentDto, IncomeSourceDto } from '../../types/business.types';

interface UploadedDocumentsListProps {
  isProfileLocked: boolean;
  onViewDocument: (doc: TaxDocumentDto) => void;
  onDocumentDeleted?: (deletedDoc: TaxDocumentDto) => void;
}

export const UploadedDocumentsList: React.FC<UploadedDocumentsListProps> = ({
  isProfileLocked,
  onViewDocument,
  onDocumentDeleted
}) => {
  const { toast } = useToast();
  const {
    activeProfile,
    selectedTaxYear,
    documents,
    incomeSources,
    removeDocument
  } = useTaxFiling();

  const [docPendingDelete, setDocPendingDelete] = useState<TaxDocumentDto | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);

  const taxYear = activeProfile?.taxYear || selectedTaxYear || new Date().getFullYear();

  const formatCurrency = (val: number | string | undefined | null) => {
    return new Intl.NumberFormat('vi-VN').format(Number(val) || 0);
  };

  const formatDateTime = (isoString?: string) => {
    if (!isoString) return 'Vừa tải lên';
    const parsed = new Date(isoString);
    if (Number.isNaN(parsed.getTime())) return 'Không rõ thời gian';
    return parsed.toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const getFileTypeMeta = (doc: TaxDocumentDto) => {
    const mime = (doc.mimeType || '').toLowerCase();
    const name = (doc.fileName || '').toLowerCase();

    if (mime === 'application/pdf' || name.endsWith('.pdf')) {
      return {
        label: 'PDF',
        Icon: FileText,
        iconBoxClass: 'bg-rose-50 border-rose-200/80 text-rose-700',
        badgeClass: 'bg-rose-50 text-rose-700 border-rose-200'
      };
    }

    if (mime.includes('xml') || name.endsWith('.xml')) {
      return {
        label: 'XML',
        Icon: FileCode2,
        iconBoxClass: 'bg-indigo-50 border-indigo-200/80 text-indigo-700',
        badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200'
      };
    }

    return {
      label: 'Ảnh',
      Icon: FileImage,
      iconBoxClass: 'bg-sky-50 border-sky-200/80 text-sky-700',
      badgeClass: 'bg-sky-50 text-sky-700 border-sky-200'
    };
  };

  const findLinkedIncomeSource = (doc: TaxDocumentDto): IncomeSourceDto | undefined => {
    return incomeSources.find(
      (source) =>
        source.eCertificateCode === doc.id ||
        doc.incomeSourceId === source.id ||
        (Boolean(source.payerMst) &&
          source.payerMst === doc.extractedData?.tax_code_issuer &&
          Math.round(Number(source.totalIncomeGross || 0)) ===
            Math.round(Number(doc.extractedData?.gross_income || 0)))
    );
  };

  const isManualCheckRequired = (doc: TaxDocumentDto) => {
    const extracted = doc.extractedData;
    const hasIssuer = Boolean(extracted?.issuer_name && String(extracted.issuer_name).trim());
    const hasMst = Boolean(extracted?.tax_code_issuer && String(extracted.tax_code_issuer).trim());
    const hasAmount =
      Number(extracted?.gross_income || 0) > 0 || Number(extracted?.tax_deducted || 0) > 0;
    return (
      Boolean(extracted?.is_fallback) ||
      doc.ocrStatus === 'failed' ||
      (!hasIssuer && !hasMst && !hasAmount)
    );
  };

  const handleConfirmDelete = async () => {
    if (!docPendingDelete || deletingDocId) return;
    const targetDoc = docPendingDelete;
    setDeletingDocId(targetDoc.id);
    try {
      await removeDocument(targetDoc.id);
      onDocumentDeleted?.(targetDoc);
      setDocPendingDelete(null);
      toast.success(
        'Đã xóa chứng từ thành công',
        `Đã xóa tệp "${targetDoc.fileName}" khỏi kỳ tính thuế ${taxYear}.`
      );
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Không thể xóa chứng từ vào lúc này. Vui lòng thử lại.';
      toast.error('Xóa chứng từ thất bại', message);
    } finally {
      setDeletingDocId(null);
    }
  };

  const pendingLinkedSource = docPendingDelete
    ? findLinkedIncomeSource(docPendingDelete)
    : undefined;

  return (
    <div className="pt-1">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
        <div>
          <h2 className="font-extrabold text-slate-900 text-sm tracking-tight">
            Chứng từ đã tải lên
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Quản lý toàn bộ tệp chứng từ khấu trừ thuế kỳ {taxYear} đang lưu trong kho bảo mật, xem lại tệp gốc hoặc xóa trực tiếp.
          </p>
        </div>

        <span className="bg-slate-100 text-slate-600 border border-slate-200/80 text-xs font-bold px-2.5 py-1 rounded-full shrink-0 self-start sm:self-center">
          {documents.length} chứng từ
        </span>
      </div>

      {documents.length === 0 ? (
        <div className="py-8 px-6 border border-dashed border-slate-200 rounded-2xl bg-white shadow-2xs flex flex-col items-center justify-center text-center">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200/80 flex items-center justify-center text-slate-400 mb-2.5 shadow-inner">
            <FolderOpen className="w-6 h-6 stroke-[1.5]" />
          </div>
          <h4 className="font-bold text-slate-800 text-sm">
            Chưa có chứng từ nào được tải lên trong kỳ tính thuế {taxYear}
          </h4>
          <p className="text-xs text-slate-500 max-w-md mt-1 leading-relaxed">
            Các tệp PDF, ảnh chụp hoặc XML chứng từ khấu trừ thuế TNCN sau khi tải lên sẽ được liệt kê tại đây để bạn đối chiếu và quản lý.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {documents.map((doc) => {
            const { label, Icon, iconBoxClass, badgeClass } = getFileTypeMeta(doc);
            const linkedSource = findLinkedIncomeSource(doc);
            const needsManualCheck = isManualCheckRequired(doc);
            const isDeletingThis = deletingDocId === doc.id;
            const issuerName = doc.extractedData?.issuer_name?.trim() || '';
            const issuerMst = doc.extractedData?.tax_code_issuer?.trim() || '';
            const grossIncome = Number(doc.extractedData?.gross_income || 0);
            const taxDeducted = Number(doc.extractedData?.tax_deducted || 0);

            return (
              <div
                key={doc.id}
                className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3 hover:border-slate-300 transition-all"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${iconBoxClass}`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>

                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${badgeClass}`}
                        >
                          {label}
                        </span>
                        <h3 className="font-extrabold text-slate-900 text-sm break-all">
                          {doc.fileName}
                        </h3>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <Clock className="w-3 h-3 text-slate-400" />
                          <span>Tải lên: {formatDateTime(doc.createdAt)}</span>
                        </span>

                        {linkedSource ? (
                          <span className="bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                            <Link2 className="w-3 h-3 text-emerald-600" />
                            <span>
                              Đã liên kết nguồn thu nhập
                              {linkedSource.payerName ? `: ${linkedSource.payerName}` : ''}
                            </span>
                          </span>
                        ) : (
                          <span className="bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-semibold px-2 py-0.5 rounded-full">
                            Chưa tạo nguồn thu nhập / Chờ đối soát
                          </span>
                        )}

                        {needsManualCheck && (
                          <span className="bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3 text-amber-600" />
                            <span>Cần kiểm tra thủ công</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-start">
                    <button
                      type="button"
                      onClick={() => onViewDocument(doc)}
                      disabled={isDeletingThis}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Eye className="w-3.5 h-3.5 text-slate-500" />
                      <span>Xem tệp</span>
                    </button>

                    {!isProfileLocked && (
                      <button
                        type="button"
                        onClick={() => setDocPendingDelete(doc)}
                        disabled={deletingDocId !== null}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 hover:text-rose-900 bg-rose-50/70 hover:bg-rose-100 border border-rose-200 px-3 py-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                        <span>{isDeletingThis ? 'Đang xóa...' : 'Xóa chứng từ'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {needsManualCheck ? (
                  <div className="bg-amber-50/60 border border-amber-200/70 rounded-xl px-3.5 py-2.5 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Chứng từ chưa bóc tách đầy đủ thông tin tự động hoặc được tải lên ở chế độ thủ công. Vui lòng bấm <strong>Xem tệp</strong> để kiểm tra trực tiếp nội dung gốc.
                    </span>
                    {(issuerName || issuerMst) && (
                      <span className="font-mono text-[11px] text-amber-800">
                        {issuerName ? `${issuerName}` : ''}
                        {issuerName && issuerMst ? ' - ' : ''}
                        {issuerMst ? `MST: ${issuerMst}` : ''}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100 text-xs">
                    <div className="bg-slate-50/80 border border-slate-200/60 rounded-xl px-3 py-2">
                      <span className="text-[11px] text-slate-500 block">Tổ chức chi trả</span>
                      <span className="font-bold text-slate-800 line-clamp-1 mt-0.5">
                        {issuerName || 'Chưa xác định'}
                      </span>
                    </div>

                    <div className="bg-slate-50/80 border border-slate-200/60 rounded-xl px-3 py-2">
                      <span className="text-[11px] text-slate-500 block">MST bên chi trả</span>
                      <span className="font-mono font-bold text-slate-800 mt-0.5 block">
                        {issuerMst || 'Chưa xác định'}
                      </span>
                    </div>

                    <div className="bg-slate-50/80 border border-slate-200/60 rounded-xl px-3 py-2">
                      <span className="text-[11px] text-slate-500 block">Tổng thu nhập chịu thuế</span>
                      <span className="font-extrabold text-slate-900 tabular-nums mt-0.5 block">
                        {formatCurrency(grossIncome)} đ
                      </span>
                    </div>

                    <div className="bg-slate-50/80 border border-slate-200/60 rounded-xl px-3 py-2">
                      <span className="text-[11px] text-slate-500 block">Thuế đã khấu trừ</span>
                      <span className="font-extrabold text-emerald-700 tabular-nums mt-0.5 block">
                        {formatCurrency(taxDeducted)} đ
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <WizardBaseModal
        isOpen={Boolean(docPendingDelete)}
        onClose={() => {
          if (!deletingDocId) setDocPendingDelete(null);
        }}
        title="Xác nhận xóa chứng từ"
        maxWidth="max-w-md"
      >
        {docPendingDelete && (
          <div className="space-y-4 text-xs text-slate-700">
            <p className="leading-relaxed">
              Bạn có chắc chắn muốn xóa chứng từ{' '}
              <strong className="text-slate-900 break-all">{docPendingDelete.fileName}</strong>{' '}
              khỏi kỳ tính thuế <strong>{taxYear}</strong>? Tệp vật lý và bản ghi chứng từ sẽ bị xóa vĩnh viễn.
            </p>

            {pendingLinkedSource && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-amber-900 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold text-amber-900">
                    Chứng từ đang liên kết với nguồn thu nhập
                  </div>
                  <p className="leading-relaxed text-[11px]">
                    Chứng từ này đang gắn với nguồn thu nhập{' '}
                    <strong>{pendingLinkedSource.payerName}</strong>. Khi xóa, hệ thống sẽ gỡ liên kết chứng từ khỏi nguồn thu nhập đó (nguồn thu nhập vẫn được giữ lại).
                  </p>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={deletingDocId !== null}
                onClick={() => setDocPendingDelete(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deletingDocId !== null}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {deletingDocId === docPendingDelete.id ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </div>
          </div>
        )}
      </WizardBaseModal>
    </div>
  );
};
