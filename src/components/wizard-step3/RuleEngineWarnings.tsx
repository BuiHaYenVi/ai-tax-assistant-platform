import React, { useMemo, useState, useEffect } from 'react';
import {
  Scan,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Filter,
  RefreshCw
} from 'lucide-react';
import { useTaxFiling } from '../../contexts/TaxFilingContext';
import type { RuleExecutionResult } from '../../types/business.types';

interface RuleEngineWarningsProps {
  onOpenRuleDetail?: (ruleId: string) => void;
  onAddDependentMst?: () => void;
  onGoToStep1?: () => void;
  onGoToStep2?: () => void;
  onRescan?: () => void;
  isRescanning?: boolean;
  isReadOnly?: boolean;
}

type FilterTab = 'all' | 'failed' | 'warning' | 'passed';

const DETAIL_KEY_LABELS: Record<string, string> = {
  duplicateNumbers: 'Số chứng từ trùng',
  invalidMsts: 'MST chưa hợp lệ',
  unverifiedCount: 'Số chứng từ chưa đối soát',
  docNames: 'Tên chứng từ',
  invalidSignatureDocs: 'Chứng từ chưa xác thực chữ ký số',
  totalIncomeFromSources: 'Tổng thu nhập nguồn thu (VNĐ)',
  totalIncomeFromDocs: 'Tổng thu nhập chứng từ (VNĐ)',
  difference: 'Chênh lệch (VNĐ)',
  invalidDocs: 'Chứng từ bất thường',
  totalGrossIncome: 'Tổng thu nhập (VNĐ)',
  totalTaxDeducted: 'Tổng thuế khấu trừ (VNĐ)',
  missingWithholdingSources: 'Nguồn thu chưa khấu trừ',
  abnormalSources: 'Nguồn thu tỷ lệ bất thường',
  threshold: 'Ngưỡng quy định (VNĐ)',
  sourcesCount: 'Số nguồn thu nhập',
  personalClaimSourcesCount: 'Số nguồn đăng ký giảm trừ',
  personalClaimSources: 'Nguồn đăng ký giảm trừ bản thân',
  docsCount: 'Số chứng từ đã tải',
  missingCount: 'Số chứng từ còn thiếu',
  duplicateCccds: 'Số CCCD trùng lặp',
  duplicateMsts: 'Số MST NPT trùng lặp',
  duplicateDependents: 'Người phụ thuộc bị trùng lặp',
  invalidDeps: 'Người phụ thuộc cần bổ sung/xác thực',
  invalidMonths: 'Số tháng giảm trừ không hợp lệ',
  incomeSourcesCount: 'Số nguồn thu nhập',
  incomeSourceNames: 'Danh sách nguồn thu nhập',
  isAuthorizedFinalization: 'Đăng ký ủy quyền quyết toán',
  refundAmount: 'Số tiền hoàn thuế (VNĐ)',
  taxPayable: 'Số thuế phải nộp thêm (VNĐ)',
  taxPayableFinal: 'Thuế phải nộp sau miễn (VNĐ)',
  rawPayable: 'Thuế phát sinh trước miễn (VNĐ)',
  exemptionThreshold: 'Ngưỡng miễn nộp thêm (VNĐ)',
  isExemptUnder50k: 'Áp dụng miễn nộp thêm',
  taxYear: 'Năm tính thuế',
  riskFactorsCount: 'Số yếu tố rủi ro',
  multiSources: 'Có nhiều nguồn thu',
  hasUnverifiedDocs: 'Có chứng từ chưa đối soát',
  largeRefund: 'Tiền hoàn lớn',
  personalMonthly: 'Giảm trừ bản thân/tháng (VNĐ)',
  personalYearly: 'Giảm trừ bản thân/năm (VNĐ)',
  dependentMonthly: 'Giảm trừ NPT/tháng (VNĐ)',
  dependentYearly: 'Giảm trừ NPT/năm (VNĐ)',
  dependentsCount: 'Số người phụ thuộc',
  monthlyCap: 'Trần đóng BHXH/BHYT tháng (VNĐ)',
  maxYearlyDeduction: 'Trần giảm trừ BH năm (VNĐ)',
  declaredInsurance: 'Bảo hiểm đã kê khai (VNĐ)',
  insuranceDeduction: 'Bảo hiểm đã khấu trừ (VNĐ)',
  insuranceSources: 'Nguồn có đóng bảo hiểm',
  baseSalary: 'Lương cơ sở áp dụng (VNĐ)',
  multiplier: 'Hệ số trần đóng BH',
  regionalMinWage: 'Lương tối thiểu vùng I (VNĐ)',
  bhtnCapMonthly: 'Trần đóng BHTN tháng (VNĐ)',
  monthsWorked: 'Số tháng làm việc tính BH',
  bhxhBhytRate: 'Tỷ lệ BHXH + BHYT (%)',
  bhtnRate: 'Tỷ lệ BHTN (%)',
  cappedInsurance: 'Bảo hiểm hợp lệ sau áp trần (VNĐ)',
  excessAmount: 'Số tiền vượt trần/tỷ lệ (VNĐ)',
  maxInsuranceAllowed: 'Bảo hiểm tối đa theo tỷ lệ (VNĐ)',
  expectedWithholdingTax: 'Thuế 10% dự kiến phải khấu trừ (VNĐ)',
  estimatedBhtn: 'BHTN ước tính (VNĐ)',
  maxBhtnYearly: 'Trần BHTN tối đa (VNĐ)',
  maxBhxhBhytYearly: 'Trần BHXH/BHYT tối đa (VNĐ)',
  maxTotalInsuranceYearly: 'Tổng trần BH hợp lệ (VNĐ)',
  bracketsCount: 'Số bậc biểu thuế',
  appliedBracket: 'Bậc thuế cao nhất chạm tới',
  minRate: 'Thuế suất thấp nhất (%)',
  maxRate: 'Thuế suất cao nhất (%)',
  flatRate: 'Thuế suất vãng lai (%)',
  totalRate: 'Tổng tỷ lệ BH bắt buộc (%)',
  socialRate: 'Tỷ lệ BHXH (%)',
  healthRate: 'Tỷ lệ BHYT (%)',
  unemploymentRate: 'Tỷ lệ BHTN (%)',
  yearlyThreshold: 'Ngưỡng thu nhập năm (VNĐ)',
  grossIncome: 'Tổng thu nhập chịu thuế (VNĐ)',
  taxDeducted: 'Tổng thuế đã khấu trừ (VNĐ)',
  taxLiability: 'Nghĩa vụ thuế phát sinh (VNĐ)',
  sourceName: 'Nguồn thu nhập',
  offendingSources: 'Nguồn thu có sai lệch',
  invalidSources: 'Nguồn thu có số liệu bất thường',
  totalGross: 'Tổng thu nhập phát sinh (VNĐ)',
  totalTaxable: 'Tổng thu nhập chịu thuế (VNĐ)',
  excludedAllowances: 'Phụ cấp/khoản miễn thuế (VNĐ)',
  charityAmount: 'Đóng góp từ thiện kê khai (VNĐ)',
  hasCharityDoc: 'Đã có chứng từ từ thiện',
  totalWithheldSources: 'Thuế khấu trừ từ nguồn thu (VNĐ)',
  totalWithheldDocs: 'Thuế khấu trừ từ chứng từ (VNĐ)',
  ruleActive: 'Trạng thái kích hoạt quy tắc',
  name: 'Đơn vị / Họ tên',
  cccd: 'CCCD/Định danh',
  mst: 'MST',
  gross: 'Thu nhập (VNĐ)',
  deducted: 'Thuế đã trừ (VNĐ)',
  months: 'Số tháng',
  rate: 'Tỷ lệ (%)',
  reason: 'Lý do',
};

