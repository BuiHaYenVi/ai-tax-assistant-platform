import React, { useState, useMemo, useEffect } from 'react';
import {
  Sliders,
  SlidersHorizontal,
  BookOpen,
  ShieldCheck,
  RefreshCw,
  Plus,
  Edit3,
  History,
  Filter,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Search,
  FileText,
  UserCheck,
  Database,
  Eye,
  EyeOff,
  Sparkles,
  X,
  Save,
  Check,
  Copy,
  Info,
  Trash2,
  Upload,
  ChevronDown,
  ChevronUp,
  ArrowRight
} from 'lucide-react';
import type {
  AdminRule,
  RiskLevel,
  TaxParametersConfig
} from '../data/mockAdminRules';
import {
  initialAdminRules,
  defaultTaxParameters
} from '../data/mockAdminRules';
import {
  adminApi,
  ragApi,
  type PreviewRagDocumentResponseDto,
  type RagLegalDocumentDto
} from '../services/admin.api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import type { ScreenType } from '../App';
import type { AuditLogItemDto, DynamicTaxBracket } from '../types/business.types';

const DEFAULT_DYNAMIC_TAX_BRACKETS: DynamicTaxBracket[] = [
  { bracket: 1, min: 0, max: 5000000, rate: 5 },
  { bracket: 2, min: 5000000, max: 10000000, rate: 10 },
  { bracket: 3, min: 10000000, max: 18000000, rate: 15 },
  { bracket: 4, min: 18000000, max: 32000000, rate: 20 },
  { bracket: 5, min: 32000000, max: 52000000, rate: 25 },
  { bracket: 6, min: 52000000, max: 80000000, rate: 30 },
  { bracket: 7, min: 80000000, max: null, rate: 35 },
];

interface AdminPageProps {
  onNavigate?: (screen: ScreenType) => void;
}

