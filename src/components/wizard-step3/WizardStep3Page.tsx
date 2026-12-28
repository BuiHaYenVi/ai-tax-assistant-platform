import React, { useState, useEffect, useRef } from 'react';
import { Step3Header } from './Step3Header';
import { TaxRefundBanner } from './TaxRefundBanner';
import { RuleEngineWarnings } from './RuleEngineWarnings';
import { InteractiveTaxSimulator } from './InteractiveTaxSimulator';
import { AiTaxOptimizationCard } from './AiTaxOptimizationCard';
import { ExportXmlSection } from './ExportXmlSection';
import { TaxSummarySidebar } from './TaxSummarySidebar';
import { Step3Footer } from './Step3Footer';
import { useAuth } from '../../contexts/AuthContext';
import { useTaxFiling } from '../../contexts/TaxFilingContext';
import { useToast } from '../../contexts/ToastContext';
import { 
  AddDependentMstModal, 
  EtaxSubmissionModal, 
  TaxSubmissionModal,
  TaxSettlementSuccessModal 
} from './Step3Modals';
import type { TaxSettlementExportData } from '../../types/export.types';
import { build02QttXml, downloadXmlFile, get02QttXmlFileName } from '../../utils/xmlExporter';
import { printSettlementReport, downloadSettlementPdfFile, getSettlementPdfFileName } from '../../utils/pdfReportExporter';
import {
  resolveProfileObligation,
  resolvePersonalUnitRate,
  calculateEligibleDependentDeduction,
} from '../../utils/taxSettlementUtils';
import { adminApi } from '../../services/admin.api';

interface WizardStep3PageProps {
  onBackToStep2?: () => void;
  onGoToStep1?: () => void;
  onBackToDashboard?: () => void;
  onStepClick?: (step: number) => void;
}

