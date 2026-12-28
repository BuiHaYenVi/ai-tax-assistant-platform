import React, { useState } from 'react';
import { TaxForecastBanner } from './TaxForecastBanner';
import { IncomeStreamList } from './IncomeStreamList';
import { DocumentUploadBox } from './DocumentUploadBox';
import { DeadlineWidget } from './DeadlineWidget';
import { RiskAlertWidget } from './RiskAlertWidget';
import { AiAssistantWidget, type AiPrompt } from './AiAssistantWidget';
import { FooterTrustBadges } from './FooterTrustBadges';
import { 
  CalculationFormulaModal, 
  FixRiskModal, 
  AiChatModal 
} from './ForecastModals';
import { IncomeFormModal, type IncomeFormData } from '../modals/IncomeFormModal';
import { useTaxFiling } from '../../contexts/TaxFilingContext';
import { useToast } from '../../contexts/ToastContext';
import { resolveProfileObligation } from '../../utils/taxSettlementUtils';
import type { IncomeSourceDto } from '../../types/business.types';

interface TaxForecastPageProps {
  onNavigateToDashboard?: () => void;
  onNavigateToStep1?: () => void;
  onNavigateToStep2?: () => void;
  onNavigateToStep3?: () => void;
  onNavigateToChatbot?: () => void;
}

