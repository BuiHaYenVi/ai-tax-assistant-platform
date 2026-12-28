import React, { useState, useMemo, useEffect } from 'react';
import { Step1Header } from './Step1Header';
import { PersonalTaxpayerCard } from './PersonalTaxpayerCard';
import { DependentListCard } from './DependentListCard';
import { DeductionSummarySidebar } from './DeductionSummarySidebar';
import { LegalNoticeSidebar } from './LegalNoticeSidebar';
import { Step1Footer } from './Step1Footer';
import { DependentModal } from './Step1Modals';
import { adminApi } from '../../services/admin.api';
import { useAuth } from '../../contexts/AuthContext';
import { useTaxFiling } from '../../contexts/TaxFilingContext';
import { useToast } from '../../contexts/ToastContext';
import {
  resolveDependentUnitRate,
  resolvePersonalUnitRate,
  calculateEligibleDependentDeduction,
} from '../../utils/taxSettlementUtils';
import type { PersonalTaxpayer, Dependent } from '../../data/mockWizardStep1';
import type { CreateDependentDto } from '../../types/business.types';

interface WizardStep1PageProps {
  onProceedToStep2?: () => void;
  onBackDashboard?: () => void;
  onStepClick?: (step: number) => void;
}

export const WizardStep1Page: React.FC<WizardStep1PageProps> = ({
  onProceedToStep2,
  onBackDashboard,
  onStepClick
}) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const { 
    activeProfile, 
    selectedTaxYear,
    profilesList,
    selectActiveProfile,
    dependents: apiDependents,
    incomeSources,
    addDependent,
    updateDependent,
    removeDependent,
    createNewProfile,
    updateActiveProfile,
  } = useTaxFiling();

  const isProfileLocked = ['submitted', 'accepted', 'refund_processed'].includes(
    activeProfile?.filingStatus || ''
  );

  const [taxpayer, setTaxpayer] = useState<PersonalTaxpayer>(() => {
    let savedLocal: any = null;
    try {
      const raw = localStorage.getItem('thutra_user_profile');
      if (raw) savedLocal = JSON.parse(raw);
    } catch {}

    return {
      fullName: user?.fullName || savedLocal?.fullName || 'Người nộp thuế',
      cccd: user?.cccd || savedLocal?.cccd || savedLocal?.idCard || '079090001234',
      mst: user?.mst || savedLocal?.mst || '8492019482',
      taxOffice: user?.taxDepartmentName || savedLocal?.taxDepartment || 'Cục Thuế TP Hồ Chí Minh',
      email: user?.email || savedLocal?.email || 'user@example.com',
      phone: user?.phone || savedLocal?.phone || '0909123456',
      address: user?.address || savedLocal?.address || 'TP. Hồ Chí Minh',
      isVerifiedVNeID: user?.isVneidVerified ?? true,
      personalDeductionPerMonth: 11000000,
      personalDeductionMonths: 12,
      totalPersonalDeduction: 132000000
    };
  });

  // Tự động đồng bộ thông tin người nộp thuế từ AuthContext / Profile khi user thay đổi
  useEffect(() => {
    if (user) {
      setTaxpayer((prev) => ({
        ...prev,
        fullName: user.fullName || prev.fullName,
        cccd: user.cccd || prev.cccd,
        mst: user.mst || prev.mst,
        taxOffice: user.taxDepartmentName || prev.taxOffice,
        email: user.email || prev.email,
        phone: user.phone || prev.phone,
        address: user.address || prev.address,
        isVerifiedVNeID: user.isVneidVerified ?? prev.isVerifiedVNeID,
      }));
    }
  }, [user]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDependent, setEditingDependent] = useState<Dependent | null>(null);
  const [publicRates, setPublicRates] = useState<{
    personalMonthly: number;
    dependentMonthly: number;
  }>({
    personalMonthly: 15500000,
    dependentMonthly: 6200000,
  });

  useEffect(() => {
    let isMounted = true;
    adminApi.getPublicSettings()
      .then((res) => {
        if (isMounted && res.success && res.data) {
          setPublicRates({
            personalMonthly: Number(res.data.personalDeductionMonthly) || 15500000,
            dependentMonthly: Number(res.data.dependentDeductionMonthly) || 6200000,
          });
        }
      })
      .catch((err) => {
        console.warn('[WizardStep1Page] Không thể tải cấu hình mức giảm trừ NPT:', err);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const currentTaxYear = Number(activeProfile?.taxYear || selectedTaxYear || new Date().getFullYear());
  const personalMonthlyRate = resolvePersonalUnitRate(currentTaxYear, publicRates.personalMonthly);
  const dependentMonthlyRate = resolveDependentUnitRate(currentTaxYear, publicRates.dependentMonthly);
  const personalYearlyRate = personalMonthlyRate * 12;

  const mapRelationToType = (relationText?: string): 'mother' | 'father' | 'child_under_18' | 'child_over_18_student' | 'disabled_relative' | 'spouse' | 'other' => {
    if (!relationText) return 'child_under_18';
    const lower = relationText.toLowerCase();
    if (['mother', 'father', 'child_under_18', 'child_over_18_student', 'spouse', 'disabled_relative', 'other'].includes(lower)) {
      return lower as any;
    }
    if (lower.includes('mẹ') || lower.includes('me')) return 'mother';
    if (lower.includes('cha') || lower.includes('bố') || lower.includes('ba')) return 'father';
    if (lower.includes('đh') || lower.includes('dh') || (lower.includes('con') && (lower.includes('18') || lower.includes('đang học')) && !lower.includes('dưới'))) {
      return 'child_over_18_student';
    }
    if (lower.includes('con')) return 'child_under_18';
    if (lower.includes('vợ') || lower.includes('chồng')) return 'spouse';
    if (lower.includes('tàn tật') || lower.includes('khuyết tật')) return 'disabled_relative';
    return 'other';
  };

  const uiDependents: Dependent[] = useMemo(() => {
    return apiDependents.map((d, index) => {
      const clampedMonths = Math.min(12, Math.max(0, Number(d.monthsApplied ?? 0)));
      return {
        id: d.id,
        index: index + 1,
        title: `Người phụ thuộc #${index + 1}: ${d.fullName}`,
        fullName: d.fullName,
        relation: d.relationTitle || (d.relationType === 'child_under_18' ? 'Con dưới 18 tuổi' : 'Người phụ thuộc hợp pháp'),
        relationType: d.relationType,
        cccd: d.cccd || 'Chưa cung cấp',
        birthDate: d.dateOfBirth || 'Chưa cung cấp',
        mst: d.mst || '',
        hasMst: Boolean(d.mst),
        isValidCqt: d.isValidCqt !== false,
        startMonth: d.startMonth || `${currentTaxYear}-01`,
        endMonth: d.endMonth || `${currentTaxYear}-12`,
        monthsApplied: clampedMonths,
        monthlyDeduction: dependentMonthlyRate,
        totalDeduction: clampedMonths * dependentMonthlyRate,
        commitmentChecked: d.commitmentChecked !== false,
      };
    });
  }, [apiDependents, dependentMonthlyRate, currentTaxYear]);

  const dependentSummary = useMemo(
    () =>
      calculateEligibleDependentDeduction(
        apiDependents,
        currentTaxYear,
        publicRates.dependentMonthly,
        activeProfile?.id
      ),
    [apiDependents, currentTaxYear, publicRates.dependentMonthly, activeProfile?.id]
  );
  const totalDependentDeduction = dependentSummary.totalDeduction;

  const handleTaxpayerChange = (field: keyof PersonalTaxpayer, value: string) => {
    setTaxpayer((prev) => ({
      ...prev,
      [field]: value
    }));
  };

  const ensureProfileId = async (): Promise<string> => {
    if (activeProfile?.id) return activeProfile.id;
    const fallbackYear = Number(selectedTaxYear || new Date().getFullYear());
    if (profilesList && profilesList.length > 0) {
      const match = profilesList.find((p) => Number(p.taxYear) === fallbackYear) || profilesList[0];
      await selectActiveProfile(match.id);
      return match.id;
    }
    const created = await createNewProfile(fallbackYear, '105', 'Cục Thuế TP Hồ Chí Minh');
    return created.id;
  };

  const normalizePeriodMonth = (rawMonth: string | undefined, taxYear: number, fallbackSuffix: string): string => {
    if (rawMonth && /^\d{4}-\d{2}$/.test(rawMonth)) {
      const mNum = Math.min(12, Math.max(1, Number(rawMonth.slice(5, 7)) || 1));
      return `${taxYear}-${String(mNum).padStart(2, '0')}`;
    }
    if (rawMonth && /^\d{2}\/\d{4}$/.test(rawMonth)) {
      const mNum = Math.min(12, Math.max(1, Number(rawMonth.slice(0, 2)) || 1));
      return `${taxYear}-${String(mNum).padStart(2, '0')}`;
    }
    return `${taxYear}-${fallbackSuffix}`;
  };

  const handleSaveDependent = async (depData: Partial<Dependent>) => {
    if (isProfileLocked) {
      toast.error('Hồ sơ đã khóa chỉnh sửa', 'Hồ sơ kỳ này đã nộp hoặc tiếp nhận chính thức.');
      return;
    }
    const rawCccdDigits = (depData.cccd || '').replace(/\D/g, '');
    if (rawCccdDigits.length !== 12) {
      toast.error('Thiếu hoặc sai định dạng CCCD', 'Vui lòng nhập đúng 12 chữ số CCCD của người phụ thuộc.');
      return;
    }
    try {
      const profileId = await ensureProfileId();
      const currentYear = Number(activeProfile?.taxYear || selectedTaxYear || new Date().getFullYear());
      const startMonth = normalizePeriodMonth(depData.startMonth, currentYear, '01');
      const rawEndMonth = normalizePeriodMonth(depData.endMonth, currentYear, '12');
      const sNum = Number(startMonth.slice(5, 7)) || 1;
      const eNum = Math.max(sNum, Number(rawEndMonth.slice(5, 7)) || 12);
      const endMonth = `${currentYear}-${String(eNum).padStart(2, '0')}`;
      const rangeMonths = eNum - sNum + 1;
      const monthsApplied =
        Number(depData.monthsApplied) >= 1 && Number(depData.monthsApplied) <= 12
          ? Number(depData.monthsApplied)
          : rangeMonths;

      const relationType = mapRelationToType(depData.relationType || depData.relation);
      const relationTitle = depData.relation || 'Người phụ thuộc';

      if (editingDependent?.id) {
        await updateDependent(editingDependent.id, {
          fullName: (depData.fullName || editingDependent.fullName).trim(),
          relationType,
          relationTitle,
          cccd: rawCccdDigits,
          mst: depData.mst?.trim() || undefined,
          dateOfBirth: depData.birthDate || undefined,
          startMonth,
          endMonth,
          monthsApplied,
          commitmentChecked: depData.commitmentChecked,
        });
        toast.success('✓ Cập nhật thông tin người phụ thuộc thành công.');
      } else {
        const payload: CreateDependentDto = {
          profileId,
          fullName: (depData.fullName || 'Người phụ thuộc mới').trim(),
          relationType,
          relationTitle,
          cccd: rawCccdDigits,
          mst: depData.mst?.trim() || undefined,
          dateOfBirth: depData.birthDate || undefined,
          startMonth,
          endMonth,
          monthsApplied,
          commitmentChecked: depData.commitmentChecked !== undefined ? depData.commitmentChecked : true,
        };

        await addDependent(payload);
        toast.success('✓ Thêm người phụ thuộc thành công! Đã cập nhật mức giảm trừ gia cảnh.');
      }
      setEditingDependent(null);
      setIsModalOpen(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể lưu người phụ thuộc. Vui lòng kiểm tra lại thông tin!';
      toast.error(msg);
    }
  };

  const handleDeleteDependent = async (id: string) => {
    if (isProfileLocked) {
      toast.error('Hồ sơ đã khóa chỉnh sửa', 'Hồ sơ kỳ này đã nộp hoặc tiếp nhận chính thức.');
      return;
    }
    if (window.confirm('Bạn có chắc chắn muốn xóa người phụ thuộc này khỏi hồ sơ?')) {
      try {
        await removeDependent(id);
        toast.success('✓ Xóa thông tin người phụ thuộc thành công.');
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Không thể xóa người phụ thuộc.';
        toast.error(msg);
      }
    }
  };

  const handleToggleCommitment = async (id: string) => {
    if (isProfileLocked) return;
    const target = uiDependents.find((d) => d.id === id);
    if (!target) return;
    try {
      await updateDependent(id, { commitmentChecked: !target.commitmentChecked });
      toast.success('Đã cập nhật trạng thái cam kết người phụ thuộc.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể cập nhật cam kết.';
      toast.error(msg);
    }
  };

  const handleToggleAuthorizedFinalization = async (next: boolean) => {
    if (isProfileLocked) return;
    try {
      await ensureProfileId();
      await updateActiveProfile({ isAuthorizedFinalization: next });
      toast.success(
        next
          ? 'Đã bật ủy quyền quyết toán thuế tại tổ chức chi trả.'
          : 'Đã chuyển sang tự quyết toán trực tiếp (Mẫu 02/QTT-TNCN).'
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể cập nhật trạng thái ủy quyền.';
      toast.error(msg);
    }
  };

  const handleQuickAdd = async (fullName: string, relation: string) => {
    if (isProfileLocked) {
      toast.error('Hồ sơ đã khóa chỉnh sửa', 'Hồ sơ kỳ này đã nộp hoặc tiếp nhận chính thức.');
      return;
    }
    handleOpenAddModalWithPrefill(fullName, relation);
    toast.info('Vui lòng nhập đủ 12 số CCCD người phụ thuộc để hoàn tất lưu hồ sơ.');
  };

  const handleOpenAddModalWithPrefill = (prefillName?: string, prefillRelation?: string) => {
    if (isProfileLocked) {
      toast.error('Hồ sơ đã khóa chỉnh sửa', 'Hồ sơ kỳ này đã nộp hoặc tiếp nhận chính thức.');
      return;
    }
    if (prefillName) {
      setEditingDependent({
        id: '',
        index: uiDependents.length + 1,
        title: `Người phụ thuộc: ${prefillName}`,
        fullName: prefillName,
        relation: prefillRelation || 'Con dưới 18 tuổi',
        relationType: mapRelationToType(prefillRelation),
        cccd: '',
        birthDate: '',
        mst: '',
        hasMst: false,
        isValidCqt: true,
        startMonth: `${currentTaxYear}-01`,
        endMonth: `${currentTaxYear}-12`,
        monthsApplied: 12,
        monthlyDeduction: dependentMonthlyRate,
        totalDeduction: dependentMonthlyRate * 12,
        commitmentChecked: true,
      });
    } else {
      setEditingDependent(null);
    }
    setIsModalOpen(true);
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-800 antialiased selection:bg-emerald-100 selection:text-emerald-900 flex flex-col justify-between">
      <div>
        {/* 1. Top Header & Stepper */}
        <Step1Header
          dependentCount={uiDependents.length}
          onLogoClick={onBackDashboard}
          onSaveDraft={onBackDashboard}
          onHotlineClick={() => alert('Hotline hỗ trợ pháp lý TNCN: 1900 6886')}
          onStepClick={(step) => {
            if (step === 2 && onProceedToStep2) onProceedToStep2();
            if (onStepClick) onStepClick(step);
          }}
        />

        {/* 2. Main Content Body */}
        <main className="max-w-[1536px] w-full mx-auto px-4 sm:px-6 py-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Column: Personal Taxpayer & Dependents (~68%) */}
            <div className="lg:col-span-8 space-y-4">
              <PersonalTaxpayerCard
                taxpayer={taxpayer}
                taxYear={currentTaxYear}
                personalMonthlyRate={personalMonthlyRate}
                isAuthorizedFinalization={Boolean(activeProfile?.isAuthorizedFinalization)}
                isReadOnly={isProfileLocked}
                incomeSourcesCount={incomeSources.length}
                onToggleAuthorizedFinalization={handleToggleAuthorizedFinalization}
                onChangeTaxpayer={handleTaxpayerChange}
              />

              <DependentListCard
                dependents={uiDependents}
                dependentMonthlyRate={dependentMonthlyRate}
                taxYear={currentTaxYear}
                isReadOnly={isProfileLocked}
                onOpenAddModal={() => {
                  if (isProfileLocked) return;
                  setEditingDependent(null);
                  setIsModalOpen(true);
                }}
                onEditDependent={(dep) => {
                  if (isProfileLocked) return;
                  setEditingDependent(dep);
                  setIsModalOpen(true);
                }}
                onDeleteDependent={handleDeleteDependent}
                onToggleCommitment={handleToggleCommitment}
                onQuickAdd={handleQuickAdd}
                onOpenModalWithPrefill={handleOpenAddModalWithPrefill}
              />
            </div>

            {/* Right Column: Deduction Summary & Legal Notices (~32%) */}
            <div className="lg:col-span-4 space-y-4">
              {/* Card 1: Tóm tắt Mức Giảm trừ Dự kiến */}
              <DeductionSummarySidebar
                personalDeduction={personalYearlyRate}
                dependentDeduction={totalDependentDeduction}
                dependentCount={dependentSummary.eligibleDependents.length}
                totalMonths={dependentSummary.totalMonths}
                dependentMonthlyRate={dependentMonthlyRate}
              />

              {/* Card 2: Điều kiện & Căn cứ Pháp lý */}
              <LegalNoticeSidebar />
            </div>
          </div>
        </main>
      </div>

      {/* 3. Bottom Sticky Action Bar */}
      <Step1Footer
        onBackDashboard={onBackDashboard}
        onProceedToStep2={() => {
          toast.success('✓ Đã lưu dữ liệu Bước 1 và chuyển tiếp sang kê khai nguồn thu nhập.');
          if (onProceedToStep2) onProceedToStep2();
        }}
      />

      {/* 4. Modal Add/Edit Dependent */}
      <DependentModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingDependent(null);
        }}
        onSave={handleSaveDependent}
        initialData={editingDependent}
      />
    </div>
  );
};
