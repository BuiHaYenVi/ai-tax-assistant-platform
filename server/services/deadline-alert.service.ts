import type { Response } from 'express';
import type { PoolClient } from 'pg';
import { withUserContext } from '../config/database';
import { notificationRepository } from '../repositories/notification.repository';
import { emailService } from './email.service';
import { settingService } from './setting.service';
import type { SettlementDeadlineConfigDto } from '../types/setting.types';
import type { UserContext } from '../types/auth.types';

export type DeadlineSeverity = 'SUBMITTED' | 'SAFE' | 'UPCOMING' | 'URGENT' | 'OVERDUE';
export type TaxObligationType = 'PAYABLE' | 'REFUND' | 'EXEMPT' | 'BALANCED';
export type DeadlineMilestone = 'T-30' | 'T-7' | 'T-3' | 'T-1' | 'OVERDUE';

export interface UpcomingDeadlineDto {
  taxYear: number;
  deadlineAt: string;
  deadlineDateDisplay: string;
  remainingMs: number;
  daysRemaining: number;
  isSubmitted: boolean;
  holidayShiftApplied: boolean;
}

export interface DeadlineStatusDto {
  serverTime: string;
  taxYear: number;
  deadlineAt: string;
  deadlineDateDisplay: string;
  remainingMs: number;
  daysRemaining: number;
  daysOverdue: number;
  severity: DeadlineSeverity;
  obligationType: TaxObligationType;
  filingStatus: string;
  isSubmitted: boolean;
  hasProfile: boolean;
  profileId: string | null;
  taxPayable: number;
  taxRefund: number;
  exemptTaxAmount: number;
  estimatedLateFee: number;
  latePaymentDailyRate: number;
  holidayShiftApplied: boolean;
  incompleteStep: 'wizard_step1' | 'wizard_step2' | 'wizard_step3';
  incompleteStepLabel: string;
  missingItemsCount: number;
  upcomingDeadline: UpcomingDeadlineDto;
}

const SUBMITTED_STATUSES = new Set(['submitted', 'accepted', 'refund_processed']);
const SYSTEM_SCHEDULER_CONTEXT: UserContext = {
  id: '00000000-0000-0000-0000-000000000000',
  email: 'scheduler@thutra.local',
  role: 'super_admin',
};

const pad2 = (value: number): string => String(value).padStart(2, '0');

export class DeadlineAlertService {
  private readonly sseClients = new Map<string, Set<Response>>();
  private schedulerTimer: NodeJS.Timeout | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private isScanning = false;

  public subscribeClient(userId: string, res: Response): void {
    let clients = this.sseClients.get(userId);
    if (!clients) {
      clients = new Set<Response>();
      this.sseClients.set(userId, clients);
    }
    clients.add(res);
  }

  public unsubscribeClient(userId: string, res: Response): void {
    const clients = this.sseClients.get(userId);
    if (!clients) return;
    clients.delete(res);
    if (clients.size === 0) {
      this.sseClients.delete(userId);
    }
  }