export const WizardStep3Page: React.FC<WizardStep3PageProps> = ({
  onBackToStep2,
  onGoToStep1,
  onBackToDashboard,
  onStepClick
}) => {
  const { user } = useAuth();
  const { toast, clearAllToasts } = useToast();
  const { 
    activeProfile,
    selectedTaxYear,
    incomeSources, 
    dependents, 
    documents, 
    latestAuditResult, 
    executeAudit 
  } = useTaxFiling();

  const [isAddMstOpen, setIsAddMstOpen] = useState(false);
  const [isEtaxSubmitOpen, setIsEtaxSubmitOpen] = useState(false);
  const [isTaxSubmissionOpen, setIsTaxSubmissionOpen] = useState(false);
  const [isSuccessModalOpen, setIsSuccessModalOpen] = useState(false);
  const [auditRunId, setAuditRunId] = useState<string | null>(null);

  const [isExportingXml, setIsExportingXml] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingSchedule, setIsExportingSchedule] = useState(false);
  const [isRescanningAudit, setIsRescanningAudit] = useState(false);

  const hasAuditedRef = useRef<string | null>(null);
  const profileId = activeProfile?.id;
  const filingStatus = activeProfile?.filingStatus;
  const isProfileLocked = ['submitted', 'accepted', 'refund_processed'].includes(filingStatus || '');
  const activeFindings = latestAuditResult?.findings || [];
  const failedRuleCodes = activeFindings
    .filter((f) => String(f.status || '').toUpperCase() === 'FAILED')
    .map((f) => f.ruleCode);
  const warningRulesCount = activeFindings.filter(
    (f) => String(f.status || '').toUpperCase() === 'WARNING'
  ).length;
  const [dynamicPersonalMonthly, setDynamicPersonalMonthly] = useState<number>(15500000);
  const [dynamicDependentMonthly, setDynamicDependentMonthly] = useState<number>(6200000);
  const [dynamicExemptionThreshold, setDynamicExemptionThreshold] = useState<number>(50000);

  useEffect(() => {
    let isMounted = true;
    adminApi.getPublicSettings()
      .then((res) => {
        if (!isMounted || !res.success || !res.data) return;
        if (res.data.personalDeductionMonthly) {
          setDynamicPersonalMonthly(Number(res.data.personalDeductionMonthly));
        }
        if (res.data.dependentDeductionMonthly) {
          setDynamicDependentMonthly(Number(res.data.dependentDeductionMonthly));
        }
        if (res.data.exemptionThreshold !== undefined && res.data.exemptionThreshold !== null) {
          setDynamicExemptionThreshold(Number(res.data.exemptionThreshold));
        }
      })
      .catch((err) => {
        console.warn('[WizardStep3Page] Không thể nạp cấu hình tham số thuế công khai:', err);
      });
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const isImmutable = ['submitted', 'accepted', 'refund_processed'].includes(filingStatus || '');
    if (!profileId || isImmutable || hasAuditedRef.current === profileId) {
      return;
    }

    hasAuditedRef.current = profileId;

    executeAudit()
      .then((res) => {
        clearAllToasts();
        if (res?.auditRunId) {
          setAuditRunId(res.auditRunId);
        }
        const issueCount = (res.findings || []).filter((f) => {
          const s = String(f.status || '').toUpperCase();
          return s === 'FAILED' || s === 'WARNING';
        }).length;
        if (issueCount > 0) {
          toast.info(
            `✓ Thẩm tra hoàn tất: Ghi nhận ${issueCount} quy tắc vi phạm / cảnh báo cần rà soát.`,
            undefined,
            3500
          );
        } else {
          toast.success(
            '✓ Thẩm tra hoàn tất: Hồ sơ đạt chuẩn 15/15 quy tắc thẩm tra!',
            undefined,
            3000
          );
        }
      })
      .catch((err: unknown) => {
        console.warn('Lỗi khi kích hoạt thẩm tra 15 rules:', err);
      });
  }, [profileId, filingStatus]);

  const handleRescanAudit = async () => {
    if (!profileId || isRescanningAudit || isProfileLocked) return;
    setIsRescanningAudit(true);
    try {
      const res = await executeAudit();
      if (res?.auditRunId) {
        setAuditRunId(res.auditRunId);
      }
      const issueCount = (res.findings || []).filter((f) => {
        const s = String(f.status || '').toUpperCase();
        return s === 'FAILED' || s === 'WARNING';
      }).length;
      if (issueCount > 0) {
        toast.info(
          `✓ Đã quét lại: Ghi nhận ${issueCount} quy tắc vi phạm / cảnh báo cần rà soát.`,
          undefined,
          3500
        );
      } else {
        toast.success('✓ Đã quét lại: Hồ sơ đạt chuẩn 15/15 quy tắc thẩm tra!', undefined, 3000);
      }
    } catch (err: any) {
      toast.error('Không thể chạy lại thẩm tra 15 quy tắc.', err?.message || 'Vui lòng thử lại sau.');
    } finally {
      setIsRescanningAudit(false);
    }
  };

  useEffect(() => {
    setAuditRunId(latestAuditResult?.auditRunId || null);
  }, [profileId, latestAuditResult?.auditRunId]);

  const missingPersonalFields = React.useMemo(() => {
    const missing: string[] = [];
    if (!user?.fullName?.trim()) missing.push('Họ và tên');
    if (!user?.mst?.trim()) missing.push('Mã số thuế cá nhân');
    if (!user?.cccd?.trim()) missing.push('Số CCCD/CMND');
    if (!user?.phone?.trim()) missing.push('Số điện thoại');
    if (!user?.address?.trim()) missing.push('Địa chỉ cư trú');
    return missing;
  }, [user]);

  const notifyMissingPersonalInfoIfAny = () => {
    if (missingPersonalFields.length > 0) {
      toast.warning(
        'Hồ sơ cá nhân còn thiếu thông tin người nộp thuế',
        `Các trường đang trống (${missingPersonalFields.join(', ')}) sẽ được để trống trong tài liệu xuất ra.`,
        5000
      );
    }
  };

  /**
   * Chuẩn bị dữ liệu tổng hợp phục vụ xuất XML và Báo cáo PDF
   */
  const prepareExportData = (): TaxSettlementExportData => {
    const calc = latestAuditResult?.calculation;
    const fin = activeProfile?.financialSummary;
    const taxYear = activeProfile?.taxYear || new Date().getFullYear();

    const effectivePersonalYearly = resolvePersonalUnitRate(taxYear, dynamicPersonalMonthly) * 12;
    const depSummary = calculateEligibleDependentDeduction(
      dependents,
      taxYear,
      dynamicDependentMonthly,
      activeProfile?.id
    );

    const grossIncome = calc ? calc.grossIncome : (fin?.totalTaxableIncome || 0);
    const personalDeduction = calc ? calc.personalDeduction : (fin?.personalDeductionAmount ?? effectivePersonalYearly);
    const dependentDeduction = calc ? calc.dependentDeduction : (fin?.dependentDeductionAmount ?? depSummary.totalDeduction);
    const insuranceDeduction = calc ? calc.insuranceDeduction : (fin?.insuranceDeductionAmount || 0);
    const charityDeduction = calc ? calc.charityDeduction : (fin?.charityDeductionAmount || 0);
    const voluntaryPensionDeduction = calc ? calc.voluntaryPensionDeduction : (fin?.voluntaryPensionDeduction || 0);
    const totalDeductions = calc 
      ? calc.totalDeductions 
      : (personalDeduction + dependentDeduction + insuranceDeduction + charityDeduction + voluntaryPensionDeduction);
    const taxableIncome = calc ? calc.taxableIncome : Math.max(0, grossIncome - totalDeductions);
    const obligation = resolveProfileObligation(calc, fin);
    const taxLiability = obligation.taxLiability;
    const taxDeducted = obligation.taxDeducted;
    const taxRefund = obligation.taxRefund;
    const taxPayable = obligation.taxPayable;
    const isExemptUnder50k = obligation.isExemptUnder50k;
    const appliedBracket = calc ? calc.appliedBracket : 1;
    const bracketDetails = calc ? calc.bracketDetails : [];

    return {
      taxpayer: {
        fullName: user?.fullName?.trim() || '',
        mst: user?.mst?.trim() || '',
        cccd: user?.cccd?.trim() || '',
        phone: user?.phone?.trim() || '',
        email: user?.email?.trim() || '',
        address: user?.address?.trim() || '',
        taxDepartmentCode: activeProfile?.taxDepartmentCode || user?.taxDepartmentCode || '',
        taxDepartmentName: activeProfile?.taxDepartmentName || user?.taxDepartmentName || '',
      },
      financial: {
        taxYear,
        grossIncome,
        personalDeduction,
        dependentDeduction,
        insuranceDeduction,
        charityDeduction,
        voluntaryPensionDeduction,
        totalDeductions,
        taxableIncome,
        taxLiability,
        taxDeducted,
        taxRefund,
        taxPayable,
        isExemptUnder50k,
        exemptionThreshold: dynamicExemptionThreshold,
        appliedBracket,
        bracketDetails,
      },
      incomeSources,
      dependents,
      documents,
      findings: latestAuditResult?.findings || [],
      auditRunId,
      exportTimestamp: new Date().toISOString(),
    };
  };

  /**
   * Xử lý tải tệp tờ khai 02/QTT-TNCN chuẩn XML
   */
  const handleDownloadXml = () => {
    if (failedRuleCodes.length > 0) {
      toast.error(
        'Đang chặn xuất tờ khai XML chính thức',
        `Hồ sơ còn ${failedRuleCodes.length} quy tắc vi phạm (${failedRuleCodes.join(', ')}). Vui lòng khắc phục trước khi xuất XML.`,
        5000
      );
      return;
    }
    if (warningRulesCount > 0) {
      const confirmed = window.confirm(
        `Hồ sơ đang có ${warningRulesCount} cảnh báo cần lưu ý. Bạn có xác nhận vẫn tiếp tục xuất tờ khai XML 02/QTT-TNCN?`
      );
      if (!confirmed) return;
    }
    setIsExportingXml(true);
    try {
      notifyMissingPersonalInfoIfAny();
      const exportData = prepareExportData();
      const xmlContent = build02QttXml(exportData);
      const fileName = get02QttXmlFileName(exportData.taxpayer, exportData.financial.taxYear);

      downloadXmlFile(xmlContent, fileName);
      toast.success('✓ Đã xuất và tải về tờ khai 02/QTT-TNCN chuẩn XML thành công!', fileName, 4000);
      setIsTaxSubmissionOpen(true);
    } catch (err: unknown) {
      console.error('Lỗi khi xuất XML:', err);
      toast.error('Không thể xuất tệp XML tờ khai.', 'Vui lòng kiểm tra lại thông tin hồ sơ.');
    } finally {
      setIsExportingXml(false);
    }
  };

  /**
   * Xử lý xuất và tải trực tiếp tệp PDF Phiếu tổng hợp số liệu giải trình quyết toán thuế
   */
  const handleDownloadPdfReport = async () => {
    setIsExportingPdf(true);
    try {
      notifyMissingPersonalInfoIfAny();
      const exportData = prepareExportData();
      const fileName = getSettlementPdfFileName(exportData.taxpayer, exportData.financial.taxYear);

      // Tải trực tiếp file .pdf thật chuẩn A4
      await downloadSettlementPdfFile(exportData, fileName);

      toast.success('✓ Đã xuất và tải về Phiếu giải trình quyết toán thuế (.PDF) thành công!', fileName, 4000);
    } catch (err: unknown) {
      console.error('Lỗi khi xuất PDF giải trình:', err);
      const errorDetail = err instanceof Error ? err.message : 'Vui lòng kiểm tra lại thông tin hồ sơ.';
      toast.error('Không thể xuất báo cáo giải trình PDF.', errorDetail, 5000);
    } finally {
      setIsExportingPdf(false);
    }
  };

  /**
   * Xử lý mở xem trước và in ấn A4 Phiếu giải trình số liệu
   */
  const handlePrintPdfReport = () => {
    try {
      notifyMissingPersonalInfoIfAny();
      const exportData = prepareExportData();
      printSettlementReport(exportData);
      toast.info('Đang mở bản xem trước & in ấn A4 Phiếu giải trình...', undefined, 3000);
    } catch (err: unknown) {
      console.error('Lỗi khi mở bản in giải trình:', err);
      toast.error('Không thể mở bản xem trước giải trình.');
    }
  };

  /**
   * Xử lý tải Tờ Bảng kê đính kèm 02-1/BK-TNCN
   */
  const handleDownloadSchedule = () => {
    if (failedRuleCodes.length > 0) {
      toast.error(
        'Đang chặn xuất Bảng kê 02-1/BK-TNCN',
        `Vui lòng xử lý các lỗi vi phạm (${failedRuleCodes.join(', ')}) trước khi xuất file XML.`,
        5000
      );
      return;
    }
    if (warningRulesCount > 0) {
      const confirmed = window.confirm(
        `Hồ sơ đang có ${warningRulesCount} cảnh báo cần lưu ý. Bạn có xác nhận vẫn tiếp tục tải Bảng kê 02-1/BK-TNCN?`
      );
      if (!confirmed) return;
    }
    setIsExportingSchedule(true);
    try {
      notifyMissingPersonalInfoIfAny();
      const exportData = prepareExportData();
      const identifier = exportData.taxpayer.mst || exportData.taxpayer.cccd || 'CA_NHAN';
      const fileName = `BangKe_02_1_BK_TNCN_${identifier}_${exportData.financial.taxYear}.xml`;
      const xmlContent = build02QttXml(exportData);

      downloadXmlFile(xmlContent, fileName);
      toast.success('✓ Đã tải Bảng kê 02-1/BK-TNCN thành công!', fileName, 3500);
    } catch (err: unknown) {
      console.error('Lỗi khi tải bảng kê:', err);
      toast.error('Không thể tải Bảng kê 02-1/BK-TNCN.');
    } finally {
      setIsExportingSchedule(false);
    }
  };

  const handleOpenEtaxSubmission = () => {
    if (isProfileLocked) {
      toast.info('Hồ sơ đã được nộp chính thức', 'Trạng thái hồ sơ đã chốt khóa bất biến.');
      return;
    }
    if (failedRuleCodes.length > 0) {
      toast.error(
        'Chặn nộp tờ khai lên eTax',
        `Còn ${failedRuleCodes.length} quy tắc vi phạm nghiêm trọng (${failedRuleCodes.join(', ')}). Vui lòng khắc phục trước khi nộp.`,
        5000
      );
      return;
    }
    if (warningRulesCount > 0) {
      const confirmed = window.confirm(
        `Hồ sơ đang có ${warningRulesCount} cảnh báo cần lưu ý. Bạn đã kiểm tra kỹ và muốn tiếp tục mở xác nhận nộp tờ khai eTax?`
      );
      if (!confirmed) return;
    }
    setIsEtaxSubmitOpen(true);
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-800 antialiased selection:bg-emerald-100 selection:text-emerald-900 flex flex-col justify-between">
      <div>
        {/* 1. Top Header Bar & Stepper */}
        <Step3Header
          onLogoClick={onBackToDashboard}
          onSaveDraft={onBackToDashboard}
          onHotlineClick={() => alert('Hotline hỗ trợ pháp lý TNCN: 1900 6868')}
          onStepClick={(step) => {
            if (step === 1 && onGoToStep1) onGoToStep1();
            if (step === 2 && onBackToStep2) onBackToStep2();
            if (onStepClick) onStepClick(step);
          }}
        />

        {/* 2. Main Content Body */}
        <main className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Column (Main Results, Rules, AI Optimization, Export XML) ~65% */}
            <div className="lg:col-span-8 space-y-4">
              {isProfileLocked && (
                <div className="bg-emerald-50 border border-emerald-300 rounded-2xl p-4 text-xs text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
                  <div>
                    <strong className="block font-bold text-sm text-[#046a4e]">
                      Hồ sơ quyết toán năm {activeProfile?.taxYear || selectedTaxYear} đã được nộp chính thức (Đã khóa)
                    </strong>
                    <span className="text-[11px] text-emerald-800">
                      Trạng thái: {activeProfile?.filingStatus}
                      {activeProfile?.submissionAckCode ? ` • Mã giao dịch: ${activeProfile.submissionAckCode}` : ''}. Bạn chỉ có thể xem lại báo cáo thẩm tra và tải lưu trữ XML/PDF.
                    </span>
                  </div>
                </div>
              )}

              <TaxRefundBanner auditRunId={auditRunId} />

              <RuleEngineWarnings
                onGoToStep1={onGoToStep1}
                onGoToStep2={onBackToStep2}
                onAddDependentMst={() => setIsAddMstOpen(true)}
                onRescan={handleRescanAudit}
                isRescanning={isRescanningAudit}
                isReadOnly={isProfileLocked}
              />

              <InteractiveTaxSimulator />

              <AiTaxOptimizationCard
                onApplyOptimization={() => {
                  alert('Đã áp dụng phương án tối ưu thuế của Trợ lý AI vào Tờ khai 02/QTT!');
                }}
              />

              <ExportXmlSection
                onDownloadXml={handleDownloadXml}
                onWatchVideoGuide={() => setIsTaxSubmissionOpen(true)}
                onDownloadSchedule={handleDownloadSchedule}
                onDownloadPdfReport={handleDownloadPdfReport}
                onPrintPdfReport={handlePrintPdfReport}
                isExportingXml={isExportingXml}
                isExportingPdf={isExportingPdf}
                isExportingSchedule={isExportingSchedule}
                missingPersonalFields={missingPersonalFields}
                onUpdatePersonalInfo={onGoToStep1}
                failedRuleCodes={failedRuleCodes}
                warningRulesCount={warningRulesCount}
              />
            </div>

            {/* Right Column (Sidebar Summary & Legal Safety) ~35% */}
            <div className="lg:col-span-4">
              <TaxSummarySidebar />
            </div>
          </div>
        </main>
      </div>

      {/* 3. Footer */}
      <Step3Footer
        onBackStep={onBackToStep2}
        onSubmitEtax={handleOpenEtaxSubmission}
        isSubmitted={isProfileLocked}
        failedRulesCount={failedRuleCodes.length}
      />

      <AddDependentMstModal
        isOpen={isAddMstOpen}
        onClose={() => setIsAddMstOpen(false)}
      />

      <EtaxSubmissionModal
        isOpen={isEtaxSubmitOpen}
        onClose={() => setIsEtaxSubmitOpen(false)}
        onCompleteToDashboard={onBackToDashboard}
      />

      <TaxSubmissionModal
        isOpen={isTaxSubmissionOpen}
        onClose={() => setIsTaxSubmissionOpen(false)}
        taxOffice={activeProfile?.taxDepartmentName || user?.taxDepartmentName || ''}
        fileName={get02QttXmlFileName(user || {}, activeProfile?.taxYear || selectedTaxYear || new Date().getFullYear())}
        onDownloadXml={handleDownloadXml}
      />

      <TaxSettlementSuccessModal
        isOpen={isSuccessModalOpen}
        onClose={() => setIsSuccessModalOpen(false)}
        settlementId={`TT-${activeProfile?.taxYear || selectedTaxYear || new Date().getFullYear()}-${user?.mst || user?.cccd || 'CA_NHAN'}-QTT`}
        refundAmount={resolveProfileObligation(latestAuditResult?.calculation, activeProfile?.financialSummary).taxRefund}
        taxOffice={activeProfile?.taxDepartmentName || user?.taxDepartmentName || ''}
        onDownloadPdf={handleDownloadPdfReport}
        onGoToDashboard={onBackToDashboard}
      />
    </div>
  );
};
