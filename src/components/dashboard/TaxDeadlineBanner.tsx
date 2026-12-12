import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Clock,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  ShieldCheck,
  ArrowRight,
  RefreshCw,
  CalendarClock,
} from 'lucide-react';
import { useTaxFiling } from '../../contexts/TaxFilingContext';
import { useToast } from '../../contexts/ToastContext';
import {
  notificationApi,
  type DeadlineStatusResponse,
  type DeadlineSeverity,
} from '../../services/notification.api';
import { resolveProfileObligation } from '../../utils/taxSettlementUtils';

interface TaxDeadlineBannerProps {
  onViewMissingDocs?: () => void;
  onExportDeclaration?: (targetStep?: 'wizard_step1' | 'wizard_step2' | 'wizard_step3') => void;
}

interface CountdownParts {
  days: string;
  hours: string;
  minutes: string;
  seconds: string;
  isExpired: boolean;
}

const formatVND = (amount: number): string =>
  `${new Intl.NumberFormat('vi-VN').format(Math.round(amount))} đ`;

const splitCountdown = (remainingMs: number): CountdownParts => {
  if (remainingMs <= 0) {
    return { days: '00', hours: '00', minutes: '00', seconds: '00', isExpired: true };
  }
  const totalSeconds = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return {
    days: String(days).padStart(2, '0'),
    hours: String(hours).padStart(2, '0'),
    minutes: String(minutes).padStart(2, '0'),
    seconds: String(seconds).padStart(2, '0'),
    isExpired: false,
  };
};

