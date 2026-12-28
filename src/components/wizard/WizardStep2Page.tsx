import React, { useState, useEffect } from 'react';
import { Plus, Wallet } from 'lucide-react';
import { StepHeader } from './StepHeader';
import { OcrUploader, type OcrExtractedResult } from './OcrUploader';
import { UploadedDocumentsList } from './UploadedDocumentsList';
import { IncomeSourceItemCard } from './IncomeSourceItemCard';
import { RealtimeTaxSidebar } from './RealtimeTaxSidebar';
import { WizardFooter } from './WizardFooter';
import { 
  ViewScanModal, 
  RuleEngineCheckModal,
  type ViewScanModalProps
} from './WizardModals';
import { RuleEngineScanningModal } from './RuleEngineScanningModal';
import { IncomeFormModal, type IncomeFormData, type IncomeCategory } from '../modals/IncomeFormModal';

import { useTaxFiling } from '../../contexts/TaxFilingContext';
import { useToast } from '../../contexts/ToastContext';
import type { IncomeSourceDto, TaxDocumentDto } from '../../types/business.types';

interface WizardStep2PageProps {
  onBackToStep1?: () => void;
  onProceedToStep3?: () => void;
  onBackToDashboard?: () => void;
  onStepClick?: (step: number) => void;
}

