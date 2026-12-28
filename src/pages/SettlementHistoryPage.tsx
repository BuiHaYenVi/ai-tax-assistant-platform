import React, { useState, useMemo, useEffect } from 'react';
import { 
  History, 
  ArrowRight, 
  Download, 
  FileText, 
  FileCode, 
  CheckCircle2, 
  Clock, 
  Building2, 
  AlertCircle, 
  ChevronRight,
  ShieldCheck,
  Search,
  DollarSign,
  Calendar,
  CreditCard,
  Eye,
  X,
  BookOpen,
  Info
} from 'lucide-react';
import type { ScreenType } from '../App';
import { useAuth } from '../contexts/AuthContext';
import { useTaxFiling } from '../contexts/TaxFilingContext';
import { useToast } from '../contexts/ToastContext';
import { adminApi } from '../services/admin.api';
import { profileApi } from '../services/profile.api';
import { taxDeclarationApi } from '../services/tax-declaration.api';
import { documentApi } from '../services/document.api';
import { auditApi } from '../services/audit.api';
import { cleanPayerName, build02QttXml, downloadXmlFile, get02QttXmlFileName } from '../utils/xmlExporter';
import { printSettlementReport, downloadSettlementPdfFile, getSettlementPdfFileName } from '../utils/pdfReportExporter';
import {
  resolveProfileObligation,
  resolvePersonalUnitRate,
} from '../utils/taxSettlementUtils';
import type { TaxSettlementExportData } from '../types/export.types';
import type { AuditRunResultDto, DependentDto, IncomeSourceDto, TaxDocumentDto } from '../types/business.types';

interface SettlementHistoryPageProps {
  onNavigate?: (screen: ScreenType) => void;
  onNavigateToDashboard?: () => void;
  onNavigateToWizard2?: () => void;
}

export interface SettlementRecord {
  id: string;
  year: number;
  title: string;
  status: 'draft' | 'submitted' | 'completed_refunded' | 'authorized_company';
  statusBadge: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
  declarationCode: string;
  taxOffice: string;
  companyName?: string;
  companyMst?: string;
  submissionDate?: string;
  disbursementDate?: string;
  totalTaxableIncome: number;
  taxWithheld: number;
  actualTaxDue: number;
  refundAmount: number;
  payableAmount?: number;
  bankAccount?: string;
  xmlFileName?: string;
  receiptFileName?: string;
  summaryNote: string;
  isRealProfile: boolean;
  isReference?: boolean;
  filingStatus?: string;
  canExportOfficial?: boolean;
  stepsTimeline: {
    name: string;
    date: string;
    done: boolean;
  }[];
}

