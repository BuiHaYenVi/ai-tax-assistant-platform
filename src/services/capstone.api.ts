// ==============================================================================
// Dịch vụ API Bổ sung Đồ án (Freemium, VNPay/MoMo Sandbox, OTP, OCR, Reminders)
// Hệ thống: ThuTra TNCN
// ==============================================================================

import { apiClient } from './apiClient';
import type { ApiResponse } from '../types/api.types';

export interface UserSubscriptionDto {
  id: string;
  user_id: string;
  plan_type: 'free' | 'pro_yearly';
  status: 'active' | 'expired' | 'revoked';
  grant_source: 'free_tier' | 'payment_gateway' | 'admin_grant';
  amount_vnd: number;
  free_audits_used: number;
  free_audits_limit: number;
  expires_at: string | null;
  last_action_reason: string | null;
}

export interface AdminSubscriptionItemDto {
  user_id: string;
  email: string;
  full_name: string;
  role: string;
  plan_type: 'free' | 'pro_yearly';
  status: 'active' | 'expired' | 'revoked';
  grant_source: 'free_tier' | 'payment_gateway' | 'admin_grant';
  amount_vnd: number;
  free_audits_used: number;
  free_audits_limit: number;
  expires_at: string | null;
  last_action_reason: string | null;
}

export interface DeadlineReminderDto {
  id: string;
  taxYear: number;
  filingMode: 'authorized' | 'self';
  milestone: '7_days' | '3_days' | 'due_day' | 'info';
  title: string;
  message: string;
  dueDate: string;
  daysRemaining: number;
  isRead: boolean;
}

export interface ParsedPayslipDto {
  payerName: string;
  payerMst: string;
  category: 'salary_contract' | 'freelance_10pct';
  grossIncome: number;
  taxWithheld: number;
  insuranceDeduction: number;
  workingMonths: number;
  taxYear: number;
  confidenceScore: number;
  matchedFields: string[];
}

export const capstoneApi = {
  // Subscriptions & Sandbox Payment
  async getMySubscription(): Promise<ApiResponse<{ subscription: UserSubscriptionDto; transactions: any[] }>> {
    return apiClient.get('/subscriptions/me');
  },

  async createCheckout(gateway: 'vnpay_sandbox' | 'momo_sandbox', returnUrl?: string): Promise<ApiResponse<any>> {
    return apiClient.post('/subscriptions/checkout', { gateway, returnUrl });
  },

  async confirmSandboxPayment(txnRef: string, signatureHmac: string): Promise<ApiResponse<any>> {
    return apiClient.post('/subscriptions/sandbox-confirm', { txnRef, signatureHmac });
  },

  // Super Admin Pro Management
  async adminListSubscriptions(): Promise<ApiResponse<AdminSubscriptionItemDto[]>> {
    return apiClient.get('/admin/subscriptions');
  },

  async adminManageSubscription(
    userId: string,
    action: 'grant_pro' | 'revoke_pro' | 'restore_pro' | 'reset_quota',
    reason: string
  ): Promise<ApiResponse<UserSubscriptionDto>> {
    return apiClient.post(`/admin/subscriptions/${userId}/manage`, { action, reason });
  },

  // Deadline Reminders
  async getReminders(): Promise<ApiResponse<DeadlineReminderDto[]>> {
    return apiClient.get('/reminders');
  },

  async markReminderRead(id: string): Promise<ApiResponse<any>> {
    return apiClient.patch(`/reminders/${id}/read`, {});
  },

  // Payslip Text OCR Parser
  async parsePayslipText(rawText: string): Promise<ApiResponse<ParsedPayslipDto>> {
    return apiClient.post('/documents/parse-payslip', { rawText });
  },

  // Email OTP
  async sendOtp(email: string, purpose: 'verify_email' | 'login_2fa' = 'verify_email'): Promise<ApiResponse<any>> {
    return apiClient.post('/auth/otp/send', { email, purpose });
  },

  async verifyOtp(email: string, otp: string, purpose: 'verify_email' | 'login_2fa' = 'verify_email'): Promise<ApiResponse<any>> {
    return apiClient.post('/auth/otp/verify', { email, otp, purpose });
  },
};