const PLAIN_INTEGER_KEYS = new Set([
  'taxYear',
  'bracketsCount',
  'appliedBracket',
  'months',
  'monthsWorked',
  'multiplier',
  'sourcesCount',
  'personalClaimSourcesCount',
  'dependentsCount',
  'docsCount',
  'unverifiedCount',
  'missingCount',
  'incomeSourcesCount',
  'riskFactorsCount',
]);

const PERCENT_KEYS = new Set([
  'rate',
  'flatRate',
  'totalRate',
  'socialRate',
  'healthRate',
  'unemploymentRate',
  'bhxhBhytRate',
  'bhtnRate',
  'minRate',
  'maxRate',
]);

const PLAIN_STRING_KEYS = new Set([
  'taxYear',
  'cccd',
  'mst',
  'duplicateCccds',
  'duplicateMsts',
  'duplicateNumbers',
  'invalidMsts',
  'ruleCode',
]);

function formatDetailValue(val: unknown, key?: string): string {
  if (val === null || val === undefined || val === '') return 'Không có';
  if (typeof val === 'boolean') return val ? 'Có' : 'Không';
  if (typeof val === 'number') {
    if (key && PLAIN_INTEGER_KEYS.has(key)) return String(val);
    if (key && PERCENT_KEYS.has(key)) {
      return `${val.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`;
    }
    return new Intl.NumberFormat('vi-VN').format(val);
  }
  if (typeof val === 'string') {
    if (key && PLAIN_STRING_KEYS.has(key)) return val;
    return val;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return 'Không có';
    return val
      .map((item) => {
        if (typeof item === 'object' && item !== null) {
          return Object.entries(item)
            .map(([k, v]) => `${DETAIL_KEY_LABELS[k] || k}: ${formatDetailValue(v, k)}`)
            .join(', ');
        }
        return String(item);
      })
      .join(' | ');
  }
  if (typeof val === 'object') {
    return Object.entries(val as Record<string, unknown>)
      .map(([k, v]) => `${DETAIL_KEY_LABELS[k] || k}: ${formatDetailValue(v, k)}`)
      .join(', ');
  }
  return String(val);
}