export const TaxDeadlineBanner: React.FC<TaxDeadlineBannerProps> = ({
  onViewMissingDocs,
  onExportDeclaration,
}) => {
  const { toast } = useToast();
  const { activeProfile, selectedTaxYear, incomeSources, documents, latestAuditResult, setSelectedTaxYear } =
    useTaxFiling();
  const [deadlineStatus, setDeadlineStatus] = useState<DeadlineStatusResponse | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [liveRemainingMs, setLiveRemainingMs] = useState<number>(0);
  const [upcomingRemainingMs, setUpcomingRemainingMs] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSwitchingYear, setIsSwitchingYear] = useState<boolean>(false);

  const taxYear = selectedTaxYear ?? activeProfile?.taxYear ?? undefined;

  const fetchDeadlineStatus = useCallback(async () => {
    try {
      const data = await notificationApi.getDeadlineStatus(taxYear);
      const serverMs = new Date(data.serverTime).getTime();
      const offset = Number.isFinite(serverMs) ? serverMs - Date.now() : 0;
      const adjustedNowMs = Date.now() + offset;
      const deadlineMs = new Date(data.deadlineAt).getTime();

      setDeadlineStatus(data);
      setServerOffsetMs(offset);

      if (Number.isFinite(deadlineMs)) {
        setLiveRemainingMs(deadlineMs - adjustedNowMs);
      } else {
        setLiveRemainingMs(data.remainingMs);
      }

      if (data.upcomingDeadline?.deadlineAt) {
        const upcomingMs = new Date(data.upcomingDeadline.deadlineAt).getTime();
        if (Number.isFinite(upcomingMs)) {
          setUpcomingRemainingMs(Math.max(0, upcomingMs - adjustedNowMs));
        } else {
          setUpcomingRemainingMs(Math.max(0, data.upcomingDeadline.remainingMs));
        }
      } else {
        setUpcomingRemainingMs(0);
      }
    } catch {
    } finally {
      setIsLoading(false);
    }
  }, [taxYear]);

  useEffect(() => {
    void fetchDeadlineStatus();
  }, [
    fetchDeadlineStatus,
    activeProfile?.filingStatus,
    activeProfile?.updatedAt,
    incomeSources.length,
    documents.length,
  ]);

  useEffect(() => {
    if (!deadlineStatus?.deadlineAt && !deadlineStatus?.upcomingDeadline?.deadlineAt) return;

    const recalc = () => {
      const adjustedNowMs = Date.now() + serverOffsetMs;
      if (deadlineStatus?.deadlineAt) {
        const deadlineMs = new Date(deadlineStatus.deadlineAt).getTime();
        if (Number.isFinite(deadlineMs)) {
          setLiveRemainingMs(deadlineMs - adjustedNowMs);
        }
      }
      if (deadlineStatus?.upcomingDeadline?.deadlineAt) {
        const upcomingMs = new Date(deadlineStatus.upcomingDeadline.deadlineAt).getTime();
        if (Number.isFinite(upcomingMs)) {
          setUpcomingRemainingMs(Math.max(0, upcomingMs - adjustedNowMs));
        }
      }
    };

    recalc();
    const timerId = window.setInterval(recalc, 1000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        recalc();
        void fetchDeadlineStatus();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(timerId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [
    deadlineStatus?.deadlineAt,
    deadlineStatus?.upcomingDeadline?.deadlineAt,
    serverOffsetMs,
    fetchDeadlineStatus,
  ]);

  const countdown = useMemo(() => splitCountdown(liveRemainingMs), [liveRemainingMs]);
  const upcomingCountdown = useMemo(
    () => splitCountdown(upcomingRemainingMs),
    [upcomingRemainingMs]
  );

  const effectiveSeverity: DeadlineSeverity = useMemo(() => {
    if (!deadlineStatus) return 'SAFE';
    if (deadlineStatus.isSubmitted) return 'SUBMITTED';
    if (liveRemainingMs <= 0) return 'OVERDUE';
    if (liveRemainingMs <= 3 * 86400000) return 'URGENT';
    if (liveRemainingMs <= 30 * 86400000) return 'UPCOMING';
    return 'SAFE';
  }, [deadlineStatus, liveRemainingMs]);

  const obligation = useMemo(
    () =>
      resolveProfileObligation(
        latestAuditResult?.calculation,
        activeProfile?.financialSummary
      ),
    [latestAuditResult?.calculation, activeProfile?.financialSummary]
  );

  const displayRefund = deadlineStatus?.taxRefund ?? obligation.taxRefund;
  const displayPayable = deadlineStatus?.taxPayable ?? obligation.taxPayable;
  const displayTaxYear =
    deadlineStatus?.taxYear ?? activeProfile?.taxYear ?? new Date().getFullYear() - 1;
  const deadlineDisplay = deadlineStatus?.deadlineDateDisplay ?? `30/04/${displayTaxYear + 1}`;
  const missingDocsCount =
    deadlineStatus?.missingItemsCount ??
    documents.filter(
      (d) =>
        d.verificationStatus === 'unverified' || d.verificationStatus === 'flagged_discrepancy'
    ).length;

  const liveDaysOverdue =
    liveRemainingMs < 0 ? Math.ceil(Math.abs(liveRemainingMs) / 86400000) : 0;
  const lateRate = deadlineStatus?.latePaymentDailyRate ?? 0.03;
  const liveEstimatedLateFee =
    !deadlineStatus?.isSubmitted && displayPayable > 0 && liveDaysOverdue > 0
      ? Math.round(displayPayable * (lateRate / 100) * liveDaysOverdue)
      : deadlineStatus?.estimatedLateFee ?? 0;

  const theme = useMemo(() => {
    switch (effectiveSeverity) {
      case 'SUBMITTED':
        return {
          container: 'bg-emerald-50/90 border-emerald-200',
          iconBg: 'bg-emerald-700 text-white',
          badge: 'bg-emerald-700 text-white',
          badgeText: 'Đã nộp hồ sơ',
          countdownBox: 'bg-white border-emerald-200 text-emerald-800',
          cta: 'bg-emerald-700 hover:bg-emerald-800 text-white',
          Icon: ShieldCheck,
        };
      case 'OVERDUE':
        return {
          container: 'bg-rose-50 border-rose-300',
          iconBg: 'bg-rose-600 text-white',
          badge: 'bg-rose-600 text-white',
          badgeText: `Quá hạn ${Math.max(1, liveDaysOverdue)} ngày`,
          countdownBox: 'bg-white border-rose-200 text-rose-700',
          cta: 'bg-rose-600 hover:bg-rose-700 text-white',
          Icon: AlertCircle,
        };
      case 'URGENT':
        return {
          container: 'bg-amber-50 border-amber-300',
          iconBg: 'bg-amber-600 text-white',
          badge: 'bg-amber-600 text-white',
          badgeText: `Khẩn cấp: Còn ${Math.max(1, Number(countdown.days))} ngày`,
          countdownBox: 'bg-white border-amber-200 text-amber-800',
          cta: 'bg-amber-600 hover:bg-amber-700 text-white',
          Icon: AlertTriangle,
        };
      case 'UPCOMING':
        return {
          container: 'bg-sky-50/80 border-sky-200',
          iconBg: 'bg-sky-700 text-white',
          badge: 'bg-sky-700 text-white',
          badgeText: `Sắp đến hạn: Còn ${Math.max(1, Number(countdown.days))} ngày`,
          countdownBox: 'bg-white border-sky-200 text-sky-800',
          cta: 'bg-sky-700 hover:bg-sky-800 text-white',
          Icon: Clock,
        };
      default:
        return {
          container: 'bg-[#eefbf6] border-emerald-200/90',
          iconBg: 'bg-[#046a4e] text-white',
          badge: 'bg-[#046a4e] text-white',
          badgeText: `Còn ${Number(countdown.days)} ngày`,
          countdownBox: 'bg-white border-emerald-200 text-[#046a4e]',
          cta: 'bg-[#046a4e] hover:bg-[#03543e] text-white',
          Icon: Clock,
        };
    }
  }, [effectiveSeverity, liveDaysOverdue, countdown.days]);

  const StatusIcon = theme.Icon;
  const targetWizardStep = deadlineStatus?.incompleteStep || 'wizard_step3';
  const targetStepLabel =
    deadlineStatus?.incompleteStepLabel || 'Kiểm tra & Xuất tờ khai ngay';

  const upcomingDeadline = deadlineStatus?.upcomingDeadline || null;
  const showUpcomingStrip = Boolean(
    upcomingDeadline &&
      (effectiveSeverity === 'OVERDUE' ||
        effectiveSeverity === 'SUBMITTED' ||
        upcomingDeadline.taxYear !== displayTaxYear)
  );

  const handleSwitchToUpcomingYear = async () => {
    if (!upcomingDeadline || isSwitchingYear) return;
    setIsSwitchingYear(true);
    try {
      await setSelectedTaxYear(upcomingDeadline.taxYear);
      toast.success(
        `Đã chuyển sang kỳ thuế ${upcomingDeadline.taxYear}`,
        `Hạn chót quyết toán: 23:59 ngày ${upcomingDeadline.deadlineDateDisplay}.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể chuyển sang kỳ thuế sắp tới.';
      toast.error('Chuyển kỳ thuế thất bại', msg);
    } finally {
      setIsSwitchingYear(false);
    }
  };

  return (
    <div className={`${theme.container} border rounded-2xl p-5 shadow-sm relative overflow-hidden transition-colors`}>
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className={`w-11 h-11 rounded-xl ${theme.iconBg} flex items-center justify-center shrink-0 shadow-sm mt-0.5`}>
            <StatusIcon className="w-5 h-5" />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`${theme.badge} text-[11px] font-bold px-2.5 py-0.5 rounded-full inline-flex items-center`}>
                {isLoading ? 'Đang đồng bộ...' : theme.badgeText}
              </span>
              <h2 className="font-bold text-slate-900 text-sm tracking-tight">
                Hạn chót tự quyết toán TNCN: 23:59 ngày {deadlineDisplay} (Kỳ thuế {displayTaxYear})
              </h2>
              {deadlineStatus?.holidayShiftApplied && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-white/80 border border-slate-200 text-slate-600">
                  Đã điều chỉnh theo ngày làm việc
                </span>
              )}
            </div>

            {effectiveSeverity === 'SUBMITTED' ? (
              <p className="text-xs text-slate-700 leading-relaxed max-w-2xl">
                Hồ sơ quyết toán kỳ thuế <strong className="font-semibold">{displayTaxYear}</strong> đã được ghi nhận ở trạng thái{' '}
                <strong className="text-emerald-800">{deadlineStatus?.filingStatus}</strong>. Hệ thống ngừng cảnh báo quá hạn cho kỳ này.
              </p>
            ) : displayPayable > 0 ? (
              <p className="text-xs text-slate-700 leading-relaxed max-w-2xl">
                Nghĩa vụ dự kiến: <strong className="text-rose-700">Phải nộp thêm {formatVND(displayPayable)}</strong>.{' '}
                {effectiveSeverity === 'OVERDUE'
                  ? `Hồ sơ đã quá hạn ${liveDaysOverdue} ngày; ước tính tiền chậm nộp (${lateRate}%/ngày): ${formatVND(liveEstimatedLateFee)}.`
                  : 'Cần nộp tờ khai và hoàn tất tiền thuế trước mốc 23:59 để tránh tính tiền chậm nộp 0,03%/ngày.'}
              </p>
            ) : displayRefund > 0 ? (
              <p className="text-xs text-slate-700 leading-relaxed max-w-2xl">
                Nghĩa vụ dự kiến: <strong className="text-[#046a4e]">Được hoàn thuế {formatVND(displayRefund)}</strong>. Hồ sơ có số thuế nộp thừa xin hoàn không bị xử phạt vi phạm thời hạn quyết toán.
              </p>
            ) : (
              <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
                {deadlineStatus?.hasProfile
                  ? 'Hồ sơ hiện cân bằng (chưa phát sinh thuế phải nộp thêm). Hãy rà soát đủ chứng từ và 15 quy tắc trước khi chốt tờ khai.'
                  : 'Chưa có hồ sơ quyết toán cho kỳ hiện hành. Hãy khởi tạo hồ sơ để theo dõi nghĩa vụ thuế và thời hạn chính xác.'}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
          {!deadlineStatus?.isSubmitted && (
            <div
              className={`${theme.countdownBox} border rounded-xl px-3.5 py-2 flex items-center justify-center gap-2 shadow-2xs`}
              aria-label="Đồng hồ đếm ngược hạn quyết toán thuế"
            >
              <div className="text-center min-w-[34px]">
                <div className="text-sm font-extrabold tabular-nums leading-none">{countdown.days}</div>
                <div className="text-[10px] font-medium text-slate-500 mt-0.5">Ngày</div>
              </div>
              <span className="text-slate-300 font-bold">:</span>
              <div className="text-center min-w-[28px]">
                <div className="text-sm font-extrabold tabular-nums leading-none">{countdown.hours}</div>
                <div className="text-[10px] font-medium text-slate-500 mt-0.5">Giờ</div>
              </div>
              <span className="text-slate-300 font-bold">:</span>
              <div className="text-center min-w-[28px]">
                <div className="text-sm font-extrabold tabular-nums leading-none">{countdown.minutes}</div>
                <div className="text-[10px] font-medium text-slate-500 mt-0.5">Phút</div>
              </div>
              <span className="text-slate-300 font-bold">:</span>
              <div className="text-center min-w-[28px]">
                <div className="text-sm font-extrabold tabular-nums leading-none">{countdown.seconds}</div>
                <div className="text-[10px] font-medium text-slate-500 mt-0.5">Giây</div>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 justify-end">
            {onViewMissingDocs && (
              <button
                type="button"
                onClick={onViewMissingDocs}
                className="bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-medium px-3.5 py-2 rounded-xl transition-all shadow-xs cursor-pointer whitespace-nowrap"
              >
                Thiếu cần xử lý ({missingDocsCount})
              </button>
            )}

            <button
              type="button"
              onClick={() => onExportDeclaration?.(targetWizardStep)}
              className={`${theme.cta} active:scale-[0.99] text-xs font-semibold px-4 py-2 rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap`}
            >
              {effectiveSeverity === 'SUBMITTED' ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <ArrowRight className="w-4 h-4" />
              )}
              <span>{targetStepLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => void fetchDeadlineStatus()}
              title="Đồng bộ lại thời gian máy chủ"
              className="p-2 rounded-xl bg-white/80 hover:bg-white border border-slate-200 text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {showUpcomingStrip && upcomingDeadline && (
        <div className="mt-4 pt-3.5 border-t border-slate-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white/75 rounded-xl px-4 py-3 border border-white/80">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-emerald-100 text-[#046a4e] flex items-center justify-center shrink-0">
              <CalendarClock className="w-4 h-4" />
            </div>
            <div className="flex flex-col gap-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-800">
                  Đợt quyết toán gần nhất sắp tới: Kỳ thuế {upcomingDeadline.taxYear}
                </span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    upcomingDeadline.isSubmitted
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-sky-100 text-sky-800'
                  }`}
                >
                  {upcomingDeadline.isSubmitted
                    ? 'Đã nộp kỳ sắp tới'
                    : `Còn ${Math.max(1, upcomingDeadline.daysRemaining)} ngày`}
                </span>
              </div>
              <p className="text-[11px] text-slate-600">
                Hạn chót: <strong className="font-semibold text-slate-800">23:59 ngày {upcomingDeadline.deadlineDateDisplay}</strong>
                {upcomingDeadline.holidayShiftApplied ? ' (đã điều chỉnh theo ngày làm việc/nghỉ lễ)' : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2.5 shrink-0">
            {!upcomingDeadline.isSubmitted && (
              <div
                className="bg-white border border-emerald-200 text-[#046a4e] rounded-lg px-3 py-1.5 flex items-center gap-1.5 shadow-2xs"
                aria-label="Đếm ngược đợt quyết toán sắp tới"
              >
                <div className="text-center min-w-[28px]">
                  <div className="text-xs font-extrabold tabular-nums leading-none">
                    {upcomingCountdown.days}
                  </div>
                  <div className="text-[9px] text-slate-500">Ngày</div>
                </div>
                <span className="text-slate-300 font-bold text-xs">:</span>
                <div className="text-center min-w-[22px]">
                  <div className="text-xs font-extrabold tabular-nums leading-none">
                    {upcomingCountdown.hours}
                  </div>
                  <div className="text-[9px] text-slate-500">Giờ</div>
                </div>
                <span className="text-slate-300 font-bold text-xs">:</span>
                <div className="text-center min-w-[22px]">
                  <div className="text-xs font-extrabold tabular-nums leading-none">
                    {upcomingCountdown.minutes}
                  </div>
                  <div className="text-[9px] text-slate-500">Phút</div>
                </div>
                <span className="text-slate-300 font-bold text-xs">:</span>
                <div className="text-center min-w-[22px]">
                  <div className="text-xs font-extrabold tabular-nums leading-none">
                    {upcomingCountdown.seconds}
                  </div>
                  <div className="text-[9px] text-slate-500">Giây</div>
                </div>
              </div>
            )}

            {upcomingDeadline.taxYear !== displayTaxYear && (
              <button
                type="button"
                disabled={isSwitchingYear}
                onClick={() => void handleSwitchToUpcomingYear()}
                className="bg-[#046a4e] hover:bg-[#03543e] disabled:opacity-60 text-white text-[11px] font-semibold px-3 py-1.5 rounded-lg transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>
                  {isSwitchingYear
                    ? 'Đang chuyển kỳ...'
                    : `Chuyển sang kỳ thuế ${upcomingDeadline.taxYear}`}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
