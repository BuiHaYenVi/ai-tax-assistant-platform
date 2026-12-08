// ==============================================================================
// Dịch vụ Cảnh báo Deadline Quyết toán Thuế (31/03 Ủy quyền & 30/04 Tự quyết toán)
// Hệ thống: ThuTra TNCN
// ==============================================================================

import { PoolClient } from 'pg';

export interface DeadlineAlertItem {
  id?: string;
  taxYear: number;
  filingMode: 'authorized' | 'self';
  milestone: '7_days' | '3_days' | 'due_day' | 'info';
  title: string;
  message: string;
  dueDate: string;
  daysRemaining: number;
  isRead: boolean;
}

export class DeadlineReminderService {
  /**
   * Tính toán các mốc deadline 31/03 và 30/04 so với ngày hiện tại & đồng bộ vào DB
   */
  public async getAndSyncUserReminders(
    client: PoolClient,
    userId: string,
    referenceDate: Date = new Date()
  ): Promise<DeadlineAlertItem[]> {
    const currentYear = referenceDate.getFullYear();
    const taxYear = currentYear - 1;

    const deadlines: Array<{ mode: 'authorized' | 'self'; month: number; day: number; label: string }> = [
      { mode: 'authorized', month: 2, day: 31, label: 'Ủy quyền quyết toán thuế (31/03)' },
      { mode: 'self', month: 3, day: 30, label: 'Cá nhân tự quyết toán thuế (30/04)' },
    ];

    const computed: DeadlineAlertItem[] = [];

    for (const d of deadlines) {
      // Nếu đã qua 30/04 năm nay thì tính mốc cho kỳ quyết toán tiếp theo
      let targetYear = currentYear;
      let due = new Date(Date.UTC(targetYear, d.month, d.day));
      const todayUtc = new Date(Date.UTC(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate()));
      if (due.getTime() < todayUtc.getTime() - 30 * 86400000) {
        targetYear += 1;
        due = new Date(Date.UTC(targetYear, d.month, d.day));
      }

      const daysRemaining = Math.ceil((due.getTime() - todayUtc.getTime()) / 86400000);
      let milestone: DeadlineAlertItem['milestone'] = 'info';
      if (daysRemaining <= 0) milestone = 'due_day';
      else if (daysRemaining <= 3) milestone = '3_days';
      else if (daysRemaining <= 7) milestone = '7_days';

      const dueDateStr = due.toISOString().slice(0, 10);
      const title =
        daysRemaining <= 0
          ? `[Khẩn] Đến hạn ${d.label}`
          : daysRemaining <= 7
          ? `[Sắp hết hạn - còn ${daysRemaining} ngày] ${d.label}`
          : `Lịch nhắc: ${d.label} (còn ${daysRemaining} ngày)`;

      const message =
        d.mode === 'authorized'
          ? `Hạn chót nộp hồ sơ ủy quyền quyết toán cho tổ chức chi trả là ngày ${dueDateStr}. Tránh phạt chậm nộp 0.05%/ngày.`
          : `Hạn chót cá nhân tự nộp tờ khai quyết toán TNCN trên eTax Mobile là ngày ${dueDateStr}. Hãy chạy thẩm tra 15 rules trước khi nộp.`;

      const upsertRes = await client.query(
        `INSERT INTO deadline_reminders (user_id, tax_year, filing_mode, milestone, title, message, due_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (user_id, tax_year, filing_mode, milestone)
         DO UPDATE SET title = EXCLUDED.title, message = EXCLUDED.message, due_date = EXCLUDED.due_date
         RETURNING id, is_read`,
        [userId, taxYear, d.mode, milestone, title, message, dueDateStr]
      );

      computed.push({
        id: upsertRes.rows[0].id,
        taxYear,
        filingMode: d.mode,
        milestone,
        title,
        message,
        dueDate: dueDateStr,
        daysRemaining,
        isRead: upsertRes.rows[0].is_read,
      });
    }

    return computed;
  }

  public async markAsRead(client: PoolClient, userId: string, reminderId: string) {
    await client.query(
      `UPDATE deadline_reminders SET is_read = true WHERE id = $1 AND user_id = $2`,
      [reminderId, userId]
    );
  }
}

export const deadlineReminderService = new DeadlineReminderService();