const samplePriorYearRecords: SettlementRecord[] = [
  {
    id: 'SETTLE-2023-REF',
    year: 2023,
    title: 'Hồ sơ Quyết toán Thuế TNCN Kỳ tính thuế 2023',
    status: 'completed_refunded',
    statusBadge: 'Đã quyết toán thành công • Kho Bạc đã giải ngân hoàn thuế',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-[#046a4e]',
    badgeBorder: 'border-emerald-200/90',
    declarationCode: 'TT-2023-8492019381-QTT',
    taxOffice: 'Cục Thuế TP Hồ Chí Minh',
    companyName: 'Công ty Cổ phần Công nghệ FPT & Tổ hợp Giáo dục Topica',
    submissionDate: '18/04/2024 14:28:10',
    disbursementDate: '05/05/2024 09:15:00',
    totalTaxableIncome: 490000000,
    taxWithheld: 62400000,
    actualTaxDue: 56200000,
    refundAmount: 6200000,
    bankAccount: 'Vietcombank - STK: ****8899',
    xmlFileName: 'ToKhai_02_QTT_TNCN_2023.xml',
    receiptFileName: 'Bien-lai-xac-nhan-hoan-thue-2023.pdf',
    summaryNote: 'Cục Thuế đã ban hành Quyết định hoàn thuế số 49201/QĐ-CT. Kho bạc Nhà nước đã hoàn tất chi trả 6.200.000 VNĐ.',
    isRealProfile: false,
    isReference: true,
    stepsTimeline: [
      { name: 'Nộp tờ khai 02/QTT điện tử', date: '18/04/2024', done: true },
      { name: 'CQT tiếp nhận và thông báo hợp lệ', date: '19/04/2024', done: true },
      { name: 'Ban hành quyết định hoàn thuế', date: '28/04/2024', done: true },
      { name: 'Kho Bạc giải ngân tiền hoàn', date: '05/05/2024', done: true }
    ]
  },
  {
    id: 'SETTLE-2022-REF',
    year: 2022,
    title: 'Hồ sơ Quyết toán Thuế TNCN Kỳ tính thuế 2022',
    status: 'authorized_company',
    statusBadge: 'Ủy quyền doanh nghiệp quyết toán thay',
    badgeBg: 'bg-blue-50',
    badgeText: 'text-blue-800',
    badgeBorder: 'border-blue-200/90',
    declarationCode: 'UQ-08-2022-8492019381',
    taxOffice: 'Cục Thuế TP Hà Nội',
    companyName: 'Công ty Cổ phần Công nghệ FPT',
    companyMst: '0101248141',
    submissionDate: '28/03/2023 (Quyết toán qua doanh nghiệp chi trả)',
    totalTaxableIncome: 380000000,
    taxWithheld: 42500000,
    actualTaxDue: 42500000,
    refundAmount: 0,
    summaryNote: 'Người nộp thuế đã ký Giấy ủy quyền mẫu 08/UQ-TNCN cho tổ chức chi trả. Doanh nghiệp đã hoàn tất quyết toán thay.',
    isRealProfile: false,
    isReference: true,
    stepsTimeline: [
      { name: 'Ký giấy ủy quyền mẫu 08/UQ-TNCN', date: '15/03/2023', done: true },
      { name: 'Doanh nghiệp tổng hợp bảng kê 05-1/BK', date: '25/03/2023', done: true },
      { name: 'CQT xác nhận quyết toán', date: '28/03/2023', done: true },
      { name: 'Không phát sinh thừa hoặc thiếu', date: 'Hoàn tất', done: true }
    ]
  }
];

export const SettlementHistoryPage: React.FC<SettlementHistoryPageProps> = ({
  onNavigate,
  onNavigateToDashboard,
  onNavigateToWizard2
}) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const {
    activeProfile,
    selectedTaxYear,
    profilesList,
    incomeSources,
    dependents,
    documents,
    latestAuditResult,
    setSelectedTaxYear,
  } = useTaxFiling();

  const [filter, setFilter] = useState<'all' | 'draft' | 'refunded' | 'authorized'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRecord, setSelectedRecord] = useState<SettlementRecord | null>(null);
  const [switchingRecordId, setSwitchingRecordId] = useState<string | null>(null);
  const [exportingRecordId, setExportingRecordId] = useState<string | null>(null);
  const [showSampleReference, setShowSampleReference] = useState(false);
  const [dynamicPersonalYearly, setDynamicPersonalYearly] = useState<number>(186000000);
  const [dynamicExemptionThreshold, setDynamicExemptionThreshold] = useState<number>(50000);

  useEffect(() => {
    let mounted = true;
    adminApi.getPublicSettings()
      .then((res) => {
        if (!mounted || !res.success || !res.data) return;
        if (res.data.personalDeductionYearly) {
          setDynamicPersonalYearly(Number(res.data.personalDeductionYearly));
        }
        if (res.data.exemptionThreshold !== undefined && res.data.exemptionThreshold !== null) {
          setDynamicExemptionThreshold(Number(res.data.exemptionThreshold));
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  // Xây dựng danh sách hồ sơ quyết toán THỰC TẾ của người dùng hiện tại (Không trộn lẫn hồ sơ mẫu)
  const realSettlementRecords = useMemo<SettlementRecord[]>(() => {
    const records: SettlementRecord[] = [];
    const activeYear = activeProfile?.taxYear || new Date().getFullYear();

    // 1. Hồ sơ thực tế của kỳ quyết toán đang hoạt động
    if (activeProfile) {
      const calc = latestAuditResult?.calculation;
      const fin = activeProfile.financialSummary;

      const obligation = resolveProfileObligation(calc, fin);
      const totalTaxableIncome = calc ? calc.grossIncome : (fin?.totalTaxableIncome || 0);
      const taxWithheld = obligation.taxDeducted;
      const actualTaxDue = obligation.taxLiability;
      const refundAmount = obligation.taxRefund;
      const payableAmount = obligation.taxPayable;

      const isSubmitted = activeProfile.filingStatus === 'submitted';
      const isAccepted = activeProfile.filingStatus === 'accepted' || activeProfile.filingStatus === 'refund_processed';

      const status: SettlementRecord['status'] = isAccepted
        ? 'completed_refunded'
        : isSubmitted
          ? 'submitted'
          : 'draft';

      const statusBadge = isAccepted
        ? 'Đã quyết toán thành công • Kho Bạc đã giải ngân'
        : isSubmitted
          ? 'Đã nộp điện tử • Chờ CQT phê duyệt'
          : 'Đang soạn thảo • Chưa nộp';

      const badgeBg = isAccepted ? 'bg-emerald-50' : isSubmitted ? 'bg-blue-50' : 'bg-amber-50';
      const badgeText = isAccepted ? 'text-[#046a4e]' : isSubmitted ? 'text-blue-800' : 'text-amber-800';
      const badgeBorder = isAccepted ? 'border-emerald-200/90' : isSubmitted ? 'border-blue-200/90' : 'border-amber-200/90';

      const companyName = incomeSources.length > 0
        ? incomeSources.map(s => cleanPayerName(s.payerName)).join(' & ')
        : 'Chưa khai báo nguồn thu';

      const summaryNote = incomeSources.length > 0
        ? `Hồ sơ ${activeYear}: Ghi nhận ${incomeSources.length} nguồn thu, ${dependents.length} người phụ thuộc. ${refundAmount > 0 ? `Dự kiến được hoàn trả ${new Intl.NumberFormat('vi-VN').format(refundAmount)} đ.` : payableAmount > 0 ? `Số thuế cần nộp thêm ${new Intl.NumberFormat('vi-VN').format(payableAmount)} đ.` : 'Nghĩa vụ thuế đã được cân đối.'}`
        : 'Hồ sơ đang mở trong kỳ quyết toán hiện tại, sẵn sàng kê khai chứng từ thu nhập.';

      records.push({
        id: activeProfile.id,
        year: activeYear,
        title: activeProfile.periodTitle || `Hồ sơ Quyết toán Thuế TNCN Kỳ tính thuế ${activeYear}`,
        status,
        statusBadge,
        badgeBg,
        badgeText,
        badgeBorder,
        declarationCode: activeProfile.submissionAckCode || `02/QTT-TNCN-${activeYear}-DRAFT`,
        taxOffice: activeProfile.taxDepartmentName || user?.taxDepartmentName || 'Cục Thuế TP Hồ Chí Minh',
        companyName,
        submissionDate: isSubmitted ? (activeProfile.submissionDate || 'Đã nộp qua Cổng Thuế') : `Dự kiến nộp trước 02/05/${activeYear + 1}`,
        totalTaxableIncome,
        taxWithheld,
        actualTaxDue,
        refundAmount,
        payableAmount,
        bankAccount: activeProfile.refundBank?.bankName 
          ? `${activeProfile.refundBank.bankName} - STK: ${activeProfile.refundBank.accountNumber || '****'}`
          : undefined,
        xmlFileName: get02QttXmlFileName(user || {}, activeYear),
        receiptFileName: `Phieu_Giai_Trinh_QTT_TNCN_${user?.mst || user?.cccd || 'CA_NHAN'}_${activeYear}.pdf`,
        summaryNote,
        isRealProfile: true,
        filingStatus: activeProfile.filingStatus,
        canExportOfficial:
          ['ready_to_file', 'submitted', 'accepted', 'refund_processed'].includes(
            activeProfile.filingStatus
          ) && Number(latestAuditResult?.rulesFailedCount || 0) === 0,
        stepsTimeline: [
          {
            name: `Khai báo người phụ thuộc (${dependents.length} người)`,
            date: dependents.length > 0 ? 'Đã hoàn tất' : 'Chưa đăng ký',
            done: dependents.length > 0,
          },
          {
            name: `Đối soát ${documents.length || incomeSources.length} chứng từ khấu trừ & nguồn thu`,
            date: (documents.length > 0 || incomeSources.length > 0) ? 'Đã đối soát' : 'Chờ tải lên',
            done: (documents.length > 0 || incomeSources.length > 0),
          },
          {
            name: 'Kiểm toán 15 quy tắc Rule Engine',
            date: latestAuditResult ? 'Đã thẩm tra' : 'Đang chờ',
            done: Boolean(latestAuditResult),
          },
          {
            name: 'Nộp tờ khai XML lên Thuế điện tử',
            date: isSubmitted ? 'Đã nộp điện tử' : 'Chờ hoàn tất',
            done: isSubmitted || isAccepted,
          },
        ],
      });
    }

    // 2. Thêm các hồ sơ thực tế khác trong profilesList nếu có
    (profilesList || []).forEach(p => {
      if (p.id !== activeProfile?.id && !records.some(r => r.year === p.taxYear)) {
        const fin = p.financialSummary;
        const obligation = resolveProfileObligation(null, fin);
        const refund = obligation.taxRefund;
        const payable = obligation.taxPayable;
        const isSubmitted = p.filingStatus === 'submitted';
        const isAccepted = p.filingStatus === 'accepted' || p.filingStatus === 'refund_processed';

        records.push({
          id: p.id,
          year: p.taxYear,
          title: p.periodTitle || `Hồ sơ Quyết toán Thuế TNCN Kỳ tính thuế ${p.taxYear}`,
          status: isAccepted ? 'completed_refunded' : isSubmitted ? 'submitted' : 'draft',
          statusBadge: isAccepted ? 'Đã quyết toán thành công' : isSubmitted ? 'Đã nộp điện tử' : 'Đang soạn thảo',
          badgeBg: isAccepted ? 'bg-emerald-50' : isSubmitted ? 'bg-blue-50' : 'bg-amber-50',
          badgeText: isAccepted ? 'text-[#046a4e]' : isSubmitted ? 'text-blue-800' : 'text-amber-800',
          badgeBorder: isAccepted ? 'border-emerald-200' : isSubmitted ? 'border-blue-200' : 'border-amber-200',
          declarationCode: p.submissionAckCode || `02/QTT-TNCN-${p.taxYear}`,
          taxOffice: p.taxDepartmentName || 'Cục Thuế TP Hồ Chí Minh',
          totalTaxableIncome: fin?.totalTaxableIncome || 0,
          taxWithheld: fin?.taxWithheldTotal || 0,
          actualTaxDue: fin?.taxPayable || 0,
          refundAmount: refund,
          payableAmount: payable,
          summaryNote: `Hồ sơ lưu trữ kỳ tính thuế ${p.taxYear} trên hệ thống ThuTra TNCN.`,
          isRealProfile: true,
          filingStatus: p.filingStatus,
          canExportOfficial: ['ready_to_file', 'submitted', 'accepted', 'refund_processed'].includes(
            p.filingStatus
          ),
          stepsTimeline: [
            { name: 'Khởi tạo hồ sơ', date: 'Đã hoàn tất', done: true },
            { name: 'Khai báo số liệu', date: 'Đã hoàn tất', done: true },
            { name: 'Xác thực nghĩa vụ thuế', date: 'Đã hoàn tất', done: true },
            { name: 'Trạng thái CQT', date: isAccepted ? 'Đã duyệt' : 'Đang xử lý', done: isAccepted },
          ]
        });
      }
    });

    // Sắp xếp theo năm giảm dần
    return records.sort((a, b) => b.year - a.year);
  }, [activeProfile, profilesList, incomeSources, dependents, documents, latestAuditResult, user]);

  // Danh sách hiển thị: Chỉ gắn thêm mẫu tham khảo khi người dùng chủ động bật
  const displayedRecords = useMemo<SettlementRecord[]>(() => {
    if (!showSampleReference) {
      return realSettlementRecords;
    }
    const samples = samplePriorYearRecords.filter(sample => !realSettlementRecords.some(r => r.year === sample.year));
    return [...realSettlementRecords, ...samples].sort((a, b) => b.year - a.year);
  }, [realSettlementRecords, showSampleReference]);

  // Bộ lọc tìm kiếm
  const filteredRecords = useMemo(() => {
    return displayedRecords.filter(item => {
      if (filter === 'draft' && item.status !== 'draft') return false;
      if (filter === 'refunded' && item.status !== 'completed_refunded') return false;
      if (filter === 'authorized' && item.status !== 'authorized_company') return false;
      
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          item.year.toString().includes(q) ||
          item.title.toLowerCase().includes(q) ||
          item.declarationCode.toLowerCase().includes(q) ||
          item.taxOffice.toLowerCase().includes(q) ||
          (item.companyName && item.companyName.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [displayedRecords, filter, searchQuery]);

  // Các chỉ số KPI: LUÔN tính toán 100% từ hồ sơ thực tế của tài khoản (không bao giờ gộp mẫu tham khảo)
  const kpiStats = useMemo(() => {
    const totalRefundAccumulated = realSettlementRecords
      .filter(r => r.status === 'completed_refunded')
      .reduce((acc, r) => acc + (r.refundAmount || 0), 0);

    const currentYear = selectedTaxYear ?? activeProfile?.taxYear ?? new Date().getFullYear();
    const activeRec =
      realSettlementRecords.find(
        (r) => r.id === activeProfile?.id || Number(r.year) === Number(currentYear)
      ) ||
      realSettlementRecords[0] ||
      null;
    const years = realSettlementRecords.map(r => r.year);
    const minYear = years.length > 0 ? Math.min(...years) : (activeProfile?.taxYear || new Date().getFullYear());
    const maxYear = years.length > 0 ? Math.max(...years) : (activeProfile?.taxYear || new Date().getFullYear());

    const totalYearsText = realSettlementRecords.length > 1
      ? `${realSettlementRecords.length} Kỳ (${minYear} - ${maxYear})`
      : realSettlementRecords.length === 1
        ? `Kỳ ${realSettlementRecords[0].year}`
        : '0 Kỳ quyết toán';

    return {
      totalRefundAccumulated,
      totalYearsText,
      activeRecord: activeRec,
      realCount: realSettlementRecords.length,
    };
  }, [realSettlementRecords, activeProfile]);

  const missingPersonalFields = useMemo(() => {
    const missing: string[] = [];
    if (!user?.fullName?.trim()) missing.push('Họ và tên');
    if (!user?.mst?.trim()) missing.push('Mã số thuế cá nhân');
    if (!user?.cccd?.trim()) missing.push('Số CCCD/CMND');
    if (!user?.phone?.trim()) missing.push('Số điện thoại');
    if (!user?.address?.trim()) missing.push('Địa chỉ cư trú');
    return missing;
  }, [user]);

  const prepareExportDataForRecordAsync = async (
    record: SettlementRecord
  ): Promise<TaxSettlementExportData> => {
    const isCurrentActive = record.id === activeProfile?.id;
    let targetProfile = isCurrentActive ? activeProfile : undefined;
    let targetIncomes: IncomeSourceDto[] = isCurrentActive ? incomeSources : [];
    let targetDependents: DependentDto[] = isCurrentActive ? dependents : [];
    let targetDocuments: TaxDocumentDto[] = isCurrentActive ? documents : [];
    let targetAudit: AuditRunResultDto | null = isCurrentActive ? latestAuditResult : null;

    if (record.isRealProfile && !isCurrentActive) {
      const [profRes, incRes, depRes, docRes, histRes] = await Promise.all([
        profileApi.getProfileById(record.id).catch(() => null),
        taxDeclarationApi.getIncomeSources(record.id).catch(() => ({ data: [] as IncomeSourceDto[] })),
        taxDeclarationApi.getDependents(record.id).catch(() => ({ data: [] as DependentDto[] })),
        documentApi.getDocuments({ profileId: record.id }).catch(() => ({ data: { documents: [] as TaxDocumentDto[] } })),
        auditApi.getAuditHistory(record.id).catch(() => ({ data: [] as AuditRunResultDto[] })),
      ]);

      if (profRes?.success && profRes.data) {
        targetProfile = profRes.data;
      }
      targetIncomes = incRes?.data || [];
      targetDependents = depRes?.data || [];
      targetDocuments = docRes?.data?.documents || [];
      const firstRun = histRes?.data?.[0] || null;
      if (firstRun) {
        if (firstRun.findings && firstRun.findings.length > 0 && firstRun.calculation) {
          targetAudit = firstRun;
        } else {
          try {
            const reportRes = await auditApi.getAuditReport(firstRun.auditRunId);
            if (reportRes.success && reportRes.data) {
              const rawRun: any = reportRes.data.auditRun || firstRun;
              targetAudit = {
                ...firstRun,
                calculation: rawRun.calculation || firstRun.calculation,
                findings: reportRes.data.findings || firstRun.findings || [],
              };
            }
          } catch {
            targetAudit = firstRun;
          }
        }
      }
    }

    const calc = targetAudit?.calculation;
    const fin = targetProfile?.financialSummary;
    const yearPersonalYearly = resolvePersonalUnitRate(record.year, dynamicPersonalYearly / 12) * 12;
    const personalDeduction = calc?.personalDeduction ?? fin?.personalDeductionAmount ?? yearPersonalYearly;
    const dependentDeduction = calc?.dependentDeduction ?? fin?.dependentDeductionAmount ?? 0;
    const insuranceDeduction = calc?.insuranceDeduction ?? fin?.insuranceDeductionAmount ?? 0;
    const charityDeduction = calc?.charityDeduction ?? fin?.charityDeductionAmount ?? 0;
    const voluntaryPensionDeduction =
      calc?.voluntaryPensionDeduction ?? fin?.voluntaryPensionDeduction ?? 0;
    const totalDeductions =
      calc?.totalDeductions ??
      (personalDeduction +
        dependentDeduction +
        insuranceDeduction +
        charityDeduction +
        voluntaryPensionDeduction);
    const grossIncome = calc?.grossIncome ?? fin?.totalTaxableIncome ?? record.totalTaxableIncome;
    const taxableIncome = calc?.taxableIncome ?? fin?.assessableIncome ?? Math.max(0, grossIncome - totalDeductions);
    const obligation = resolveProfileObligation(
      calc,
      fin || {
        taxPayable: record.actualTaxDue,
        taxWithheldTotal: record.taxWithheld,
        isExemptUnder50k: false,
      }
    );

    return {
      taxpayer: {
        fullName: user?.fullName?.trim() || '',
        mst: user?.mst?.trim() || '',
        cccd: user?.cccd?.trim() || '',
        phone: user?.phone?.trim() || '',
        email: user?.email?.trim() || '',
        address: user?.address?.trim() || '',
        taxDepartmentCode: targetProfile?.taxDepartmentCode || user?.taxDepartmentCode || '',
        taxDepartmentName: targetProfile?.taxDepartmentName || record.taxOffice || '',
      },
      financial: {
        taxYear: record.year,
        grossIncome,
        personalDeduction,
        dependentDeduction,
        insuranceDeduction,
        charityDeduction,
        voluntaryPensionDeduction,
        totalDeductions,
        taxableIncome,
        taxLiability: obligation.taxLiability,
        taxDeducted: obligation.taxDeducted,
        taxRefund: obligation.taxRefund,
        taxPayable: obligation.taxPayable,
        isExemptUnder50k: obligation.isExemptUnder50k,
        exemptionThreshold: dynamicExemptionThreshold,
        appliedBracket: calc?.appliedBracket || 1,
        bracketDetails: calc?.bracketDetails || [],
      },
      incomeSources: targetIncomes,
      dependents: targetDependents,
      documents: targetDocuments,
      findings: targetAudit?.findings || [],
      auditRunId: targetAudit?.auditRunId || `AUDIT-${record.year}-ARCHIVED`,
      exportTimestamp: new Date().toISOString(),
    };
  };

  const guardExportAllowed = (record: SettlementRecord): boolean => {
    if (record.isRealProfile && !record.canExportOfficial) {
      toast.error(
        'Hồ sơ chưa đủ điều kiện xuất tờ khai chính thức',
        'Vui lòng hoàn tất thẩm tra 15 quy tắc và khắc phục toàn bộ lỗi vi phạm (không còn trạng thái nháp) trước khi xuất XML/PDF.'
      );
      return false;
    }
    return true;
  };

  const handleDownloadXml = async (record: SettlementRecord) => {
    if (!guardExportAllowed(record) || exportingRecordId) return;
    setExportingRecordId(record.id);
    try {
      const exportData = await prepareExportDataForRecordAsync(record);
      const xmlContent = build02QttXml(exportData);
      const fileName = get02QttXmlFileName(exportData.taxpayer, record.year);
      downloadXmlFile(xmlContent, fileName);
      toast.success('Đã xuất tệp XML 02/QTT-TNCN thành công.', fileName);
    } catch (err) {
      console.error('Lỗi tải XML tờ khai:', err);
      toast.error('Không thể tạo tệp XML tờ khai lúc này.');
    } finally {
      setExportingRecordId(null);
    }
  };

  const handleDownloadPdf = async (record: SettlementRecord) => {
    if (!guardExportAllowed(record) || exportingRecordId) return;
    setExportingRecordId(record.id);
    try {
      const exportData = await prepareExportDataForRecordAsync(record);
      const fileName = getSettlementPdfFileName(exportData.taxpayer, record.year);
      try {
        await downloadSettlementPdfFile(exportData, fileName);
        toast.success('Đã xuất báo cáo giải trình PDF thành công.', fileName);
      } catch {
        printSettlementReport(exportData);
      }
    } catch (err) {
      console.error('Lỗi xuất báo cáo PDF:', err);
      toast.error('Không thể tạo báo cáo giải trình PDF lúc này.');
    } finally {
      setExportingRecordId(null);
    }
  };

  const handleBackToDashboard = () => {
    if (onNavigate) onNavigate('dashboard');
    else if (onNavigateToDashboard) onNavigateToDashboard();
  };

  const handleContinueSettlement = async (record: SettlementRecord) => {
    if (switchingRecordId) return;
    setSwitchingRecordId(record.id);
    try {
      await setSelectedTaxYear(record.year, record.isRealProfile ? record.id : undefined);
      if (onNavigate) onNavigate('wizard_step2');
      else if (onNavigateToWizard2) onNavigateToWizard2();
    } finally {
      setSwitchingRecordId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Breadcrumb & Navigation Back */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-1 border-b border-slate-200/80">
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={handleBackToDashboard}
            className="text-slate-500 hover:text-[#046a4e] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
          >
            <span>Bảng điều khiển</span>
          </button>
          <span className="text-slate-400">/</span>
          <span className="text-slate-900 font-bold">Lịch sử quyết toán các năm</span>
        </div>

        <button
          type="button"
          onClick={handleBackToDashboard}
          className="text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 px-3.5 py-1.5 rounded-xl shadow-2xs transition-colors self-start sm:self-auto cursor-pointer"
        >
          ← Quay lại Dashboard
        </button>
      </div>

      {/* Top Hero Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 rounded-2xl p-6 text-white shadow-sm border border-slate-700/60 relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 w-96 bg-gradient-to-l from-emerald-500/10 to-transparent pointer-events-none" />
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 relative z-10">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[11px] font-bold px-3 py-1 rounded-full uppercase tracking-wider">
              <History className="w-3.5 h-3.5" />
              <span>Sổ cái Quyết toán Thuế TNCN ({kpiStats.totalYearsText})</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
              Lịch Sử Quyết Toán &amp; Tiến Trình Hoàn Thuế
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Dữ liệu quyết toán thời gian thực của người nộp thuế <strong>{user?.fullName || 'Người nộp thuế'}</strong> (MST: {user?.mst || 'Chưa đăng ký'}), kết nối trực tiếp với kết quả tính thuế lũy tiến và tờ khai 02/QTT-TNCN.
            </p>
          </div>

          {/* Quick Stat Pill */}
          <div className="bg-white/10 backdrop-blur-md border border-white/10 rounded-2xl p-4 min-w-[240px] space-y-2 shrink-0">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>Tổng tiền đã hoàn lũy kế:</span>
              <span className="text-emerald-400 font-bold">Kho Bạc chi trả</span>
            </div>
            <div className="text-2xl font-black text-emerald-400">
              +{new Intl.NumberFormat('vi-VN').format(kpiStats.totalRefundAccumulated)} đ
            </div>
            <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>{user?.mst ? `MST: ${user.mst}` : 'Tài khoản cá nhân'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Metrics KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#046a4e] flex items-center justify-center">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-medium text-slate-400 block">Kỳ tính thuế theo dõi</span>
              <strong className="text-base font-extrabold text-slate-900">{kpiStats.totalYearsText}</strong>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-medium text-slate-400 block">Hồ sơ hiện hành</span>
              <strong className="text-base font-extrabold text-slate-900">
                {kpiStats.activeRecord 
                  ? `Kỳ ${kpiStats.activeRecord.year} (${kpiStats.activeRecord.status === 'submitted' ? 'Đã nộp' : kpiStats.activeRecord.status === 'completed_refunded' ? 'Đã hoàn' : 'Đang kê khai'})`
                  : 'Chưa khởi tạo'}
              </strong>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center">
              <DollarSign className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-medium text-slate-400 block">
                {kpiStats.activeRecord ? `Dự kiến kỳ ${kpiStats.activeRecord.year}` : 'Nghĩa vụ ước tính'}
              </span>
              <strong className={`text-base font-extrabold ${kpiStats.activeRecord && kpiStats.activeRecord.refundAmount > 0 ? 'text-emerald-600' : kpiStats.activeRecord && kpiStats.activeRecord.payableAmount && kpiStats.activeRecord.payableAmount > 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                {kpiStats.activeRecord && kpiStats.activeRecord.refundAmount > 0
                  ? `+${new Intl.NumberFormat('vi-VN').format(kpiStats.activeRecord.refundAmount)} đ`
                  : kpiStats.activeRecord && kpiStats.activeRecord.payableAmount && kpiStats.activeRecord.payableAmount > 0
                    ? `-${new Intl.NumberFormat('vi-VN').format(kpiStats.activeRecord.payableAmount)} đ`
                    : '0 đ'}
              </strong>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-medium text-slate-400 block">Tuân thủ pháp lý</span>
              <strong className="text-base font-extrabold text-blue-700">100% Chuẩn TT 80</strong>
            </div>
          </div>
        </div>
      </div>

      {missingPersonalFields.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-bold text-amber-950">
                Hồ sơ cá nhân còn thiếu thông tin người nộp thuế ({missingPersonalFields.join(', ')})
              </div>
              <p className="text-amber-900 text-[11px] leading-relaxed">
                Các trường chưa cập nhật sẽ để trống trong tờ khai XML và phiếu giải trình PDF khi xuất. Bạn có thể bổ sung tại phần Cài đặt tài khoản hoặc đối chiếu từ chứng từ.
              </p>
            </div>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="px-3 py-1.5 bg-amber-700 hover:bg-amber-800 text-white font-semibold rounded-xl text-[11px] shrink-0 self-start sm:self-center cursor-pointer transition-colors"
            >
              Cập nhật hồ sơ NNT
            </button>
          )}
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
              filter === 'all'
                ? 'bg-[#046a4e] text-white shadow-2xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Tất cả ({displayedRecords.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('draft')}
            className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
              filter === 'draft'
                ? 'bg-amber-600 text-white shadow-2xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Đang soạn thảo ({displayedRecords.filter(r => r.status === 'draft').length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('refunded')}
            className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
              filter === 'refunded'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Đã hoàn thuế ({displayedRecords.filter(r => r.status === 'completed_refunded').length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('authorized')}
            className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
              filter === 'authorized'
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Ủy quyền DN ({displayedRecords.filter(r => r.status === 'authorized_company').length})
          </button>
        </div>

        {/* Right actions: Toggle sample reference + Search Input */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowSampleReference(prev => !prev)}
            className={`text-xs font-semibold px-3 py-1.5 rounded-xl border transition-all flex items-center justify-center gap-1.5 cursor-pointer shrink-0 ${
              showSampleReference
                ? 'bg-slate-800 text-white border-slate-700 shadow-2xs'
                : 'bg-white text-slate-600 hover:bg-slate-50 border-slate-200'
            }`}
            title="Bật/Tắt hiển thị hồ sơ mẫu tham khảo các năm trước"
          >
            <BookOpen className="w-3.5 h-3.5 text-slate-400" />
            <span>{showSampleReference ? 'Ẩn hồ sơ mẫu' : 'Xem mẫu năm trước (2023, 2022)'}</span>
          </button>

          <div className="relative w-full sm:w-60">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm năm, mã tờ khai, cơ quan thuế..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 hover:bg-white focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#046a4e]/20 focus:border-[#046a4e] text-slate-700"
            />
          </div>
        </div>
      </div>

      {/* Sample Reference Banner (when enabled) */}
      {showSampleReference && (
        <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-3.5 text-xs text-amber-900 flex items-start sm:items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-start sm:items-center gap-2.5">
            <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
            <span className="leading-relaxed">
              <strong>Chế độ tham khảo mẫu đang bật:</strong> Hệ thống hiển thị thêm các hồ sơ mẫu năm trước (2023, 2022) nhằm minh họa quy trình hoàn thuế và ủy quyền quyết toán qua doanh nghiệp. Dữ liệu này <strong>không thuộc hồ sơ của bạn</strong> và <strong>không tính vào KPI</strong>.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowSampleReference(false)}
            className="text-amber-800 hover:text-amber-950 font-bold underline text-[11px] shrink-0 cursor-pointer"
          >
            Ẩn dữ liệu mẫu
          </button>
        </div>
      )}

      {/* Notice for Single Year Account (when sample is hidden) */}
      {!showSampleReference && realSettlementRecords.length === 1 && (
        <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 text-xs text-slate-600 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-slate-400 shrink-0" />
            <span>Tài khoản của bạn hiện chỉ có hồ sơ quyết toán kỳ tính thuế <strong>{realSettlementRecords[0].year}</strong>. Các năm trước đó chưa phát sinh hồ sơ kê khai.</span>
          </div>
          <button
            type="button"
            onClick={() => setShowSampleReference(true)}
            className="text-[#046a4e] hover:text-[#03543e] font-bold text-xs flex items-center gap-1 self-start sm:self-auto cursor-pointer"
          >
            <span>Xem hồ sơ mẫu tham khảo</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Empty State when no records at all */}
      {filteredRecords.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <History className="w-6 h-6" />
          </div>
          <h4 className="text-sm font-bold text-slate-800">Không tìm thấy hồ sơ quyết toán</h4>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            {searchQuery 
              ? `Không có hồ sơ nào khớp với từ khóa "${searchQuery}".` 
              : 'Chưa có hồ sơ quyết toán nào trong trạng thái đã chọn.'}
          </p>
          {!showSampleReference && (
            <button
              type="button"
              onClick={() => setShowSampleReference(true)}
              className="text-xs font-semibold text-[#046a4e] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Xem các hồ sơ mẫu tham khảo (2023, 2022)</span>
            </button>
          )}
        </div>
      )}

      {/* List of Settlement Records by Tax Year */}
      <div className="space-y-4">
        {filteredRecords.map((record) => {
          const isYearActive = record.isRealProfile;

          return (
            <div
              key={record.id}
              className={`bg-white border rounded-2xl p-5 sm:p-6 shadow-xs transition-all space-y-4 ${
                isYearActive ? 'border-emerald-300 ring-1 ring-emerald-400/20' : 'border-slate-200/90 hover:border-slate-300'
              }`}
            >
              {/* Top Row: Year, Title, Status Badge */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="flex items-start sm:items-center gap-3">
                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center font-black text-sm shrink-0 shadow-inner ${
                    record.status === 'draft' 
                      ? 'bg-amber-100 text-amber-800' 
                      : record.status === 'completed_refunded' 
                        ? 'bg-emerald-100 text-[#046a4e]' 
                        : 'bg-blue-100 text-blue-800'
                  }`}>
                    {record.year}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-extrabold text-slate-900 text-sm sm:text-base tracking-tight">
                        {record.title}
                      </h3>
                      {record.isRealProfile &&
                        (record.id === activeProfile?.id ||
                          Number(record.year) === Number(selectedTaxYear ?? activeProfile?.taxYear)) && (
                          <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full">
                            Hồ sơ hiện hành
                          </span>
                        )}
                      {record.isReference && (
                        <span className="text-[10px] bg-slate-100 text-slate-600 font-medium px-2 py-0.5 rounded-full">
                          Tham khảo năm trước
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] text-slate-600 font-semibold">
                        Mã hồ sơ: {record.declarationCode}
                      </span>
                      <span>•</span>
                      <span>{record.taxOffice}</span>
                    </p>
                  </div>
                </div>

                <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border shrink-0 self-start sm:self-center shadow-2xs ${record.badgeBg} ${record.badgeText} ${record.badgeBorder}`}>
                  {record.status === 'draft' && <Clock className="w-3.5 h-3.5 animate-pulse" />}
                  {record.status === 'completed_refunded' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                  {record.status === 'submitted' && <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />}
                  {record.status === 'authorized_company' && <Building2 className="w-3.5 h-3.5 text-blue-600" />}
                  <span>{record.statusBadge}</span>
                </span>
              </div>

              {/* Middle Content 3-Column Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs bg-slate-50/70 rounded-xl p-4 border border-slate-200/70">
                {/* Col 1: Financial Figures */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                    Số liệu quyết toán
                  </span>
                  <div className="flex justify-between text-slate-600">
                    <span>Tổng thu nhập chịu thuế:</span>
                    <strong className="text-slate-900 font-bold">
                      {new Intl.NumberFormat('vi-VN').format(record.totalTaxableIncome)} đ
                    </strong>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Thuế đã tạm khấu trừ:</span>
                    <span className="text-slate-800 font-semibold">
                      {new Intl.NumberFormat('vi-VN').format(record.taxWithheld)} đ
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Thuế phát sinh thực tế:</span>
                    <span className="text-slate-800 font-semibold">
                      {new Intl.NumberFormat('vi-VN').format(record.actualTaxDue)} đ
                    </span>
                  </div>
                </div>

                {/* Col 2: Settlement Status & Refund */}
                <div className="space-y-1.5 border-t md:border-t-0 md:border-l border-slate-200/80 pt-2 md:pt-0 md:pl-4">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                    Kết quả hoàn thuế / Nghĩa vụ
                  </span>
                  {record.refundAmount > 0 ? (
                    <div>
                      <div className="text-lg sm:text-xl font-black text-[#046a4e]">
                        +{new Intl.NumberFormat('vi-VN').format(record.refundAmount)} đ
                      </div>
                      <span className="text-[11px] text-slate-500 font-medium block mt-0.5">
                        {record.status === 'completed_refunded' ? 'Đã giải ngân về tài khoản ngân hàng' : 'Đủ điều kiện đề nghị Kho Bạc hoàn trả'}
                      </span>
                    </div>
                  ) : record.payableAmount && record.payableAmount > 0 ? (
                    <div>
                      <div className="text-lg sm:text-xl font-black text-rose-600">
                        {new Intl.NumberFormat('vi-VN').format(record.payableAmount)} đ
                      </div>
                      <span className="text-[11px] text-slate-500 font-medium block mt-0.5">
                        Số thuế phát sinh cần nộp vào NSNN
                      </span>
                    </div>
                  ) : (
                    <div>
                      <div className="text-sm font-extrabold text-blue-800">
                        Cân bằng nghĩa vụ thuế (0 đ)
                      </div>
                      <span className="text-[11px] text-slate-500 block mt-0.5">
                        Thuế phát sinh bằng số thuế đã tạm khấu trừ
                      </span>
                    </div>
                  )}

                  {record.bankAccount && (
                    <div className="text-[11px] text-slate-500 font-mono mt-1 flex items-center gap-1">
                      <CreditCard className="w-3 h-3 text-slate-400 shrink-0" />
                      <span>{record.bankAccount}</span>
                    </div>
                  )}
                </div>

                {/* Col 3: Submission Info & Organization */}
                <div className="space-y-1.5 border-t md:border-t-0 md:border-l border-slate-200/80 pt-2 md:pt-0 md:pl-4">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                    Đơn vị chi trả thu nhập
                  </span>
                  <p className="text-slate-700 font-medium leading-relaxed">
                    {record.companyName}
                  </p>
                  {record.submissionDate && (
                    <p className="text-[11px] text-slate-500 font-mono">
                      Thời gian: {record.submissionDate}
                    </p>
                  )}
                </div>
              </div>

              {/* Description note */}
              <div className="text-xs text-slate-600 bg-white p-3 rounded-xl border border-slate-100 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{record.summaryNote}</span>
              </div>

              {/* Bottom Actions Row */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                {record.isRealProfile ? (
                  <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                    <button
                      type="button"
                      disabled={switchingRecordId === record.id}
                      onClick={() => void handleContinueSettlement(record)}
                      className="bg-[#046a4e] hover:bg-[#03543e] disabled:opacity-60 active:scale-[0.99] text-white text-xs font-bold px-4 py-2.5 rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>
                        {switchingRecordId === record.id ? 'Đang chuyển kỳ...' : 'Tiếp tục quyết toán'}
                      </span>
                      <ArrowRight className="w-4 h-4 text-emerald-200" />
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(record.isRealProfile && !record.canExportOfficial) || exportingRecordId === record.id}
                      onClick={() => void handleDownloadXml(record)}
                      title={
                        record.isRealProfile && !record.canExportOfficial
                          ? 'Chỉ cho phép xuất tờ khai khi hồ sơ đã thẩm tra xong và không còn lỗi vi phạm'
                          : 'Xuất tờ khai XML 02/QTT-TNCN'
                      }
                      className="bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold px-3.5 py-2.5 rounded-xl transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <FileCode className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Xuất XML 02/QTT</span>
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(record.isRealProfile && !record.canExportOfficial) || exportingRecordId === record.id}
                      onClick={() => void handleDownloadPdf(record)}
                      title={
                        record.isRealProfile && !record.canExportOfficial
                          ? 'Chỉ cho phép xuất báo cáo khi hồ sơ đã thẩm tra xong và không còn lỗi vi phạm'
                          : 'Xuất báo cáo giải trình PDF'
                      }
                      className="bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold px-3.5 py-2.5 rounded-xl transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <FileText className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Báo cáo giải trình PDF</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedRecord(record)}
                      className="bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold px-3 py-2.5 rounded-xl transition-colors shadow-2xs flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-slate-400" />
                      <span>Tiến trình</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => handleDownloadXml(record)}
                      className="bg-[#046a4e] hover:bg-[#03543e] active:scale-[0.99] text-white text-xs font-semibold px-4 py-2 rounded-xl transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileCode className="w-3.5 h-3.5 text-emerald-200" />
                      <span>Tải lại tờ khai XML</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDownloadPdf(record)}
                      className="bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold px-4 py-2 rounded-xl transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-slate-500" />
                      <span>Biên lai CQT (PDF)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedRecord(record)}
                      className="text-xs text-slate-600 hover:text-[#046a4e] font-medium px-2 py-1 rounded-lg hover:bg-slate-100 transition-colors flex items-center gap-1 cursor-pointer"
                    >
                      <span>Chi tiết hồ sơ</span>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                    </button>
                  </div>
                )}

                <span className="text-[11px] text-slate-400 italic font-normal">
                  Lưu trữ chuẩn eTax &amp; Cổng Thuế điện tử
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Detail Modal for a specific year */}
      {selectedRecord && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#046a4e] font-extrabold flex items-center justify-center text-xs">
                  {selectedRecord.year}
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 text-sm">
                    Chi tiết tiến trình Kỳ quyết toán {selectedRecord.year}
                  </h3>
                  <span className="text-[11px] text-slate-400 font-mono">
                    {selectedRecord.declarationCode}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Timeline steps */}
            <div className="space-y-3 py-2">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Nhật ký xử lý hồ sơ:
              </h4>
              <div className="space-y-2.5">
                {selectedRecord.stepsTimeline.map((step, idx) => (
                  <div key={idx} className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                    <div className="flex items-center gap-2">
                      {step.done ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <Clock className="w-4 h-4 text-amber-500 shrink-0" />
                      )}
                      <span className={`font-medium ${step.done ? 'text-slate-800' : 'text-slate-500'}`}>
                        {step.name}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400 shrink-0">
                      {step.date}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold px-4 py-2 rounded-xl transition-colors cursor-pointer"
              >
                Đóng
              </button>
              {selectedRecord.isRealProfile ? (
                <button
                  type="button"
                  disabled={switchingRecordId === selectedRecord.id}
                  onClick={() => {
                    const target = selectedRecord;
                    setSelectedRecord(null);
                    void handleContinueSettlement(target);
                  }}
                  className="bg-[#046a4e] hover:bg-[#03543e] disabled:opacity-60 text-white text-xs font-semibold px-4 py-2 rounded-xl transition-colors cursor-pointer"
                >
                  Mở tờ khai {selectedRecord.year} →
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    handleDownloadXml(selectedRecord);
                  }}
                  className="bg-[#046a4e] hover:bg-[#03543e] text-white text-xs font-semibold px-4 py-2 rounded-xl transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <FileCode className="w-3.5 h-3.5" />
                  <span>Tải XML</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
export default SettlementHistoryPage;