function getRuleSortOrder(finding: RuleExecutionResult): number {
  const status = String(finding.status || '').toUpperCase();
  if (status === 'FAILED') return 0;
  if (status === 'WARNING') return 1;
  return 2;
}

function getTargetStepForRule(ruleCode: string): 1 | 2 | 3 {
  const cleanCode = (ruleCode || '').trim().toUpperCase();
  if (cleanCode === 'R02' || cleanCode === 'R03' || cleanCode === 'R13') {
    return 1;
  }
  if (cleanCode === 'R15') {
    return 3;
  }
  return 2;
}

export const RuleEngineWarnings: React.FC<RuleEngineWarningsProps> = ({
  onGoToStep1,
  onGoToStep2,
  onRescan,
  isRescanning = false,
  isReadOnly = false,
}) => {
  const { latestAuditResult, isFilingLoading } = useTaxFiling();
  const rawFindings = latestAuditResult?.findings || [];
  const rulesScanned = latestAuditResult?.totalRulesScanned || 15;

  // Chuẩn hóa status IN HOA và sắp xếp ưu tiên: FAILED (đỏ) -> WARNING (vàng) -> PASSED (xanh)
  const sortedFindings = useMemo(() => {
    const list: RuleExecutionResult[] = rawFindings.map((f) => ({
      ...f,
      status: String(f.status || 'PASSED').toUpperCase() as RuleExecutionResult['status'],
      severity: String(f.severity || 'INFO').toUpperCase() as RuleExecutionResult['severity'],
    }));
    return list.sort((a, b) => {
      const orderDiff = getRuleSortOrder(a) - getRuleSortOrder(b);
      if (orderDiff !== 0) return orderDiff;
      return (a.ruleCode || '').localeCompare(b.ruleCode || '', undefined, { numeric: true });
    });
  }, [rawFindings]);

  const issueFindings = useMemo(
    () =>
      sortedFindings.filter((f) => {
        const s = String(f.status || '').toUpperCase();
        return s === 'FAILED' || s === 'WARNING';
      }),
    [sortedFindings]
  );
  const passedFindings = useMemo(
    () =>
      sortedFindings.filter((f) => String(f.status || '').toUpperCase() === 'PASSED'),
    [sortedFindings]
  );

  const failedFindings = useMemo(
    () => sortedFindings.filter((f) => String(f.status || '').toUpperCase() === 'FAILED'),
    [sortedFindings]
  );
  const warningFindings = useMemo(
    () => sortedFindings.filter((f) => String(f.status || '').toUpperCase() === 'WARNING'),
    [sortedFindings]
  );
  const failedCount = failedFindings.length;
  const warningCount = warningFindings.length;
  const passedCount = passedFindings.length;
  const hasFindingsData = sortedFindings.length > 0;
  const hasIssues = issueFindings.length > 0;

  const defaultTabForCounts = (failed: number, warning: number): FilterTab => {
    if (failed > 0) return 'failed';
    if (warning > 0) return 'warning';
    return 'all';
  };

  const [activeTab, setActiveTab] = useState<FilterTab>(() => defaultTabForCounts(failedCount, warningCount));
  const [isExpanded, setIsExpanded] = useState<boolean>(hasIssues);

  useEffect(() => {
    if (hasIssues) {
      setIsExpanded(true);
      setActiveTab(defaultTabForCounts(failedCount, warningCount));
    } else {
      setIsExpanded(false);
      setActiveTab('all');
    }
  }, [hasIssues, failedCount, warningCount, latestAuditResult?.auditRunId]);

  const displayedFindings = useMemo(() => {
    if (activeTab === 'failed') return failedFindings;
    if (activeTab === 'warning') return warningFindings;
    if (activeTab === 'passed') return passedFindings;
    return sortedFindings;
  }, [activeTab, failedFindings, warningFindings, passedFindings, sortedFindings]);

  const handleNavigateFix = (ruleCode: string) => {
    const targetStep = getTargetStepForRule(ruleCode);
    if (targetStep === 1 && onGoToStep1) {
      onGoToStep1();
      return;
    }
    if (targetStep === 2 && onGoToStep2) {
      onGoToStep2();
      return;
    }
    if (onGoToStep2) onGoToStep2();
    else if (onGoToStep1) onGoToStep1();
  };

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-xs space-y-3.5">
      {/* 1. Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-700 shrink-0">
            <Scan className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-extrabold text-slate-900 text-sm tracking-tight">
                Kết quả quét {rulesScanned}/15 quy tắc kiểm tra sai sót (Rule Engine)
              </h3>
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1 shadow-2xs border ${
                  !hasFindingsData
                    ? 'bg-slate-100 text-slate-600 border-slate-200'
                    : !hasIssues
                    ? 'bg-emerald-50 text-[#046a4e] border-emerald-200/90'
                    : failedCount > 0
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-amber-50 text-amber-700 border-amber-200'
                }`}
              >
                {!hasFindingsData ? (
                  <>
                    <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${isRescanning || isFilingLoading ? 'animate-spin' : ''}`} />
                    <span>{isRescanning || isFilingLoading ? 'Đang quét 15 quy tắc...' : 'Chưa có dữ liệu quét'}</span>
                  </>
                ) : !hasIssues ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{passedCount}/{rulesScanned} Đạt chuẩn</span>
                  </>
                ) : failedCount > 0 ? (
                  <>
                    <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                    <span>
                      {failedCount} vi phạm{warningCount > 0 ? ` • ${warningCount} cảnh báo` : ''}
                    </span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                    <span>{warningCount} cảnh báo cần lưu ý</span>
                  </>
                )}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {!hasFindingsData
                ? 'Nhấn "Quét lại" để đồng bộ kết quả thẩm tra 15 quy tắc mới nhất từ máy chủ.'
                : !hasIssues
                ? `Tất cả ${passedCount}/${rulesScanned} quy tắc thẩm tra thuế (R01 - R15) đều đạt chuẩn an toàn.`
                : `Phát hiện ${issueFindings.length} quy tắc vi phạm/cảnh báo và ${passedCount} quy tắc đạt chuẩn trước khi nộp tờ khai.`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
          {onRescan && !isReadOnly && (
            <button
              type="button"
              onClick={onRescan}
              disabled={isRescanning || isFilingLoading}
              className="text-[11px] text-[#046a4e] hover:text-[#03543e] bg-emerald-50 hover:bg-emerald-100/80 border border-emerald-200 px-3 py-1 rounded-full font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${isRescanning || isFilingLoading ? 'animate-spin' : ''}`} />
              <span>{isRescanning ? 'Đang quét...' : 'Quét lại'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="text-[11px] text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 px-3 py-1 rounded-full font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
          >
            <span>{isExpanded ? 'Thu gọn danh sách' : `Xem toàn bộ ${sortedFindings.length || rulesScanned} quy tắc`}</span>
            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* 1.1 Status Banner */}
      {!hasFindingsData ? (
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-700">
          <div className="flex items-center gap-3">
            <RefreshCw className={`w-4 h-4 text-indigo-600 shrink-0 ${isRescanning || isFilingLoading ? 'animate-spin' : ''}`} />
            <span>
              {isRescanning || isFilingLoading
                ? 'Đang chạy bộ máy Rule Engine quét 15 quy tắc thẩm tra trên hồ sơ hiện tại...'
                : 'Chưa có danh sách chi tiết 15 quy tắc cho phiên này. Bấm "Quét lại" để kiểm tra ngay.'}
            </span>
          </div>
          {onRescan && !isReadOnly && (
            <button
              type="button"
              onClick={onRescan}
              disabled={isRescanning || isFilingLoading}
              className="px-3.5 py-1.5 rounded-lg bg-[#046a4e] hover:bg-[#03543e] text-white font-semibold text-[11px] shrink-0 cursor-pointer disabled:opacity-50"
            >
              Quét lại 15 quy tắc
            </button>
          )}
        </div>
      ) : !hasIssues ? (
        <div className="p-4 bg-emerald-50/70 border border-emerald-200/90 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-emerald-900">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
            <div>
              <strong className="block text-emerald-950 font-bold">
                Hồ sơ đạt chuẩn {passedCount}/{rulesScanned} quy tắc thẩm tra
              </strong>
              <span className="text-emerald-800 text-[11px]">
                Đã rà soát tự động toàn bộ chứng từ, nguồn thu nhập, người phụ thuộc và nghĩa vụ quyết toán theo quy định hiện hành.
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setActiveTab('all');
              setIsExpanded((prev) => !prev);
            }}
            className="px-3 py-1.5 rounded-lg bg-white border border-emerald-200 text-emerald-800 hover:bg-emerald-100/60 font-semibold text-[11px] shrink-0 cursor-pointer transition-colors"
          >
            {isExpanded ? 'Ẩn chi tiết 15 quy tắc' : `Xem toàn bộ ${sortedFindings.length} quy tắc`}
          </button>
        </div>
      ) : (
        <div
          className={`rounded-xl p-3 flex items-center justify-between gap-3 text-xs border ${
            failedCount > 0 ? 'bg-rose-50/70 border-rose-200/80' : 'bg-amber-50/70 border-amber-200/80'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {failedCount > 0 ? (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            <span className="font-medium text-slate-800">
              {failedCount > 0 ? (
                <>
                  <strong className="text-rose-700 font-bold">Có {failedCount} vi phạm nghiêm trọng cần khắc phục:</strong>{' '}
                  Các quy tắc vi phạm được ưu tiên hiển thị trực tiếp bên dưới cùng nút quay lại bước tương ứng.
                </>
              ) : (
                <>
                  <strong className="text-amber-700 font-bold">Có {warningCount} cảnh báo cần lưu ý:</strong> Vui lòng rà soát thông tin chi tiết và gợi ý khắc phục bên dưới.
                </>
              )}
            </span>
          </div>
          <span
            className={`text-[10px] font-bold px-2.5 py-0.5 rounded-md uppercase tracking-wider shrink-0 ${
              failedCount > 0 ? 'text-rose-800 bg-rose-100/90' : 'text-amber-800 bg-amber-100/90'
            }`}
          >
            {failedCount > 0 ? 'Vi phạm' : 'Cảnh báo'}
          </span>
        </div>
      )}

      {/* 2. Bộ lọc nhanh + Danh sách quy tắc (mở sẵn khi có lỗi/cảnh báo) */}
      {isExpanded && sortedFindings.length > 0 && (
        <div className="space-y-3 pt-1">
          {/* Quick Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200/80 rounded-xl p-1.5">
            <div className="flex items-center gap-1.5 px-2 text-[11px] font-semibold text-slate-500">
              <Filter className="w-3.5 h-3.5" />
              <span>Lọc quy tắc:</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActiveTab('all')}
                className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  activeTab === 'all'
                    ? 'bg-slate-800 text-white shadow-2xs'
                    : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                Tất cả ({sortedFindings.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('failed')}
                className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  activeTab === 'failed'
                    ? 'bg-rose-600 text-white shadow-2xs'
                    : 'bg-white text-rose-700 hover:bg-rose-50 border border-rose-200'
                }`}
              >
                Vi phạm ({failedCount})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('warning')}
                className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  activeTab === 'warning'
                    ? 'bg-amber-500 text-white shadow-2xs'
                    : 'bg-white text-amber-800 hover:bg-amber-50 border border-amber-200'
                }`}
              >
                Cảnh báo ({warningCount})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('passed')}
                className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  activeTab === 'passed'
                    ? 'bg-[#046a4e] text-white shadow-2xs'
                    : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                Đạt ({passedCount})
              </button>
            </div>
          </div>

          {displayedFindings.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-slate-200/80">
              Không có quy tắc nào trong nhóm bộ lọc này.
            </div>
          ) : (
            <div className="space-y-3">
              {displayedFindings.map((f, idx) => {
                const normalizedStatus = String(f.status || '').toUpperCase();
                const isFailed = normalizedStatus === 'FAILED';
                const isWarning = normalizedStatus === 'WARNING';
                const isIssue = isFailed || isWarning;
                const targetStep = getTargetStepForRule(f.ruleCode);
                const detailEntries =
                  f.details && typeof f.details === 'object' ? Object.entries(f.details) : [];
                const fixText =
                  f.suggestedFix?.trim() ||
                  (isIssue
                    ? `Vui lòng kiểm tra và cập nhật lại dữ liệu liên quan tại Bước ${targetStep} để đảm bảo tuân thủ quy tắc ${f.ruleCode}.`
                    : '');

                return (
                  <div
                    key={`${f.ruleCode}-${idx}`}
                    className={`border rounded-2xl p-4 space-y-2.5 transition-all shadow-2xs ${
                      isFailed
                        ? 'border-rose-300 bg-rose-50/40'
                        : isWarning
                        ? 'border-amber-300 bg-amber-50/40'
                        : 'border-emerald-200 bg-emerald-50/20'
                    }`}
                  >
                    {/* Header finding */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {isFailed ? (
                          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        ) : isWarning ? (
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        ) : (
                          <Info className="w-4 h-4 text-emerald-600 shrink-0" />
                        )}
                        <span
                          className={`font-mono text-[10px] font-extrabold px-2 py-0.5 rounded border ${
                            isFailed
                              ? 'bg-rose-100 text-rose-800 border-rose-200'
                              : isWarning
                              ? 'bg-amber-100 text-amber-800 border-amber-200'
                              : 'bg-emerald-100 text-emerald-800 border-emerald-200'
                          }`}
                        >
                          {f.ruleCode}
                        </span>
                        <span
                          className={`text-white text-[10px] font-extrabold px-2.5 py-0.5 rounded-full uppercase tracking-wider shadow-2xs ${
                            isFailed ? 'bg-rose-600' : isWarning ? 'bg-amber-500' : 'bg-emerald-600'
                          }`}
                        >
                          {isFailed ? 'Vi phạm' : isWarning ? 'Cảnh báo' : 'Đạt chuẩn'}
                        </span>
                        <h4
                          className={`font-bold text-xs ${
                            isFailed ? 'text-rose-950' : isWarning ? 'text-amber-950' : 'text-emerald-950'
                          }`}
                        >
                          {f.ruleName}
                        </h4>
                      </div>

                      {isIssue && !isReadOnly && targetStep !== 3 && (
                        <button
                          type="button"
                          onClick={() => handleNavigateFix(f.ruleCode)}
                          className={`text-[11px] font-bold px-3 py-1 rounded-lg inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors border ${
                            isFailed
                              ? 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
                              : 'bg-white text-amber-800 border-amber-200 hover:bg-amber-50'
                          }`}
                        >
                          <ArrowLeft className="w-3 h-3" />
                          <span>Sửa tại Bước {targetStep}</span>
                        </button>
                      )}
                      {isIssue && targetStep === 3 && (
                        <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
                          Kiểm tra tại Bước 3
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-700 leading-relaxed font-medium">{f.message}</p>

                    {detailEntries.length > 0 && (
                      <div className="bg-slate-50/90 border border-slate-200/80 rounded-xl p-2.5 px-3 space-y-1 text-[11px]">
                        <span className="font-bold text-slate-700 block text-[10px] uppercase tracking-wider">
                          Thông tin đối chiếu chi tiết:
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                          {detailEntries.map(([key, val]) => (
                            <div key={key} className="text-slate-600 break-words">
                              <span className="font-semibold text-slate-700">
                                {DETAIL_KEY_LABELS[key] || key}:
                              </span>{' '}
                              <span className="font-mono text-slate-800">{formatDetailValue(val, key)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Khung Gợi ý khắc phục nổi bật */}
                    {isIssue && fixText && (
                      <div
                        className={`rounded-xl p-2.5 px-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs border ${
                          isFailed
                            ? 'bg-white border-rose-200/90'
                            : 'bg-white border-amber-200/90'
                        }`}
                      >
                        <span className="text-[11px] text-slate-700 leading-normal">
                          💡 <strong className="text-slate-900">Gợi ý khắc phục:</strong> {fixText}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