export const AdminPage: React.FC<AdminPageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const isSuperAdmin = user?.role === 'super_admin';

  // 1. Tab State - 4 separate, distinct tabs
  const [activeTab, setActiveTab] = useState<'rules' | 'parameters' | 'knowledge' | 'privacy'>('rules');

  // 2. Rules List State
  const [rules, setRules] = useState<AdminRule[]>(initialAdminRules);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRiskFilter, setSelectedRiskFilter] = useState<'all' | RiskLevel>('all');
  const [isAdvancedFilterOpen, setIsAdvancedFilterOpen] = useState(false);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // 3. Modals & Drawers State
  const [isAddRuleModalOpen, setIsAddRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<AdminRule | null>(null);
  const [historyRule, setHistoryRule] = useState<AdminRule | null>(null);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [syncProgress, setSyncProgress] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);

  const showToast = (msg: string) => {
    toast.success(msg);
  };

  // 4. Dynamic Tax Parameters State
  const [taxParams, setTaxParams] = useState<TaxParametersConfig>(defaultTaxParameters);
  const [baselineTaxParams, setBaselineTaxParams] = useState<TaxParametersConfig>(defaultTaxParameters);
  const [bracketsConfig, setBracketsConfig] = useState<DynamicTaxBracket[]>(DEFAULT_DYNAMIC_TAX_BRACKETS);
  const [baselineBracketsConfig, setBaselineBracketsConfig] = useState<DynamicTaxBracket[]>(DEFAULT_DYNAMIC_TAX_BRACKETS);
  const [isSavingBrackets, setIsSavingBrackets] = useState<boolean>(false);
  const [pendingSettingsDiff, setPendingSettingsDiff] = useState<{
    type: 'params' | 'brackets';
    changes: Array<{ label: string; oldValue: string; newValue: string }>;
    payload: any;
  } | null>(null);
  const [isConfirmingSettingsSave, setIsConfirmingSettingsSave] = useState<boolean>(false);
  const [simulatedMonthlyIncome, setSimulatedMonthlyIncome] = useState<number>(35000000); // 35 triệu/tháng
  const [simulatedDependents, setSimulatedDependents] = useState<number>(1);

  // 5. Data Minimization & Privacy State (Decree 13/2023/NĐ-CP)
  const [isDataMasked, setIsDataMasked] = useState<boolean>(true);
  const [autoPurgeEnabled, setAutoPurgeEnabled] = useState<boolean>(true);
  const [blockRawExport, setBlockRawExport] = useState<boolean>(true);
  const [immutableAuditLog, setImmutableAuditLog] = useState<boolean>(true);
  const [serverAuditLogs, setServerAuditLogs] = useState<AuditLogItemDto[]>([]);
  const [copiedLogId, setCopiedLogId] = useState<string | null>(null);
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [isLoadingLogs, setIsLoadingLogs] = useState<boolean>(false);

  // Hook debounce tra cứu Mã phiên / Log ID (400ms)
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
    }, 400);
    return () => clearTimeout(handler);
  }, [searchTerm]);

  // Hàm tải dữ liệu Audit Logs kèm tham số tìm kiếm search
  const fetchAuditLogs = async (search?: string) => {
    setIsLoadingLogs(true);
    try {
      const targetSearch = search !== undefined ? search : debouncedSearch;
      const res = await adminApi.getAuditLogs({
        limit: 20,
        ...(targetSearch ? { search: targetSearch } : {}),
      });
      if (res.data?.items) {
        setServerAuditLogs(res.data.items);
      }
    } catch (err: unknown) {
      console.warn('Lỗi khi nạp audit logs từ backend:', err);
    } finally {
      setIsLoadingLogs(false);
    }
  };

  // Kích hoạt nạp lại log khi debouncedSearch thay đổi
  useEffect(() => {
    fetchAuditLogs(debouncedSearch);
  }, [debouncedSearch]);

  const toggleRow = (logId: string) => {
    setExpandedLogId((prev) => (prev === logId ? null : logId));
  };

  // Helper hàm chuẩn hóa và bóc tách violation_details từ DB
  const parseViolationDetails = (details: any) => {
    if (!details) {
      return { items: [] as Array<{ rule?: string; ruleName?: string; message: string; severity?: string; status?: string }> };
    }

    let parsed = details;
    if (typeof details === 'string') {
      try {
        parsed = JSON.parse(details);
      } catch {
        return { items: [{ message: details }] };
      }
    }

    if (!parsed || (typeof parsed === 'object' && Object.keys(parsed).length === 0)) {
      return { items: [] as Array<{ rule?: string; ruleName?: string; message: string; severity?: string; status?: string }> };
    }

    // Trường hợp là mảng: [{ rule, message }, ...]
    if (Array.isArray(parsed)) {
      const items = parsed.map((item: any) => ({
        rule: item?.rule || item?.ruleCode || item?.code || '',
        ruleName: item?.ruleName || item?.ruleTitle || '',
        message: item?.message || item?.description || (typeof item === 'string' ? item : JSON.stringify(item)),
        severity: item?.severity,
        status: item?.status,
      }));
      return { items };
    }

    // Trường hợp là object chứa mảng findings / violations / details
    const rawList = parsed.findings || parsed.violations || parsed.details;
    let items: Array<{ rule?: string; ruleName?: string; message: string; severity?: string; status?: string }> = [];

    if (Array.isArray(rawList)) {
      items = rawList.map((item: any) => ({
        rule: item?.rule || item?.ruleCode || item?.code || '',
        ruleName: item?.ruleName || item?.ruleTitle || '',
        message: item?.message || item?.description || (typeof item === 'string' ? item : JSON.stringify(item)),
        severity: item?.severity,
        status: item?.status,
      }));
    } else {
      // Trường hợp key dạng quy tắc (R01, R02...) hoặc thuộc tính tự do
      for (const [key, val] of Object.entries(parsed)) {
        if (/^R\d+/i.test(key)) {
          if (typeof val === 'string') {
            items.push({ rule: key, message: val });
          } else if (val && typeof val === 'object') {
            const v = val as any;
            items.push({
              rule: key,
              ruleName: v.ruleName || v.ruleTitle,
              message: v.message || v.description || JSON.stringify(v),
              severity: v.severity,
              status: v.status,
            });
          }
        }
      }
    }

    const summary = {
      overallStatus: parsed.overallStatus,
      rulesScanned: parsed.rulesScanned,
      rulesFailed: parsed.rulesFailed,
      rulesWarning: parsed.rulesWarning,
      taxBalance: parsed.taxBalance,
    };

    return { summary, items };
  };

  // 6. RAG Knowledge & Legal Documents State
  const [legalDocuments, setLegalDocuments] = useState<RagLegalDocumentDto[]>([]);
  const [ragStatusFilter, setRagStatusFilter] = useState<'all' | 'active' | 'inactive' | 'warning'>('all');
  const [ragSearchQuery, setRagSearchQuery] = useState<string>('');
  const [isLoadingDocs, setIsLoadingDocs] = useState<boolean>(false);
  const [isUploadingDoc, setIsUploadingDoc] = useState<boolean>(false);
  const [isPreviewingDoc, setIsPreviewingDoc] = useState<boolean>(false);
  const [ragProcessSeconds, setRagProcessSeconds] = useState<number>(0);

  useEffect(() => {
    if (!isPreviewingDoc && !isUploadingDoc) {
      setRagProcessSeconds(0);
      return;
    }
    setRagProcessSeconds(0);
    const timer = window.setInterval(() => {
      setRagProcessSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isPreviewingDoc, isUploadingDoc]);
  const [togglingDocId, setTogglingDocId] = useState<string | null>(null);
  const [repairingDocId, setRepairingDocId] = useState<string | null>(null);
  const [ragConflictModal, setRagConflictModal] = useState<{
    conflictType: 'code' | 'content_hash';
    existingDocument: {
      id: string;
      code: string;
      title: string;
      effectiveFromYear: number | null;
      effectiveToYear: number | null;
      vectorStatus: string;
      chunksCount: number;
      uploadCount: number;
      isActive: boolean;
    };
  } | null>(null);
  const [editingDocLifecycle, setEditingDocLifecycle] = useState<{
    doc: RagLegalDocumentDto;
    effectiveFromYear: string;
    effectiveToYear: string;
    isActive: boolean;
  } | null>(null);
  const [isSavingDocLifecycle, setIsSavingDocLifecycle] = useState<boolean>(false);
  const [ragPreviewModal, setRagPreviewModal] = useState<{
    file: File;
    preview: PreviewRagDocumentResponseDto;
    code: string;
    title: string;
    category: string;
    effectiveFromYear: string;
    effectiveToYear: string;
    isActive: boolean;
    deactivateIds: Record<string, boolean>;
    applySettings: Record<string, boolean>;
    settingValues: Record<string, string>;
    ocrStartPageInput: string;
    ocrEndPageInput: string;
  } | null>(null);
  const [ragQuery, setRagQuery] = useState('Người phụ thuộc trên 18 tuổi đang theo học đại học cần hồ sơ chứng minh gì?');
  const [ragQueryTaxYear, setRagQueryTaxYear] = useState<string>('');
  const [ragQueryResult, setRagQueryResult] = useState<string | null>(null);
  const [isQueryingRag, setIsQueryingRag] = useState(false);

  const ragStats = useMemo(() => {
    let activeCount = 0;
    let inactiveCount = 0;
    let warningCount = 0;
    let totalChunks = 0;

    for (const doc of legalDocuments) {
      const isDocActive = doc.isActive !== undefined ? Boolean(doc.isActive) : doc.is_active !== false;
      const uploadCount = Number(doc.uploadCount ?? doc.upload_count ?? 1);
      const hasDupes = Array.isArray(doc.duplicateOfCodes) && doc.duplicateOfCodes.length > 0;
      const isDegraded = doc.vector_status === 'Degraded' || doc.vector_status === 'Error';

      if (isDocActive) activeCount++;
      else inactiveCount++;
      if (uploadCount > 1 || hasDupes || isDegraded) warningCount++;
      totalChunks += Number(doc.chunks_count ?? doc.chunksCount ?? 0);
    }

    return { activeCount, inactiveCount, warningCount, totalChunks };
  }, [legalDocuments]);

  const filteredLegalDocuments = useMemo(() => {
    const q = ragSearchQuery.trim().toLowerCase();
    return legalDocuments.filter((doc) => {
      const isDocActive = doc.isActive !== undefined ? Boolean(doc.isActive) : doc.is_active !== false;
      const uploadCount = Number(doc.uploadCount ?? doc.upload_count ?? 1);
      const hasDupes = Array.isArray(doc.duplicateOfCodes) && doc.duplicateOfCodes.length > 0;
      const isDegraded = doc.vector_status === 'Degraded' || doc.vector_status === 'Error';

      if (ragStatusFilter === 'active' && !isDocActive) return false;
      if (ragStatusFilter === 'inactive' && isDocActive) return false;
      if (ragStatusFilter === 'warning' && uploadCount <= 1 && !hasDupes && !isDegraded) return false;

      if (q) {
        const matchCode = String(doc.code || '').toLowerCase().includes(q);
        const matchTitle = String(doc.title || '').toLowerCase().includes(q);
        const matchCategory = String(doc.category || '').toLowerCase().includes(q);
        if (!matchCode && !matchTitle && !matchCategory) return false;
      }
      return true;
    });
  }, [legalDocuments, ragStatusFilter, ragSearchQuery]);

  const displayedRagChunksTotal = useMemo(
    () =>
      filteredLegalDocuments.reduce(
        (sum, doc) => sum + Number(doc.chunks_count ?? doc.chunksCount ?? 0),
        0
      ),
    [filteredLegalDocuments]
  );

  // Add Rule Form State
  const [newRuleForm, setNewRuleForm] = useState<Partial<AdminRule>>({
    code: 'R16',
    title: '',
    description: '',
    legalReference: 'TT 80/2021',
    riskLevel: 'warning',
    category: 'deductions',
    isActive: true
  });

  // Calculate active rules count
  const activeRulesCount = useMemo(() => rules.filter(r => r.isActive).length, [rules]);
  const totalRulesCount = rules.length;

  // Filtered Rules
  const filteredRules = useMemo(() => {
    return rules.filter(rule => {
      // Risk filter
      if (selectedRiskFilter !== 'all' && rule.riskLevel !== selectedRiskFilter) {
        return false;
      }
      // Status filter
      if (statusFilter === 'active' && !rule.isActive) return false;
      if (statusFilter === 'inactive' && rule.isActive) return false;
      // Category filter
      if (selectedCategoryFilter !== 'all' && rule.category !== selectedCategoryFilter) {
        return false;
      }
      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchCode = rule.code.toLowerCase().includes(q);
        const matchTitle = rule.title.toLowerCase().includes(q);
        const matchDesc = rule.description.toLowerCase().includes(q);
        const matchLegal = rule.legalReference.toLowerCase().includes(q);
        if (!matchCode && !matchTitle && !matchDesc && !matchLegal) {
          return false;
        }
      }
      return true;
    });
  }, [rules, selectedRiskFilter, statusFilter, selectedCategoryFilter, searchQuery]);

  // Nạp dữ liệu thật từ Backend khi mở trang
  useEffect(() => {
    let isMounted = true;
    const fetchAdminData = async () => {
      try {
        const rulesRes = await adminApi.getAdminRules();
        if (isMounted && rulesRes.data && rulesRes.data.length > 0) {
          setRules(prev => {
            return rulesRes.data.map(serverRule => {
              const existing = prev.find(p => p.code === serverRule.code);
              return {
                id: serverRule.id || serverRule.code,
                code: serverRule.code,
                title: serverRule.title,
                description: serverRule.description,
                legalReference: serverRule.legalReference || 'TT 80/2021',
                riskLevel: (serverRule.riskLevel as RiskLevel) || 'warning',
                riskLevelLabel:
                  serverRule.riskLevel === 'error'
                    ? 'Lỗi nghiêm trọng'
                    : serverRule.riskLevel === 'warning'
                    ? 'Cảnh báo xung đột'
                    : 'Gợi ý tối ưu',
                isActive: serverRule.isActive,
                category: (serverRule.category as any) || 'deductions',
                executionFrequency: existing?.executionFrequency || '100% hồ sơ quét',
                lastUpdated: 'Máy chủ thật',
                updatedBy: serverRule.updatedByName || 'Admin Kỹ thuật',
                conditionSnippet: serverRule.conditionSnippet || existing?.conditionSnippet || 'ruleValidator() === true',
                history: existing?.history || []
              };
            });
          });
        }
      } catch (err: unknown) {
        console.warn('Lỗi khi nạp rules từ backend:', err);
      }

      try {
        const settingsRes = await adminApi.getPublicSettings();
        const settingsData = settingsRes?.data || (settingsRes as any);
        if (isMounted && settingsData) {
          setTaxParams(prev => {
            const next: TaxParametersConfig = {
              ...prev,
              personalDeductionMonthly: settingsData.personalDeductionMonthly || prev.personalDeductionMonthly,
              personalDeductionYearly: settingsData.personalDeductionYearly || prev.personalDeductionYearly,
              dependentDeductionMonthly: settingsData.dependentDeductionMonthly || prev.dependentDeductionMonthly,
              dependentDeductionYearly: settingsData.dependentDeductionYearly || prev.dependentDeductionYearly,
              baseSalary: settingsData.baseSalary || prev.baseSalary,
              regionalMinWageZone1: settingsData.regionalMinWageZone1 ?? prev.regionalMinWageZone1,
              exemptionThreshold: settingsData.exemptionThreshold ?? prev.exemptionThreshold,
              socialInsuranceRate: settingsData.insuranceRates?.social ?? prev.socialInsuranceRate,
              healthInsuranceRate: settingsData.insuranceRates?.health ?? prev.healthInsuranceRate,
              unemploymentInsuranceRate: settingsData.insuranceRates?.unemployment ?? prev.unemploymentInsuranceRate,
              withholdingThreshold: settingsData.withholdingThreshold ?? prev.withholdingThreshold,
              withholdingFlatRate: settingsData.withholdingFlatRate ?? prev.withholdingFlatRate,
            };
            setBaselineTaxParams(next);
            return next;
          });

          const rawBrackets = settingsData.progressiveTaxBrackets 
            || (settingsData as any)?.data?.progressiveTaxBrackets
            || (settingsData.taxBrackets ? settingsData.taxBrackets.map((tb: any) => ({
                bracket: tb.bracketLevel,
                min: tb.monthlyMin,
                max: tb.monthlyMax,
                rate: tb.taxRate,
              })) : null);
          const loadedBrackets = rawBrackets;
          if (loadedBrackets && Array.isArray(loadedBrackets) && loadedBrackets.length > 0) {
            const formatted = loadedBrackets.map((b: any, idx: number) => ({
              bracket: idx + 1,
              min: Number(b.min || 0),
              max: b.max !== null && b.max !== undefined && b.max !== '' ? Number(b.max) : null,
              rate: Number(
                b.rate !== undefined && b.rate !== null && b.rate !== ''
                  ? b.rate
                  : b.taxRate !== undefined && b.taxRate !== null && b.taxRate !== ''
                  ? b.taxRate
                  : b.tax_rate !== undefined && b.tax_rate !== null && b.tax_rate !== ''
                  ? b.tax_rate
                  : 0
              ),
            }));
            setBracketsConfig(formatted);
            setBaselineBracketsConfig(formatted.map((b: DynamicTaxBracket) => ({ ...b })));
          }
        }
      } catch (err: unknown) {
        console.warn('Lỗi khi nạp settings:', err);
      }


      try {
        const ragRes = await adminApi.getRagDocuments();
        const rawList = Array.isArray(ragRes.data)
          ? ragRes.data
          : Array.isArray((ragRes.data as any)?.documents)
            ? (ragRes.data as any).documents
            : [];
        if (isMounted) {
          setLegalDocuments(rawList);
        }
      } catch (err: any) {
        if (isMounted) {
          toast.error('Không thể tải kho tri thức RAG', err?.message || 'Vui lòng kiểm tra kết nối máy chủ.');
        }
      }
    };

    fetchAdminData();
    return () => {
      isMounted = false;
    };
  }, []);

  // Handle Toggle Rule Status
  const handleToggleRule = async (ruleId: string) => {
    const targetRule = rules.find(r => r.id === ruleId || r.code === ruleId);
    if (!targetRule) return;
    const nextState = !targetRule.isActive;

    setRules(prev =>
      prev.map(r => (r.id === ruleId ? { ...r, isActive: nextState } : r))
    );
    showToast(`Đã ${nextState ? 'kích hoạt' : 'vô hiệu hóa'} quy tắc ${targetRule.code}`);

    try {
      await adminApi.updateAdminRule(targetRule.code, { isActive: nextState });
    } catch (err: unknown) {
      console.warn('Không thể đồng bộ trạng thái rule lên server:', err);
    }
  };

  const handleCreateRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRuleForm.title || !newRuleForm.code) {
      toast.error('Thiếu thông tin quy tắc', 'Vui lòng nhập mã quy tắc và tiêu đề.');
      return;
    }

    const newRule: AdminRule = {
      id: newRuleForm.code,
      code: newRuleForm.code,
      title: newRuleForm.title || 'Quy tắc mới',
      description: newRuleForm.description || '',
      legalReference: newRuleForm.legalReference || 'TT 80/2021',
      riskLevel: newRuleForm.riskLevel || 'warning',
      riskLevelLabel:
        newRuleForm.riskLevel === 'error'
          ? 'Lỗi nghiêm trọng'
          : newRuleForm.riskLevel === 'warning'
          ? 'Cảnh báo xung đột'
          : 'Gợi ý tối ưu',
      isActive: true,
      category: (newRuleForm.category as AdminRule['category']) || 'deductions',
      executionFrequency: 'Quy tắc mới tạo',
      lastUpdated: 'Hôm nay',
      updatedBy: 'Admin Kỹ thuật',
      conditionSnippet: 'customLogicRule() === true',
      history: [
        {
          version: 'v1.0',
          date: 'Hôm nay',
          editor: 'Admin Kỹ thuật',
          note: 'Khởi tạo quy tắc kiểm tra mới'
        }
      ]
    };

    setRules(prev => [newRule, ...prev]);
    setIsAddRuleModalOpen(false);
    setNewRuleForm({
      code: `R${rules.length + 2}`,
      title: '',
      description: '',
      legalReference: 'TT 80/2021',
      riskLevel: 'warning',
      category: 'deductions',
      isActive: true
    });
    showToast(`Đã thêm nháp quy tắc ${newRule.code} trên giao diện phiên hiện tại (chỉ lưu tạm trên UI).`);
  };

  const handleUpdateRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRule) return;

    setRules(prev =>
      prev.map(r => {
        if (r.id === editingRule.id) {
          return {
            ...editingRule,
            lastUpdated: 'Vừa xong',
            updatedBy: 'Admin Kỹ thuật (UI nháp)',
            history: [
              {
                version: 'v3.0 (UI nháp)',
                date: 'Hôm nay',
                editor: 'Admin Kỹ thuật',
                note: `Cập nhật nháp nội dung hiển thị (${editingRule.legalReference})`
              },
              ...(r.history || [])
            ]
          };
        }
        return r;
      })
    );
    setEditingRule(null);
    showToast(`Đã cập nhật tạm mô tả quy tắc ${editingRule.code} trên giao diện phiên hiện tại.`);
  };

  const triggerSync = async () => {
    setIsSyncModalOpen(true);
    setIsSyncing(true);
    setSyncProgress(25);
    try {
      const [rulesRes] = await Promise.all([
        adminApi.getAdminRules(),
        fetchRagDocuments(),
      ]);
      setSyncProgress(80);
      if (rulesRes.success && Array.isArray(rulesRes.data) && rulesRes.data.length > 0) {
        setRules((prev) =>
          rulesRes.data.map((serverRule) => {
            const existing = prev.find((p) => p.code === serverRule.code);
            return {
              id: serverRule.id || serverRule.code,
              code: serverRule.code,
              title: serverRule.title,
              description: serverRule.description,
              legalReference: serverRule.legalReference || 'TT 80/2021',
              riskLevel: (serverRule.riskLevel as RiskLevel) || 'warning',
              riskLevelLabel:
                serverRule.riskLevel === 'error'
                  ? 'Lỗi nghiêm trọng'
                  : serverRule.riskLevel === 'warning'
                    ? 'Cảnh báo xung đột'
                    : 'Gợi ý tối ưu',
              isActive: serverRule.isActive,
              category: (serverRule.category as any) || 'deductions',
              executionFrequency: existing?.executionFrequency || '100% hồ sơ quét',
              lastUpdated: 'Máy chủ thật',
              updatedBy: serverRule.updatedByName || 'Admin Kỹ thuật',
              conditionSnippet: serverRule.conditionSnippet || existing?.conditionSnippet || 'ruleValidator() === true',
              history: existing?.history || [],
            };
          })
        );
      }
      setSyncProgress(100);
      toast.success('Đã đồng bộ lại 15 quy tắc và kho tri thức RAG từ PostgreSQL.');
    } catch {
      toast.error('Không thể đồng bộ dữ liệu từ máy chủ.');
    } finally {
      setIsSyncing(false);
    }
  };

  const fetchRagDocuments = async () => {
    setIsLoadingDocs(true);
    try {
      const ragRes = await adminApi.getRagDocuments();
      if (ragRes.success && ragRes.data) {
        const rawList = Array.isArray(ragRes.data)
          ? ragRes.data
          : Array.isArray((ragRes.data as any)?.documents)
            ? (ragRes.data as any).documents
            : [];
        setLegalDocuments(rawList);
      } else {
        toast.error('Không thể tải danh sách văn bản RAG', ragRes.message || 'Phản hồi từ máy chủ không hợp lệ.');
      }
    } catch (err: any) {
      toast.error('Không thể tải danh sách văn bản RAG', err?.message || 'Lỗi kết nối máy chủ Backend.');
    } finally {
      setIsLoadingDocs(false);
    }
  };

  const handleUploadRagFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const maxFileSizeBytes = 30 * 1024 * 1024;
    if (file.size === 0) {
      toast.error('Tệp rỗng không hợp lệ', `Tệp "${file.name}" đang bị rỗng (0 bytes).`);
      e.target.value = '';
      return;
    }
    if (file.size > maxFileSizeBytes) {
      toast.error('Tệp vượt quá giới hạn 30MB', `Dung lượng tệp "${file.name}" vượt quá giới hạn tối đa 30MB.`);
      e.target.value = '';
      return;
    }
    if (!/\.(pdf|docx|txt|md)$/i.test(file.name)) {
      toast.error('Định dạng tệp không hỗ trợ', 'Chỉ chấp nhận tệp định dạng .pdf, .docx, .txt hoặc .md.');
      e.target.value = '';
      return;
    }

    setIsPreviewingDoc(true);
    const loadingToastId = toast.info(
      'Đang tiền kiểm văn bản',
      `Đang đọc và phân tích tác động pháp lý cho "${file.name}"...`,
      { duration: 0, persistNotification: false }
    );

    try {
      const formData = new FormData();
      formData.append('document', file);

      const res = await ragApi.previewDocument(formData);
      if (res.success && res.data) {
        applyPreviewModalData(file, res.data);
      } else {
        toast.error('Tiền kiểm văn bản thất bại', res.message || 'Không thể tiền phân tích tài liệu.');
      }
    } catch (err: any) {
      toast.error('Lỗi phân tích văn bản pháp luật', err?.message || 'Không thể đọc hoặc phân tích tệp tải lên.');
    } finally {
      toast.dismiss(loadingToastId);
      setIsPreviewingDoc(false);
      e.target.value = '';
    }
  };

  const applyPreviewModalData = (file: File, preview: PreviewRagDocumentResponseDto) => {
    const deactivateDefaults: Record<string, boolean> = {};
    preview.replacedDocuments.forEach((doc) => {
      deactivateDefaults[doc.id] = doc.isActive && doc.conflictType === 'repealed';
    });

    const applyDefaults: Record<string, boolean> = {};
    const editedValues: Record<string, string> = {};
    const proposedList =
      preview.proposedSettingChanges ||
      (preview as any).suggestedSettings ||
      [];
    proposedList.forEach((item: any) => {
      applyDefaults[item.settingKey] = false;
      editedValues[item.settingKey] =
        typeof item.newValue === 'object' && item.newValue !== null
          ? JSON.stringify(item.newValue)
          : String(item.newValue ?? '');
    });

    const rawExtractedCode = (preview.extractedMetadata.code || '').trim();
    const fallbackFileCode = file.name.replace(/\.[^/.]+$/, '').trim();
    const initialModalCode = !isPlaceholderRagCode(rawExtractedCode)
      ? rawExtractedCode
      : !isPlaceholderRagCode(fallbackFileCode)
      ? fallbackFileCode
      : '';

    const defaultStartPage = preview.ocrStartPage ?? 1;
    const defaultEndPage =
      preview.ocrEndPage ??
      (preview.totalPages ? Math.min(preview.totalPages, 120) : 120);

    setRagPreviewModal({
      file,
      preview,
      code: initialModalCode,
      title: preview.extractedMetadata.title || file.name.replace(/\.[^/.]+$/, ''),
      category: preview.extractedMetadata.category || 'Văn bản quy phạm pháp luật',
      effectiveFromYear: preview.extractedMetadata.effectiveFromYear
        ? String(preview.extractedMetadata.effectiveFromYear)
        : '',
      effectiveToYear: preview.extractedMetadata.effectiveToYear
        ? String(preview.extractedMetadata.effectiveToYear)
        : '',
      isActive: true,
      deactivateIds: deactivateDefaults,
      applySettings: applyDefaults,
      settingValues: editedValues,
      ocrStartPageInput: String(defaultStartPage),
      ocrEndPageInput: String(defaultEndPage),
    });
  };

  const handleRePreviewRagRange = async () => {
    if (!ragPreviewModal || isPreviewingDoc || isUploadingDoc) return;
    const startNum = Number(ragPreviewModal.ocrStartPageInput);
    const endNum = Number(ragPreviewModal.ocrEndPageInput);
    const totalPages = ragPreviewModal.preview.totalPages;

    if (!Number.isInteger(startNum) || !Number.isInteger(endNum) || startNum < 1 || endNum < startNum) {
      toast.error('Dải trang không hợp lệ', 'Vui lòng nhập "Từ trang" nhỏ hơn hoặc bằng "Đến trang" (>= 1).');
      return;
    }
    if (totalPages && endNum > totalPages) {
      toast.error('Vượt quá tổng số trang', `Tệp chỉ có ${totalPages} trang.`);
      return;
    }
    if (endNum - startNum + 1 > 120) {
      toast.error('Quá giới hạn 120 trang/lượt', 'Vui lòng chọn phạm vi tối đa 120 trang cho mỗi lần quét OCR.');
      return;
    }

    const targetFile = ragPreviewModal.file;
    setIsPreviewingDoc(true);
    const loadingToastId = toast.info(
      'Đang quét lại dải trang OCR',
      `Đang đọc trang ${startNum}–${endNum} của "${targetFile.name}"...`,
      { duration: 0, persistNotification: false }
    );

    try {
      const formData = new FormData();
      formData.append('document', targetFile);
      const res = await ragApi.previewDocument(formData, {
        ocrStartPage: startNum,
        ocrEndPage: endNum,
      });
      if (res.success && res.data) {
        applyPreviewModalData(targetFile, res.data);
        toast.success(`Đã quét xong trang ${startNum}–${endNum} (${res.data.chunksCountPreview} chunks)`);
      } else {
        toast.error('Quét lại dải trang thất bại', res.message || 'Không thể đọc dải trang đã chọn.');
      }
    } catch (err: any) {
      toast.error('Lỗi quét lại dải trang OCR', err?.message || 'Vui lòng kiểm tra lại phạm vi trang.');
    } finally {
      toast.dismiss(loadingToastId);
      setIsPreviewingDoc(false);
    }
  };

  const isPlaceholderRagCode = (raw: string): boolean => {
    const normalized = raw.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!normalized) return true;
    const placeholders = new Set([
      'n/a',
      'na',
      'n_a',
      'none',
      'null',
      'undefined',
      'chưa xác định',
      'chua xac dinh',
      'không xác định',
      'khong xac dinh',
    ]);
    return placeholders.has(normalized);
  };

  const normalizeRagCode = (raw: string): string => {
    return raw
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .replace(/[^a-zA-Z0-9_\-\.\/ ]/g, '_')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const validateRagPreviewInputs = (): {
    valid: boolean;
    codeError?: string;
    yearError?: string;
  } => {
    if (!ragPreviewModal) return { valid: false };
    const trimmedCode = ragPreviewModal.code.trim();
    const cleanedCode = normalizeRagCode(trimmedCode);
    let codeError: string | undefined;
    if (!trimmedCode) {
      codeError = 'Số hiệu văn bản không được để trống.';
    } else if (isPlaceholderRagCode(trimmedCode) || isPlaceholderRagCode(cleanedCode)) {
      codeError = 'Không được dùng "N/A", "Chưa xác định" hay "Không xác định" làm số hiệu. Hãy nhập số hiệu chính thức.';
    } else if (cleanedCode.length < 3) {
      codeError = 'Số hiệu văn bản phải có tối thiểu 3 ký tự hợp lệ.';
    }

    const fromRaw = ragPreviewModal.effectiveFromYear.trim();
    const toRaw = ragPreviewModal.effectiveToYear.trim();
    let yearError: string | undefined;
    if (fromRaw && !/^\d{4}$/.test(fromRaw)) {
      yearError = 'Năm bắt đầu hiệu lực phải gồm đúng 4 chữ số.';
    } else if (toRaw && !/^\d{4}$/.test(toRaw)) {
      yearError = 'Năm hết hiệu lực phải gồm đúng 4 chữ số.';
    } else if (fromRaw && toRaw && Number(toRaw) < Number(fromRaw)) {
      yearError = 'Năm hết hiệu lực phải lớn hơn hoặc bằng năm bắt đầu.';
    }

    return {
      valid: !codeError && !yearError,
      codeError,
      yearError,
    };
  };

  const ragInputValidation = validateRagPreviewInputs();

  const executeRagUpload = async (conflictMode: 'reject' | 'overwrite') => {
    if (!ragPreviewModal) return;

    const validation = validateRagPreviewInputs();
    if (!validation.valid) {
      toast.error(
        'Thông tin văn bản chưa hợp lệ',
        validation.codeError || validation.yearError || 'Vui lòng kiểm tra lại số hiệu và năm hiệu lực.'
      );
      return;
    }

    setIsUploadingDoc(true);
    try {
      const deactivateDocumentIds = Object.entries(ragPreviewModal.deactivateIds)
        .filter(([, checked]) => checked)
        .map(([id]) => id);

      const replacedDocumentCodes = Array.from(
        new Set([
          ...ragPreviewModal.preview.replacedDocuments.map((d) => d.code),
          ...ragPreviewModal.preview.unmatchedReplacedCodes,
        ])
      );

      const formData = new FormData();
      formData.append('document', ragPreviewModal.file);
      formData.append('code', ragPreviewModal.code.trim());
      formData.append('title', ragPreviewModal.title.trim() || ragPreviewModal.file.name);
      formData.append('category', ragPreviewModal.category.trim() || 'Văn bản quy phạm pháp luật');
      formData.append('isActive', String(ragPreviewModal.isActive));
      formData.append('conflictMode', conflictMode);

      if (/^\d{4}$/.test(ragPreviewModal.effectiveFromYear.trim())) {
        formData.append('effectiveFromYear', ragPreviewModal.effectiveFromYear.trim());
      }
      if (/^\d{4}$/.test(ragPreviewModal.effectiveToYear.trim())) {
        formData.append('effectiveToYear', ragPreviewModal.effectiveToYear.trim());
      }
      if (replacedDocumentCodes.length > 0) {
        formData.append('replacedDocumentCodes', JSON.stringify(replacedDocumentCodes));
      }
      if (deactivateDocumentIds.length > 0) {
        formData.append('deactivateDocumentIds', JSON.stringify(deactivateDocumentIds));
      }
      if (ragPreviewModal.preview.ocrStartPage !== undefined) {
        formData.append('ocrStartPage', String(ragPreviewModal.preview.ocrStartPage));
      }
      if (ragPreviewModal.preview.ocrEndPage !== undefined) {
        formData.append('ocrEndPage', String(ragPreviewModal.preview.ocrEndPage));
      }

      const uploadRes = await ragApi.uploadDocument(formData);
      if (!uploadRes.success) {
        toast.error('Nạp tài liệu thất bại', uploadRes.message || 'Không thể nạp tài liệu vào kho RAG.');
        return;
      }

      const previewSnapshot = ragPreviewModal;
      const deactivatedCount = uploadRes.data?.deactivatedCount ?? deactivateDocumentIds.length;
      const degradedCount = Number(uploadRes.data?.degradedChunksCount || 0);
      const wasUpdated = Boolean(uploadRes.data?.wasUpdated);
      const savedCode = uploadRes.data?.code || previewSnapshot.code;
      const actionVerb = wasUpdated ? 'Đã cập nhật văn bản trùng mã' : 'Đã nạp văn bản mới';

      const savedDocId = uploadRes.data?.documentId || uploadRes.data?.id;
      if (savedDocId) {
        const optimisticDoc: RagLegalDocumentDto = {
          id: savedDocId,
          code: savedCode,
          title: uploadRes.data?.title || previewSnapshot.title.trim() || previewSnapshot.file.name,
          category: uploadRes.data?.category || previewSnapshot.category.trim() || 'Thông tư Bộ Tài Chính',
          chunks_count: Number(uploadRes.data?.chunksCount || 1),
          chunksCount: Number(uploadRes.data?.chunksCount || 1),
          vector_status: uploadRes.data?.vectorStatus || 'Ready',
          is_active: uploadRes.data?.isActive !== undefined ? Boolean(uploadRes.data.isActive) : previewSnapshot.isActive,
          isActive: uploadRes.data?.isActive !== undefined ? Boolean(uploadRes.data.isActive) : previewSnapshot.isActive,
          effective_from_year: uploadRes.data?.effectiveFromYear ?? null,
          effectiveFromYear: uploadRes.data?.effectiveFromYear ?? null,
          effective_to_year: uploadRes.data?.effectiveToYear ?? null,
          effectiveToYear: uploadRes.data?.effectiveToYear ?? null,
          replaced_document_codes: uploadRes.data?.replacedDocumentCodes || replacedDocumentCodes,
          replacedDocumentCodes: uploadRes.data?.replacedDocumentCodes || replacedDocumentCodes,
          upload_count: Number(uploadRes.data?.uploadCount || 1),
          uploadCount: Number(uploadRes.data?.uploadCount || 1),
          content_hash: uploadRes.data?.contentHash || null,
          contentHash: uploadRes.data?.contentHash || null,
          last_embedded_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
        };
        const deactivatedSet = new Set(deactivateDocumentIds);
        setLegalDocuments((prev) => {
          const updatedPrev = prev
            .filter((item) => item.id !== savedDocId && item.code !== savedCode)
            .map((item) =>
              deactivatedSet.has(item.id)
                ? { ...item, isActive: false, is_active: false }
                : item
            );
          return [optimisticDoc, ...updatedPrev];
        });
      }

      setSearchQuery('');
      setSelectedCategoryFilter('all');
      setStatusFilter('all');
      setRagStatusFilter('all');
      setRagSearchQuery('');
      setRagConflictModal(null);
      setRagPreviewModal(null);

      if (degradedCount > 0 || uploadRes.data?.vectorStatus === 'Degraded') {
        toast.warning(
          `${actionVerb} "${savedCode}" ở trạng thái Degraded`,
          uploadRes.data?.warning ||
            `Có ${degradedCount} phân đoạn dùng vector dự phòng do lỗi/quá hạn mức Gemini Embedding.`
        );
      } else {
        toast.success(
          `${actionVerb} "${savedCode}" (${uploadRes.data?.chunksCount || 1} chunks)`,
          deactivatedCount > 0 ? `Đã vô hiệu hóa ${deactivatedCount} văn bản cũ` : 'Đã đồng bộ vào kho tri thức RAG'
        );
      }

      await fetchRagDocuments();

      const selectedSettings = previewSnapshot.preview.proposedSettingChanges.filter(
        (ch) => previewSnapshot.applySettings[ch.settingKey]
      );
      const hasBracketProposal = previewSnapshot.preview.proposedSettingChanges.some(
        (ch) => ch.settingKey === 'progressive_tax_brackets'
      );

      if (!isSuperAdmin && (selectedSettings.length > 0 || hasBracketProposal)) {
        toast.warning(
          'Chưa áp dụng thay đổi biểu thuế / tham số',
          'Tài khoản admin_manager không có quyền cập nhật biểu thuế lũy tiến hoặc System Settings. Vui lòng đăng nhập Super Admin để áp dụng.'
        );
      } else if (selectedSettings.length > 0 && isSuperAdmin) {
        try {
          const settingsPayload = selectedSettings.map((ch) => {
            const canonicalKey = ch.settingKey === 'tax_exemption_threshold' ? 'exemption_threshold' : ch.settingKey;
            const rawVal = (previewSnapshot.settingValues[ch.settingKey] ?? '').trim();

            if (canonicalKey === 'progressive_tax_brackets') {
              let parsedBrackets: any = null;
              try {
                parsedBrackets = rawVal ? JSON.parse(rawVal) : ch.newValue;
              } catch {
                throw new Error('Dữ liệu biểu thuế lũy tiến không đúng định dạng JSON hợp lệ.');
              }
              if (!Array.isArray(parsedBrackets) || parsedBrackets.length === 0) {
                throw new Error('Biểu thuế lũy tiến mới phải có ít nhất 1 bậc thuế hợp lệ.');
              }
              const cleanBrackets = parsedBrackets.map((b: any, idx: number) => ({
                bracket: Number(b.bracket ?? b.level ?? b.tier ?? idx + 1),
                min: Number(b.min ?? b.minIncome ?? 0),
                max:
                  b.max !== null && b.max !== undefined && b.max !== ''
                    ? Number(b.max)
                    : b.maxIncome !== null && b.maxIncome !== undefined && b.maxIncome !== ''
                    ? Number(b.maxIncome)
                    : null,
                rate: Number(b.rate ?? b.taxRate ?? 0),
                quickDeduction:
                  b.quickDeduction !== undefined && b.quickDeduction !== null
                    ? Number(b.quickDeduction)
                    : undefined,
              }));
              return { key: canonicalKey, jsonValue: cleanBrackets };
            }

            const normalizedDigits = /^\d{1,3}(?:[.,]\d{3})+$/.test(rawVal)
              ? rawVal.replace(/[.,]/g, '')
              : rawVal;
            const numVal = Number(normalizedDigits);
            return !isNaN(numVal) && normalizedDigits !== ''
              ? { key: canonicalKey, numericValue: numVal }
              : { key: canonicalKey, jsonValue: rawVal };
          });

          const updateRes = await adminApi.updateSettings({ settings: settingsPayload });
          if (!updateRes || updateRes.success === false) {
            throw new Error(updateRes?.message || 'Không thể lưu cập nhật cấu hình tham số / biểu thuế vào cơ sở dữ liệu.');
          }
          toast.success(`Đã cập nhật ${selectedSettings.length} tham số hệ thống theo văn bản mới.`);

          const settingsRes = await adminApi.getPublicSettings();
          const settingsData = settingsRes?.data || (settingsRes as any);
          if (settingsData) {
            setTaxParams(prev => {
              const next: TaxParametersConfig = {
                ...prev,
                personalDeductionMonthly: settingsData.personalDeductionMonthly || prev.personalDeductionMonthly,
                personalDeductionYearly: settingsData.personalDeductionYearly || prev.personalDeductionYearly,
                dependentDeductionMonthly: settingsData.dependentDeductionMonthly || prev.dependentDeductionMonthly,
                dependentDeductionYearly: settingsData.dependentDeductionYearly || prev.dependentDeductionYearly,
                baseSalary: settingsData.baseSalary || prev.baseSalary,
                exemptionThreshold: settingsData.exemptionThreshold ?? prev.exemptionThreshold,
                socialInsuranceRate: settingsData.insuranceRates?.social ?? prev.socialInsuranceRate,
                healthInsuranceRate: settingsData.insuranceRates?.health ?? prev.healthInsuranceRate,
                unemploymentInsuranceRate: settingsData.insuranceRates?.unemployment ?? prev.unemploymentInsuranceRate,
                withholdingThreshold: settingsData.withholdingThreshold ?? prev.withholdingThreshold,
                withholdingFlatRate: settingsData.withholdingFlatRate ?? prev.withholdingFlatRate,
              };
              setBaselineTaxParams(next);
              return next;
            });

            const rawBrackets =
              settingsData.progressiveTaxBrackets ||
              (Array.isArray(settingsData.taxBrackets)
                ? settingsData.taxBrackets.map((tb: any) => ({
                    bracket: tb.bracketLevel,
                    min: tb.monthlyMin,
                    max: tb.monthlyMax,
                    rate: tb.taxRate,
                  }))
                : null);
            if (Array.isArray(rawBrackets) && rawBrackets.length > 0) {
              const formattedBrackets: DynamicTaxBracket[] = rawBrackets.map((b: any, idx: number) => ({
                bracket: Number(b.bracket ?? b.level ?? idx + 1),
                min: Number(b.min ?? 0),
                max: b.max !== null && b.max !== undefined && b.max !== '' ? Number(b.max) : null,
                rate: Number(b.rate ?? b.taxRate ?? b.tax_rate ?? 0),
              }));
              setBracketsConfig(formattedBrackets);
              setBaselineBracketsConfig(formattedBrackets.map((b) => ({ ...b })));
            }
          }
        } catch (settingsErr: any) {
          toast.warning(
            'Đã nạp văn bản nhưng cập nhật cấu hình thuế thất bại',
            settingsErr?.message || 'Vui lòng kiểm tra và lưu lại thông số trong tab Cấu hình Tham số.'
          );
        }
      }
    } catch (err: any) {
      if (Number(err?.statusCode) === 409) {
        const conflictData =
          err?.data || (err?.originalError as any)?.response?.data?.data || null;
        if (conflictData && conflictData.existingDocument) {
          setRagConflictModal(conflictData);
          return;
        }
      }
      const isTimeoutOrNetwork =
        Boolean(err?.isNetworkError) ||
        err?.errorCode === 'TIMEOUT_ERROR' ||
        Number(err?.statusCode) === 0;
      if (isTimeoutOrNetwork) {
        toast.warning(
          'Kết nối nạp tài liệu bị gián đoạn hoặc quá thời gian chờ',
          'Quá trình nhúng vector phía máy chủ có thể vẫn đang chạy. Hãy làm mới danh sách để kiểm tra trước khi nạp lại.'
        );
      } else {
        toast.error('Lỗi nạp tài liệu vào kho RAG', err?.message || 'Vui lòng kiểm tra lại tệp hoặc thử lại sau.');
      }
    } finally {
      setIsUploadingDoc(false);
    }
  };

  const handleConfirmRagUpload = () => {
    void executeRagUpload('reject');
  };

  const handleRepairRagDocument = async (doc: RagLegalDocumentDto) => {
    if (repairingDocId) return;
    setRepairingDocId(doc.id);
    try {
      const res = await ragApi.repairDocument(doc.id);
      if (res.success && res.data) {
        const repairedCount = Number(res.data.repairedCount || 0);
        const remainingDegraded = Number(res.data.remainingDegraded || 0);
        if (remainingDegraded === 0) {
          toast.success(
            `Đã phục hồi "${doc.code}" sang trạng thái Ready`,
            `Đã nhúng lại thành công ${repairedCount} phân đoạn vector.`
          );
        } else {
          toast.warning(
            `Chưa phục hồi hết toàn bộ "${doc.code}"`,
            `Đã sửa ${repairedCount} phân đoạn, còn ${remainingDegraded} phân đoạn chưa nhúng được do giới hạn Gemini.`
          );
        }
        await fetchRagDocuments();
      } else {
        toast.error('Không thể phục hồi vector', res.message || 'Thao tác không thành công.');
      }
    } catch (err: any) {
      toast.error('Lỗi phục hồi vector tài liệu', err?.message || 'Vui lòng thử lại sau ít phút.');
    } finally {
      setRepairingDocId(null);
    }
  };

  const handleToggleRagDocStatus = async (doc: RagLegalDocumentDto) => {
    const currentIsActive = doc.isActive !== undefined ? Boolean(doc.isActive) : doc.is_active !== false;
    const nextIsActive = !currentIsActive;
    setTogglingDocId(doc.id);
    try {
      const res = await ragApi.updateDocumentStatus(doc.id, { isActive: nextIsActive });
      if (res.success) {
        setLegalDocuments((prev) =>
          prev.map((item) =>
            item.id === doc.id ? { ...item, isActive: nextIsActive, is_active: nextIsActive } : item
          )
        );
        toast.success(
          nextIsActive
            ? `Đã kích hoạt lại "${doc.code}"`
            : `Đã chuyển "${doc.code}" sang Hết hiệu lực`
        );
      } else {
        toast.error('Không thể cập nhật trạng thái văn bản', res.message || 'Thao tác không thành công.');
      }
    } catch (err: any) {
      toast.error('Lỗi cập nhật trạng thái văn bản', err?.message || 'Không thể cập nhật trạng thái văn bản.');
    } finally {
      setTogglingDocId(null);
    }
  };

  const handleSaveDocLifecycle = async () => {
    if (!editingDocLifecycle || isSavingDocLifecycle) return;
    const trimmedFrom = editingDocLifecycle.effectiveFromYear.trim();
    const trimmedTo = editingDocLifecycle.effectiveToYear.trim();
    if (trimmedFrom && !/^\d{4}$/.test(trimmedFrom)) {
      toast.error('Năm bắt đầu không hợp lệ', 'Vui lòng nhập năm hiệu lực gồm đúng 4 chữ số.');
      return;
    }
    if (trimmedTo && !/^\d{4}$/.test(trimmedTo)) {
      toast.error('Năm kết thúc không hợp lệ', 'Vui lòng nhập năm hết hiệu lực gồm đúng 4 chữ số hoặc để trống.');
      return;
    }

    const fromYearVal = trimmedFrom ? Number(trimmedFrom) : null;
    const toYearVal = trimmedTo ? Number(trimmedTo) : null;
    if (fromYearVal !== null && toYearVal !== null && toYearVal < fromYearVal) {
      toast.error('Khoảng năm hiệu lực không hợp lệ', 'Năm hết hiệu lực phải lớn hơn hoặc bằng năm bắt đầu.');
      return;
    }

    setIsSavingDocLifecycle(true);
    try {
      const res = await ragApi.updateDocumentStatus(editingDocLifecycle.doc.id, {
        isActive: editingDocLifecycle.isActive,
        effectiveFromYear: fromYearVal,
        effectiveToYear: toYearVal,
      });
      if (res.success) {
        setLegalDocuments((prev) =>
          prev.map((item) =>
            item.id === editingDocLifecycle.doc.id
              ? {
                  ...item,
                  isActive: editingDocLifecycle.isActive,
                  is_active: editingDocLifecycle.isActive,
                  effectiveFromYear: fromYearVal,
                  effective_from_year: fromYearVal,
                  effectiveToYear: toYearVal,
                  effective_to_year: toYearVal,
                }
              : item
          )
        );
        toast.success(`Đã cập nhật vòng đời hiệu lực cho "${editingDocLifecycle.doc.code}"`);
        setEditingDocLifecycle(null);
      } else {
        toast.error('Không thể cập nhật vòng đời', res.message || 'Thao tác thất bại.');
      }
    } catch (err: any) {
      toast.error('Lỗi cập nhật vòng đời văn bản', err?.message || 'Không thể lưu thay đổi.');
    } finally {
      setIsSavingDocLifecycle(false);
    }
  };

  const handleDeleteDocument = async (id: string, title: string) => {
    const confirmed = window.confirm(`Bạn có chắc chắn muốn xóa văn bản "${title}" và toàn bộ vector liên quan khỏi kho tri thức RAG?`);
    if (!confirmed) return;

    try {
      await adminApi.deleteRagDocument(id);
      toast.success(`Đã xóa văn bản "${title}" khỏi kho RAG.`);
      await fetchRagDocuments();
    } catch (err: any) {
      toast.error('Không thể xóa văn bản RAG', err?.message || 'Đã xảy ra lỗi khi xóa tài liệu.');
    }
  };

  // RAG Semantic Query trực tiếp từ backend vector chunks
  const handleRunRagQuery = async () => {
    if (!ragQuery.trim()) return;
    setIsQueryingRag(true);
    try {
      const parsedTaxYear = ragQueryTaxYear ? Number(ragQueryTaxYear) : undefined;
      const res = await adminApi.queryRag(ragQuery.trim(), parsedTaxYear);
      if (res.data && res.data.length > 0) {
        const topMatch = res.data[0];
        const lines = [
          `• Căn cứ: ${topMatch.documentCode} (${topMatch.documentTitle})`,
          `• Độ tương đồng Cosine: ${(topMatch.similarity * 100).toFixed(1)}% (gemini-embedding-001 · Float8[] 768 chiều)`,
          `• Nội dung trích dẫn:\n"${topMatch.content}"`
        ];
        if (res.data.length > 1) {
          lines.push(`\n[Tìm thấy thêm ${res.data.length - 1} phân đoạn liên quan khác trong kho tri thức]`);
        }
        setRagQueryResult(lines.join('\n'));
      } else {
        setRagQueryResult('Không tìm thấy đoạn trích dẫn nào có độ tương đồng đủ cao trong kho tri thức hiện tại.');
      }
    } catch (err: any) {
      console.warn('Lỗi khi truy vấn vector RAG:', err);
      setRagQueryResult('Đã xảy ra lỗi khi kết nối truy vấn vector ngữ nghĩa.');
    } finally {
      setIsQueryingRag(false);
    }
  };

  // Calculate simulated tax with dynamic parameters and dynamic brackets
  const simulatedTax = useMemo(() => {
    const personal = taxParams.personalDeductionMonthly;
    const dependents = taxParams.dependentDeductionMonthly * simulatedDependents;
    const insuranceBase = Math.min(simulatedMonthlyIncome, taxParams.baseSalary * 20);
    const insurance = insuranceBase * (taxParams.socialInsuranceRate + taxParams.healthInsuranceRate + taxParams.unemploymentInsuranceRate) / 100;
    const taxableIncome = Math.max(0, simulatedMonthlyIncome - personal - dependents - insurance);

    // Calculate with dynamic progressive brackets
    let tax = 0;
    for (const b of bracketsConfig) {
      if (taxableIncome > b.min) {
        const amountInBracket = b.max !== null 
          ? Math.min(taxableIncome, b.max) - b.min
          : taxableIncome - b.min;
        if (amountInBracket > 0) {
          tax += (amountInBracket * b.rate) / 100;
        }
      }
    }

    return {
      taxableIncome,
      tax: Math.max(0, Math.round(tax)),
      insurance: Math.round(insurance),
      personal,
      dependents
    };
  }, [simulatedMonthlyIncome, simulatedDependents, taxParams, bracketsConfig]);

  const handleBracketChange = (index: number, field: 'min' | 'max' | 'rate', value: number | null) => {
    setBracketsConfig((prev) => {
      const updated = prev.map((item, i) => {
        if (i !== index) return { ...item };
        if (field === 'rate') {
          const numRate = value !== null && !isNaN(Number(value)) ? Number(value) : 0;
          return { ...item, rate: numRate };
        }
        return { ...item, [field]: value };
      });

      // Quy tắc Sync Xuôi: Nếu sửa Max của Bậc K (K < length - 1) -> Tự động cập nhật Min của Bậc K+1
      if (field === 'max' && value !== null && index < updated.length - 1) {
        updated[index + 1] = {
          ...updated[index + 1],
          min: value,
        };
      }

      // Quy tắc Sync Ngược: Nếu sửa Min của Bậc K (K > 0) -> Tự động cập nhật Max của Bậc K-1
      if (field === 'min' && value !== null && index > 0) {
        updated[index - 1] = {
          ...updated[index - 1],
          max: value,
        };
      }

      // Đảm bảo bậc 1 luôn có min = 0 và bậc cuối luôn có max = null
      if (updated.length > 0) {
        updated[0].min = 0;
        updated[updated.length - 1].max = null;
      }

      return updated;
    });
  };

  const handleAddBracket = () => {
    setBracketsConfig((prev) => {
      const len = prev.length;
      if (len === 0) {
        return [{ bracket: 1, min: 0, max: null, rate: 5 }];
      }

      const lastBracket = prev[len - 1];
      const prevStep = len > 1 && prev[len - 2].max !== null
        ? Math.max(5000000, lastBracket.min - prev[len - 2].min)
        : 10000000;

      const newMaxForPrev = lastBracket.min + prevStep;
      const newRate = Math.min(100, (lastBracket.rate || 0) + 5);

      const updated = [...prev];
      updated[len - 1] = {
        ...lastBracket,
        max: newMaxForPrev,
      };

      updated.push({
        bracket: len + 1,
        min: newMaxForPrev,
        max: null,
        rate: newRate,
      });

      return updated.map((b, idx) => ({ ...b, bracket: idx + 1 }));
    });
  };

  const handleRemoveBracket = (index: number) => {
    if (index === 0) return; // Không xóa bậc 1

    setBracketsConfig((prev) => {
      if (prev.length <= 1) return prev;

      const filtered = prev.filter((_, i) => i !== index);

      // Nếu xóa bậc cuối cùng, bậc áp chót trở thành bậc cuối -> max = null
      if (index >= filtered.length) {
        filtered[filtered.length - 1].max = null;
      } else {
        // Nếu xóa bậc ở giữa, nối bậc tiếp theo với max của bậc trước
        filtered[index].min = filtered[index - 1].max ?? filtered[index].min;
      }

      filtered[0].min = 0;
      filtered[filtered.length - 1].max = null;

      return filtered.map((b, idx) => ({ ...b, bracket: idx + 1 }));
    });
  };

  const handleSaveBrackets = async () => {
    const cleanBrackets: DynamicTaxBracket[] = bracketsConfig.map((item, idx) => ({
      bracket: idx + 1,
      min: Number(item.min || 0),
      max: item.max !== null && item.max !== undefined && !isNaN(Number(item.max)) ? Number(item.max) : null,
      rate: item.rate !== undefined && item.rate !== null && !isNaN(Number(item.rate)) ? Number(item.rate) : 0,
    }));

    const changes: Array<{ label: string; oldValue: string; newValue: string }> = [];
    const maxLen = Math.max(baselineBracketsConfig.length, cleanBrackets.length);
    for (let i = 0; i < maxLen; i++) {
      const oldB = baselineBracketsConfig[i];
      const newB = cleanBrackets[i];
      const formatB = (b?: DynamicTaxBracket) =>
        b
          ? `${(b.min / 1e6).toLocaleString('vi-VN')}–${b.max !== null ? (b.max / 1e6).toLocaleString('vi-VN') + ' tr' : 'trở lên'} (${b.rate}%)`
          : '(Chưa có)';
      if (
        !oldB ||
        !newB ||
        oldB.min !== newB.min ||
        oldB.max !== newB.max ||
        oldB.rate !== newB.rate
      ) {
        changes.push({
          label: `Bậc thuế ${i + 1}`,
          oldValue: formatB(oldB),
          newValue: formatB(newB),
        });
      }
    }

    if (changes.length === 0) {
      showToast('Không có thay đổi nào ở Biểu thuế lũy tiến so với cấu hình đang lưu.');
      return;
    }

    setPendingSettingsDiff({
      type: 'brackets',
      changes,
      payload: {
        settingKey: 'progressive_tax_brackets',
        jsonValue: cleanBrackets,
        settings: [
          {
            key: 'progressive_tax_brackets',
            jsonValue: cleanBrackets,
          },
        ],
        progressiveTaxBrackets: cleanBrackets,
      },
    });
  };

  const handleSaveTaxParams = async () => {
    const fieldSpecs: Array<{
      field: keyof TaxParametersConfig;
      key: string;
      label: string;
      unit: string;
    }> = [
      { field: 'personalDeductionMonthly', key: 'personal_deduction_monthly', label: 'Giảm trừ bản thân (tháng)', unit: 'VNĐ' },
      { field: 'personalDeductionYearly', key: 'personal_deduction_yearly', label: 'Giảm trừ bản thân (năm)', unit: 'VNĐ' },
      { field: 'dependentDeductionMonthly', key: 'dependent_deduction_monthly', label: 'Giảm trừ phụ thuộc (tháng)', unit: 'VNĐ' },
      { field: 'dependentDeductionYearly', key: 'dependent_deduction_yearly', label: 'Giảm trừ phụ thuộc (năm)', unit: 'VNĐ' },
      { field: 'baseSalary', key: 'base_salary', label: 'Mức lương cơ sở', unit: 'VNĐ' },
      { field: 'regionalMinWageZone1', key: 'regional_min_wage_zone1', label: 'Lương tối thiểu Vùng I (BHTN trần)', unit: 'VNĐ' },
      { field: 'exemptionThreshold', key: 'exemption_threshold', label: 'Ngưỡng miễn thuế', unit: 'VNĐ' },
      { field: 'socialInsuranceRate', key: 'social_insurance_rate', label: 'Tỷ lệ BHXH bắt buộc', unit: '%' },
      { field: 'healthInsuranceRate', key: 'health_insurance_rate', label: 'Tỷ lệ BHYT bắt buộc', unit: '%' },
      { field: 'unemploymentInsuranceRate', key: 'unemployment_insurance_rate', label: 'Tỷ lệ BHTN bắt buộc', unit: '%' },
      { field: 'withholdingThreshold', key: 'withholding_threshold', label: 'Ngưỡng khấu trừ vãng lai', unit: 'VNĐ' },
      { field: 'withholdingFlatRate', key: 'withholding_flat_rate', label: 'Thuế suất khấu trừ vãng lai', unit: '%' },
    ];

    const changes = fieldSpecs
      .filter((spec) => Number(taxParams[spec.field]) !== Number(baselineTaxParams[spec.field]))
      .map((spec) => ({
        label: spec.label,
        oldValue: `${Number(baselineTaxParams[spec.field]).toLocaleString('vi-VN')} ${spec.unit}`,
        newValue: `${Number(taxParams[spec.field]).toLocaleString('vi-VN')} ${spec.unit}`,
      }));

    if (changes.length === 0) {
      showToast('Không có tham số nào thay đổi so với cấu hình đang lưu.');
      return;
    }

    setPendingSettingsDiff({
      type: 'params',
      changes,
      payload: {
        settings: fieldSpecs.map((spec) => ({
          key: spec.key,
          numericValue: taxParams[spec.field],
        })),
      },
    });
  };

  const handleConfirmPendingSettingsSave = async () => {
    if (!pendingSettingsDiff) return;

    if (pendingSettingsDiff.type === 'brackets') {
      setIsSavingBrackets(true);
    }
    setIsConfirmingSettingsSave(true);

    try {
      await adminApi.updateSettings(pendingSettingsDiff.payload);

      if (pendingSettingsDiff.type === 'brackets') {
        showToast('🎉 Đã lưu và cập nhật Biểu thuế lũy tiến động thành công trên toàn hệ thống!');
        try {
          const refreshed = await adminApi.getPublicSettings();
          const refreshedData = refreshed?.data || (refreshed as any);
          const refreshedBrackets = refreshedData?.progressiveTaxBrackets
            || (refreshedData as any)?.data?.progressiveTaxBrackets
            || (refreshedData?.taxBrackets ? refreshedData.taxBrackets.map((tb: any) => ({
                bracket: tb.bracketLevel,
                min: tb.monthlyMin,
                max: tb.monthlyMax,
                rate: tb.taxRate,
              })) : null);
          if (refreshedBrackets && Array.isArray(refreshedBrackets) && refreshedBrackets.length > 0) {
            const formatted = refreshedBrackets.map((b: any, idx: number) => ({
              bracket: idx + 1,
              min: Number(b.min || 0),
              max: b.max !== null && b.max !== undefined && b.max !== '' ? Number(b.max) : null,
              rate: Number(
                b.rate !== undefined && b.rate !== null && b.rate !== ''
                  ? b.rate
                  : b.taxRate !== undefined && b.taxRate !== null && b.taxRate !== ''
                  ? b.taxRate
                  : b.tax_rate !== undefined && b.tax_rate !== null && b.tax_rate !== ''
                  ? b.tax_rate
                  : 0
              ),
            }));
            setBracketsConfig(formatted);
            setBaselineBracketsConfig(formatted.map((b: DynamicTaxBracket) => ({ ...b })));
          }
        } catch (refreshErr) {
          console.warn('Lỗi khi tải lại settings sau khi lưu:', refreshErr);
        }
      } else {
        setBaselineTaxParams({ ...taxParams });
        showToast('Đã lưu và áp dụng toàn diện tham số thuế mới trên toàn hệ thống!');
      }

      setPendingSettingsDiff(null);
    } catch (err: unknown) {
      console.warn('Lỗi khi xác nhận lưu cấu hình:', err);
      showToast('Không thể lưu cấu hình thuế. Vui lòng kiểm tra quyền Super Admin.');
    } finally {
      setIsSavingBrackets(false);
      setIsConfirmingSettingsSave(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">

      {/* Navigation Breadcrumb */}
      {onNavigate && (
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="hover:text-emerald-700 font-medium transition-colors cursor-pointer"
          >
            Bảng điều khiển
          </button>
          <span className="text-slate-300">/</span>
          <span className="text-slate-900 font-semibold">Phân hệ Quản trị Rule Engine</span>
        </div>
      )}

      {/* ========================================================
          A. HEADER PHÂN HỆ ADMIN (Khối Card trắng bo góc trên cùng)
          ======================================================== */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          {/* Bên trái: Icon + Tiêu đề lớn + 3 Badges */}
          <div className="space-y-3.5">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-emerald-50 border border-emerald-200/80 flex items-center justify-center text-[#046a4e] shadow-2xs shrink-0">
                <Sliders className="w-6 h-6 text-[#046a4e]" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight leading-tight">
                  Trung tâm Quản trị Quy tắc & Vận hành Hệ thống ThuTra
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Giám sát bộ máy Rule Engine thời gian thực, quản lý logic đối soát thuế và bảo vệ quyền riêng tư
                </p>
              </div>
            </div>

            {/* 3 Badges thông tin */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {/* Badge 1: Xanh lam nhạt */}
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200/80 text-xs font-semibold shadow-2xs">
                <UserCheck className="w-3.5 h-3.5 text-blue-600" />
                <span>Quyền hạn: Quản trị viên Kỹ thuật (System Admin)</span>
              </div>

              {/* Badge 2: Xanh ngọc nhạt */}
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-[#046a4e] border border-emerald-200/80 text-xs font-semibold shadow-2xs">
                <ShieldCheck className="w-3.5 h-3.5 text-[#046a4e]" />
                <span>Chế độ Bảo mật: Data Minimization (Privacy by Design)</span>
              </div>

              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-purple-50 text-purple-700 border border-purple-200/80 text-xs font-semibold shadow-2xs">
                <BookOpen className="w-3.5 h-3.5 text-purple-600" />
                <span>Phiên bản Rule Engine: v3.0 (Luật 109/2025 &amp; NĐ 253/2026)</span>
              </div>
            </div>
          </div>

          {/* Bên phải: Nút Đồng bộ + Nút Thêm Quy tắc */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 shrink-0 self-start lg:self-center">
            {/* Nút viền trắng: Đồng bộ Biểu mẫu Mới */}
            <button
              type="button"
              onClick={triggerSync}
              className="bg-white hover:bg-slate-50 active:scale-[0.98] text-slate-700 border border-slate-200/90 text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xs flex items-center gap-2 transition-all cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${isSyncing ? 'animate-spin text-emerald-600' : ''}`} />
              <span>Đồng bộ Biểu mẫu Mới</span>
            </button>

            {/* Nút xanh lục đậm (#046a4e): Thêm Quy tắc Kiểm tra Mới */}
            <button
              type="button"
              onClick={() => setIsAddRuleModalOpen(true)}
              className="bg-[#046a4e] hover:bg-[#03543e] active:scale-[0.98] text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-sm flex items-center gap-2 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4 text-emerald-100" />
              <span>+ Thêm Quy tắc Kiểm tra Mới</span>
            </button>
          </div>
        </div>
      </section>

      {/* ========================================================
          B. 4 THẺ KPI GIÁM SÁT VẬN HÀNH (Grid 4 cột đều nhau)
          ======================================================== */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Thẻ 1: 100% Hoạt động */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs flex flex-col justify-between relative hover:border-emerald-300 transition-colors">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-[#046a4e]">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <span className="bg-emerald-50 text-[#046a4e] border border-emerald-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#046a4e]"></span>
              <span>100% Hoạt động</span>
            </span>
          </div>
          <div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-3xl font-extrabold text-slate-900 tracking-tight">
                {activeRulesCount}
              </span>
              <span className="text-sm font-semibold text-slate-400">
                / {totalRulesCount}
              </span>
            </div>
            <h3 className="text-xs font-bold text-slate-800 mt-1">Rules Đang hoạt động</h3>
            <p className="text-[11px] text-slate-400 mt-0.5 leading-tight">
              Không phát hiện tắc nghẽn logic
            </p>
          </div>
        </div>

        {/* Thẻ 2: Tần suất cao */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs flex flex-col justify-between relative hover:border-amber-300 transition-colors">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <span className="bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
              Tần suất cao
            </span>
          </div>
          <div>
            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              Rule R10
            </div>
            <h3 className="text-xs font-bold text-slate-800 mt-1">Trùng giảm trừ bản thân</h3>
            <p className="text-[11px] text-amber-700 font-semibold mt-0.5 leading-tight">
              Xuất hiện ở 62% hồ sơ 2 nguồn
            </p>
          </div>
        </div>

        {/* Thẻ 3: Cơ sở Tri thức AI */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs flex flex-col justify-between relative hover:border-purple-300 transition-colors">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="w-9 h-9 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-center text-purple-600">
              <BookOpen className="w-5 h-5" />
            </div>
            <span className="bg-purple-50 text-purple-700 border border-purple-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
              {ragStats.activeCount}/{legalDocuments.length} Hiệu lực
            </span>
          </div>
          <div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-3xl font-extrabold text-slate-900 tracking-tight">
                {ragStats.totalChunks}
              </span>
              <span className="text-sm font-semibold text-slate-400">
                Chunks
              </span>
            </div>
            <h3 className="text-xs font-bold text-slate-800 mt-1">Cơ sở Tri thức RAG Chatbot</h3>
            <p className="text-[11px] text-slate-400 mt-0.5 leading-tight">
              gemini-embedding-001 · Float8[] 768 chiều
            </p>
          </div>
        </div>

        {/* Thẻ 4: Đạt chuẩn thẩm định */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs flex flex-col justify-between relative hover:border-emerald-300 transition-colors">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-[#046a4e]">
              <CheckCircle2 className="w-5 h-5 text-[#046a4e]" />
            </div>
            <span className="bg-teal-50 text-[#046a4e] border border-teal-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
              Đạt chuẩn thẩm định
            </span>
          </div>
          <div>
            <div className="text-3xl font-extrabold text-[#046a4e] tracking-tight">
              98.6%
            </div>
            <h3 className="text-xs font-bold text-slate-800 mt-1">Tỷ lệ Hồ sơ Hợp lệ sau Rà soát</h3>
            <p className="text-[11px] text-slate-400 mt-0.5 leading-tight">
              Giảm thiểu 92% rủi ro truy thu
            </p>
          </div>
        </div>
      </section>

      {/* ========================================================
          C. THANH TABS ĐIỀU HƯỚNG (KHẮC PHỤC TRIỆT ĐỂ LỖI DÍNH CHÙM CHỮ)
          Tách riêng thành 4 button độc lập có gap-2, segmented styling
          ======================================================== */}
      <nav aria-label="Phân hệ Quản trị Tabs" className="bg-slate-200/70 p-1.5 rounded-2xl border border-slate-200/90 flex flex-wrap lg:flex-nowrap gap-2 items-center w-full shadow-2xs">
        {/* Tab 1: Quản trị Quy tắc Rule Engine */}
        <button
          type="button"
          onClick={() => setActiveTab('rules')}
          className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap flex-1 text-center ${
            activeTab === 'rules'
              ? 'bg-[#046a4e] text-white shadow-sm ring-1 ring-[#046a4e]/20'
              : 'bg-white/80 hover:bg-white text-slate-700 hover:text-slate-900 border border-slate-200/60'
          }`}
        >
          <SlidersHorizontal className={`w-3.5 h-3.5 shrink-0 ${activeTab === 'rules' ? 'text-emerald-200' : 'text-slate-500'}`} />
          <span>1. Quản trị Quy tắc Rule Engine</span>
          <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ml-0.5 ${
            activeTab === 'rules' ? 'bg-emerald-800/80 text-emerald-100' : 'bg-slate-100 text-slate-600'
          }`}>
            {totalRulesCount}
          </span>
        </button>

        {/* Tab 2: Cấu hình Tham số Thuế Động */}
        <button
          type="button"
          onClick={() => setActiveTab('parameters')}
          className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap flex-1 text-center ${
            activeTab === 'parameters'
              ? 'bg-[#046a4e] text-white shadow-sm ring-1 ring-[#046a4e]/20'
              : 'bg-white/80 hover:bg-white text-slate-700 hover:text-slate-900 border border-slate-200/60'
          }`}
        >
          <Sliders className={`w-3.5 h-3.5 shrink-0 ${activeTab === 'parameters' ? 'text-emerald-200' : 'text-slate-500'}`} />
          <span>2. Cấu hình Tham số Thuế Động</span>
        </button>

        {/* Tab 3: Cơ sở Tri thức RAG AI */}
        <button
          type="button"
          onClick={() => setActiveTab('knowledge')}
          className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap flex-1 text-center ${
            activeTab === 'knowledge'
              ? 'bg-[#046a4e] text-white shadow-sm ring-1 ring-[#046a4e]/20'
              : 'bg-white/80 hover:bg-white text-slate-700 hover:text-slate-900 border border-slate-200/60'
          }`}
        >
          <BookOpen className={`w-3.5 h-3.5 shrink-0 ${activeTab === 'knowledge' ? 'text-emerald-200' : 'text-slate-500'}`} />
          <span>3. Cơ sở Tri thức RAG AI</span>
          <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ml-0.5 ${
            activeTab === 'knowledge' ? 'bg-emerald-800/80 text-emerald-100' : 'bg-slate-100 text-slate-600'
          }`}>
            {legalDocuments.length}
          </span>
        </button>

        {/* Tab 4: Giám sát & Quyền riêng tư (Masked Log) - NĐ 13/2023 */}
        <button
          type="button"
          onClick={() => setActiveTab('privacy')}
          className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap flex-1 text-center ${
            activeTab === 'privacy'
              ? 'bg-[#046a4e] text-white shadow-sm ring-1 ring-[#046a4e]/20'
              : 'bg-white/80 hover:bg-white text-slate-700 hover:text-slate-900 border border-slate-200/60'
          }`}
        >
          <ShieldCheck className={`w-3.5 h-3.5 shrink-0 ${activeTab === 'privacy' ? 'text-emerald-200' : 'text-slate-500'}`} />
          <span>4. Giám sát & Quyền riêng tư (Masked Log)</span>
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"></span>
        </button>
      </nav>

      {/* ========================================================
          TAB 1: QUẢN TRỊ QUY TẮC RULE ENGINE (BẢNG QUY TẮC)
          ======================================================== */}
      {activeTab === 'rules' && (
        <section className="bg-white border border-slate-200/90 rounded-2xl shadow-2xs overflow-hidden">
          {/* Header Bảng & Bộ lọc */}
          <div className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
            {/* Tiêu đề & Badge Active */}
            <div className="flex items-center gap-2.5">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
                Danh mục quy tắc xác thực ({filteredRules.length} Rules)
              </h2>
              <span className="bg-emerald-50 text-[#046a4e] border border-emerald-200/90 text-xs font-bold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-[#046a4e]"></span>
                <span>v3.0 Active</span>
              </span>
            </div>

            {/* Công cụ Lọc & Tìm kiếm */}
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-3">
              {/* Dropdown Mức độ rủi ro */}
              <div className="relative min-w-[170px]">
                <select
                  value={selectedRiskFilter}
                  onChange={(e) => setSelectedRiskFilter(e.target.value as any)}
                  className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#046a4e]/20 focus:border-[#046a4e] font-medium cursor-pointer"
                >
                  <option value="all">Tất cả mức độ rủi ro</option>
                  <option value="error">🔴 Lỗi nghiêm trọng</option>
                  <option value="warning">🟠 Cảnh báo xung đột</option>
                  <option value="suggestion">🟢 Gợi ý tối ưu</option>
                </select>
              </div>

              {/* Ô tìm kiếm nhanh */}
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Lọc rule, từ khóa..."
                  className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#046a4e]/20 focus:border-[#046a4e] text-slate-700 placeholder-slate-400"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* Nút Bộ lọc nâng cao */}
              <button
                type="button"
                onClick={() => setIsAdvancedFilterOpen(!isAdvancedFilterOpen)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                  isAdvancedFilterOpen || selectedCategoryFilter !== 'all' || statusFilter !== 'all'
                    ? 'bg-emerald-50 text-[#046a4e] border-emerald-200'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Filter className="w-3.5 h-3.5" />
                <span>Bộ lọc nâng cao</span>
              </button>
            </div>
          </div>

          {/* Panel Bộ lọc nâng cao khi mở */}
          {isAdvancedFilterOpen && (
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-4 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-600">Phân nhóm:</span>
                <select
                  value={selectedCategoryFilter}
                  onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                  className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-none"
                >
                  <option value="all">Tất cả nhóm</option>
                  <option value="deductions">Giảm trừ gia cảnh</option>
                  <option value="dependents">Người phụ thuộc</option>
                  <option value="routing">Định tuyến CQT</option>
                  <option value="incomes">Nguồn thu nhập & Chứng từ</option>
                  <option value="insurance">Bảo hiểm bắt buộc</option>
                  <option value="authorization">Ủy quyền quyết toán</option>
                  <option value="deadline">Hạn chót & Chậm nộp</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-600">Trạng thái:</span>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as any)}
                  className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-none"
                >
                  <option value="all">Tất cả</option>
                  <option value="active">Đang bật (Active)</option>
                  <option value="inactive">Đã tắt (Inactive)</option>
                </select>
              </div>

              {(selectedCategoryFilter !== 'all' || statusFilter !== 'all' || selectedRiskFilter !== 'all' || searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategoryFilter('all');
                    setStatusFilter('all');
                    setSelectedRiskFilter('all');
                    setSearchQuery('');
                  }}
                  className="text-emerald-700 hover:underline font-semibold ml-auto cursor-pointer"
                >
                  Đặt lại tất cả bộ lọc
                </button>
              )}
            </div>
          )}

          {/* Bảng dữ liệu Quy tắc (Rules Table) */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  <th className="py-3 px-4 w-20 text-center">Mã Rule</th>
                  <th className="py-3 px-4 min-w-[280px]">Nội dung quy tắc thẩm tra</th>
                  <th className="py-3 px-4 w-44">Căn cứ pháp lý</th>
                  <th className="py-3 px-4 w-44 text-center">Mức độ rủi ro</th>
                  <th className="py-3 px-4 w-28 text-center">Trạng thái</th>
                  <th className="py-3 px-4 w-28 text-center">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredRules.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-slate-400">
                      <AlertCircle className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                      <p className="font-medium">Không tìm thấy quy tắc nào phù hợp với bộ lọc</p>
                    </td>
                  </tr>
                ) : (
                  filteredRules.map((rule) => {
                    return (
                      <tr
                        key={rule.id}
                        className={`hover:bg-slate-50/70 transition-colors ${
                          !rule.isActive ? 'opacity-60 bg-slate-50/40' : ''
                        }`}
                      >
                        {/* 1. Mã Rule */}
                        <td className="py-4 px-4 text-center">
                          <span className="font-mono font-bold text-[#046a4e] text-xs bg-emerald-50/80 border border-emerald-200/80 px-2 py-1 rounded-md">
                            {rule.code}
                          </span>
                        </td>

                        {/* 2. Nội dung quy tắc thẩm tra */}
                        <td className="py-4 px-4">
                          <div className="space-y-0.5">
                            <h4 className="font-bold text-slate-900 text-xs leading-snug">
                              {rule.title}
                            </h4>
                            <p className="text-[11px] text-slate-500 leading-relaxed">
                              {rule.description}
                            </p>
                          </div>
                        </td>

                        {/* 3. Căn cứ pháp lý */}
                        <td className="py-4 px-4">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-[11px] font-medium border border-slate-200/80">
                            <FileText className="w-3 h-3 text-slate-500 shrink-0" />
                            <span>{rule.legalReference}</span>
                          </span>
                        </td>

                        {/* 4. Mức độ rủi ro */}
                        <td className="py-4 px-4 text-center">
                          {rule.riskLevel === 'error' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold whitespace-nowrap">
                              <AlertCircle className="w-3 h-3 text-rose-600 shrink-0" />
                              <span>{rule.riskLevelLabel}</span>
                            </span>
                          )}
                          {rule.riskLevel === 'warning' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-semibold whitespace-nowrap">
                              <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                              <span>{rule.riskLevelLabel}</span>
                            </span>
                          )}
                          {rule.riskLevel === 'suggestion' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-[#046a4e] border border-emerald-200 text-[11px] font-semibold whitespace-nowrap">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                              <span>{rule.riskLevelLabel}</span>
                            </span>
                          )}
                        </td>

                        {/* 5. Trạng thái (Interactive Switch Toggle) */}
                        <td className="py-4 px-4 text-center">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={rule.isActive}
                            onClick={() => handleToggleRule(rule.id)}
                            className={`w-11 h-6 flex items-center rounded-full p-1 cursor-pointer transition-colors mx-auto ${
                              rule.isActive ? 'bg-[#046a4e]' : 'bg-slate-300'
                            }`}
                            title={rule.isActive ? 'Bấm để tắt quy tắc' : 'Bấm để bật quy tắc'}
                          >
                            <div
                              className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                                rule.isActive ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </td>

                        {/* 6. Thao tác (Edit & History) */}
                        <td className="py-4 px-4 text-center">
                          <div className="flex items-center justify-center gap-2">
                            {/* Nút Edit */}
                            <button
                              type="button"
                              onClick={() => setEditingRule(rule)}
                              className="p-1.5 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                              title="Chỉnh sửa quy tắc"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>

                            {/* Nút History */}
                            <button
                              type="button"
                              onClick={() => setHistoryRule(rule)}
                              className="p-1.5 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                              title="Xem lịch sử phiên bản"
                            >
                              <History className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Bảng Footer Thông kê */}
          <div className="p-4 bg-slate-50/70 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
            <div>
              Hiển thị <strong>{filteredRules.length}</strong> / <strong>{totalRulesCount}</strong> quy tắc thẩm tra đã kích hoạt trên toàn hệ thống
            </div>
            <div className="flex items-center gap-4 text-[11px]">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                <span>{rules.filter(r => r.riskLevel === 'error').length} Lỗi nghiêm trọng</span>
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                <span>{rules.filter(r => r.riskLevel === 'warning').length} Cảnh báo xung đột</span>
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                <span>{rules.filter(r => r.riskLevel === 'suggestion').length} Gợi ý tối ưu</span>
              </span>
            </div>
          </div>
        </section>
      )}

      {/* ========================================================
          TAB 2: CẤU HÌNH THAM SỐ THUẾ ĐỘNG (DYNAMIC PARAMETERS)
          ======================================================== */}
      {activeTab === 'parameters' && (
        <section className="space-y-6">
          {/* Header Card Giới thiệu */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-base font-bold text-slate-900 tracking-tight">
                  Cấu hình Tham số Thuế Thu nhập Cá nhân Động
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Các tham số này được toàn bộ Rule Engine & Máy tính thuế tham chiếu động, không hardcode trong mã nguồn.
                </p>
              </div>
              <span className="bg-emerald-50 text-[#046a4e] border border-emerald-200 text-xs font-bold px-3 py-1 rounded-full shrink-0">
                Hiệu lực: Kỳ tính thuế 2026 (hồi tố ≤ 2025)
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 mt-5">
              <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800">
                    Giảm trừ bản thân (Tháng)
                  </label>
                  <span className="text-[10px] text-slate-400 font-mono">NQ 110/2025</span>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    value={taxParams.personalDeductionMonthly}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setTaxParams(prev => ({
                        ...prev,
                        personalDeductionMonthly: val,
                        personalDeductionYearly: val * 12
                      }));
                    }}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-[#046a4e]/20 focus:border-[#046a4e]"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">VNĐ</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Tương đương {new Intl.NumberFormat('vi-VN').format(taxParams.personalDeductionYearly)} VNĐ/năm
                </p>
              </div>

              <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800">
                    Giảm trừ 01 NPT (Tháng)
                  </label>
                  <span className="text-[10px] text-slate-400 font-mono">NQ 110/2025</span>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    value={taxParams.dependentDeductionMonthly}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setTaxParams(prev => ({
                        ...prev,
                        dependentDeductionMonthly: val,
                        dependentDeductionYearly: val * 12
                      }));
                    }}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-[#046a4e]/20 focus:border-[#046a4e]"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">VNĐ</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Tương đương {new Intl.NumberFormat('vi-VN').format(taxParams.dependentDeductionYearly)} VNĐ/năm/người
                </p>
              </div>

              <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800">
                    Mức lương cơ sở (BHXH trần)
                  </label>
                  <span className="text-[10px] text-slate-400 font-mono">NĐ 73/2024 &amp; 161/2026</span>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    value={taxParams.baseSalary}
                    onChange={(e) => setTaxParams(prev => ({ ...prev, baseSalary: Number(e.target.value) }))}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-[#046a4e]/20 focus:border-[#046a4e]"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">VNĐ</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Trần đóng 20 lần: {new Intl.NumberFormat('vi-VN').format(taxParams.baseSalary * 20)} VNĐ/tháng
                </p>
              </div>

              <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800">
                    Lương tối thiểu Vùng I (BHTN trần)
                  </label>
                  <span className="text-[10px] text-slate-400 font-mono">NĐ 293/2025</span>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    value={taxParams.regionalMinWageZone1}
                    onChange={(e) => setTaxParams(prev => ({ ...prev, regionalMinWageZone1: Number(e.target.value) }))}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-[#046a4e]/20 focus:border-[#046a4e]"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">VNĐ</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Trần đóng 20 lần: {new Intl.NumberFormat('vi-VN').format(taxParams.regionalMinWageZone1 * 20)} VNĐ/tháng
                </p>
              </div>

              <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-4 space-y-2">
                <label className="text-xs font-bold text-slate-800">
                  Tỷ lệ Bảo hiểm bắt buộc (NLĐ)
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <span className="text-[10px] text-slate-500 font-medium">BHXH (8%)</span>
                    <input
                      type="number"
                      step="0.1"
                      value={taxParams.socialInsuranceRate}
                      onChange={(e) => setTaxParams(prev => ({ ...prev, socialInsuranceRate: Number(e.target.value) }))}
                      className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs text-center font-bold"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 font-medium">BHYT (1,5%)</span>
                    <input
                      type="number"
                      step="0.1"
                      value={taxParams.healthInsuranceRate}
                      onChange={(e) => setTaxParams(prev => ({ ...prev, healthInsuranceRate: Number(e.target.value) }))}
                      className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs text-center font-bold"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 font-medium">BHTN (1%)</span>
                    <input
                      type="number"
                      step="0.1"
                      value={taxParams.unemploymentInsuranceRate}
                      onChange={(e) => setTaxParams(prev => ({ ...prev, unemploymentInsuranceRate: Number(e.target.value) }))}
                      className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs text-center font-bold"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 font-semibold">
                  Tổng tỷ lệ trừ trước thuế: {(taxParams.socialInsuranceRate + taxParams.healthInsuranceRate + taxParams.unemploymentInsuranceRate).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%
                </p>
              </div>

              <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800">
                    Ngưỡng khấu trừ vãng lai 10%
                  </label>
                  <span className="text-[10px] text-slate-400 font-mono">NĐ 253/2026</span>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    value={taxParams.withholdingThreshold}
                    onChange={(e) => setTaxParams(prev => ({ ...prev, withholdingThreshold: Number(e.target.value) }))}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">VNĐ</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Chi trả từ {Number(taxParams.withholdingThreshold || 0).toLocaleString('vi-VN')} VNĐ/lần trở lên khấu trừ {Number(taxParams.withholdingFlatRate || 10).toLocaleString('vi-VN')}%
                </p>
              </div>

              <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800">
                    Ngưỡng miễn nộp thêm
                  </label>
                  <span className="text-[10px] text-slate-400 font-mono">Luật QLT 108/2025</span>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    value={taxParams.exemptionThreshold}
                    onChange={(e) => setTaxParams(prev => ({ ...prev, exemptionThreshold: Number(e.target.value) }))}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">VNĐ</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Số thuế phát sinh thêm ≤ {Number(taxParams.exemptionThreshold || 0).toLocaleString('vi-VN')} VNĐ được miễn nộp
                </p>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setTaxParams(defaultTaxParameters);
                  showToast('Đã khôi phục tham số mặc định theo quy định pháp luật hiện hành');
                }}
                className="text-xs text-slate-600 hover:text-slate-900 font-semibold px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
              >
                Khôi phục mặc định pháp luật
              </button>

              <button
                type="button"
                onClick={handleSaveTaxParams}
                className="bg-[#046a4e] hover:bg-[#03543e] text-white text-xs font-bold px-5 py-2.5 rounded-xl shadow-xs flex items-center gap-2 cursor-pointer"
              >
                <Save className="w-4 h-4 text-emerald-200" />
                <span>Lưu & Cập nhật Rule Engine</span>
              </button>
            </div>
          </div>

          {/* Card Quản lý Biểu thuế Lũy tiến Từng phần Động */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900 tracking-tight flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-[#046a4e]" />
                  <span>Quản lý Biểu thuế Lũy tiến ({bracketsConfig.length} Bậc Động)</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tùy chỉnh số lượng bậc, đồng bộ 2 chiều Cận dưới (Min) & Cận trên (Max), và Thuế suất (%). Áp dụng tức thì cho Engine tính thuế và Sandbox.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddBracket}
                  className="bg-emerald-50 hover:bg-emerald-100 text-[#046a4e] border border-emerald-300 text-xs font-bold px-3 py-1.5 rounded-xl flex items-center gap-1.5 cursor-pointer transition-all shadow-2xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Thêm bậc thuế</span>
                </button>
                <span className="bg-slate-100 text-slate-600 text-xs font-mono font-bold px-2.5 py-1 rounded-lg shrink-0">
                  {bracketsConfig.length} Bậc
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px]">
                    <th className="py-2.5 px-3 w-14 text-center">Bậc</th>
                    <th className="py-2.5 px-3 w-40">Cận dưới (Min)</th>
                    <th className="py-2.5 px-3 w-44">Cận trên (Max)</th>
                    <th className="py-2.5 px-3 text-center w-24">Thuế suất (%)</th>
                    <th className="py-2.5 px-3">Khoảng thu nhập / Tháng</th>
                    <th className="py-2.5 px-3">Quy đổi / Năm (x12)</th>
                    <th className="py-2.5 px-3 text-center w-14">Xóa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bracketsConfig.map((item, idx) => {
                    const isFirst = idx === 0;
                    const isLast = idx === bracketsConfig.length - 1;
                    const monthlyRangeText = item.min === 0 
                      ? `Đến ${(item.max || 0) / 1000000} triệu VNĐ`
                      : item.max === null
                      ? `Trên ${item.min / 1000000} triệu VNĐ`
                      : `Trên ${item.min / 1000000} - ${item.max / 1000000} triệu VNĐ`;
                    const yearlyRangeText = item.min === 0
                      ? `Đến ${((item.max || 0) * 12) / 1000000} triệu VNĐ`
                      : item.max === null
                      ? `Trên ${(item.min * 12) / 1000000} triệu VNĐ`
                      : `Trên ${(item.min * 12) / 1000000} - ${((item.max || 0) * 12) / 1000000} triệu VNĐ`;

                    return (
                      <tr key={item.bracket} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 px-3 font-bold text-center text-slate-700 bg-slate-50/50">
                          Bậc {item.bracket}
                        </td>

                        {/* Ô Cận dưới (Min) - Mở khóa nhập liệu, tự động Sync Ngược lên Max của bậc trước */}
                        <td className="py-2 px-3">
                          {isFirst ? (
                            <div className="relative">
                              <input
                                type="number"
                                disabled
                                value={0}
                                className="w-full bg-slate-100 text-slate-500 border border-slate-200 rounded px-2.5 py-1 text-xs font-mono font-bold cursor-not-allowed"
                                title="Bậc 1 luôn có cận dưới cố định là 0 đ"
                              />
                            </div>
                          ) : (
                            <div className="relative">
                              <input
                                type="number"
                                step="500000"
                                min={0}
                                value={item.min}
                                onChange={(e) => handleBracketChange(idx, 'min', Number(e.target.value))}
                                className="w-full bg-white border border-slate-300 rounded px-2.5 py-1 text-xs font-mono font-bold text-slate-900 focus:ring-1 focus:ring-[#046a4e] focus:border-[#046a4e]"
                                title="Sửa Min bậc này sẽ tự động đồng bộ Max của bậc trước"
                              />
                            </div>
                          )}
                        </td>

                        {/* Ô Cận trên (Max) - Bậc cuối cùng luôn là null (Không giới hạn) */}
                        <td className="py-2 px-3">
                          {isLast ? (
                            <span className="text-slate-500 font-mono italic text-[11px] bg-slate-100 border border-slate-200 px-2.5 py-1 rounded block text-center">
                              Không giới hạn (null)
                            </span>
                          ) : (
                            <div className="relative">
                              <input
                                type="number"
                                step="500000"
                                min={item.min}
                                value={item.max ?? ''}
                                onChange={(e) => {
                                  const val = e.target.value === '' ? null : Number(e.target.value);
                                  handleBracketChange(idx, 'max', val);
                                }}
                                className="w-full bg-white border border-slate-300 rounded px-2.5 py-1 text-xs font-mono font-bold text-slate-900 focus:ring-1 focus:ring-[#046a4e] focus:border-[#046a4e]"
                                title="Sửa Max bậc này sẽ tự động đồng bộ Min của bậc kế tiếp"
                              />
                            </div>
                          )}
                        </td>

                        {/* Thuế suất (%) */}
                        <td className="py-2 px-3 text-center">
                          <div className="relative inline-block w-20">
                            <input
                              type="number"
                              step="0.5"
                              min="0"
                              max="100"
                              value={item.rate}
                              onChange={(e) => {
                                const parsedVal = e.target.value === '' ? 0 : Number(e.target.value);
                                handleBracketChange(idx, 'rate', parsedVal);
                              }}
                              className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs text-center font-bold text-[#046a4e] focus:ring-1 focus:ring-[#046a4e]"
                            />
                            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 font-bold pointer-events-none">%</span>
                          </div>
                        </td>

                        {/* Khoảng thu nhập / Tháng */}
                        <td className="py-2.5 px-3 text-slate-700 font-medium">
                          {monthlyRangeText}
                        </td>

                        {/* Quy đổi / Năm */}
                        <td className="py-2.5 px-3 text-slate-500 font-mono text-[11px]">
                          {yearlyRangeText}
                        </td>

                        {/* Thao tác: Xóa bậc (trừ Bậc 1) */}
                        <td className="py-2 px-3 text-center">
                          {isFirst ? (
                            <span className="text-slate-300 text-xs" title="Không thể xóa bậc 1">-</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleRemoveBracket(idx)}
                              className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                              title={`Xóa Bậc ${item.bracket}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddBracket}
                  className="bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-semibold px-3 py-2 rounded-lg flex items-center gap-1.5 cursor-pointer shadow-2xs"
                >
                  <Plus className="w-3.5 h-3.5 text-[#046a4e]" />
                  <span>Thêm bậc thuế</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setBracketsConfig(DEFAULT_DYNAMIC_TAX_BRACKETS);
                    showToast('Đã khôi phục Biểu thuế chuẩn 7 bậc theo Luật Thuế TNCN');
                  }}
                  className="text-xs text-slate-600 hover:text-slate-900 font-semibold px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                >
                  Khôi phục chuẩn 7 bậc pháp luật
                </button>
              </div>

              <button
                type="button"
                onClick={handleSaveBrackets}
                disabled={isSavingBrackets}
                className="bg-[#046a4e] hover:bg-[#03543e] disabled:opacity-50 text-white text-xs font-bold px-5 py-2.5 rounded-xl shadow-xs flex items-center gap-2 cursor-pointer transition-all"
              >
                <Save className="w-4 h-4 text-emerald-200" />
                <span>{isSavingBrackets ? 'Đang lưu...' : 'Lưu Biểu Thuế Lũy Tiến'}</span>
              </button>
            </div>
          </div>

          {/* Bộ Mô phỏng Tác động Live Simulation Sandbox */}
          <div className="bg-slate-900 text-white rounded-2xl p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <h4 className="font-bold text-sm text-slate-100">
                  Sandbox Mô phỏng Tác động Biến số Thuế Tức thì
                </h4>
              </div>
              <span className="text-[10px] text-emerald-400 bg-emerald-950/70 border border-emerald-800 px-2 py-0.5 rounded-full font-mono">
                Live Calculation
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div>
                <label className="text-xs text-slate-400 block mb-1">
                  Thu nhập gộp giả định (VNĐ/tháng):
                </label>
                <input
                  type="number"
                  step="1000000"
                  value={simulatedMonthlyIncome}
                  onChange={(e) => setSimulatedMonthlyIncome(Number(e.target.value))}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono font-bold"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">
                  Số người phụ thuộc đăng ký:
                </label>
                <input
                  type="number"
                  min="0"
                  max="10"
                  value={simulatedDependents}
                  onChange={(e) => setSimulatedDependents(Number(e.target.value))}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono font-bold"
                />
              </div>

              <div className="bg-slate-800/80 rounded-xl p-3 border border-slate-700 flex flex-col justify-center">
                <span className="text-[11px] text-slate-400">Thuế TNCN tạm tính / tháng:</span>
                <span className="text-2xl font-extrabold text-emerald-400">
                  {new Intl.NumberFormat('vi-VN').format(simulatedTax.tax)} VNĐ
                </span>
                <span className="text-[10px] text-slate-400 mt-0.5">
                  Thu nhập tính thuế: {new Intl.NumberFormat('vi-VN').format(simulatedTax.taxableIncome)} VNĐ
                </span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ========================================================
          TAB 3: CƠ SỞ TRI THỨC RAG AI (KNOWLEDGE BASE)
          ======================================================== */}
      {activeTab === 'knowledge' && (
        <section className="space-y-6">
          {/* Header Card Giới thiệu RAG */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Database className="w-5 h-5 text-purple-600" />
                  <h2 className="text-base font-bold text-slate-900 tracking-tight">
                    Cơ sở Tri thức Pháp lý Thuế RAG (Retrieval-Augmented Generation)
                  </h2>
                </div>
                <p className="text-xs text-slate-500">
                  Hệ thống vector embeddings phục vụ Chatbot Trợ lý Thuế & Thẩm tra logic Rule Engine tự động trích dẫn căn cứ luật
                </p>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={fetchRagDocuments}
                  disabled={isLoadingDocs}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold px-3.5 py-2 rounded-xl flex items-center gap-1.5 transition-all cursor-pointer"
                  title="Tải lại danh sách văn bản từ máy chủ"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-slate-600 ${isLoadingDocs ? 'animate-spin' : ''}`} />
                  <span>Làm mới</span>
                </button>

                <label className="bg-[#046a4e] hover:bg-[#03543e] text-white text-xs font-semibold px-4 py-2 rounded-xl flex items-center gap-2 transition-all cursor-pointer shadow-xs">
                  <Upload className="w-3.5 h-3.5 text-emerald-200" />
                  <span>
                    {isPreviewingDoc
                      ? `Đang phân tích AI (${ragProcessSeconds}s)...`
                      : isUploadingDoc
                      ? `Đang nạp (${ragProcessSeconds}s)...`
                      : '+ Thêm tài liệu mới'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.docx,.txt,.md"
                    onChange={handleUploadRagFile}
                    disabled={isUploadingDoc || isPreviewingDoc}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {/* 3 Metric Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-5">
              <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-4">
                <span className="text-slate-400 text-xs">Vector Database Engine:</span>
                <h4 className="text-sm font-bold text-slate-800 mt-1">PostgreSQL Vector Store</h4>
                <p className="text-[11px] text-slate-500 mt-0.5">Mảng Float8[] 768 chiều (Cosine distance)</p>
              </div>

              <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-4">
                <span className="text-slate-400 text-xs">Embedding Model:</span>
                <h4 className="text-sm font-bold text-slate-800 mt-1">Gemini gemini-embedding-001</h4>
                <p className="text-[11px] text-slate-500 mt-0.5">768 chiều, chunk size 300-500 từ</p>
              </div>

              <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-4">
                <span className="text-slate-400 text-xs">Tổng số Chunks trong kho:</span>
                <h4 className="text-sm font-bold text-[#046a4e] mt-1">
                  {legalDocuments.reduce((s, d) => s + Number(d.chunks_count || d.chunksCount || 0), 0)} Chunks
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">Từ {legalDocuments.length} văn bản quy phạm pháp luật</p>
              </div>
            </div>

            {/* Danh sách Văn bản Pháp lý đã Nạp */}
            <div className="mt-6 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Danh mục Văn bản Nguồn trong Vector Store ({legalDocuments.length} văn bản)
                  </h3>
                  <p className="text-[11px] font-semibold text-[#046a4e]">
                    Đang hiển thị {filteredLegalDocuments.length} / {legalDocuments.length} văn bản (tổng{' '}
                    {displayedRagChunksTotal} / {ragStats.totalChunks} chunks)
                  </p>
                </div>
                {isLoadingDocs && (
                  <span className="text-[11px] text-slate-400 flex items-center gap-1">
                    <RefreshCw className="w-3 h-3 animate-spin" /> Đang đồng bộ...
                  </span>
                )}
              </div>

              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 bg-slate-50/80 border border-slate-200/80 rounded-xl p-2.5">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setRagStatusFilter('all')}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                      ragStatusFilter === 'all'
                        ? 'bg-[#046a4e] text-white shadow-2xs'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Tất cả ({legalDocuments.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRagStatusFilter('active')}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                      ragStatusFilter === 'active'
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Đang hoạt động ({ragStats.activeCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRagStatusFilter('inactive')}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                      ragStatusFilter === 'inactive'
                        ? 'bg-slate-700 text-white shadow-2xs'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Đã tắt ({ragStats.inactiveCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRagStatusFilter('warning')}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                      ragStatusFilter === 'warning'
                        ? 'bg-amber-600 text-white shadow-2xs'
                        : 'bg-white text-amber-800 border border-amber-200 hover:bg-amber-50'
                    }`}
                  >
                    Cảnh báo trùng / Degraded ({ragStats.warningCount})
                  </button>
                </div>

                <div className="relative min-w-[220px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={ragSearchQuery}
                    onChange={(e) => setRagSearchQuery(e.target.value)}
                    placeholder="Tìm theo mã hiệu hoặc tiêu đề..."
                    className="w-full bg-white border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  />
                </div>
              </div>

              {isLoadingDocs && legalDocuments.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-purple-600" />
                  <span>Đang tải danh mục văn bản từ máy chủ...</span>
                </div>
              ) : legalDocuments.length === 0 ? (
                <div className="py-10 px-4 text-center border-2 border-dashed border-slate-200 rounded-xl bg-slate-50/50">
                  <Database className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                  <h4 className="font-bold text-slate-700 text-xs">Chưa có văn bản pháp luật nào trong kho tri thức</h4>
                  <p className="text-[11px] text-slate-400 max-w-sm mx-auto mt-1 mb-4 leading-relaxed">
                    Hãy bấm nút bên dưới để tải lên tệp PDF, Word hoặc Text (Thông tư, Nghị định, Công văn thuế) để hệ thống tự động bóc tách và sinh vector.
                  </p>
                  <label className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#046a4e] hover:bg-[#03543e] text-white text-xs font-semibold rounded-xl cursor-pointer shadow-xs">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isPreviewingDoc ? `Đang phân tích AI (${ragProcessSeconds}s)...` : 'Tải lên văn bản đầu tiên'}</span>
                    <input
                      type="file"
                      accept=".pdf,.docx,.txt,.md"
                      onChange={handleUploadRagFile}
                      disabled={isUploadingDoc || isPreviewingDoc}
                      className="hidden"
                    />
                  </label>
                </div>
              ) : filteredLegalDocuments.length === 0 ? (
                <div className="py-8 px-4 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50/50 text-xs text-slate-500 space-y-2">
                  <p>Không có văn bản nào khớp bộ lọc hiện tại.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setRagStatusFilter('all');
                      setRagSearchQuery('');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-semibold hover:bg-slate-100 cursor-pointer"
                  >
                    Hiển thị lại tất cả ({legalDocuments.length} văn bản)
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {filteredLegalDocuments.map((doc) => {
                    const isDocActive = doc.isActive !== undefined ? Boolean(doc.isActive) : doc.is_active !== false;
                    const fromYear = doc.effectiveFromYear ?? doc.effective_from_year ?? null;
                    const toYear = doc.effectiveToYear ?? doc.effective_to_year ?? null;
                    const uploadCount = Number(doc.uploadCount ?? doc.upload_count ?? 1);
                    const duplicateCodes = Array.isArray(doc.duplicateOfCodes) ? doc.duplicateOfCodes : [];
                    const displayTimestamp = doc.last_embedded_at || doc.updated_at || doc.created_at;
                    const effectiveLabel =
                      fromYear || toYear
                        ? `${fromYear ?? 'Trước'} – ${toYear ?? 'Nay'}`
                        : 'Chưa gắn mốc năm';

                    return (
                      <div
                        key={doc.id}
                        className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs transition-colors ${
                          isDocActive
                            ? 'bg-white hover:bg-slate-50/60'
                            : 'bg-slate-50/80 opacity-85 hover:bg-slate-100/70'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded text-[11px]">
                              {doc.code}
                            </span>
                            <span className="text-[10px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
                              {doc.category || 'Thông tư Bộ Tài Chính'}
                            </span>
                            <span className="text-[10px] font-medium text-blue-700 bg-blue-50 border border-blue-100 px-2 py-0.5 rounded-full">
                              Hiệu lực: {effectiveLabel}
                            </span>
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                                isDocActive
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-amber-50 text-amber-700 border-amber-200'
                              }`}
                            >
                              {isDocActive ? 'Đang hiệu lực' : 'Hết hiệu lực'}
                            </span>
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                                uploadCount > 1
                                  ? 'bg-orange-50 text-orange-700 border-orange-300'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                            >
                              Nạp {uploadCount} lần
                            </span>
                            {uploadCount > 1 && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                                <AlertTriangle className="w-3 h-3" />
                                <span>Nạp lại nhiều lần</span>
                              </span>
                            )}
                            {duplicateCodes.length > 0 && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-300">
                                <AlertCircle className="w-3 h-3" />
                                <span>Trùng nội dung/tiêu đề với: {duplicateCodes.join(', ')}</span>
                              </span>
                            )}
                            {displayTimestamp && (
                              <span className="text-[10px] text-slate-400">
                                • Cập nhật: {new Date(displayTimestamp).toLocaleString('vi-VN')}
                              </span>
                            )}
                          </div>
                          <p className={`font-semibold ${isDocActive ? 'text-slate-900' : 'text-slate-500 line-through'}`}>
                            {doc.title}
                          </p>
                        </div>

                        <div className="flex items-center gap-3 shrink-0 text-slate-500 text-[11px]">
                          <span className="font-medium bg-slate-100 px-2 py-0.5 rounded-lg">
                            <strong className="text-purple-700">{doc.chunks_count || doc.chunksCount || 0}</strong> Chunks
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold border ${
                              doc.vector_status === 'Degraded'
                                ? 'text-amber-700 bg-amber-50 border-amber-200'
                                : 'text-emerald-700 bg-emerald-50 border-emerald-200'
                            }`}
                          >
                            {doc.vector_status === 'Degraded' ? (
                              <AlertTriangle className="w-3 h-3" />
                            ) : (
                              <Check className="w-3 h-3" />
                            )}
                            <span>{doc.vector_status || 'Ready'}</span>
                          </span>

                          {doc.vector_status === 'Degraded' && (
                            <button
                              type="button"
                              disabled={Boolean(repairingDocId)}
                              onClick={() => void handleRepairRagDocument(doc)}
                              title="Phục hồi các phân đoạn vector bị fallback về trạng thái Ready"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <RefreshCw className={`w-3 h-3 ${repairingDocId === doc.id ? 'animate-spin' : ''}`} />
                              <span>{repairingDocId === doc.id ? 'Đang phục hồi...' : 'Phục hồi vector'}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setEditingDocLifecycle({
                                doc,
                                effectiveFromYear: fromYear !== null ? String(fromYear) : '',
                                effectiveToYear: toYear !== null ? String(toYear) : '',
                                isActive: isDocActive,
                              })
                            }
                            title="Chỉnh sửa năm hiệu lực"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-[#046a4e] hover:bg-emerald-50 transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            role="switch"
                            aria-checked={isDocActive}
                            disabled={togglingDocId === doc.id}
                            onClick={() => handleToggleRagDocStatus(doc)}
                            title={isDocActive ? 'Chuyển sang Hết hiệu lực' : 'Kích hoạt lại hiệu lực'}
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                              isDocActive ? 'bg-emerald-600' : 'bg-slate-300'
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform shadow-xs ${
                                isDocActive ? 'translate-x-4.5' : 'translate-x-1'
                              }`}
                            />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteDocument(doc.id, doc.title)}
                            title="Xóa văn bản khỏi kho RAG"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer ml-1"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Semantic Query Testing Playground */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4 text-purple-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Công cụ Thử nghiệm Truy vấn Ngữ nghĩa (Semantic Search Tester)
                </h3>
              </div>
              <span className="text-[11px] text-slate-400 font-mono">Gemini Vector Top-K RAG</span>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={ragQuery}
                onChange={(e) => setRagQuery(e.target.value)}
                placeholder="Nhập câu hỏi nghiệp vụ hoặc tình huống thuế..."
                className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
              />
              <select
                value={ragQueryTaxYear}
                onChange={(e) => setRagQueryTaxYear(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 cursor-pointer shrink-0"
              >
                <option value="">Đang hiệu lực</option>
                <option value="2024">Kỳ 2024</option>
                <option value="2025">Kỳ 2025</option>
                <option value="2026">Kỳ 2026</option>
              </select>
              <button
                type="button"
                onClick={handleRunRagQuery}
                disabled={isQueryingRag}
                className="bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold px-5 py-2.5 rounded-xl transition-all shadow-2xs flex items-center justify-center gap-2 cursor-pointer shrink-0 disabled:opacity-50"
              >
                {isQueryingRag ? (
                  <RefreshCw className="w-4 h-4 animate-spin text-purple-200" />
                ) : (
                  <Sparkles className="w-4 h-4 text-purple-200" />
                )}
                <span>Truy vấn Vector</span>
              </button>
            </div>

            {ragQueryResult && (
              <div className="bg-slate-50 border border-purple-200 rounded-xl p-4 text-xs space-y-2 animate-fadeIn">
                <span className="text-[10px] font-bold text-purple-700 uppercase tracking-wider">
                  Kết quả trích xuất Chunk cao nhất (Top Match):
                </span>
                <p className="text-slate-700 whitespace-pre-line leading-relaxed font-sans">
                  {ragQueryResult}
                </p>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ========================================================
          TAB 4: GIÁM SÁT & QUYỀN RIÊNG TƯ (MASKED LOG)
          TÍCH HỢP NGHỊ ĐỊNH 13/2023/NĐ-CP (DATA MINIMIZATION)
          ======================================================== */}
      {activeTab === 'privacy' && (
        <section className="space-y-6">
          {/* Card Tuyên bố Tuân thủ Nghị định 13/2023/NĐ-CP */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-[#046a4e] shrink-0">
                  <ShieldCheck className="w-6 h-6 text-[#046a4e]" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900 tracking-tight">
                      Tuân thủ Nguyên tắc Thu nhỏ Dữ liệu (Data Minimization)
                    </h2>
                    <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full">
                      Nghị định 13/2023/NĐ-CP
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1 max-w-3xl leading-relaxed">
                    Hệ thống ThuTra Rule Engine được kiến trúc theo tiêu chuẩn <strong>Privacy by Design</strong>: Chỉ xử lý các trường dữ liệu tối thiểu phục vụ kiểm tra logic thuế; tuyệt đối không lưu trữ dữ liệu định danh thô (Raw PII) trong log vận hành.
                  </p>
                </div>
              </div>

              {/* Toggle Live Data Masking Switch */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center gap-3 shrink-0 self-start lg:self-center">
                <div className="text-left">
                  <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    {isDataMasked ? <EyeOff className="w-3.5 h-3.5 text-emerald-600" /> : <Eye className="w-3.5 h-3.5 text-amber-600" />}
                    <span>Chế độ Che Dấu PII (Masking)</span>
                  </div>
                  <span className="text-[10px] text-slate-400">
                    {isDataMasked ? 'Đang che giấu theo NĐ 13' : 'Hiển thị dữ liệu quản trị'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDataMasked(!isDataMasked)}
                  className={`w-11 h-6 flex items-center rounded-full p-1 cursor-pointer transition-colors ${
                    isDataMasked ? 'bg-[#046a4e]' : 'bg-amber-500'
                  }`}
                >
                  <div
                    className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                      isDataMasked ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* 4 Trụ cột Tuân thủ NĐ 13/2023 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-3.5 space-y-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Trụ cột 1</span>
                <h4 className="text-xs font-bold text-slate-900">Giới hạn Mục đích</h4>
                <p className="text-[11px] text-slate-500 leading-snug">
                  Chỉ sử dụng dữ liệu để kiểm tra nghĩa vụ quyết toán TNCN theo Điều 9 NĐ 13.
                </p>
              </div>

              <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-3.5 space-y-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Trụ cột 2</span>
                <h4 className="text-xs font-bold text-slate-900">Thu nhỏ Dữ liệu</h4>
                <p className="text-[11px] text-slate-500 leading-snug">
                  Tự động che giấu số CCCD, MST, STK ngân hàng và số điện thoại trên toàn bộ nhật ký.
                </p>
              </div>

              <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-3.5 space-y-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Trụ cột 3</span>
                <h4 className="text-xs font-bold text-slate-900">Giới hạn Lưu trữ</h4>
                <p className="text-[11px] text-slate-500 leading-snug">
                  Tự động hủy In-memory cache sau khi kết thúc phiên; hủy Audit log sau 30 ngày.
                </p>
              </div>

              <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-3.5 space-y-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Trụ cột 4</span>
                <h4 className="text-xs font-bold text-slate-900">Mã hóa Toàn diện</h4>
                <p className="text-[11px] text-slate-500 leading-snug">
                  Mã hóa AES-256 đối với trường nhạy cảm và HMAC-SHA256 với định danh tạm thời.
                </p>
              </div>
            </div>

            {/* Sandbox So sánh: Raw Data vs Data Minimization */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div className="mb-3">
                <h4 className="text-xs font-bold text-slate-800 flex items-center gap-2">
                  <Info className="w-4 h-4 text-emerald-600" />
                  <span>Minh chứng Thực thi Data Minimization (Trước vs Sau Xử lý Thẩm tra)</span>
                </h4>
                <p className="text-[11px] text-slate-400 italic mt-0.5">
                  * Dữ liệu minh họa nguyên lý hoạt động của kiến trúc Privacy by Design.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono">
                {/* Dữ liệu Gốc (Bị chặn ghi log) */}
                <div className="bg-white border border-rose-200 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between text-rose-700 font-bold font-sans text-xs pb-1 border-b border-rose-100">
                    <span>❌ Dữ liệu Gốc Cá nhân (Raw PII - Không lưu trữ)</span>
                    <span className="text-[10px] bg-rose-50 px-2 py-0.5 rounded">Nguy cơ cao</span>
                  </div>
                  <div className="text-slate-600 text-[11px] space-y-1">
                    <div>CCCD: <strong className="text-slate-900">{isDataMasked ? '079******492' : '079095018492'}</strong></div>
                    <div>Họ và tên: <strong className="text-slate-900">{isDataMasked ? 'Ng*** H**** N**' : 'Nguyễn Hoàng Nam'}</strong></div>
                    <div>MST cá nhân: <strong className="text-slate-900">{isDataMasked ? '849*****81' : '8492019381'}</strong></div>
                    <div>Thu nhập chịu thuế: <strong className="text-slate-900">324.000.000 VNĐ</strong></div>
                    <div>STK nhận hoàn thuế: <strong className="text-slate-900">{isDataMasked ? '************1012' : '19034567891012'}</strong></div>
                  </div>
                </div>

                {/* Dữ liệu Thu Nhỏ (Tuân thủ NĐ 13/2023) */}
                <div className="bg-white border border-emerald-200 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between text-[#046a4e] font-bold font-sans text-xs pb-1 border-b border-emerald-100">
                    <span>✅ Dữ liệu Sau Thu Nhỏ (Data Minimization)</span>
                    <span className="text-[10px] bg-emerald-50 px-2 py-0.5 rounded">Đạt chuẩn NĐ 13</span>
                  </div>
                  <div className="text-slate-600 text-[11px] space-y-1">
                    <div>Pseudonym Token: <strong className="text-emerald-700">sha256_e9c3...81f4</strong></div>
                    <div>Thẩm tra giảm trừ bản thân: <strong className="text-emerald-700">Valid (1/1 nguồn)</strong></div>
                    <div>Thẩm tra người phụ thuộc: <strong className="text-emerald-700">Passed (R01, R02)</strong></div>
                    <div>Dải bậc thuế TNTT: <strong className="text-emerald-700">Bậc 2 (10%)</strong></div>
                    <div>Bộ nhớ tạm In-Memory: <strong className="text-emerald-700">Tự động Purge sau 0.05s</strong></div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Bảng Nhật ký Thẩm tra An toàn (Masked Audit Logs) */}
          <div className="bg-white border border-slate-200/90 rounded-2xl shadow-2xs overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Nhật ký Giám sát Xử lý Rule Engine (Masked Audit Logs)
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Toàn bộ thông tin định danh cá nhân đã được tự động che dấu theo Nghị định 13/2023/NĐ-CP
                </p>
              </div>

              <div className="flex items-center gap-3 w-full md:w-auto">
                {/* Search Box theo Mã phiên / Log ID */}
                <div className="relative w-full sm:w-72">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Tìm theo Mã phiên / Log ID..."
                    className="w-full bg-slate-50 hover:bg-slate-100/70 focus:bg-white text-xs pl-8 pr-8 py-2 rounded-xl border border-slate-200/90 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-slate-800 placeholder-slate-400 transition-all outline-hidden font-mono"
                  />
                  {searchTerm && (
                    <button
                      type="button"
                      onClick={() => setSearchTerm('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                      title="Xóa tìm kiếm"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-full shrink-0 whitespace-nowrap flex items-center gap-1.5">
                  {isLoadingLogs && <RefreshCw className="w-3 h-3 animate-spin text-emerald-600" />}
                  <span>
                    {serverAuditLogs.length} Phiên {debouncedSearch ? 'tìm thấy' : 'gần nhất'}
                  </span>
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase">
                    <th className="py-3 px-4">Mã Phiên / Log ID</th>
                    <th className="py-3 px-4">Thời điểm</th>
                    <th className="py-3 px-4">Định danh Masked</th>
                    <th className="py-3 px-4">Mục đích xử lý (Điều 9 NĐ 13)</th>
                    <th className="py-3 px-4 text-center">Rules Thẩm tra</th>
                    <th className="py-3 px-4 text-center">Hạn lưu vết</th>
                    <th className="py-3 px-4 text-center">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-sans">
                  {serverAuditLogs.length > 0 ? (
                    serverAuditLogs.map((log) => {
                      const isExpanded = expandedLogId === log.id;
                      const parsedDetails = parseViolationDetails(log.violationDetails);
                      return (
                        <React.Fragment key={log.id}>
                          <tr className={`transition-colors ${isExpanded ? 'bg-slate-50 font-medium' : 'hover:bg-slate-50/70'}`}>
                            <td className="py-3 px-4 font-mono font-bold text-slate-700">
                              <div className="flex items-center gap-1.5" title={`Mã tra cứu đầy đủ: ${log.id}`}>
                                <span className="text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200/80 font-mono text-[11px] select-all">
                                  {log.id.length > 12 ? `${log.id.slice(0, 8)}...` : log.id}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(log.id);
                                    setCopiedLogId(log.id);
                                    setTimeout(() => setCopiedLogId(null), 2000);
                                  }}
                                  className="text-slate-400 hover:text-slate-700 transition-colors p-0.5 cursor-pointer"
                                  title="Sao chép toàn bộ UUID phiên chạy"
                                >
                                  {copiedLogId === log.id ? (
                                    <Check className="w-3 h-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              </div>
                            </td>
                            <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                              {new Date(log.createdAt).toLocaleString('vi-VN')}
                            </td>
                            <td className="py-3 px-4 font-mono text-slate-800">
                              <div>
                                CCCD:{' '}
                                {isDataMasked ? (
                                  log.maskedCccd
                                ) : (
                                  <span className="text-amber-600 text-[11px] font-sans italic font-normal">
                                    [Yêu cầu quyền Super Admin để giải mã]
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                MST:{' '}
                                {isDataMasked ? (
                                  log.maskedMst
                                ) : (
                                  <span className="text-amber-600 text-[10px] font-sans italic font-normal">
                                    [Yêu cầu quyền Super Admin để giải mã]
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-slate-600 text-[11px]">
                              {log.purpose || 'Quyết toán thuế TNCN'}
                            </td>
                            <td className="py-3 px-4 text-center">
                              <div className="flex items-center justify-center gap-1 flex-wrap">
                                {(log.triggeredRules || []).map((r) => (
                                  <span
                                    key={r}
                                    className="font-mono text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded"
                                  >
                                    {r}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-center text-slate-400 text-[11px] whitespace-nowrap">
                              {log.minimizationStatus || '1 năm'}
                            </td>
                            <td className="py-3 px-4 text-center whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => toggleRow(log.id)}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer border ${
                                  isExpanded
                                    ? 'bg-emerald-700 text-white border-emerald-700 shadow-2xs'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                                }`}
                                title={isExpanded ? 'Thu gọn chi tiết' : 'Xem chi tiết vi phạm'}
                              >
                                <span>{isExpanded ? 'Thu gọn' : 'Chi tiết'}</span>
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </td>
                          </tr>

                          {/* Khối mở rộng (Expanded Box) hiển thị violation_details */}
                          {isExpanded && (
                            <tr className="bg-slate-50 border-b border-slate-200">
                              <td colSpan={7} className="px-6 py-4">
                                <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-3.5">
                                  {/* Header của khối mở rộng */}
                                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                                    <div className="flex items-center gap-2">
                                      <div className="w-6 h-6 rounded-md bg-emerald-50 text-emerald-700 flex items-center justify-center">
                                        <FileText className="w-3.5 h-3.5" />
                                      </div>
                                      <span className="font-semibold text-xs text-slate-900">
                                        Chi tiết Thẩm tra & Cảnh báo Vi phạm (violation_details)
                                      </span>
                                    </div>

                                    {/* Các thông số tổng quan phiên */}
                                    <div className="flex items-center gap-2 flex-wrap text-xs">
                                      {parsedDetails.summary?.overallStatus && (
                                        <span
                                          className={`px-2 py-0.5 text-[10px] font-bold rounded uppercase ${
                                            parsedDetails.summary.overallStatus === 'PASSED'
                                              ? 'bg-emerald-100 text-emerald-800'
                                              : parsedDetails.summary.overallStatus === 'FAILED'
                                              ? 'bg-rose-100 text-rose-800'
                                              : 'bg-amber-100 text-amber-800'
                                          }`}
                                        >
                                          Trạng thái: {parsedDetails.summary.overallStatus}
                                        </span>
                                      )}
                                      {parsedDetails.summary?.rulesScanned !== undefined && (
                                        <span className="text-[11px] text-slate-500">
                                          Đã quét: <strong className="text-slate-700">{parsedDetails.summary.rulesScanned}</strong> rules
                                        </span>
                                      )}
                                      {parsedDetails.summary?.rulesWarning !== undefined && (
                                        <span className="text-[11px] text-amber-700">
                                          Cảnh báo: <strong>{parsedDetails.summary.rulesWarning}</strong>
                                        </span>
                                      )}
                                      {parsedDetails.summary?.taxBalance !== undefined && (
                                        <span className="text-[11px] text-slate-600">
                                          Chênh lệch thuế:{' '}
                                          <strong className={parsedDetails.summary.taxBalance < 0 ? 'text-emerald-700 font-mono' : 'text-slate-800 font-mono'}>
                                            {new Intl.NumberFormat('vi-VN').format(parsedDetails.summary.taxBalance)} ₫
                                          </strong>
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {/* Danh sách lỗi / findings */}
                                  {parsedDetails.items.length > 0 ? (
                                    <div className="space-y-2">
                                      <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                                        Nội dung phát hiện ({parsedDetails.items.length}):
                                      </div>
                                      <div className="grid gap-2">
                                        {parsedDetails.items.map((item, idx) => {
                                          const isCritical = item.severity === 'CRITICAL' || item.status === 'FAILED';
                                          const isWarning = item.severity === 'WARNING' || item.status === 'WARNING';
                                          return (
                                            <div
                                              key={idx}
                                              className={`flex items-start gap-3 p-3 rounded-lg border text-xs transition-colors ${
                                                isCritical
                                                  ? 'bg-rose-50/50 border-rose-200/80 text-rose-950'
                                                  : isWarning
                                                  ? 'bg-amber-50/50 border-amber-200/80 text-amber-950'
                                                  : 'bg-slate-50/70 border-slate-200 text-slate-800'
                                              }`}
                                            >
                                              {item.rule && (
                                                <span
                                                  className={`shrink-0 font-mono text-[11px] font-bold px-2 py-0.5 rounded border ${
                                                    isCritical
                                                      ? 'bg-rose-100 border-rose-300 text-rose-800'
                                                      : isWarning
                                                      ? 'bg-amber-100 border-amber-300 text-amber-800'
                                                      : 'bg-slate-200 border-slate-300 text-slate-700'
                                                  }`}
                                                >
                                                  {item.rule}
                                                </span>
                                              )}
                                              <div className="flex-1 min-w-0">
                                                {item.ruleName && (
                                                  <div className="font-semibold text-slate-900 mb-0.5">
                                                    {item.ruleName}
                                                  </div>
                                                )}
                                                <p className="text-slate-700 leading-relaxed">
                                                  {item.message}
                                                </p>
                                              </div>
                                              {(item.status || item.severity) && (
                                                <span className="shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded bg-white/80 border border-slate-200/70 text-slate-500">
                                                  {item.status || item.severity}
                                                </span>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="py-2 text-slate-400 italic text-xs flex items-center gap-1.5">
                                      <Info className="w-3.5 h-3.5 shrink-0" />
                                      <span>Không có chi tiết bổ sung</span>
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={7} className="py-12 px-4 text-center text-slate-500">
                        <div className="flex flex-col items-center justify-center gap-2">
                          <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
                            <ShieldCheck className="w-5 h-5 text-slate-400" />
                          </div>
                          <span className="font-semibold text-xs text-slate-700">
                            {debouncedSearch ? 'Không tìm thấy phiên kiểm toán phù hợp' : 'Chưa có dữ liệu nhật ký hệ thống'}
                          </span>
                          <span className="text-[11px] text-slate-400 max-w-sm">
                            {debouncedSearch ? (
                              <span>
                                Không tìm thấy bản ghi nào khớp với mã <code className="font-mono bg-slate-100 px-1 py-0.5 rounded text-slate-600">{debouncedSearch}</code>. Vui lòng kiểm tra lại mã tra cứu.
                              </span>
                            ) : (
                              'Các phiên thẩm tra Rule Engine mới sẽ được tự động lưu vết và hiển thị tại đây theo chuẩn Nghị định 13/2023/NĐ-CP.'
                            )}
                          </span>
                          {debouncedSearch && (
                            <button
                              type="button"
                              onClick={() => setSearchTerm('')}
                              className="mt-2 text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:underline cursor-pointer"
                            >
                              Xóa bộ lọc tìm kiếm
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Thiết lập Chính sách Quyền riêng tư (Privacy Controls) */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              Cấu hình Chính sách Bảo vệ Dữ liệu Cá nhân
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <label className="flex items-start gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-100/60 transition-colors">
                <input
                  type="checkbox"
                  checked={autoPurgeEnabled}
                  onChange={(e) => setAutoPurgeEnabled(e.target.checked)}
                  className="mt-0.5 rounded text-[#046a4e] focus:ring-[#046a4e]"
                />
                <div>
                  <span className="font-bold text-slate-800 block">Tự động Purge sau 30 ngày</span>
                  <span className="text-[11px] text-slate-400">Xóa vĩnh viễn nhật ký thẩm tra vượt quá thời hạn lưu vết tối thiểu.</span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-100/60 transition-colors">
                <input
                  type="checkbox"
                  checked={blockRawExport}
                  onChange={(e) => setBlockRawExport(e.target.checked)}
                  className="mt-0.5 rounded text-[#046a4e] focus:ring-[#046a4e]"
                />
                <div>
                  <span className="font-bold text-slate-800 block">Chặn xuất dữ liệu thô (Raw)</span>
                  <span className="text-[11px] text-slate-400">Ngăn quản trị viên xuất file Excel chứa số CCCD đầy đủ.</span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-100/60 transition-colors">
                <input
                  type="checkbox"
                  checked={immutableAuditLog}
                  onChange={(e) => setImmutableAuditLog(e.target.checked)}
                  className="mt-0.5 rounded text-[#046a4e] focus:ring-[#046a4e]"
                />
                <div>
                  <span className="font-bold text-slate-800 block">Ghi vết Audit bất biến</span>
                  <span className="text-[11px] text-slate-400">Lưu vết mọi hành động bật/tắt hoặc sửa đổi quy tắc kiểm tra.</span>
                </div>
              </label>
            </div>
          </div>
        </section>
      )}

      {/* ========================================================
          MODAL 1: THÊM QUY TẮC KIỂM TRA MỚI
          ======================================================== */}
      {isAddRuleModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-scaleUp">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Plus className="w-5 h-5 text-[#046a4e]" />
                <h3 className="font-bold text-slate-900 text-sm">
                  Thêm Quy tắc Kiểm tra Mới vào Rule Engine
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAddRuleModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateRule} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Mã Rule:</label>
                  <input
                    type="text"
                    required
                    value={newRuleForm.code}
                    onChange={(e) => setNewRuleForm(prev => ({ ...prev, code: e.target.value }))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Mức độ rủi ro:</label>
                  <select
                    value={newRuleForm.riskLevel}
                    onChange={(e) => setNewRuleForm(prev => ({ ...prev, riskLevel: e.target.value as any }))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-medium"
                  >
                    <option value="error">🔴 Lỗi nghiêm trọng</option>
                    <option value="warning">🟠 Cảnh báo xung đột</option>
                    <option value="suggestion">🟢 Gợi ý tối ưu</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Tiêu đề quy tắc:</label>
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: Đối soát mức trần đóng bảo hiểm bắt buộc..."
                  value={newRuleForm.title}
                  onChange={(e) => setNewRuleForm(prev => ({ ...prev, title: e.target.value }))}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-medium"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Mô tả chi tiết cách thẩm tra:</label>
                <textarea
                  rows={2}
                  required
                  placeholder="Kiểm tra nếu điều kiện cá nhân vi phạm quy định..."
                  value={newRuleForm.description}
                  onChange={(e) => setNewRuleForm(prev => ({ ...prev, description: e.target.value }))}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-normal"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Căn cứ pháp lý:</label>
                  <input
                    type="text"
                    required
                    placeholder="Ví dụ: TT 80/2021"
                    value={newRuleForm.legalReference}
                    onChange={(e) => setNewRuleForm(prev => ({ ...prev, legalReference: e.target.value }))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-medium"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Phân loại:</label>
                  <select
                    value={newRuleForm.category}
                    onChange={(e) => setNewRuleForm(prev => ({ ...prev, category: e.target.value as any }))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-medium"
                  >
                    <option value="deductions">Giảm trừ gia cảnh</option>
                    <option value="dependents">Người phụ thuộc</option>
                    <option value="routing">Định tuyến CQT</option>
                    <option value="incomes">Nguồn thu nhập</option>
                    <option value="insurance">Bảo hiểm bắt buộc</option>
                    <option value="authorization">Ủy quyền</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddRuleModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="bg-[#046a4e] hover:bg-[#03543e] text-white px-5 py-2 rounded-xl font-bold cursor-pointer shadow-xs"
                >
                  Tạo quy tắc mới
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL 2: CHỈNH SỬA QUY TẮC HIỆN CÓ
          ======================================================== */}
      {editingRule && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-scaleUp">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Edit3 className="w-5 h-5 text-[#046a4e]" />
                <h3 className="font-bold text-slate-900 text-sm">
                  Chỉnh sửa Quy tắc: <span className="font-mono text-[#046a4e]">{editingRule.code}</span>
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingRule(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUpdateRule} className="space-y-3.5 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Tiêu đề quy tắc:</label>
                <input
                  type="text"
                  required
                  value={editingRule.title}
                  onChange={(e) => setEditingRule({ ...editingRule, title: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-medium"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Mô tả cách kiểm tra:</label>
                <textarea
                  rows={2}
                  required
                  value={editingRule.description}
                  onChange={(e) => setEditingRule({ ...editingRule, description: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Căn cứ pháp lý:</label>
                  <input
                    type="text"
                    required
                    value={editingRule.legalReference}
                    onChange={(e) => setEditingRule({ ...editingRule, legalReference: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Mức độ rủi ro:</label>
                  <select
                    value={editingRule.riskLevel}
                    onChange={(e) => {
                      const level = e.target.value as RiskLevel;
                      const label =
                        level === 'error'
                          ? 'Lỗi nghiêm trọng'
                          : level === 'warning'
                          ? 'Cảnh báo xung đột'
                          : 'Gợi ý tối ưu';
                      setEditingRule({ ...editingRule, riskLevel: level, riskLevelLabel: label });
                    }}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-medium"
                  >
                    <option value="error">🔴 Lỗi nghiêm trọng</option>
                    <option value="warning">🟠 Cảnh báo xung đột</option>
                    <option value="suggestion">🟢 Gợi ý tối ưu</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingRule(null)}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  className="bg-[#046a4e] hover:bg-[#03543e] text-white px-5 py-2 rounded-xl font-bold cursor-pointer shadow-xs"
                >
                  Lưu thay đổi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL 3: LỊCH SỬ THAY ĐỔI QUY TẮC (AUDIT TRAIL)
          ======================================================== */}
      {historyRule && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-scaleUp">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <History className="w-5 h-5 text-purple-600" />
                <h3 className="font-bold text-slate-900 text-sm">
                  Lịch sử Hiệu chỉnh Rule Engine: <span className="font-mono text-[#046a4e]">{historyRule.code}</span>
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setHistoryRule(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs space-y-1">
              <p className="font-semibold text-slate-800">{historyRule.title}</p>
              <p className="text-slate-400 text-[11px]">Căn cứ: {historyRule.legalReference}</p>
            </div>

            <div className="space-y-3 pt-2">
              <h4 className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Dòng thời gian phiên bản (Version Audit Trail):
              </h4>
              <div className="space-y-2 border-l-2 border-purple-200 pl-3">
                {historyRule.history && historyRule.history.length > 0 ? (
                  historyRule.history.map((h, idx) => (
                    <div key={idx} className="relative pb-2 text-xs">
                      <div className="w-2.5 h-2.5 rounded-full bg-purple-600 absolute -left-[17px] top-1"></div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded text-[10px]">
                          {h.version}
                        </span>
                        <span className="text-[11px] text-slate-400">{h.date}</span>
                        <span className="text-[11px] text-slate-500 font-medium">({h.editor})</span>
                      </div>
                      <p className="text-slate-700 mt-1 leading-relaxed text-[11px]">
                        {h.note}
                      </p>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-slate-400">Chưa ghi nhận lịch sử thay đổi phiên bản.</p>
                )}
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setHistoryRule(null)}
                className="bg-slate-100 hover:bg-slate-200 text-slate-800 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL 4: ĐỒNG BỘ BIỂU MẪU MỚI (SYNC MODAL)
          ======================================================== */}
      {isSyncModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 text-center">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-[#046a4e] flex items-center justify-center mx-auto">
              <RefreshCw className={`w-6 h-6 ${isSyncing ? 'animate-spin' : ''}`} />
            </div>

            <div>
              <h3 className="font-bold text-slate-900 text-sm">
                Đồng bộ Biểu mẫu & Quy định Thuế Mới Nhất
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Kết nối Cổng dịch vụ Thuế điện tử Tổng cục Thuế và Cổng Pháp luật Quốc gia
              </p>
            </div>

            <div className="space-y-1.5 pt-2">
              <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                <div
                  className="bg-[#046a4e] h-2.5 rounded-full transition-all duration-300"
                  style={{ width: `${syncProgress}%` }}
                ></div>
              </div>
              <span className="text-[11px] font-mono font-semibold text-slate-500">
                {isSyncing ? `Đang đồng bộ... ${syncProgress}%` : 'Hoàn tất 100%'}
              </span>
            </div>

            {!isSyncing && (
              <div className="bg-emerald-50 text-[#046a4e] border border-emerald-200 rounded-xl p-3 text-xs font-medium text-left">
                ✓ Đã cập nhật Schema tờ khai 02/QTT-TNCN chuẩn Thông tư 80/2021<br />
                ✓ Đã tải {ragStats.totalChunks} vector embeddings mới nhất<br />
                ✓ Hệ thống Rule Engine đã sẵn sàng vận hành
              </div>
            )}

            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={isSyncing}
                onClick={() => {
                  setIsSyncModalOpen(false);
                  showToast('Đồng bộ dữ liệu biểu mẫu thành công!');
                }}
                className="bg-[#046a4e] hover:bg-[#03543e] text-white text-xs font-bold px-6 py-2 rounded-xl disabled:opacity-50 cursor-pointer"
              >
                {isSyncing ? 'Vui lòng chờ...' : 'Đã hiểu & Đóng'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Human-in-the-Loop: Tiền phân tích & Xác nhận nạp Văn bản Pháp lý RAG */}
      {ragPreviewModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full p-6 space-y-5 my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-purple-600" />
                  <h3 className="text-base font-bold text-slate-900">
                    Xác nhận Tác động Pháp lý trước khi Nạp RAG (Human-in-the-Loop)
                  </h3>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Tệp: <span className="font-mono font-semibold text-slate-700">{ragPreviewModal.file.name}</span> • Dự kiến{' '}
                  <strong>{ragPreviewModal.preview.chunksCountPreview}</strong> chunks
                  {ragPreviewModal.preview.usedFallback ? ' (Phân tích Regex dự phòng)' : ' (Phân tích AI Gemini)'}
                </p>
                {ragPreviewModal.preview.extractionMethod === 'pdf_text' && (
                  <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>Đã đọc lớp văn bản gốc (PDF Text)</span>
                  </div>
                )}
                {ragPreviewModal.preview.extractionMethod === 'gemini_ocr' && (
                  <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] font-semibold text-indigo-800">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span>Đã đọc bằng Gemini OCR — vui lòng kiểm tra lại số hiệu, năm hiệu lực &amp; thông số</span>
                  </div>
                )}
                {ragPreviewModal.preview.extractionMethod === 'tesseract_ocr' && (
                  <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>Đã đọc bằng OCR offline (Tesseract vie) — vui lòng kiểm tra lại Số:, năm hiệu lực &amp; thông số từ ảnh scan</span>
                  </div>
                )}
                {(ragPreviewModal.preview.ocrTruncated ||
                  (Array.isArray(ragPreviewModal.preview.ocrWarnings) &&
                    ragPreviewModal.preview.ocrWarnings.length > 0)) && (
                  <div className="mt-2 bg-rose-50 border border-rose-200 rounded-lg p-2.5 text-[11px] text-rose-800 space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">Cảnh báo giới hạn nội dung OCR:</p>
                        <p>
                          {ragPreviewModal.preview.ocrWarnings?.[0] ||
                            'Văn bản PDF bản quét quá dài nên đoạn cuối có thể bị thiếu. Khuyến nghị tách nhỏ tệp hoặc nạp bản .docx / .txt.'}
                        </p>
                      </div>
                    </div>
                    {Array.isArray(ragPreviewModal.preview.ocrWarnings) &&
                      ragPreviewModal.preview.ocrWarnings.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-rose-200/70">
                          <label className="flex items-center gap-1 font-semibold text-rose-900">
                            <span>Từ trang</span>
                            <input
                              type="number"
                              min={1}
                              max={ragPreviewModal.preview.totalPages || undefined}
                              value={ragPreviewModal.ocrStartPageInput}
                              onChange={(e) =>
                                setRagPreviewModal({
                                  ...ragPreviewModal,
                                  ocrStartPageInput: e.target.value,
                                })
                              }
                              disabled={isPreviewingDoc || isUploadingDoc}
                              className="w-16 bg-white border border-rose-300 rounded px-1.5 py-0.5 text-slate-800 font-mono text-[11px]"
                            />
                          </label>
                          <label className="flex items-center gap-1 font-semibold text-rose-900">
                            <span>Đến trang</span>
                            <input
                              type="number"
                              min={1}
                              max={ragPreviewModal.preview.totalPages || undefined}
                              value={ragPreviewModal.ocrEndPageInput}
                              onChange={(e) =>
                                setRagPreviewModal({
                                  ...ragPreviewModal,
                                  ocrEndPageInput: e.target.value,
                                })
                              }
                              disabled={isPreviewingDoc || isUploadingDoc}
                              className="w-16 bg-white border border-rose-300 rounded px-1.5 py-0.5 text-slate-800 font-mono text-[11px]"
                            />
                          </label>
                          {ragPreviewModal.preview.totalPages && (
                            <span className="text-[10px] text-rose-700">
                              (Tổng {ragPreviewModal.preview.totalPages} trang, tối đa 120 trang/lượt)
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={handleRePreviewRagRange}
                            disabled={isPreviewingDoc || isUploadingDoc}
                            className="ml-auto px-2.5 py-1 rounded-md bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white font-semibold cursor-pointer"
                          >
                            {isPreviewingDoc
                              ? `Đang quét (${ragProcessSeconds}s)...`
                              : 'Quét lại dải trang'}
                          </button>
                        </div>
                      )}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => !isUploadingDoc && setRagPreviewModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 1. Metadata có thể chỉnh sửa */}
            <div className="space-y-3 bg-slate-50/70 border border-slate-200 rounded-xl p-4 text-xs">
              <h4 className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                1. Siêu dữ liệu & Phạm vi Hiệu lực Văn bản
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Số hiệu văn bản</label>
                  <input
                    type="text"
                    value={ragPreviewModal.code}
                    onChange={(e) => setRagPreviewModal({ ...ragPreviewModal, code: e.target.value })}
                    className={`w-full bg-white border rounded-lg px-3 py-1.5 font-mono font-semibold text-slate-800 ${
                      ragInputValidation.codeError ? 'border-rose-400' : 'border-slate-200'
                    }`}
                  />
                  {ragInputValidation.codeError && (
                    <p className="text-[10px] text-rose-600 font-semibold mt-1">
                      {ragInputValidation.codeError}
                    </p>
                  )}
                  {legalDocuments.some(
                    (d) =>
                      d.code.trim().toLowerCase() ===
                      ragPreviewModal.code.trim().toLowerCase()
                  ) && (
                    <p className="text-[10px] text-amber-700 font-semibold mt-1">
                      Mã văn bản này đã tồn tại trong kho RAG: hệ thống sẽ yêu cầu xác nhận trước khi ghi đè.
                    </p>
                  )}
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Phân loại</label>
                  <input
                    type="text"
                    value={ragPreviewModal.category}
                    onChange={(e) => setRagPreviewModal({ ...ragPreviewModal, category: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-600 mb-1">Trích yếu / Tiêu đề văn bản</label>
                <input
                  type="text"
                  value={ragPreviewModal.title}
                  onChange={(e) => setRagPreviewModal({ ...ragPreviewModal, title: e.target.value })}
                  className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Hiệu lực từ năm</label>
                  <input
                    type="number"
                    placeholder="VD: 2026"
                    value={ragPreviewModal.effectiveFromYear}
                    onChange={(e) => setRagPreviewModal({ ...ragPreviewModal, effectiveFromYear: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Đến hết năm (để trống = Nay)</label>
                  <input
                    type="number"
                    placeholder="Để trống nếu đang áp dụng"
                    value={ragPreviewModal.effectiveToYear}
                    onChange={(e) => setRagPreviewModal({ ...ragPreviewModal, effectiveToYear: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-slate-800"
                  />
                </div>
              </div>
              {ragInputValidation.yearError && (
                <p className="text-[10px] text-rose-600 font-semibold">
                  {ragInputValidation.yearError}
                </p>
              )}

              <label className="flex items-center gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ragPreviewModal.isActive}
                  onChange={(e) =>
                    setRagPreviewModal({ ...ragPreviewModal, isActive: e.target.checked })
                  }
                  className="rounded border-slate-300 text-[#046a4e]"
                />
                <span className="text-xs font-semibold text-slate-700">
                  Kích hoạt hiệu lực tra cứu ngay sau khi nạp
                </span>
              </label>

              {Array.isArray(ragPreviewModal.preview.duplicateMatches) &&
                ragPreviewModal.preview.duplicateMatches.length > 0 && (
                  <div className="bg-rose-50 border border-rose-200 rounded-lg p-2.5 text-[11px] text-rose-800 space-y-1">
                    <div className="font-bold flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      <span>Cảnh báo trùng nội dung / tiêu đề với văn bản đã có trong kho:</span>
                    </div>
                    <ul className="list-disc pl-5 space-y-0.5">
                      {ragPreviewModal.preview.duplicateMatches.map((m) => (
                        <li key={m.id}>
                          <span className="font-mono font-bold">{m.code}</span> ({m.matchReason === 'content' ? 'trùng nội dung SHA-256' : 'trùng tiêu đề'}): {m.title}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

              {ragPreviewModal.preview.extractedMetadata.summary && (
                <p className="text-[11px] text-slate-600 bg-white border border-slate-200 rounded-lg p-2.5 leading-relaxed">
                  <strong>Tóm tắt AI:</strong> {ragPreviewModal.preview.extractedMetadata.summary}
                </p>
              )}
            </div>

            {Array.isArray(ragPreviewModal.preview.chunksPreview) &&
              ragPreviewModal.preview.chunksPreview.length > 0 && (
                <div className="space-y-2.5 bg-slate-50/70 border border-slate-200 rounded-xl p-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                      Xem trước phân đoạn văn bản ({ragPreviewModal.preview.chunksPreview.length} chunks)
                    </h4>
                    <span className="text-[10px] text-slate-500">
                      Overlap ~45 từ • Tối đa 450 từ/chunk
                    </span>
                  </div>
                  <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
                    {ragPreviewModal.preview.chunksPreview.map((chunk) => (
                      <div
                        key={chunk.index}
                        className="bg-white border border-slate-200 rounded-lg p-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between text-[10px] text-slate-500 font-semibold">
                          <span className="text-purple-700 font-mono">Chunk #{chunk.index}</span>
                          <span>{chunk.wordCount} từ</span>
                        </div>
                        <p className="text-[11px] text-slate-700 leading-relaxed line-clamp-3">
                          {chunk.content}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            {/* 2. Cảnh báo xung đột văn bản cũ */}
            <div className="space-y-2.5 bg-amber-50/70 border border-amber-200 rounded-xl p-4 text-xs">
              <div className="flex items-center gap-2 text-amber-800 font-bold text-[11px] uppercase tracking-wider">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <span>2. Văn bản cũ có dấu hiệu bị Thay thế / Hết hiệu lực</span>
              </div>
              {ragPreviewModal.preview.replacedDocuments.length === 0 ? (
                <p className="text-[11px] text-amber-800/80">
                  Không phát hiện văn bản cũ nào đang có trong kho bị văn bản này bãi bỏ hoặc thay thế.
                </p>
              ) : (
                <div className="space-y-2">
                  {ragPreviewModal.preview.replacedDocuments.map((conflict) => (
                    <label
                      key={conflict.id}
                      className="flex items-start gap-2.5 bg-white border border-amber-200 rounded-lg p-2.5 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(ragPreviewModal.deactivateIds[conflict.id])}
                        onChange={(e) =>
                          setRagPreviewModal({
                            ...ragPreviewModal,
                            deactivateIds: {
                              ...ragPreviewModal.deactivateIds,
                              [conflict.id]: e.target.checked,
                            },
                          })
                        }
                        className="mt-0.5 rounded border-amber-400 text-[#046a4e]"
                      />
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-slate-900">{conflict.code}</span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">
                            {conflict.conflictType === 'repealed' ? 'Bị bãi bỏ / Thay thế' : 'Bị sửa đổi'}
                          </span>
                          {!conflict.isActive && (
                            <span className="text-[10px] text-slate-400">(Đã tắt trước đó)</span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-600 mt-0.5">{conflict.title}</p>
                        <p className="text-[10px] text-amber-700 mt-0.5">
                          Tick để chuyển trạng thái văn bản này sang <strong>Hết hiệu lực</strong> khi lưu.
                        </p>
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2.5 bg-purple-50/70 border border-purple-200 rounded-xl p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-purple-900 font-bold text-[11px] uppercase tracking-wider">
                  3. Đề xuất Cập nhật Cấu hình Tham số Thuế (System Settings)
                </span>
                {!isSuperAdmin && ragPreviewModal.preview.proposedSettingChanges.length > 0 && (
                  <span className="text-[10px] bg-amber-100 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full font-semibold">
                    Chỉ Super Admin mới có quyền áp dụng thay đổi tham số hệ thống
                  </span>
                )}
              </div>

              {ragPreviewModal.preview.proposedSettingChanges.length === 0 ? (
                <p className="text-[11px] text-purple-900/75">
                  Văn bản này không làm thay đổi các tham số tính thuế hiện hành trong hệ thống.
                </p>
              ) : (
                <div className="space-y-2">
                  {ragPreviewModal.preview.proposedSettingChanges.map((change) => {
                    const isBracketChange = change.settingKey === 'progressive_tax_brackets';
                    const parsedOldBrackets = isBracketChange && Array.isArray(change.oldValue) ? change.oldValue : [];
                    const parsedNewBrackets = (() => {
                      if (!isBracketChange) return [];
                      try {
                        const rawStr = ragPreviewModal.settingValues[change.settingKey];
                        if (rawStr) {
                          const arr = JSON.parse(rawStr);
                          if (Array.isArray(arr)) return arr;
                        }
                      } catch {
                      }
                      return Array.isArray(change.newValue) ? change.newValue : [];
                    })();

                    const formatBracketRange = (b: any) => {
                      if (!b) return 'Không có';
                      const minM = (Number(b.min ?? b.minIncome ?? 0) / 1_000_000).toLocaleString('vi-VN');
                      const maxRaw = b.max !== undefined ? b.max : b.maxIncome;
                      if (maxRaw === null || maxRaw === undefined || maxRaw === '') {
                        return `Trên ${minM} tr`;
                      }
                      const maxM = (Number(maxRaw) / 1_000_000).toLocaleString('vi-VN');
                      return Number(b.min ?? b.minIncome ?? 0) === 0
                        ? `Đến ${maxM} tr`
                        : `${minM} - ${maxM} tr`;
                    };

                    const updateBracketField = (idx: number, field: 'min' | 'max' | 'rate', val: string) => {
                      const cloned = parsedNewBrackets.map((item: any, itemIdx: number) => ({
                        bracket: Number(item.bracket ?? item.level ?? itemIdx + 1),
                        level: Number(item.level ?? item.bracket ?? itemIdx + 1),
                        min: Number(item.min ?? item.minIncome ?? 0),
                        minIncome: Number(item.min ?? item.minIncome ?? 0),
                        max: item.max !== undefined ? item.max : item.maxIncome ?? null,
                        maxIncome: item.max !== undefined ? item.max : item.maxIncome ?? null,
                        rate: Number(item.rate ?? 0),
                        quickDeduction: Number(item.quickDeduction ?? 0),
                      }));
                      if (!cloned[idx]) return;
                      if (field === 'max') {
                        const nextMax = val.trim() === '' ? null : Number(val);
                        cloned[idx].max = nextMax;
                        cloned[idx].maxIncome = nextMax;
                      } else if (field === 'min') {
                        const nextMin = Number(val || 0);
                        cloned[idx].min = nextMin;
                        cloned[idx].minIncome = nextMin;
                      } else {
                        cloned[idx].rate = Number(val || 0);
                      }
                      let prevSub = 0;
                      let prevRate = 0;
                      cloned.forEach((b: any, i: number) => {
                        const q = i === 0 ? 0 : prevSub + Math.round((b.min * (b.rate - prevRate)) / 100);
                        b.quickDeduction = q;
                        prevSub = q;
                        prevRate = b.rate;
                      });
                      setRagPreviewModal({
                        ...ragPreviewModal,
                        settingValues: {
                          ...ragPreviewModal.settingValues,
                          [change.settingKey]: JSON.stringify(cloned),
                        },
                      });
                    };

                    const oldValueDisplay =
                      Array.isArray(change.oldValue)
                        ? `${change.oldValue.length} ${change.unit || 'bậc'}`
                        : change.oldValue !== null &&
                            change.oldValue !== undefined &&
                            !Number.isNaN(Number(change.oldValue))
                          ? `${Number(change.oldValue).toLocaleString('vi-VN')} ${change.unit}`
                          : change.oldValue
                            ? `${String(change.oldValue)} ${change.unit}`
                            : 'Chưa thiết lập';

                    return (
                      <div
                        key={change.settingKey}
                        className="bg-white border border-purple-200 rounded-lg p-3 space-y-2"
                      >
                        <label
                          className={`flex items-center justify-between gap-3 ${
                            isSuperAdmin ? 'cursor-pointer' : 'cursor-not-allowed opacity-75'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              disabled={!isSuperAdmin}
                              checked={Boolean(ragPreviewModal.applySettings[change.settingKey])}
                              onChange={(e) =>
                                setRagPreviewModal({
                                  ...ragPreviewModal,
                                  applySettings: {
                                    ...ragPreviewModal.applySettings,
                                    [change.settingKey]: e.target.checked,
                                  },
                                })
                              }
                              className="rounded border-purple-400 text-[#046a4e]"
                            />
                            <span className="font-bold text-slate-900">{change.label}</span>
                          </div>
                          <span className="text-[10px] text-slate-400 font-mono">{change.settingKey}</span>
                        </label>

                        {isBracketChange ? (
                          <div className="space-y-2">
                            {change.comparisonSummary && (
                              <p className="text-[11px] font-semibold text-purple-800 bg-purple-50 px-2.5 py-1.5 rounded border border-purple-100">
                                {change.comparisonSummary}
                              </p>
                            )}
                            <div className="overflow-x-auto border border-slate-200 rounded-lg">
                              <table className="w-full text-[11px] text-left">
                                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                                  <tr>
                                    <th className="px-2.5 py-1.5 font-semibold">Bậc</th>
                                    <th className="px-2.5 py-1.5 font-semibold">Biểu cũ</th>
                                    <th className="px-2.5 py-1.5 font-semibold text-purple-900">Biểu mới (Từ - Đến VNĐ/tháng)</th>
                                    <th className="px-2.5 py-1.5 font-semibold text-purple-900">Thuế suất (%)</th>
                                    <th className="px-2.5 py-1.5 font-semibold text-slate-600">Số trừ nhanh</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {Array.from({ length: Math.max(parsedOldBrackets.length, parsedNewBrackets.length) }).map((_, rowIdx) => {
                                    const oldRow = parsedOldBrackets[rowIdx];
                                    const newRow = parsedNewBrackets[rowIdx];
                                    return (
                                      <tr key={rowIdx} className={newRow ? 'bg-white' : 'bg-slate-50/70 text-slate-400'}>
                                        <td className="px-2.5 py-1.5 font-bold text-slate-800">
                                          Bậc {newRow?.bracket ?? oldRow?.bracket ?? rowIdx + 1}
                                        </td>
                                        <td className="px-2.5 py-1.5 text-slate-600">
                                          {oldRow ? `${formatBracketRange(oldRow)} (${oldRow.rate}%)` : '—'}
                                        </td>
                                        <td className="px-2.5 py-1.5">
                                          {newRow ? (
                                            <div className="flex items-center gap-1">
                                              <input
                                                type="number"
                                                readOnly={!isSuperAdmin}
                                                value={newRow.min ?? newRow.minIncome ?? 0}
                                                onChange={(e) => updateBracketField(rowIdx, 'min', e.target.value)}
                                                className="w-24 border border-purple-200 rounded px-1.5 py-0.5 text-[11px] font-semibold bg-purple-50/40 text-purple-900"
                                              />
                                              <span>-</span>
                                              <input
                                                type="number"
                                                readOnly={!isSuperAdmin}
                                                placeholder="Không giới hạn"
                                                value={
                                                  newRow.max !== null && newRow.max !== undefined
                                                    ? newRow.max
                                                    : newRow.maxIncome !== null && newRow.maxIncome !== undefined
                                                    ? newRow.maxIncome
                                                    : ''
                                                }
                                                onChange={(e) => updateBracketField(rowIdx, 'max', e.target.value)}
                                                className="w-24 border border-purple-200 rounded px-1.5 py-0.5 text-[11px] font-semibold bg-purple-50/40 text-purple-900"
                                              />
                                            </div>
                                          ) : (
                                            <span className="text-rose-600 font-semibold">Đã loại bỏ bậc này</span>
                                          )}
                                        </td>
                                        <td className="px-2.5 py-1.5">
                                          {newRow ? (
                                            <input
                                              type="number"
                                              readOnly={!isSuperAdmin}
                                              value={newRow.rate ?? 0}
                                              onChange={(e) => updateBracketField(rowIdx, 'rate', e.target.value)}
                                              className="w-16 border border-purple-200 rounded px-1.5 py-0.5 text-[11px] font-bold bg-purple-50/40 text-purple-900"
                                            />
                                          ) : (
                                            '—'
                                          )}
                                        </td>
                                        <td className="px-2.5 py-1.5 font-mono text-slate-600">
                                          {newRow
                                            ? `${Number(newRow.quickDeduction ?? 0).toLocaleString('vi-VN')} đ`
                                            : '—'}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center text-[11px]">
                            <div className="bg-slate-50 px-2.5 py-1.5 rounded border border-slate-200">
                              <span className="text-slate-400">Giá trị cũ: </span>
                              <strong className="text-slate-700">{oldValueDisplay}</strong>
                            </div>
                            <div className="flex items-center justify-center text-purple-600 font-bold">
                              <ArrowRight className="w-4 h-4" />
                            </div>
                            <div>
                              <input
                                type="text"
                                readOnly={!isSuperAdmin}
                                value={ragPreviewModal.settingValues[change.settingKey] ?? ''}
                                onChange={(e) =>
                                  setRagPreviewModal({
                                    ...ragPreviewModal,
                                    settingValues: {
                                      ...ragPreviewModal.settingValues,
                                      [change.settingKey]: e.target.value,
                                    },
                                  })
                                }
                                className={`w-full border border-purple-200 rounded px-2.5 py-1 font-bold ${
                                  isSuperAdmin
                                    ? 'bg-purple-50/50 text-purple-900'
                                    : 'bg-slate-50 text-slate-600'
                                }`}
                              />
                            </div>
                          </div>
                        )}
                        <p className="text-[10px] text-slate-500 italic">Trích dẫn: {change.citation}</p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isUploadingDoc}
                onClick={() => setRagPreviewModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={isUploadingDoc || !ragInputValidation.valid}
                onClick={handleConfirmRagUpload}
                className="px-5 py-2 rounded-xl bg-[#046a4e] hover:bg-[#03543e] text-white text-xs font-bold flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {isUploadingDoc ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Đang nạp & sinh Vector...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Xác nhận Lưu Văn bản & Áp dụng</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {ragConflictModal && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-rose-200 shadow-2xl max-w-lg w-full p-6 space-y-4 text-xs">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {ragConflictModal.conflictType === 'code'
                      ? 'Phát hiện trùng Số hiệu văn bản trong kho RAG'
                      : 'Phát hiện trùng Nội dung (SHA-256) với văn bản đã có'}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Chọn cách xử lý để tránh ghi đè ngoài ý muốn làm mất bản ghi hiện hành.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isUploadingDoc}
                onClick={() => setRagConflictModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded">
                  {ragConflictModal.existingDocument.code}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full font-semibold ${
                    ragConflictModal.existingDocument.vectorStatus === 'Ready'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-amber-50 text-amber-700'
                  }`}
                >
                  {ragConflictModal.existingDocument.vectorStatus}
                </span>
                <span className="text-slate-500">
                  {ragConflictModal.existingDocument.chunksCount} chunks
                </span>
                <span className="text-slate-500">
                  • Hiệu lực:{' '}
                  {ragConflictModal.existingDocument.effectiveFromYear ||
                  ragConflictModal.existingDocument.effectiveToYear
                    ? `${ragConflictModal.existingDocument.effectiveFromYear ?? 'Trước'} – ${ragConflictModal.existingDocument.effectiveToYear ?? 'Nay'}`
                    : 'Chưa gắn mốc năm'}
                </span>
              </div>
              <p className="font-semibold text-slate-800 leading-relaxed">
                {ragConflictModal.existingDocument.title}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isUploadingDoc}
                onClick={() => {
                  setRagConflictModal(null);
                  setRagPreviewModal(null);
                }}
                className="px-3.5 py-2 rounded-xl border border-slate-200 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Hủy (giữ nguyên bản cũ)
              </button>
              <button
                type="button"
                disabled={isUploadingDoc}
                onClick={() => setRagConflictModal(null)}
                className="px-3.5 py-2 rounded-xl border border-blue-200 bg-blue-50 font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer"
              >
                Quay lại sửa mã hiệu
              </button>
              <button
                type="button"
                disabled={isUploadingDoc}
                onClick={() => {
                  setRagConflictModal(null);
                  void executeRagUpload('overwrite');
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Ghi đè bản cũ</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Human-in-the-Loop: Bảng đối chiếu Thay đổi Tham số Thuế trước khi Lưu */}
      {pendingSettingsDiff && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-xl w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Xác nhận Thay đổi Cấu hình Thuế Hệ thống
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Kiểm tra kỹ bảng đối chiếu Giá trị cũ → Giá trị mới trước khi áp dụng toàn nền tảng.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isConfirmingSettingsSave}
                onClick={() => setPendingSettingsDiff(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden text-xs">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <tr>
                    <th className="px-3.5 py-2.5">Tham số / Bậc thuế</th>
                    <th className="px-3.5 py-2.5">Giá trị cũ</th>
                    <th className="px-3.5 py-2.5">Giá trị mới</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pendingSettingsDiff.changes.map((c, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/50">
                      <td className="px-3.5 py-2.5 font-semibold text-slate-800">{c.label}</td>
                      <td className="px-3.5 py-2.5 text-slate-500 line-through">{c.oldValue}</td>
                      <td className="px-3.5 py-2.5 font-bold text-[#046a4e]">{c.newValue}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-[11px] text-amber-800 leading-relaxed">
              <strong>Lưu ý tác động:</strong> Thay đổi này sẽ có hiệu lực ngay lập tức đối với Công cụ tính thuế, Rule Engine thẩm tra và Trợ lý AI ThuTra khi tư vấn kỳ tính thuế hiện hành.
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isConfirmingSettingsSave}
                onClick={() => setPendingSettingsDiff(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Quay lại chỉnh sửa
              </button>
              <button
                type="button"
                disabled={isConfirmingSettingsSave}
                onClick={handleConfirmPendingSettingsSave}
                className="px-5 py-2 rounded-xl bg-[#046a4e] hover:bg-[#03543e] text-white text-xs font-bold flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {isConfirmingSettingsSave ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Đang lưu...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>Xác nhận Lưu Cấu hình</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {editingDocLifecycle && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4 text-xs">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Cập nhật vòng đời văn bản RAG
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                  {editingDocLifecycle.doc.code}
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingDocLifecycle}
                onClick={() => setEditingDocLifecycle(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  Hiệu lực từ năm
                </label>
                <input
                  type="number"
                  placeholder="VD: 2013"
                  value={editingDocLifecycle.effectiveFromYear}
                  onChange={(e) =>
                    setEditingDocLifecycle({
                      ...editingDocLifecycle,
                      effectiveFromYear: e.target.value,
                    })
                  }
                  className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  Đến hết năm (trống = Nay)
                </label>
                <input
                  type="number"
                  placeholder="Để trống nếu còn hiệu lực"
                  value={editingDocLifecycle.effectiveToYear}
                  onChange={(e) =>
                    setEditingDocLifecycle({
                      ...editingDocLifecycle,
                      effectiveToYear: e.target.value,
                    })
                  }
                  className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-slate-800"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={editingDocLifecycle.isActive}
                onChange={(e) =>
                  setEditingDocLifecycle({
                    ...editingDocLifecycle,
                    isActive: e.target.checked,
                  })
                }
                className="rounded border-slate-300 text-[#046a4e]"
              />
              <span className="font-semibold text-slate-700">
                Đang còn hiệu lực (hiển thị khi tra cứu mặc định)
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isSavingDocLifecycle}
                onClick={() => setEditingDocLifecycle(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isSavingDocLifecycle}
                onClick={() => void handleSaveDocLifecycle()}
                className="px-4 py-2 rounded-xl bg-[#046a4e] hover:bg-[#03543e] text-white font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSavingDocLifecycle ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminPage;
