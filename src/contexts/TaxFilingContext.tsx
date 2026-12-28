// ==============================================================================
// Context & Provider Quản lý Hồ sơ Quyết toán Thuế (TaxFilingContext)
// Hệ thống: ThuTra TNCN - Tầng 3: State Management Layer
// ==============================================================================

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { profileApi } from '../services/profile.api';
import { taxDeclarationApi } from '../services/tax-declaration.api';
import { documentApi } from '../services/document.api';
import { auditApi } from '../services/audit.api';
import { storageUtil } from '../utils/storage.util';
import { ApiClientError } from '../types/api.types';
import { useAuth } from './AuthContext';
import type {
  TaxProfileDto,
  CreateProfileDto,
  UpdateProfileDto,
  IncomeSourceDto,
  CreateIncomeSourceDto,
  UpdateIncomeSourceDto,
  DependentDto,
  CreateDependentDto,
  UpdateDependentDto,
  TaxDocumentDto,
  AuditRunResultDto,
} from '../types/business.types';

export interface TaxFilingContextType {
  activeProfile: TaxProfileDto | null;
  selectedTaxYear: number | null;
  selectedProfileId: string | null;
  profilesList: TaxProfileDto[];
  incomeSources: IncomeSourceDto[];
  dependents: DependentDto[];
  documents: TaxDocumentDto[];
  latestAuditResult: AuditRunResultDto | null;
  isFilingLoading: boolean;
  filingError: string | null;

  loadUserProfiles: () => Promise<TaxProfileDto[]>;
  selectActiveProfile: (profileId: string) => Promise<void>;
  setSelectedTaxYear: (taxYear: number, preferredProfileId?: string) => Promise<void>;
  createNewProfile: (
    payloadOrYear: CreateProfileDto | number,
    taxOfficeCode?: string,
    taxOfficeName?: string
  ) => Promise<TaxProfileDto>;
  updateActiveProfile: (payload: UpdateProfileDto) => Promise<TaxProfileDto>;
  deleteProfile: (id: string) => Promise<void>;

  // Hành động với Nguồn thu nhập
  addIncomeSource: (payload: CreateIncomeSourceDto) => Promise<IncomeSourceDto>;
  updateIncomeSource: (id: string, payload: UpdateIncomeSourceDto) => Promise<IncomeSourceDto>;
  removeIncomeSource: (id: string) => Promise<void>;

  // Hành động với Người phụ thuộc
  addDependent: (payload: CreateDependentDto) => Promise<DependentDto>;
  updateDependent: (id: string, payload: UpdateDependentDto) => Promise<DependentDto>;
  removeDependent: (id: string) => Promise<void>;

  refreshDocuments: () => Promise<void>;
  removeDocument: (id: string) => Promise<void>;
  executeAudit: () => Promise<AuditRunResultDto>;
  refreshActiveProfileData: () => Promise<void>;
  clearFilingError: () => void;
}

const TaxFilingContext = createContext<TaxFilingContextType | undefined>(undefined);

const SESSION_SELECTED_TAX_YEAR_KEY = 'thutra_selected_tax_year';
const SESSION_SELECTED_PROFILE_ID_KEY = 'thutra_selected_profile_id';

const readSessionProfileId = (): string | null => {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(SESSION_SELECTED_PROFILE_ID_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
};

const readSessionTaxYear = (): number | null => {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(SESSION_SELECTED_TAX_YEAR_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed >= 2000 && parsed <= 2100 ? parsed : null;
  } catch {
    return null;
  }
};

const writeSessionSelection = (profileId: string | null, taxYear: number | null): void => {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    if (profileId) {
      window.sessionStorage.setItem(SESSION_SELECTED_PROFILE_ID_KEY, profileId);
    } else {
      window.sessionStorage.removeItem(SESSION_SELECTED_PROFILE_ID_KEY);
    }
    if (taxYear !== null && Number.isInteger(taxYear)) {
      window.sessionStorage.setItem(SESSION_SELECTED_TAX_YEAR_KEY, String(taxYear));
    } else {
      window.sessionStorage.removeItem(SESSION_SELECTED_TAX_YEAR_KEY);
    }
  } catch {
  }
};