export const WizardStep2Page: React.FC<WizardStep2PageProps> = ({
  onBackToStep1,
  onProceedToStep3,
  onBackToDashboard,
  onStepClick
}) => {
  const { toast } = useToast();
  const { 
    activeProfile,
    selectedTaxYear,
    incomeSources, 
    documents,
    addIncomeSource, 
    updateIncomeSource, 
    removeIncomeSource,
    removeDocument,
    refreshDocuments,
    executeAudit, 
    createNewProfile 
  } = useTaxFiling();

  const isProfileLocked = ['submitted', 'accepted', 'refund_processed'].includes(activeProfile?.filingStatus || '');
  const existingPersonalDeductionSources = incomeSources
    .filter((s) => s.category === 'salary_contract' && Boolean(s.applyPersonalDeduction))
    .map((s) => ({ id: s.id, payerName: s.payerName }));

  // Modal States
  const [isIncomeModalOpen, setIsIncomeModalOpen] = useState(false);
  const [editingSource, setEditingSource] = useState<IncomeSourceDto | null>(null);
  const [modalInitialData, setModalInitialData] = useState<Partial<IncomeFormData> | null>(null);

  // Scan modal & Rule Engine
  const [isViewScanOpen, setIsViewScanOpen] = useState(false);
  const [scanModalProps, setScanModalProps] = useState<Partial<ViewScanModalProps>>({});
  const [lastUploadedResult, setLastUploadedResult] = useState<OcrExtractedResult | null>(null);
  const [pendingCertificateDocId, setPendingCertificateDocId] = useState<string | null>(null);
  const [isRuleEngineOpen, setIsRuleEngineOpen] = useState(false);
  const [isScanningRules, setIsScanningRules] = useState(false);

  useEffect(() => {
    setLastUploadedResult(null);
    setPendingCertificateDocId(null);
    setScanModalProps({});
    setIsViewScanOpen(false);
    setIsIncomeModalOpen(false);
    setModalInitialData(null);
    setEditingSource(null);
  }, [activeProfile?.id, activeProfile?.taxYear, selectedTaxYear]);

  useEffect(() => {
    if (documents.length === 0) {
      setLastUploadedResult(null);
      setScanModalProps({});
      return;
    }
    if (lastUploadedResult?.documentId && !documents.some((d) => d.id === lastUploadedResult.documentId)) {
      setLastUploadedResult(null);
      setScanModalProps({});
    }
  }, [documents, lastUploadedResult?.documentId]);

  const handleOpenAddManual = () => {
    if (isProfileLocked) {
      toast.error('Hồ sơ đã khóa chỉnh sửa', 'Hồ sơ kỳ này đã nộp hoặc tiếp nhận chính thức nên không thể thêm nguồn thu nhập.');
      return;
    }
    setEditingSource(null);
    setModalInitialData(null);
    setPendingCertificateDocId(null);
    setIsIncomeModalOpen(true);
  };

  const extractMonthFromDate = (raw?: string | null): number | null => {
    if (!raw) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      const m = Number(raw.slice(5, 7));
      return m >= 1 && m <= 12 ? m : null;
    }
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return null;
    return d.getMonth() + 1;
  };

  const handleOpenEdit = (source: IncomeSourceDto) => {
    setEditingSource(source);
    setPendingCertificateDocId(null);
    const titleLower = (source.contractTitle || '').toLowerCase();
    const category: IncomeCategory = source.category === 'salary_contract'
      ? 'labor'
      : source.category === 'freelance_10pct'
        ? 'freelance'
        : titleLower.includes('đầu tư') || titleLower.includes('cổ tức')
          ? 'capital'
          : 'rental';
    const currentYear = activeProfile?.taxYear ?? selectedTaxYear ?? new Date().getFullYear();
    const startM = extractMonthFromDate(source.periodStartDate) ?? 1;
    const fallbackEndM = Math.min(12, Math.max(startM, startM + (Number(source.workingMonthsCount) || 12) - 1));
    const endM = Math.max(startM, extractMonthFromDate(source.periodEndDate) ?? fallbackEndM);

    setModalInitialData({
      id: source.id,
      category,
      companyName: source.payerName,
      taxCode: source.payerMst,
      fromMonth: `${String(startM).padStart(2, '0')}/${currentYear}`,
      toMonth: `${String(endM).padStart(2, '0')}/${currentYear}`,
      monthsWorked: endM - startM + 1,
      totalIncome: Number(source.totalTaxableIncome || source.totalIncomeGross || 0),
      taxWithheld: Number(source.taxWithheld || 0),
      insuranceDeduction: Number(source.insuranceDeduction || 0),
      applyPersonalDeduction: Boolean(source.applyPersonalDeduction),
    });
    setIsIncomeModalOpen(true);
  };

  const handleDeleteSource = async (id: string, payerName: string) => {
    if (isProfileLocked) {
      toast.error('Hồ sơ đã khóa chỉnh sửa', 'Hồ sơ kỳ này đã nộp hoặc tiếp nhận chính thức nên không thể xóa nguồn thu nhập.');
      return;
    }
    const isConfirmed = window.confirm(
      `Bạn có chắc chắn muốn xóa nguồn thu nhập "${payerName}" khỏi cơ sở dữ liệu?`
    );
    if (!isConfirmed) return;

    try {
      const targetSource = incomeSources.find((s) => s.id === id);
      await removeIncomeSource(id);

      if (targetSource) {
        const linkedDocs = documents.filter(
          (d) =>
            (targetSource.eCertificateCode &&
              (d.id === targetSource.eCertificateCode ||
                (Boolean(d.extractedData?.document_number) &&
                  d.extractedData?.document_number === targetSource.eCertificateCode))) ||
            d.incomeSourceId === targetSource.id
        );
        for (const doc of linkedDocs) {
          try {
            await removeDocument(doc.id);
          } catch {
          }
        }
        if (linkedDocs.length > 0) {
          await refreshDocuments();
        }
        if (
          lastUploadedResult &&
          (linkedDocs.some((d) => d.id === lastUploadedResult.documentId) ||
            (targetSource.payerMst && lastUploadedResult.taxCode === targetSource.payerMst) ||
            incomeSources.length <= 1)
        ) {
          setLastUploadedResult(null);
          setScanModalProps({});
        }
      }

      toast.success('✓ Đã xóa nguồn thu nhập thành công khỏi cơ sở dữ liệu.', payerName);
    } catch (err: unknown) {
      console.error('Lỗi khi xóa nguồn thu nhập:', err);
      toast.error('Không thể xóa nguồn thu nhập.', 'Vui lòng kiểm tra lại kết nối.');
    }
  };

  // Xem bản scan chứng từ gốc thực tế
  const handleViewScan = (source?: IncomeSourceDto, extracted?: OcrExtractedResult) => {
    const target = extracted || lastUploadedResult;

    if (source) {
      const matchedDoc = documents.find((d) =>
        (source.eCertificateCode && d.id === source.eCertificateCode) ||
        d.incomeSourceId === source.id ||
        (source.payerMst && d.extractedData?.tax_code_issuer === source.payerMst) ||
        (source.payerMst && d.fileName.includes(source.payerMst))
      );

      setScanModalProps({
        fileName: matchedDoc?.fileName || '',
        payerName: source.payerName,
        payerMst: source.payerMst,
        grossIncome: Number(source.totalTaxableIncome || source.totalIncomeGross || 0),
        taxWithheld: Number(source.taxWithheld || 0),
        fileUrl: matchedDoc?.fileUrl,
        mimeType: matchedDoc?.mimeType,
        documentId: matchedDoc?.id,
        extractedData: matchedDoc?.extractedData,
      });
    } else if (target) {
      setScanModalProps({
        fileName: target.fileName,
        payerName: target.companyName,
        payerMst: target.taxCode,
        grossIncome: target.totalIncome,
        taxWithheld: target.taxWithheld,
        fileUrl: target.fileUrl,
        previewUrl: target.previewUrl,
        mimeType: target.mimeType,
        documentId: target.documentId,
        extractedData: target.extractedData,
      });
    } else {
      setScanModalProps({
        fileName: '',
        payerName: '',
        payerMst: '',
        grossIncome: 0,
        taxWithheld: 0,
        fileUrl: undefined,
        previewUrl: undefined,
        documentId: undefined,
      });
    }
    setIsViewScanOpen(true);
  };

  const handleOcrScanSuccess = (extracted: OcrExtractedResult) => {
    setLastUploadedResult(extracted);
    if (extracted.isFallback) {
      toast.warning(
        'Chưa bóc tách được tự động từ chứng từ',
        'Vui lòng xem tệp gốc và nhập số liệu thủ công tại form đối soát.'
      );
    } else {
      toast.success(
        '✓ Quét OCR chứng từ thành công!',
        `Bóc tách: ${extracted.companyName || 'Đã đọc tệp'} (${new Intl.NumberFormat('vi-VN').format(extracted.totalIncome)} VNĐ)`
      );
    }

    setEditingSource(null);
    setPendingCertificateDocId(extracted.documentId || null);
    setModalInitialData({
      category: 'labor',
      companyName: extracted.companyName,
      taxCode: extracted.taxCode,
      totalIncome: extracted.totalIncome,
      taxWithheld: extracted.taxWithheld,
      insuranceDeduction: Number(extracted.insuranceDeduction || 0),
      applyPersonalDeduction: true,
    });
    setScanModalProps({
      fileName: extracted.fileName,
      payerName: extracted.companyName,
      payerMst: extracted.taxCode,
      grossIncome: extracted.totalIncome,
      taxWithheld: extracted.taxWithheld,
      fileUrl: extracted.fileUrl,
      previewUrl: extracted.previewUrl,
      mimeType: extracted.mimeType,
      documentId: extracted.documentId,
      extractedData: extracted.extractedData,
    });
    setIsIncomeModalOpen(true);
  };

  // Lưu thông tin nguồn thu nhập vào PostgreSQL
  const handleSaveIncome = async (formData: IncomeFormData) => {
    if (isProfileLocked) {
      toast.error('Hồ sơ đã khóa chỉnh sửa', 'Hồ sơ kỳ này đã nộp hoặc tiếp nhận chính thức.');
      return;
    }
    try {
      let targetProfileId = activeProfile?.id;
      if (!targetProfileId) {
        const created = await createNewProfile(selectedTaxYear || 2025, '105', 'Cục Thuế TP Hồ Chí Minh');
        targetProfileId = created.id;
      }

      const category = formData.category === 'labor'
        ? 'salary_contract'
        : formData.category === 'freelance'
          ? 'freelance_10pct'
          : 'other';

      const contractTitle = formData.category === 'capital'
        ? 'Đầu tư vốn / Cổ tức'
        : formData.category === 'rental'
          ? 'Cho thuê tài sản / Khác'
          : formData.category === 'freelance'
            ? 'Hợp đồng vãng lai 10%'
            : 'Hợp đồng lao động';

      const withholdingRate = formData.category === 'freelance'
        ? 10
        : formData.category === 'capital' || formData.category === 'rental'
          ? 5
          : 0;

      const workingMonthsCount = Math.min(12, Math.max(1, Number(formData.monthsWorked || 12)));
      const personalDeductionMonths = formData.applyPersonalDeduction ? workingMonthsCount : 0;

      if (editingSource) {
        await updateIncomeSource(editingSource.id, {
          category,
          payerName: formData.companyName,
          payerMst: formData.taxCode,
          contractTitle,
          withholdingRate,
          workingMonthsCount,
          periodStartDate: formData.periodStartDate,
          periodEndDate: formData.periodEndDate,
          isActiveInDecember: formData.isActiveInDecember,
          totalIncomeGross: formData.totalIncome,
          totalTaxableIncome: formData.totalIncome,
          taxWithheld: formData.taxWithheld,
          insuranceDeduction: formData.category === 'labor' ? (formData.insuranceDeduction || 0) : 0,
          applyPersonalDeduction: formData.applyPersonalDeduction,
          personalDeductionMonths,
        });

        toast.success(
          '✓ Đã cập nhật nguồn thu nhập thành công!',
          `${formData.companyName} (${new Intl.NumberFormat('vi-VN').format(formData.totalIncome)} VNĐ)`
        );
      } else {
        await addIncomeSource({
          profileId: targetProfileId,
          category,
          payerName: formData.companyName,
          payerMst: formData.taxCode,
          contractTitle,
          withholdingRate,
          workingMonthsCount,
          periodStartDate: formData.periodStartDate,
          periodEndDate: formData.periodEndDate,
          isActiveInDecember: formData.isActiveInDecember,
          totalIncomeGross: formData.totalIncome,
          totalTaxableIncome: formData.totalIncome,
          taxWithheld: formData.taxWithheld,
          insuranceDeduction: formData.category === 'labor' ? (formData.insuranceDeduction || 0) : 0,
          applyPersonalDeduction: formData.applyPersonalDeduction,
          personalDeductionMonths,
          eCertificateCode: pendingCertificateDocId || undefined,
        });

        toast.success(
          '✓ Đã lưu nguồn thu nhập mới vào cơ sở dữ liệu!',
          `${formData.companyName} (${new Intl.NumberFormat('vi-VN').format(formData.totalIncome)} VNĐ)`
        );
      }

      setIsIncomeModalOpen(false);
      setEditingSource(null);
      setModalInitialData(null);
      setPendingCertificateDocId(null);
    } catch (err: unknown) {
      console.error('Lỗi lưu nguồn thu nhập:', err);
      const msg = err instanceof Error ? err.message : 'Vui lòng kiểm tra lại thông tin.';
      toast.error('Không thể lưu nguồn thu nhập.', msg);
    }
  };

  // Kích hoạt thẩm tra Rule Engine trước khi qua Bước 3
  const handleStartRuleEngineCheck = async () => {
    if (incomeSources.length === 0) {
      toast.error('Chưa có nguồn thu nhập nào', 'Vui lòng thêm ít nhất một nguồn thu nhập trước khi tiếp tục.');
      return;
    }

    toast.success('✓ Bắt đầu thẩm tra Rule Engine và đối soát dữ liệu thuế.');
    setIsScanningRules(true);
    try {
      if (activeProfile?.id) {
        await executeAudit();
      }
    } catch (err: unknown) {
      console.warn('Cảnh báo Audit:', err);
    }
  };

  const handleRuleEngineComplete = () => {
    setIsScanningRules(false);
    if (onProceedToStep3) {
      onProceedToStep3();
    }
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-800 antialiased selection:bg-emerald-100 selection:text-emerald-900 flex flex-col justify-between">
      <div>
        {/* 1. Header with Top identification and Stepper */}
        <StepHeader
          onLogoClick={onBackToDashboard}
          onSaveDraft={() => {
            toast.success('✓ Đã lưu nháp tiến độ quyết toán an toàn.');
            if (onBackToDashboard) onBackToDashboard();
          }}
          onHotlineClick={() => alert('Tổng đài hỗ trợ pháp lý TNCN: 1900 6868 (8:00 - 18:00)')}
          onStepClick={(step) => {
            if (step === 1 && onBackToStep1) onBackToStep1();
            if (step === 3) {
              handleStartRuleEngineCheck();
            }
            if (onStepClick) onStepClick(step);
          }}
        />

        {/* 2. Main Content Body */}
        <main className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Column (~65% width) */}
            <div className="lg:col-span-8 space-y-4">
              {/* Smart OCR Upload Box */}
              <OcrUploader
                onScanSuccess={handleOcrScanSuccess}
                onViewScan={(ext) => handleViewScan(undefined, ext)}
                onOpenMobileCamera={() => {
                  toast.info(
                    'Đồng bộ trực tiếp eTax Mobile đang được phát triển',
                    'Vui lòng chọn ảnh hoặc tệp PDF chứng từ từ thiết bị qua nút "Chọn file PDF/Ảnh từ máy tính".'
                  );
                }}
                onEditExtracted={handleOcrScanSuccess}
              />

              <UploadedDocumentsList
                isProfileLocked={isProfileLocked}
                onViewDocument={(doc: TaxDocumentDto) => {
                  setScanModalProps({
                    fileName: doc.fileName,
                    payerName: doc.extractedData?.issuer_name || '',
                    payerMst: doc.extractedData?.tax_code_issuer || '',
                    grossIncome: Number(doc.extractedData?.gross_income || 0),
                    taxWithheld: Number(doc.extractedData?.tax_deducted || 0),
                    fileUrl: doc.fileUrl,
                    mimeType: doc.mimeType,
                    documentId: doc.id,
                    extractedData: doc.extractedData
                  });
                  setIsViewScanOpen(true);
                }}
                onDocumentDeleted={(deletedDoc: TaxDocumentDto) => {
                  if (
                    lastUploadedResult?.documentId === deletedDoc.id ||
                    documents.length <= 1
                  ) {
                    setLastUploadedResult(null);
                  }
                  if (scanModalProps.documentId === deletedDoc.id) {
                    setIsViewScanOpen(false);
                    setScanModalProps({});
                  }
                }}
              />

              {/* Section: Danh mục nguồn thu nhập */}
              <div className="pt-1">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                  <div>
                    <h2 className="font-extrabold text-slate-900 text-sm tracking-tight">
                      Các nguồn thu nhập chịu thuế đã nhận
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Hệ thống đồng bộ trực tiếp từ PostgreSQL và phân loại tự động HĐLĐ lũy tiến và vãng lai khấu trừ 10%.
                    </p>
                  </div>

                  <span className="bg-slate-100 text-slate-600 border border-slate-200/80 text-xs font-bold px-2.5 py-1 rounded-full shrink-0 self-start sm:self-center">
                    {incomeSources.length} Nguồn thu nhập
                  </span>
                </div>

                {/* Empty State or Dynamic List of Cards */}
                {incomeSources.length === 0 ? (
                  <div className="py-12 px-6 border border-dashed border-slate-200 rounded-2xl bg-white shadow-2xs flex flex-col items-center justify-center text-center">
                    <div className="w-16 h-16 rounded-2xl bg-slate-100 border border-slate-200/80 flex items-center justify-center text-slate-400 mb-3 shadow-inner">
                      <Wallet className="w-8 h-8 stroke-[1.5]" />
                    </div>
                    <h4 className="font-bold text-slate-800 text-sm">
                      Chưa có nguồn thu nhập nào được ghi nhận
                    </h4>
                    <p className="text-xs text-slate-500 max-w-sm mt-1 mb-5 leading-relaxed">
                      Hãy tải lên chứng từ khấu trừ thuế TNCN hoặc bấm thêm nguồn thu nhập từ Hợp đồng lao động, vãng lai để hệ thống tính toán chi tiết.
                    </p>
                    {!isProfileLocked ? (
                      <button
                        type="button"
                        onClick={handleOpenAddManual}
                        className="bg-[#046a4e] hover:bg-[#03543e] active:scale-[0.99] text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer transition-all"
                      >
                        <Plus className="w-4 h-4" />
                        <span>+ Thêm nguồn thu nhập đầu tiên</span>
                      </button>
                    ) : (
                      <span className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-xl">
                        Hồ sơ kỳ này đã nộp chính thức — không thể chỉnh sửa
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {incomeSources.map((source) => (
                      <IncomeSourceItemCard
                        key={source.id}
                        source={source}
                        isReadOnly={isProfileLocked}
                        onEdit={handleOpenEdit}
                        onDelete={handleDeleteSource}
                        onViewScan={() => handleViewScan(source)}
                      />
                    ))}

                    {!isProfileLocked && (
                      <button
                        type="button"
                        onClick={handleOpenAddManual}
                        className="w-full bg-white hover:bg-slate-50 border-2 border-dashed border-slate-200 hover:border-emerald-400 text-slate-700 hover:text-[#046a4e] text-xs font-semibold py-3 px-4 rounded-2xl transition-all shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-4 h-4 text-[#046a4e]" />
                        <span>Thêm nguồn thu nhập thủ công (Hợp đồng khác / Cho thuê tài sản / Đầu tư vốn)</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Right Column (~35% width): Realtime Tax Calculation from DB */}
            <div className="lg:col-span-4">
              <RealtimeTaxSidebar
                onViewTaxFormula={() => setIsRuleEngineOpen(true)}
              />
            </div>
          </div>
        </main>
      </div>

      {/* 3. Bottom Navigation Footer */}
      <WizardFooter
        onBackStep={() => {
          if (onBackToStep1) onBackToStep1();
          else alert('Quay lại Bước 1: Khai báo người phụ thuộc');
        }}
        onNextStep={handleStartRuleEngineCheck}
      />

      {/* Modals */}
      <IncomeFormModal
        isOpen={isIncomeModalOpen}
        onClose={() => {
          setIsIncomeModalOpen(false);
          setEditingSource(null);
          setModalInitialData(null);
        }}
        initialData={modalInitialData}
        existingPersonalDeductionSources={existingPersonalDeductionSources}
        isReadOnly={isProfileLocked}
        onSave={handleSaveIncome}
      />

      <ViewScanModal
        isOpen={isViewScanOpen}
        onClose={() => setIsViewScanOpen(false)}
        {...scanModalProps}
      />

      <RuleEngineCheckModal
        isOpen={isRuleEngineOpen}
        onClose={() => setIsRuleEngineOpen(false)}
      />

      {/* 1.5s Intermediate Rule Engine Scanning Modal */}
      <RuleEngineScanningModal
        isOpen={isScanningRules}
        onComplete={handleRuleEngineComplete}
      />
    </div>
  );
};
