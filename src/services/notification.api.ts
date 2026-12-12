import { apiClient, API_BASE_URL } from './apiClient';
import { storageUtil } from '../utils/storage.util';

export type DeadlineSeverity = 'SUBMITTED' | 'SAFE' | 'UPCOMING' | 'URGENT' | 'OVERDUE';
export type TaxObligationType = 'PAYABLE' | 'REFUND' | 'EXEMPT' | 'BALANCED';

export interface UpcomingDeadlineDto {
  taxYear: number;
  deadlineAt: string;
  deadlineDateDisplay: string;
  remainingMs: number;
  daysRemaining: number;
  isSubmitted: boolean;
  holidayShiftApplied?: boolean;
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
  upcomingDeadline: UpcomingDeadlineDto | null;
}

export type DeadlineStatusResponse = DeadlineStatusDto;

export interface ServerNotificationDto {
  id: string;
  userId: string;
  type: string;
  severity: string;
  title: string;
  message: string;
  dedupeKey: string;
  metadata: Record<string, unknown>;
  isRead: boolean;
  createdAt: string;
}

export interface NotificationListResponseDto {
  items: ServerNotificationDto[];
  unreadCount: number;
}

export const notificationApi = {
  async getDeadlineStatus(taxYear?: number): Promise<DeadlineStatusDto> {
    const res = await apiClient.get<DeadlineStatusDto>('/notifications/deadline-status', {
      params: taxYear ? { taxYear } : undefined,
    });
    return res.data;
  },

  async listNotifications(): Promise<NotificationListResponseDto> {
    const res = await apiClient.get<NotificationListResponseDto>('/notifications');
    return res.data;
  },

  async markAsRead(id: string): Promise<ServerNotificationDto> {
    const res = await apiClient.patch<ServerNotificationDto>(`/notifications/${id}/read`);
    return res.data;
  },

  async markAllAsRead(): Promise<{ updatedCount: number }> {
    const res = await apiClient.patch<{ updatedCount: number }>('/notifications/read-all');
    return res.data;
  },

  createNotificationStream(): EventSource | null {
    const token = storageUtil.getAccessToken();
    if (!token) return null;
    const base = API_BASE_URL.replace(/\/$/, '');
    const streamUrl = `${base}/notifications/stream?token=${encodeURIComponent(token)}`;
    return new EventSource(streamUrl);
  },
};
