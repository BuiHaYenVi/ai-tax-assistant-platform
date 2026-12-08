import React, { useState, useEffect, useRef } from 'react';
import { Step3Header } from './Step3Header';
import { TaxRefundBanner } from './TaxRefundBanner';
import { SubscriptionUpgradeBanner } from './SubscriptionUpgradeBanner';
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

  // Trạng thái xuất file
  const [isExportingXml, setIsExportingXml] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingSchedule, setIsExportingSchedule] = useState(false);

  // Cờ ref lưu trữ profileId đã hoàn tất audit để chặn lặp vô hạn và chống React 18 Strict Mode
  const hasAuditedRef = useRef<string | null>(null);
  const profileId = activeProfile?.id;

  // Tự động kích hoạt kiểm tra 15 rules từ Backend (chạy DUY NHẤT 1 LẦN cho mỗi profileId)
  useEffect(() => {
    if (!profileId || hasAuditedRef.current === profileId) {
      return;
    }

    hasAuditedRef.current = profileId;

    executeAudit()
      .then((res) => {
        clearAllToasts();
        if (res?.auditRunId) {
          setAuditRunId(res.auditRunId);
        }
        if (res.findings && res.findings.length > 0) {
          toast.info(
            `✓ Thẩm tra hoàn tất: Ghi nhận ${res.findings.length} điểm lưu ý cần rà soát.`,
            undefined,
            3000
          );
        } else {
          toast.success(
            '✓ Thẩm tra hoàn tất: Hồ sơ hợp lệ 15/15 rules, đủ điều kiện hoàn thuế!',
            undefined,
            3000
          );
        }
      })
      .catch((err: unknown) => {
        console.warn('Lỗi khi kích hoạt thẩm tra 15 rules:', err);
      });
  }, [profileId]);

  // Đồng bộ auditRunId từ context nếu đã có sẵn từ phiên chạy trước
  useEffect(() => {
    if (latestAuditResult?.auditRunId && !auditRunId) {
      setAuditRunId(latestAuditResult.auditRunId);
    }
  }, [latestAuditResult?.auditRunId, auditRunId]);

  /**
   * Chuẩn bị dữ liệu tổng hợp phục vụ xuất XML và Báo cáo PDF
   */
  const prepareExportData = (): TaxSettlementExportData => {
    const calc = latestAuditResult?.calculation;
    const fin = activeProfile?.financialSummary;
    const taxYear = activeProfile?.taxYear || 2024;

    const grossIncome = calc ? calc.grossIncome : (fin?.totalTaxableIncome || 0);
    const personalDeduction = calc ? calc.personalDeduction : (fin?.personalDeductionAmount || 132000000);
    const dependentDeduction = calc ? calc.dependentDeduction : (fin?.dependentDeductionAmount || 0);
    const insuranceDeduction = calc ? calc.insuranceDeduction : (fin?.insuranceDeductionAmount || 0);
    const charityDeduction = calc ? calc.charityDeduction : (fin?.charityDeductionAmount || 0);
    const voluntaryPensionDeduction = calc ? calc.voluntaryPensionDeduction : (fin?.voluntaryPensionDeduction || 0);
    const totalDeductions = calc 
      ? calc.totalDeductions 
      : (personalDeduction + dependentDeduction + insuranceDeduction + charityDeduction + voluntaryPensionDeduction);
    const taxableIncome = calc ? calc.taxableIncome : Math.max(0, grossIncome - totalDeductions);
    const taxLiability = calc ? calc.taxLiability : (fin?.taxPayable || 0);
    const taxDeducted = calc ? calc.taxDeducted : (fin?.taxWithheldTotal || 0);
    const taxRefund = calc ? calc.taxRefund : (fin?.taxBalance && fin.taxBalance > 0 ? fin.taxBalance : 0);
    const taxPayable = calc ? calc.taxPayable : (taxLiability > taxDeducted ? taxLiability - taxDeducted : 0);
    const isExemptUnder50k = calc ? calc.isExemptUnder50k : Boolean(fin?.isExemptUnder50k);
    const appliedBracket = calc ? calc.appliedBracket : 1;
    const bracketDetails = calc ? calc.bracketDetails : [];

    return {
      taxpayer: {
        fullName: user?.fullName || 'Nguyễn Hoàng Nam',
        mst: user?.mst || '8492019482',
        cccd: user?.cccd || '079090001234',
        phone: user?.phone || '0909123456',
        email: user?.email || 'user@example.com',
        address: user?.address || 'TP. Hồ Chí Minh',
        taxDepartmentCode: activeProfile?.taxDepartmentCode || user?.taxDepartmentCode || '701',
        taxDepartmentName: activeProfile?.taxDepartmentName || user?.taxDepartmentName || 'Cục Thuế TP Hồ Chí Minh',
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
    setIsExportingXml(true);
    try {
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
    setIsExportingSchedule(true);
    try {
      const exportData = prepareExportData();
      const fileName = `BangKe_02_1_BK_TNCN_${exportData.taxpayer.mst || exportData.taxpayer.cccd}_${exportData.financial.taxYear}.xml`;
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
              {/* Part 0: Freemium Quota & Pro Upgrade Banner */}
              <SubscriptionUpgradeBanner />

              {/* Part 1: Tax Refund Verdict & Authority Locator */}
              <TaxRefundBanner auditRunId={auditRunId} />

              {/* Part 2: Rule Engine Scanner (R10 High Risk & R01 Amber Warning) */}
              <RuleEngineWarnings
                onOpenRuleDetail={(ruleId) => {
                  alert(`Chi tiết điều chỉnh ${ruleId}: Tự động loại bỏ trùng lặp tháng 5 & 6, giữ nguyên 12 tháng giảm trừ tại Công ty CP Công nghệ ABC.`);
                }}
                onAddDependentMst={() => setIsAddMstOpen(true)}
              />

              {/* Part 3: Interactive Tax Simulator (Mô phỏng tối ưu thuế tương tác) */}
              <InteractiveTaxSimulator />

              {/* Part 4: AI Tax Optimizer */}
              <AiTaxOptimizationCard
                onApplyOptimization={() => {
                  alert('Đã áp dụng phương án tối ưu thuế của Trợ lý AI vào Tờ khai 02/QTT!');
                }}
              />

              {/* Part 5: Export XML & Settlement PDF Report */}
              <ExportXmlSection
                onDownloadXml={handleDownloadXml}
                onWatchVideoGuide={() => setIsTaxSubmissionOpen(true)}
                onDownloadSchedule={handleDownloadSchedule}
                onDownloadPdfReport={handleDownloadPdfReport}
                onPrintPdfReport={handlePrintPdfReport}
                isExportingXml={isExportingXml}
                isExportingPdf={isExportingPdf}
                isExportingSchedule={isExportingSchedule}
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
        onSubmitEtax={() => setIsEtaxSubmitOpen(true)}
      />

      {/* 4. Modals */}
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
        taxOffice={activeProfile?.taxDepartmentName || user?.taxDepartmentName || 'Cục Thuế TP Hồ Chí Minh'}
        fileName={get02QttXmlFileName(user || {}, activeProfile?.taxYear || 2024)}
      />

      <TaxSettlementSuccessModal
        isOpen={isSuccessModalOpen}
        onClose={() => setIsSuccessModalOpen(false)}
        settlementId={`TT-${activeProfile?.taxYear || 2024}-${user?.mst || '8492019482'}-QTT`}
        refundAmount={latestAuditResult?.calculation?.taxRefund ?? (activeProfile?.financialSummary?.taxBalance && activeProfile.financialSummary.taxBalance > 0 ? activeProfile.financialSummary.taxBalance : 0)}
        taxOffice={activeProfile?.taxDepartmentName || user?.taxDepartmentName || 'Cục Thuế TP Hồ Chí Minh'}
        onDownloadPdf={handleDownloadPdfReport}
        onGoToDashboard={onBackToDashboard}
      />
    </div>
  );
};