export const TaxForecastPage: React.FC<TaxForecastPageProps> = ({ 
  onNavigateToDashboard: _onNavigateToDashboard,
  onNavigateToStep1,
  onNavigateToStep2,
  onNavigateToStep3,
  onNavigateToChatbot
}) => {
  const { toast } = useToast();
  const {
    activeProfile,
    selectedTaxYear,
    incomeSources,
    dependents,
    latestAuditResult,
    createNewProfile,
    addIncomeSource,
    executeAudit
  } = useTaxFiling();

  // Modals state
  const [isFormulaModalOpen, setIsFormulaModalOpen] = useState(false);
  const [isRiskModalOpen, setIsRiskModalOpen] = useState(false);
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [isAddIncomeOpen, setIsAddIncomeOpen] = useState(false);
  const [aiQuestion, setAiQuestion] = useState('');

  // 1. Tính toán số liệu thực tế từ incomeSources và latestAuditResult
  const totalIncomeRecorded = incomeSources.reduce(
    (sum, s) => sum + Number(s.totalTaxableIncome || s.totalIncomeGross || 0),
    0
  );

  const totalTaxWithheld = incomeSources.reduce(
    (sum, s) => sum + Number(s.taxWithheld || 0),
    0
  );

  const calc = latestAuditResult?.calculation;
  const financial = activeProfile?.financialSummary;

  const obligation = resolveProfileObligation(calc, financial);
  const estimatedRefund = obligation.taxRefund;
  const realTaxPayable = obligation.taxLiability;

  const isAudited = Boolean(latestAuditResult?.auditRunId);

  const handleSelectAiPrompt = (prompt: AiPrompt) => {
    setAiQuestion(prompt.question);
    setIsAiModalOpen(true);
  };

  const handleSaveIncome = async (data: IncomeFormData) => {
    try {
      let targetProfileId = activeProfile?.id;
      if (!targetProfileId) {
        const created = await createNewProfile(selectedTaxYear || 2025, '105', 'Cục Thuế TP Hồ Chí Minh');
        targetProfileId = created.id;
      }

      const category = data.category === 'labor'
        ? 'salary_contract'
        : data.category === 'freelance'
          ? 'freelance_10pct'
          : 'other';
      const workingMonthsCount = Math.min(12, Math.max(1, Number(data.monthsWorked || 12)));

      await addIncomeSource({
        profileId: targetProfileId,
        category,
        payerName: data.companyName || 'Công ty chi trả thu nhập',
        payerMst: data.taxCode || '0300123456',
        workingMonthsCount,
        periodStartDate: data.periodStartDate,
        periodEndDate: data.periodEndDate,
        isActiveInDecember: data.isActiveInDecember,
        totalIncomeGross: data.totalIncome,
        totalTaxableIncome: data.totalIncome,
        taxWithheld: data.taxWithheld,
        insuranceDeduction: data.insuranceDeduction || 0,
        applyPersonalDeduction: data.applyPersonalDeduction,
        personalDeductionMonths: data.applyPersonalDeduction ? workingMonthsCount : 0,
      });

      setIsAddIncomeOpen(false);
      toast.success('✓ Đã thêm nguồn thu nhập chịu thuế mới.', `${data.companyName} (${new Intl.NumberFormat('vi-VN').format(data.totalIncome)} VNĐ)`);
    } catch {
      toast.error('Không thể lưu nguồn thu nhập. Vui lòng kiểm tra lại kết nối!');
    }
  };

  const handleStartSettlement = () => {
    if (onNavigateToStep3) {
      onNavigateToStep3();
    } else if (onNavigateToStep1) {
      onNavigateToStep1();
    } else {
      alert('Chuyển hướng đến Bước 1 kê khai quyết toán...');
    }
  };

  return (
    <div className="space-y-5">
      {/* Hero Forecast Card */}
      <TaxForecastBanner
        taxYear={activeProfile?.taxYear || 2025}
        taxPeriod={activeProfile?.periodTitle || `Kỳ quyết toán năm ${activeProfile?.taxYear || 2025}`}
        estimatedRefund={estimatedRefund}
        realTaxPayable={realTaxPayable}
        totalIncomeRecorded={totalIncomeRecorded}
        totalTaxWithheld={totalTaxWithheld}
        sourcesCount={incomeSources.length}
        isAudited={isAudited}
        onStartSettlement={handleStartSettlement}
        onViewFormula={() => setIsFormulaModalOpen(true)}
        onOpenEtaxPortal={() => {
          alert('Đang kết nối cổng Dịch vụ công Quốc gia & eTax Mobile...');
        }}
      />

      {/* 2-Column Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column (Nguồn thu nhập & Upload - ~65% width) */}
        <div className="lg:col-span-8 space-y-4">
          <IncomeStreamList
            incomeSources={incomeSources}
            onAddIncomeClick={() => setIsAddIncomeOpen(true)}
            onUploadRequiredClick={(item: IncomeSourceDto) => {
              if (onNavigateToStep2) onNavigateToStep2();
              else alert(`Tải lên chứng từ bổ sung cho nguồn: ${item.payerName}`);
            }}
            onViewXmlClick={(item: IncomeSourceDto) => {
              alert(`Chứng từ điện tử e-Chungtu: ${item.payerName}\nMST: ${item.payerMst || 'Chưa có'}\nTổng thu nhập: ${new Intl.NumberFormat('vi-VN').format(item.totalIncomeGross)} đ\nThuế đã khấu trừ: ${new Intl.NumberFormat('vi-VN').format(item.taxWithheld)} đ`);
            }}
          />

          {/* Drag & Drop Upload Zone */}
          <DocumentUploadBox
            onFileSelect={(file) => {
              toast.info(`Đã tiếp nhận tệp chứng từ: ${file.name}`);
              if (onNavigateToStep2) onNavigateToStep2();
            }}
            onSyncEtaxMobile={() => {
              alert('Đang gửi yêu cầu đồng bộ eTax Mobile Tổng cục Thuế...');
            }}
          />
        </div>

        {/* Right Column (Widgets: Deadline, Risk Alert, AI Assistant - ~35% width) */}
        <div className="lg:col-span-4 space-y-4">
          {/* Widget 1: Deadline Counter */}
          <DeadlineWidget
            onOpenGuide={() => {
              if (onNavigateToStep3) onNavigateToStep3();
              else alert('Mở cẩm nang hướng dẫn quyết toán nhanh trong 15 phút');
            }}
          />

          {/* Widget 2: Risk Alert Rule Engine */}
          <RiskAlertWidget
            findings={latestAuditResult?.findings}
            incomeSourcesCount={incomeSources.length}
            dependentsCount={dependents.length}
            onFixRisk={() => {
              if (latestAuditResult?.findings && latestAuditResult.findings.length > 0) {
                if (onNavigateToStep3) onNavigateToStep3();
                else setIsRiskModalOpen(true);
              } else {
                executeAudit()
                  .then(() => toast.success('✓ Đã chạy Rule Engine kiểm tra 15 quy tắc thành công!'))
                  .catch(() => toast.error('Lỗi khi kích hoạt thẩm tra 15 rules.'));
              }
            }}
          />

          {/* Widget 3: Mini AI Chatbot */}
          <AiAssistantWidget
            onSelectPrompt={handleSelectAiPrompt}
            onOpenFullChat={() => {
              if (onNavigateToChatbot) {
                onNavigateToChatbot();
              } else {
                setAiQuestion('');
                setIsAiModalOpen(true);
              }
            }}
          />
        </div>
      </div>

      {/* 3. Footer Trust Badges & Copyright */}
      <FooterTrustBadges />

      {/* Interactive Modals */}
      <CalculationFormulaModal
        isOpen={isFormulaModalOpen}
        onClose={() => setIsFormulaModalOpen(false)}
      />

      <FixRiskModal
        isOpen={isRiskModalOpen}
        onClose={() => setIsRiskModalOpen(false)}
      />

      <AiChatModal
        isOpen={isAiModalOpen}
        onClose={() => setIsAiModalOpen(false)}
        initialQuestion={aiQuestion}
      />

      <IncomeFormModal
        isOpen={isAddIncomeOpen}
        onClose={() => setIsAddIncomeOpen(false)}
        onSave={handleSaveIncome}
      />
    </div>
  );
};