export interface TaxFilingProviderProps {
  children: React.ReactNode;
}

export const TaxFilingProvider: React.FC<TaxFilingProviderProps> = ({ children }) => {
  const { isAuthenticated, isLoading: isAuthLoading } = useAuth();

  const [activeProfile, setActiveProfile] = useState<TaxProfileDto | null>(null);
  const activeProfileRef = useRef<TaxProfileDto | null>(null);
  const profileSwitchSeqRef = useRef<number>(0);
  useEffect(() => {
    activeProfileRef.current = activeProfile;
  }, [activeProfile]);

  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(() => readSessionProfileId());
  const selectedProfileIdRef = useRef<string | null>(selectedProfileId);

  const [selectedTaxYear, setSelectedTaxYearState] = useState<number | null>(() => readSessionTaxYear());
  const selectedTaxYearRef = useRef<number | null>(selectedTaxYear);

  const persistSelection = useCallback((profileId: string | null, taxYear: number | null) => {
    selectedProfileIdRef.current = profileId;
    selectedTaxYearRef.current = taxYear;
    setSelectedProfileId(profileId);
    setSelectedTaxYearState(taxYear);
    writeSessionSelection(profileId, taxYear);
    if (profileId) {
      storageUtil.setActiveProfileId(profileId);
    }
  }, []);

  const [profilesList, setProfilesList] = useState<TaxProfileDto[]>([]);
  const [incomeSources, setIncomeSources] = useState<IncomeSourceDto[]>([]);
  const [dependents, setDependents] = useState<DependentDto[]>([]);
  const [documents, setDocuments] = useState<TaxDocumentDto[]>([]);
  const [latestAuditResult, setLatestAuditResult] = useState<AuditRunResultDto | null>(null);
  const [isFilingLoading, setIsFilingLoading] = useState<boolean>(false);
  const [filingError, setFilingError] = useState<string | null>(null);

  const hydrateAuditResult = useCallback(async (rawRun: any): Promise<AuditRunResultDto | null> => {
    if (!rawRun) return null;
    const runId = rawRun.auditRunId || rawRun.id;
    let findings = Array.isArray(rawRun.findings) ? rawRun.findings : [];
    let calc = rawRun.calculation || rawRun.calculation_breakdown || null;

    if (typeof calc === 'string') {
      try {
        calc = JSON.parse(calc);
      } catch {
        calc = null;
      }
    }

    if (findings.length === 0 && runId) {
      try {
        const reportRes = await auditApi.getAuditReport(runId);
        if (reportRes.success && reportRes.data) {
          findings = reportRes.data.findings || [];
          const runMeta = reportRes.data.auditRun as any;
          if (!calc && runMeta?.calculation_breakdown) {
            calc =
              typeof runMeta.calculation_breakdown === 'string'
                ? JSON.parse(runMeta.calculation_breakdown)
                : runMeta.calculation_breakdown;
          }
        }
      } catch {
        // giữ nguyên danh sách rỗng nếu không lấy được báo cáo
      }
    }

    const normalizedFindings = findings.map((f: any) => ({
      ruleCode: f.ruleCode || f.rule_code,
      ruleName: f.ruleName || f.rule_name,
      severity: String(f.severity || 'INFO').toUpperCase(),
      status: String(f.status || 'PASSED').toUpperCase(),
      message: f.message || '',
      details: f.details || {},
      suggestedFix: f.suggestedFix ?? f.suggested_fix,
    }));

    return {
      ...rawRun,
      auditRunId: runId,
      profileId: rawRun.profileId || rawRun.profile_id || '',
      taxYear: Number(rawRun.taxYear || rawRun.tax_year || activeProfileRef.current?.taxYear || new Date().getFullYear()),
      status: String(rawRun.status || 'PASSED').toUpperCase() as any,
      totalRulesScanned: Number(rawRun.totalRulesScanned || rawRun.total_rules_scanned || 15),
      rulesPassedCount: Number(rawRun.rulesPassedCount ?? rawRun.rules_passed_count ?? normalizedFindings.filter((f: any) => f.status === 'PASSED').length),
      rulesWarningCount: Number(rawRun.rulesWarningCount ?? rawRun.rules_warning_count ?? normalizedFindings.filter((f: any) => f.status === 'WARNING').length),
      rulesFailedCount: Number(rawRun.rulesFailedCount ?? rawRun.rules_failed_count ?? normalizedFindings.filter((f: any) => f.status === 'FAILED').length),
      calculation: calc || rawRun.calculation,
      findings: normalizedFindings,
      createdAt: rawRun.createdAt || rawRun.created_at || new Date().toISOString(),
    };
  }, []);

  const loadProfileSubData = useCallback(async (profileId: string, expectedSeq?: number) => {
    try {
      const [incomesRes, depsRes, docsRes, auditHistoryRes] = await Promise.all([
        taxDeclarationApi.getIncomeSources(profileId).catch(() => ({ data: [] as IncomeSourceDto[] })),
        taxDeclarationApi.getDependents(profileId).catch(() => ({ data: [] as DependentDto[] })),
        documentApi.getDocuments({ profileId }).catch(() => ({ data: { documents: [] as TaxDocumentDto[] } })),
        auditApi.getAuditHistory(profileId).catch(() => ({ data: [] as AuditRunResultDto[] })),
      ]);

      if (expectedSeq !== undefined && profileSwitchSeqRef.current !== expectedSeq) {
        return;
      }

      setIncomeSources(incomesRes.data || []);
      setDependents(depsRes.data || []);
      setDocuments(docsRes.data?.documents || []);
      if (auditHistoryRes?.data && auditHistoryRes.data.length > 0) {
        const hydrated = await hydrateAuditResult(auditHistoryRes.data[0]);
        if (expectedSeq !== undefined && profileSwitchSeqRef.current !== expectedSeq) {
          return;
        }
        setLatestAuditResult(hydrated);
      } else {
        setLatestAuditResult(null);
      }
    } catch (err: unknown) {
      console.warn('[TaxFilingContext] Không thể tải đầy đủ dữ liệu phụ:', err);
    }
  }, [hydrateAuditResult]);

  const selectActiveProfile = useCallback(async (profileId: string) => {
    if (!profileId) return;
    const currentSeq = ++profileSwitchSeqRef.current;
    setIsFilingLoading(true);
    setFilingError(null);
    if (activeProfileRef.current?.id !== profileId) {
      setIncomeSources([]);
      setDependents([]);
      setDocuments([]);
      setLatestAuditResult(null);
    }
    try {
      const res = await profileApi.getProfileById(profileId);
      if (profileSwitchSeqRef.current !== currentSeq) {
        return;
      }
      if (res.success && res.data) {
        const resolvedYear = Number(res.data.taxYear);
        activeProfileRef.current = res.data;
        setActiveProfile(res.data);
        setProfilesList((prev) =>
          prev.some((p) => p.id === res.data.id)
            ? prev.map((p) => (p.id === res.data.id ? res.data : p))
            : [res.data, ...prev]
        );
        persistSelection(res.data.id, resolvedYear);
        await loadProfileSubData(res.data.id, currentSeq);
      }
    } catch (err: unknown) {
      if (profileSwitchSeqRef.current === currentSeq) {
        const clientErr = ApiClientError.fromError(err);
        setFilingError(clientErr.message);
        throw clientErr;
      }
    } finally {
      if (profileSwitchSeqRef.current === currentSeq) {
        setIsFilingLoading(false);
      }
    }
  }, [loadProfileSubData, persistSelection]);

  const loadUserProfiles = useCallback(async (): Promise<TaxProfileDto[]> => {
    setIsFilingLoading(true);
    setFilingError(null);
    try {
      const res = await profileApi.getProfiles();
      const list = res.data || [];
      setProfilesList(list);

      const sessionProfileId = selectedProfileIdRef.current || readSessionProfileId();
      const sessionYear = selectedTaxYearRef.current ?? readSessionTaxYear();
      const savedLocalProfileId = storageUtil.getActiveProfileId();

      const matchedBySessionId = sessionProfileId
        ? list.find((p) => p.id === sessionProfileId)
        : undefined;
      const matchedBySessionYear =
        !matchedBySessionId && sessionYear !== null
          ? list.find((p) => Number(p.taxYear) === Number(sessionYear))
          : undefined;
      const matchedByLocalId =
        !matchedBySessionId && !matchedBySessionYear && savedLocalProfileId
          ? list.find((p) => p.id === savedLocalProfileId)
          : undefined;

      const targetProfile =
        matchedBySessionId || matchedBySessionYear || matchedByLocalId || list[0] || null;

      if (targetProfile) {
        await selectActiveProfile(targetProfile.id);
      } else {
        setActiveProfile(null);
        setIncomeSources([]);
        setDependents([]);
        setDocuments([]);
        setLatestAuditResult(null);
      }

      return list;
    } catch (err: unknown) {
      const clientErr = ApiClientError.fromError(err);
      setFilingError(clientErr.message);
      return [];
    } finally {
      setIsFilingLoading(false);
    }
  }, [selectActiveProfile]);

  useEffect(() => {
    if (isAuthLoading) return;

    if (isAuthenticated) {
      loadUserProfiles();
    } else {
      activeProfileRef.current = null;
      setActiveProfile(null);
      persistSelection(null, null);
      setProfilesList([]);
      setIncomeSources([]);
      setDependents([]);
      setDocuments([]);
      setLatestAuditResult(null);
      setFilingError(null);
    }
  }, [isAuthenticated, isAuthLoading, loadUserProfiles, persistSelection]);

  /**
   * Khởi tạo kỳ quyết toán mới
   */
  const createNewProfile = useCallback(
    async (
      payloadOrYear: CreateProfileDto | number,
      taxOfficeCode?: string,
      taxOfficeName?: string
    ): Promise<TaxProfileDto> => {
      setIsFilingLoading(true);
      setFilingError(null);
      try {
        const normalizedPayload: CreateProfileDto =
          typeof payloadOrYear === 'number'
            ? {
                taxYear: payloadOrYear,
                taxDepartmentCode: taxOfficeCode || '105',
                taxDepartmentName: taxOfficeName || 'Cục Thuế TP Hồ Chí Minh',
                periodTitle: `Quyết toán thuế TNCN ${payloadOrYear}`,
              }
            : {
                ...payloadOrYear,
                taxDepartmentCode: payloadOrYear.taxDepartmentCode || payloadOrYear.taxOfficeCode || '105',
                taxDepartmentName: payloadOrYear.taxDepartmentName || payloadOrYear.taxOfficeName || 'Cục Thuế TP Hồ Chí Minh',
              };

        const res = await profileApi.createProfile(normalizedPayload);
        if (res.success && res.data) {
          profileSwitchSeqRef.current += 1;
          const createdYear = Number(res.data.taxYear);
          activeProfileRef.current = res.data;
          setProfilesList((prev) =>
            prev.some((p) => p.id === res.data.id) ? prev : [res.data, ...prev]
          );
          setActiveProfile(res.data);
          persistSelection(res.data.id, createdYear);
          setIncomeSources([]);
          setDependents([]);
          setDocuments([]);
          setLatestAuditResult(null);
          return res.data;
        }
        throw new Error('Không thể khởi tạo hồ sơ quyết toán.');
      } catch (err: unknown) {
        const clientErr = ApiClientError.fromError(err);
        setFilingError(clientErr.message);
        throw clientErr;
      } finally {
        setIsFilingLoading(false);
      }
    },
    [persistSelection]
  );

  /**
   * Cập nhật thông tin kỳ quyết toán hiện hành
   */
  const updateActiveProfile = useCallback(async (payload: UpdateProfileDto): Promise<TaxProfileDto> => {
    if (!activeProfile) throw new Error('Không có hồ sơ thuế nào đang được chọn.');
    setIsFilingLoading(true);
    setFilingError(null);
    try {
      const res = await profileApi.updateProfile(activeProfile.id, payload);
      if (res.success && res.data) {
        setActiveProfile(res.data);
        setProfilesList((prev) => prev.map((p) => (p.id === res.data.id ? res.data : p)));
        return res.data;
      }
      throw new Error('Không thể cập nhật hồ sơ quyết toán.');
    } catch (err: unknown) {
      const clientErr = ApiClientError.fromError(err);
      setFilingError(clientErr.message);
      throw clientErr;
    } finally {
      setIsFilingLoading(false);
    }
  }, [activeProfile]);

  /**
   * Xóa hồ sơ quyết toán
   */
  const deleteProfile = useCallback(async (id: string): Promise<void> => {
    setIsFilingLoading(true);
    setFilingError(null);
    try {
      await profileApi.deleteProfile(id);
      setProfilesList((prev) => prev.filter((p) => p.id !== id));
      if (activeProfileRef.current?.id === id) {
        profileSwitchSeqRef.current += 1;
        storageUtil.removeActiveProfileId();
        persistSelection(null, null);
        activeProfileRef.current = null;
        setActiveProfile(null);
        setIncomeSources([]);
        setDependents([]);
        setDocuments([]);
        setLatestAuditResult(null);
      }
    } catch (err: unknown) {
      const clientErr = ApiClientError.fromError(err);
      setFilingError(clientErr.message);
      throw clientErr;
    } finally {
      setIsFilingLoading(false);
    }
  }, [activeProfile]);

  /**
   * Làm mới toàn bộ số liệu của hồ sơ hiện hành (đồng bộ tài chính hai chiều)
   */
  const refreshActiveProfileData = useCallback(async (): Promise<void> => {
    const targetProfile = activeProfileRef.current;
    if (!targetProfile) return;
    const expectedSeq = profileSwitchSeqRef.current;
    try {
      const [profileRes, incomesRes, depsRes, docsRes, auditHistoryRes] = await Promise.all([
        profileApi.getProfileById(targetProfile.id),
        taxDeclarationApi.getIncomeSources(targetProfile.id),
        taxDeclarationApi.getDependents(targetProfile.id),
        documentApi.getDocuments({ profileId: targetProfile.id }).catch(() => ({ data: { documents: [] as TaxDocumentDto[] } })),
        auditApi.getAuditHistory(targetProfile.id).catch(() => ({ data: [] as AuditRunResultDto[] })),
      ]);

      if (profileSwitchSeqRef.current !== expectedSeq || activeProfileRef.current?.id !== targetProfile.id) {
        return;
      }

      if (profileRes.success && profileRes.data) {
        setActiveProfile(profileRes.data);
        setProfilesList((prev) => prev.map((p) => (p.id === profileRes.data.id ? profileRes.data : p)));
      }
      setIncomeSources(incomesRes.data || []);
      setDependents(depsRes.data || []);
      setDocuments(docsRes.data?.documents || []);
      if (auditHistoryRes?.data && auditHistoryRes.data.length > 0) {
        const hydrated = await hydrateAuditResult(auditHistoryRes.data[0]);
        if (profileSwitchSeqRef.current !== expectedSeq || activeProfileRef.current?.id !== targetProfile.id) {
          return;
        }
        if (hydrated) {
          setLatestAuditResult((prev) => {
            if (prev?.auditRunId === hydrated.auditRunId && prev.findings?.length > 0 && hydrated.findings.length === 0) {
              return prev;
            }
            return hydrated;
          });
        }
      } else {
        setLatestAuditResult(null);
      }
    } catch (err: unknown) {
      console.warn('[TaxFilingContext] Lỗi khi làm mới hồ sơ hiện hành:', err);
    }
  }, [hydrateAuditResult]);

  /**
   * Thêm nguồn thu nhập mới
   */
  const addIncomeSource = useCallback(async (payload: CreateIncomeSourceDto): Promise<IncomeSourceDto> => {
    setIsFilingLoading(true);
    setFilingError(null);
    try {
      const res = await taxDeclarationApi.createIncomeSource(payload);
      if (res.success && res.data) {
        setIncomeSources((prev) => [...prev, res.data]);
        // Tự động làm mới tài chính hồ sơ
        await refreshActiveProfileData();
        return res.data;
      }
      throw new Error('Không thể thêm nguồn thu nhập.');
    } catch (err: unknown) {
      const clientErr = ApiClientError.fromError(err);
      setFilingError(clientErr.message);
      throw clientErr;
    } finally {
      setIsFilingLoading(false);
    }
  }, [refreshActiveProfileData]);

  /**
   * Cập nhật nguồn thu nhập
   */
  const updateIncomeSource = useCallback(async (id: string, payload: UpdateIncomeSourceDto): Promise<IncomeSourceDto> => {
    setIsFilingLoading(true);
    setFilingError(null);
    try {
      const res = await taxDeclarationApi.updateIncomeSource(id, payload);
      if (res.success && res.data) {
        setIncomeSources((prev) => prev.map((item) => (item.id === id ? res.data : item)));
        await refreshActiveProfileData();
        return res.data;
      }
      throw new Error('Không thể cập nhật nguồn thu nhập.');
    } catch (err: unknown) {
      const clientErr = ApiClientError.fromError(err);
      setFilingError(clientErr.message);
      throw clientErr;
    } finally {
      setIsFilingLoading(false);
    }
  }, [refreshActiveProfileData]);

  /**
   * Xóa nguồn thu nhập
   */
  const removeIncomeSource = useCallback(async (id: string): Promise<void> => {
    setIsFilingLoading(true);
    setFilingError(null);
    try {
      await taxDeclarationApi.deleteIncomeSource(id);
      setIncomeSources((prev) => prev.filter((item) => item.id !== id));
      await refreshActiveProfileData();
    } catch (err: unknown) {
      const clientErr = ApiClientError.fromError(err);
      setFilingError(clientErr.message);
      throw clientErr;
    } finally {
      setIsFilingLoading(false);
    }
  }, [refreshActiveProfileData]);

  /**
   * Thêm người phụ thuộc mới
   */
  const addDependent = useCallback(async (payload: CreateDependentDto): Promise<DependentDto> => {
    setIsFilingLoading(true);
    setFilingError(null);
    try {
      // 1. Xác định profileId hợp lệ (từ payload, activeProfile hoặc profilesList)
      let targetProfileId = payload.profileId || activeProfile?.id;
      if (!targetProfileId && profilesList.length > 0) {
        targetProfileId = profilesList[0].id;
        await selectActiveProfile(targetProfileId);
      }

      if (!targetProfileId) {
        const fallbackYear = selectedTaxYearRef.current || 2025;
        const newProfile = await createNewProfile(fallbackYear, '105', 'Cục Thuế TP Hồ Chí Minh');
        targetProfileId = newProfile.id;
      }

      const safePayload: CreateDependentDto = {
        ...payload,
        profileId: targetProfileId,
      };

      const res = await taxDeclarationApi.createDependent(safePayload);
      if (res.success && res.data) {
        setDependents((prev) => [...prev, res.data]);
        // Tự động làm mới tài chính hồ sơ & danh sách NPT
        await refreshActiveProfileData();
        return res.data;
      }
      throw new Error('Không thể đăng ký người phụ thuộc.');
    } catch (err: unknown) {
      const clientErr = ApiClientError.fromError(err);
      setFilingError(clientErr.message);
      throw clientErr;
    } finally {
      setIsFilingLoading(false);
    }
  }, [activeProfile, profilesList, selectActiveProfile, createNewProfile, refreshActiveProfileData]);

  /**
   * Cập nhật thông tin người phụ thuộc
   */
  const updateDependent = useCallback(async (id: string, payload: UpdateDependentDto): Promise<DependentDto> => {
    setIsFilingLoading(true);
    setFilingError(null);
    try {
      const res = await taxDeclarationApi.updateDependent(id, payload);
      if (res.success && res.data) {
        setDependents((prev) => prev.map((item) => (item.id === id ? res.data : item)));
        await refreshActiveProfileData();
        return res.data;
      }
      throw new Error('Không thể cập nhật người phụ thuộc.');
    } catch (err: unknown) {
      const clientErr = ApiClientError.fromError(err);
      setFilingError(clientErr.message);
      throw clientErr;
    } finally {
      setIsFilingLoading(false);
    }
  }, [refreshActiveProfileData]);

  /**
   * Xóa người phụ thuộc
   */
  const removeDependent = useCallback(async (id: string): Promise<void> => {
    setIsFilingLoading(true);
    setFilingError(null);
    try {
      await taxDeclarationApi.deleteDependent(id);
      setDependents((prev) => prev.filter((item) => item.id !== id));
      await refreshActiveProfileData();
    } catch (err: unknown) {
      const clientErr = ApiClientError.fromError(err);
      setFilingError(clientErr.message);
      throw clientErr;
    } finally {
      setIsFilingLoading(false);
    }
  }, [refreshActiveProfileData]);

  const refreshDocuments = useCallback(async (): Promise<void> => {
    const profId = activeProfileRef.current?.id;
    if (!profId) {
      setDocuments([]);
      return;
    }
    try {
      const res = await documentApi.getDocuments({ profileId: profId });
      setDocuments(res.data?.documents || []);
    } catch (err: unknown) {
      console.warn('[TaxFilingContext] Không thể làm mới danh sách chứng từ:', err);
    }
  }, []);

  const removeDocument = useCallback(async (id: string): Promise<void> => {
    try {
      const targetDoc = documents.find((doc) => doc.id === id);
      const docNumber = targetDoc?.extractedData?.document_number?.trim();
      await documentApi.deleteDocument(id);
      setDocuments((prev) => prev.filter((doc) => doc.id !== id));
      setIncomeSources((prev) =>
        prev.map((src) =>
          src.eCertificateCode === id || (Boolean(docNumber) && src.eCertificateCode === docNumber)
            ? { ...src, eCertificateCode: null, isECertificateVerified: false }
            : src
        )
      );
    } catch (err: unknown) {
      console.warn('[TaxFilingContext] Không thể xóa chứng từ:', err);
      throw err;
    }
  }, [documents]);

  /**
   * Kích hoạt chạy toàn bộ Động cơ Thẩm tra 15 Rules (R01 - R15)
   */
  const executeAudit = useCallback(async (): Promise<AuditRunResultDto> => {
    const profId = activeProfileRef.current?.id;
    if (!profId) throw new Error('Không có kỳ quyết toán nào đang được chọn để thẩm tra.');
    setIsFilingLoading(true);
    setFilingError(null);
    try {
      const res = await auditApi.runAudit(profId);
      if (res.success && res.data) {
        const hydrated = (await hydrateAuditResult(res.data)) || res.data;
        setLatestAuditResult(hydrated);
        await refreshActiveProfileData();
        return hydrated;
      }
      throw new Error('Lỗi không xác định khi thực thi thẩm tra thuế.');
    } catch (err: unknown) {
      const clientErr = ApiClientError.fromError(err);
      setFilingError(clientErr.message);
      throw clientErr;
    } finally {
      setIsFilingLoading(false);
    }
  }, [refreshActiveProfileData, hydrateAuditResult]);

  const clearFilingError = useCallback(() => {
    setFilingError(null);
  }, []);

  const setSelectedTaxYear = useCallback(
    async (taxYear: number, preferredProfileId?: string): Promise<void> => {
      const targetYear = Number(taxYear);
      const requestSeq = ++profileSwitchSeqRef.current;
      selectedTaxYearRef.current = targetYear;
      setSelectedTaxYearState(targetYear);

      let sourceList = profilesList;
      let existing =
        (preferredProfileId
          ? sourceList.find((p) => p.id === preferredProfileId)
          : undefined) || sourceList.find((p) => Number(p.taxYear) === targetYear);

      if (!existing) {
        try {
          const refreshed = await profileApi.getProfiles();
          if (profileSwitchSeqRef.current !== requestSeq) {
            return;
          }
          if (refreshed.success && Array.isArray(refreshed.data)) {
            sourceList = refreshed.data;
            setProfilesList(sourceList);
            existing =
              (preferredProfileId
                ? sourceList.find((p) => p.id === preferredProfileId)
                : undefined) || sourceList.find((p) => Number(p.taxYear) === targetYear);
          }
        } catch {
        }
      }

      if (profileSwitchSeqRef.current !== requestSeq) {
        return;
      }

      if (existing) {
        await selectActiveProfile(existing.id);
        return;
      }

      await createNewProfile(
        targetYear,
        activeProfileRef.current?.taxDepartmentCode || '105',
        activeProfileRef.current?.taxDepartmentName || 'Cục Thuế TP Hồ Chí Minh'
      );
    },
    [profilesList, selectActiveProfile, createNewProfile]
  );

  const value = useMemo<TaxFilingContextType>(() => ({
    activeProfile,
    selectedTaxYear,
    selectedProfileId,
    profilesList,
    incomeSources,
    dependents,
    documents,
    latestAuditResult,
    isFilingLoading,
    filingError,
    loadUserProfiles,
    selectActiveProfile,
    setSelectedTaxYear,
    createNewProfile,
    updateActiveProfile,
    deleteProfile,
    addIncomeSource,
    updateIncomeSource,
    removeIncomeSource,
    addDependent,
    updateDependent,
    removeDependent,
    refreshDocuments,
    removeDocument,
    executeAudit,
    refreshActiveProfileData,
    clearFilingError,
  }), [
    activeProfile,
    selectedTaxYear,
    selectedProfileId,
    profilesList,
    incomeSources,
    dependents,
    documents,
    latestAuditResult,
    isFilingLoading,
    filingError,
    loadUserProfiles,
    selectActiveProfile,
    setSelectedTaxYear,
    createNewProfile,
    updateActiveProfile,
    deleteProfile,
    addIncomeSource,
    updateIncomeSource,
    removeIncomeSource,
    addDependent,
    updateDependent,
    removeDependent,
    refreshDocuments,
    removeDocument,
    executeAudit,
    refreshActiveProfileData,
    clearFilingError,
  ]);

  return <TaxFilingContext.Provider value={value}>{children}</TaxFilingContext.Provider>;
};

/**
 * Hook truy xuất trạng thái quyết toán thuế
 */
export function useTaxFiling(): TaxFilingContextType {
  const context = useContext(TaxFilingContext);
  if (!context) {
    throw new Error('useTaxFiling() phải được sử dụng bên trong một <TaxFilingProvider>');
  }
  return context;
}

export default TaxFilingContext;