  public pushEventToUser(userId: string, eventName: string, payload: unknown): void {
    const clients = this.sseClients.get(userId);
    if (!clients || clients.size === 0) return;

    const formatted = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of Array.from(clients)) {
      try {
        if (!res.writableEnded) {
          res.write(formatted);
        } else {
          this.unsubscribeClient(userId, res);
        }
      } catch {
        this.unsubscribeClient(userId, res);
      }
    }
  }

  public getCurrentVnYear(now: Date = new Date()): number {
    const yearStr = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
    }).format(now);
    return Number(yearStr) || now.getUTCFullYear();
  }

  public computeDeadlineDate(
    taxYear: number,
    config?: SettlementDeadlineConfigDto
  ): { deadlineAt: Date; deadlineDateDisplay: string; holidayShiftApplied: boolean } {
    const month = config?.month ?? 4;
    const day = config?.day ?? 30;
    const shiftOnHoliday = Boolean(config?.shiftOnHoliday);
    const holidaySet = new Set(config?.holidays || ['04-30', '05-01']);
    const yearOverrides = config?.yearOverrides || {};

    const overrideIso = yearOverrides[String(taxYear)];
    if (overrideIso && /^\d{4}-\d{2}-\d{2}$/.test(overrideIso)) {
      const [oy, om, od] = overrideIso.split('-').map(Number);
      const deadlineAt = new Date(`${overrideIso}T23:59:59+07:00`);
      return {
        deadlineAt,
        deadlineDateDisplay: `${pad2(od)}/${pad2(om)}/${oy}`,
        holidayShiftApplied: true,
      };
    }

    const dueYear = taxYear + 1;
    const utcCursor = new Date(Date.UTC(dueYear, month - 1, day));
    let holidayShiftApplied = false;

    if (shiftOnHoliday) {
      for (let guard = 0; guard < 15; guard++) {
        const mmdd = `${pad2(utcCursor.getUTCMonth() + 1)}-${pad2(utcCursor.getUTCDate())}`;
        const weekDay = utcCursor.getUTCDay();
        if (holidaySet.has(mmdd) || weekDay === 0 || weekDay === 6) {
          utcCursor.setUTCDate(utcCursor.getUTCDate() + 1);
          holidayShiftApplied = true;
        } else {
          break;
        }
      }
    }

    const finalYear = utcCursor.getUTCFullYear();
    const finalMonth = pad2(utcCursor.getUTCMonth() + 1);
    const finalDay = pad2(utcCursor.getUTCDate());
    const isoDate = `${finalYear}-${finalMonth}-${finalDay}`;

    return {
      deadlineAt: new Date(`${isoDate}T23:59:59+07:00`),
      deadlineDateDisplay: `${finalDay}/${finalMonth}/${finalYear}`,
      holidayShiftApplied,
    };
  }

  public async getDeadlineStatus(
    client: PoolClient,
    userId: string,
    requestedTaxYear?: number
  ): Promise<DeadlineStatusDto> {
    const serverNow = new Date();
    const publicSettings = await settingService.getPublicSettings(client);
    const deadlineConfig = publicSettings.settlementDeadlineConfig;
    const latePaymentDailyRate = deadlineConfig?.latePaymentDailyRate ?? 0.03;

    const profileRes = requestedTaxYear
      ? await client.query(
          `
          SELECT *
          FROM tax_profiles
          WHERE user_id = $1 AND tax_year = $2
          LIMIT 1;
          `,
          [userId, requestedTaxYear]
        )
      : await client.query(
          `
          SELECT *
          FROM tax_profiles
          WHERE user_id = $1
          ORDER BY tax_year DESC, created_at DESC
          LIMIT 1;
          `,
          [userId]
        );

    const profile = profileRes.rows[0] || null;
    const resolvedTaxYear = profile
      ? Number(profile.tax_year)
      : requestedTaxYear || this.getCurrentVnYear(serverNow) - 1;

    const { deadlineAt, deadlineDateDisplay, holidayShiftApplied } = this.computeDeadlineDate(
      resolvedTaxYear,
      deadlineConfig
    );

    const userRes = await client.query<{ mst: string | null; cccd: string | null }>(
      `SELECT mst, cccd FROM users WHERE id = $1 LIMIT 1;`,
      [userId]
    );
    const userRow = userRes.rows[0] || { mst: null, cccd: null };

    let incomeCount = 0;
    let docCount = 0;
    let unverifiedDocCount = 0;

    if (profile) {
      const [incomeRes, docRes] = await Promise.all([
        client.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt FROM income_sources WHERE profile_id = $1;`,
          [profile.id]
        ),
        client.query<{ total: string; unverified: string }>(
          `
          SELECT
            COUNT(*)::text AS total,
            COUNT(*) FILTER (WHERE verification_status IN ('unverified', 'flagged_discrepancy'))::text AS unverified
          FROM tax_documents
          WHERE profile_id = $1;
          `,
          [profile.id]
        ),
      ]);
      incomeCount = Number(incomeRes.rows[0]?.cnt || 0);
      docCount = Number(docRes.rows[0]?.total || 0);
      unverifiedDocCount = Number(docRes.rows[0]?.unverified || 0);
    }

    const filingStatus = String(profile?.filing_status || 'draft');
    const isSubmitted = Boolean(profile && SUBMITTED_STATUSES.has(filingStatus));

    const taxLiability = Math.max(0, Number(profile?.tax_payable || 0));
    const taxWithheld = Math.max(0, Number(profile?.tax_withheld_total || 0));
    const isExempt = Boolean(profile?.is_exempt_under_50k);

    const taxRefund = taxWithheld > taxLiability ? Math.round(taxWithheld - taxLiability) : 0;
    const rawPayable = taxLiability > taxWithheld ? Math.round(taxLiability - taxWithheld) : 0;
    const taxPayable = isExempt ? 0 : rawPayable;
    const exemptTaxAmount = isExempt ? rawPayable : 0;

    let obligationType: TaxObligationType = 'BALANCED';
    if (taxPayable > 0) obligationType = 'PAYABLE';
    else if (taxRefund > 0) obligationType = 'REFUND';
    else if (exemptTaxAmount > 0) obligationType = 'EXEMPT';

    const remainingMs = deadlineAt.getTime() - serverNow.getTime();
    const daysRemaining = remainingMs > 0 ? Math.ceil(remainingMs / 86400000) : 0;
    const daysOverdue = remainingMs < 0 ? Math.ceil(Math.abs(remainingMs) / 86400000) : 0;

    const estimatedLateFee =
      !isSubmitted && taxPayable > 0 && daysOverdue > 0
        ? Math.round(taxPayable * (latePaymentDailyRate / 100) * daysOverdue)
        : 0;

    let severity: DeadlineSeverity = 'SAFE';
    if (isSubmitted) {
      severity = 'SUBMITTED';
    } else if (remainingMs <= 0) {
      severity = 'OVERDUE';
    } else if (remainingMs <= 3 * 86400000) {
      severity = 'URGENT';
    } else if (remainingMs <= 30 * 86400000) {
      severity = 'UPCOMING';
    }

    let missingItemsCount = 0;
    if (!userRow.mst) missingItemsCount++;
    if (!userRow.cccd) missingItemsCount++;
    if (incomeCount === 0) missingItemsCount++;
    if (docCount === 0) missingItemsCount++;
    missingItemsCount += unverifiedDocCount;

    let incompleteStep: 'wizard_step1' | 'wizard_step2' | 'wizard_step3' = 'wizard_step3';
    let incompleteStepLabel = 'Kiểm tra 15 quy tắc & Xuất tờ khai Bước 3';

    if (!profile || !userRow.mst || !userRow.cccd) {
      incompleteStep = 'wizard_step1';
      incompleteStepLabel = 'Hoàn thiện định danh MST/CCCD Bước 1';
    } else if (incomeCount === 0 || docCount === 0 || unverifiedDocCount > 0) {
      incompleteStep = 'wizard_step2';
      incompleteStepLabel =
        incomeCount === 0 || docCount === 0
          ? 'Bổ sung thu nhập & chứng từ Bước 2'
          : `Xác nhận ${unverifiedDocCount} chứng từ còn thiếu Bước 2`;
    } else if (filingStatus === 'ready_to_file') {
      incompleteStep = 'wizard_step3';
      incompleteStepLabel = 'Xuất XML 02/QTT-TNCN & Nộp hồ sơ';
    }

    const currentVnYear = this.getCurrentVnYear(serverNow);
    let upcomingYear = currentVnYear - 1;
    let upcomingComputed = this.computeDeadlineDate(upcomingYear, deadlineConfig);

    for (let guard = 0; guard < 10; guard++) {
      if (upcomingComputed.deadlineAt.getTime() > serverNow.getTime()) {
        break;
      }
      upcomingYear += 1;
      upcomingComputed = this.computeDeadlineDate(upcomingYear, deadlineConfig);
    }

    let upcomingSubmitted = false;
    if (profile && Number(profile.tax_year) === upcomingYear) {
      upcomingSubmitted = SUBMITTED_STATUSES.has(String(profile.filing_status || ''));
    } else {
      const upcomingProfileRes = await client.query<{ filing_status: string }>(
        `
        SELECT filing_status
        FROM tax_profiles
        WHERE user_id = $1 AND tax_year = $2
        LIMIT 1;
        `,
        [userId, upcomingYear]
      );
      const upcomingRow = upcomingProfileRes.rows[0];
      upcomingSubmitted = Boolean(
        upcomingRow && SUBMITTED_STATUSES.has(String(upcomingRow.filing_status || ''))
      );
    }

    const upcomingRemainingMs = Math.max(
      0,
      upcomingComputed.deadlineAt.getTime() - serverNow.getTime()
    );
    const upcomingDeadline: UpcomingDeadlineDto = {
      taxYear: upcomingYear,
      deadlineAt: upcomingComputed.deadlineAt.toISOString(),
      deadlineDateDisplay: upcomingComputed.deadlineDateDisplay,
      remainingMs: upcomingRemainingMs,
      daysRemaining: Math.ceil(upcomingRemainingMs / 86400000),
      isSubmitted: upcomingSubmitted,
      holidayShiftApplied: upcomingComputed.holidayShiftApplied,
    };

    return {
      serverTime: serverNow.toISOString(),
      taxYear: resolvedTaxYear,
      deadlineAt: deadlineAt.toISOString(),
      deadlineDateDisplay,
      remainingMs,
      daysRemaining,
      daysOverdue,
      severity,
      obligationType,
      filingStatus,
      isSubmitted,
      hasProfile: Boolean(profile),
      profileId: profile?.id || null,
      taxPayable,
      taxRefund,
      exemptTaxAmount,
      estimatedLateFee,
      latePaymentDailyRate,
      holidayShiftApplied,
      incompleteStep,
      incompleteStepLabel,
      missingItemsCount,
      upcomingDeadline,
    };
  }

  public startScheduler(intervalMs = 5 * 60 * 1000): void {
    if (this.schedulerTimer) return;

    this.startupTimer = setTimeout(() => {
      void this.runDeadlineScanOnce();
    }, 5000);

    this.schedulerTimer = setInterval(() => {
      void this.runDeadlineScanOnce();
    }, intervalMs);
  }

  public stopScheduler(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    for (const clients of this.sseClients.values()) {
      for (const res of clients) {
        try {
          if (!res.writableEnded) {
            res.end();
          }
        } catch {
        }
      }
    }
    this.sseClients.clear();
  }

  public async runDeadlineScanOnce(): Promise<{ processed: number; inserted: number }> {
    if (this.isScanning) {
      return { processed: 0, inserted: 0 };
    }
    this.isScanning = true;
    let processed = 0;
    let insertedCount = 0;

    try {
      await withUserContext(SYSTEM_SCHEDULER_CONTEXT, async (client) => {
        const publicSettings = await settingService.getPublicSettings(client);
        const deadlineConfig = publicSettings.settlementDeadlineConfig;
        const latePaymentDailyRate = deadlineConfig?.latePaymentDailyRate ?? 0.03;
        const profiles = await notificationRepository.findUnsubmittedPayableProfiles(client);
        const serverNow = new Date();

        for (const row of profiles) {
          const taxPayable = Math.max(0, Math.round(row.taxPayableLiability - row.taxWithheldTotal));
          if (taxPayable <= 0 || row.isExemptUnder50k) {
            continue;
          }

          processed++;
          const { deadlineAt, deadlineDateDisplay } = this.computeDeadlineDate(
            row.taxYear,
            deadlineConfig
          );
          const remainingMs = deadlineAt.getTime() - serverNow.getTime();
          const daysRemaining = remainingMs > 0 ? Math.ceil(remainingMs / 86400000) : 0;
          const daysOverdue = remainingMs < 0 ? Math.ceil(Math.abs(remainingMs) / 86400000) : 0;
          const estimatedLateFee =
            daysOverdue > 0
              ? Math.round(taxPayable * (latePaymentDailyRate / 100) * daysOverdue)
              : 0;

          let milestone: DeadlineMilestone | null = null;
          let severity: DeadlineSeverity = 'UPCOMING';

          if (remainingMs <= 0) {
            milestone = 'OVERDUE';
            severity = 'OVERDUE';
          } else if (remainingMs <= 1 * 86400000) {
            milestone = 'T-1';
            severity = 'URGENT';
          } else if (remainingMs <= 3 * 86400000) {
            milestone = 'T-3';
            severity = 'URGENT';
          } else if (remainingMs <= 7 * 86400000) {
            milestone = 'T-7';
            severity = 'UPCOMING';
          } else if (remainingMs <= 30 * 86400000) {
            milestone = 'T-30';
            severity = 'UPCOMING';
          }

          if (!milestone) {
            continue;
          }

          const formattedPayable = new Intl.NumberFormat('vi-VN').format(taxPayable);
          const formattedLateFee = new Intl.NumberFormat('vi-VN').format(estimatedLateFee);
          const dedupeKey = `deadline:${row.userId}:${row.profileId}:${row.taxYear}:${milestone}`;

          let title = `Nhắc hạn quyết toán năm ${row.taxYear} (${milestone})`;
          let message = `Còn ${daysRemaining} ngày đến hạn nộp quyết toán (${deadlineDateDisplay}). Số thuế dự kiến nộp thêm: ${formattedPayable} đ.`;

          if (milestone === 'T-1') {
            title = `KHẨN: Ngày mai hết hạn quyết toán năm ${row.taxYear}`;
            message = `Hạn chót 23:59 ngày ${deadlineDateDisplay}. Số thuế dự kiến nộp thêm: ${formattedPayable} đ.`;
          } else if (milestone === 'OVERDUE') {
            title = `Quá hạn nộp quyết toán thuế năm ${row.taxYear}`;
            message = `Hồ sơ đã quá hạn ${daysOverdue} ngày so với ${deadlineDateDisplay}. Tiền chậm nộp ước tính: ${formattedLateFee} đ (${latePaymentDailyRate}%/ngày).`;
          }

          const inserted = await notificationRepository.insertWithDedupe(client, {
            userId: row.userId,
            type: 'deadline_alert',
            severity,
            title,
            message,
            dedupeKey,
            metadata: {
              profileId: row.profileId,
              taxYear: row.taxYear,
              milestone,
              deadlineAt: deadlineAt.toISOString(),
              deadlineDateDisplay,
              taxPayable,
              estimatedLateFee,
              daysRemaining,
              daysOverdue,
            },
          });

          if (inserted) {
            insertedCount++;
            this.pushEventToUser(row.userId, 'deadline_alert', {
              notification: inserted,
              milestone,
              taxYear: row.taxYear,
            });

            if ((milestone === 'T-7' || milestone === 'T-1' || milestone === 'OVERDUE') && row.email) {
              emailService
                .sendDeadlineReminderEmail({
                  toEmail: row.email,
                  fullName: row.fullName || 'Quý khách',
                  taxYear: row.taxYear,
                  milestone,
                  deadlineDisplay: deadlineDateDisplay,
                  taxPayable,
                  estimatedLateFee,
                  daysRemaining,
                })
                .catch((err) => {
                  console.warn('[DeadlineAlertService] Lỗi gửi email nhắc hạn:', err);
                });
            }
          }
        }
      });
    } catch (error) {
      console.error('[DeadlineAlertService] Lỗi khi chạy bộ quét hạn nộp thuế:', error);
    } finally {
      this.isScanning = false;
    }

    return { processed, inserted: insertedCount };
  }
}

export const deadlineAlertService = new DeadlineAlertService();
