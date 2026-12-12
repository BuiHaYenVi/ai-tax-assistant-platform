import { PoolClient } from 'pg';

export interface UserNotificationEntity {
  id: string;
  userId: string;
  type: string;
  severity: string;
  title: string;
  message: string;
  dedupeKey: string;
  metadata: Record<string, any>;
  isRead: boolean;
  createdAt: string;
}

export interface InsertNotificationInput {
  userId: string;
  type: string;
  severity: string;
  title: string;
  message: string;
  dedupeKey: string;
  metadata?: Record<string, any>;
}

export interface UnsubmittedPayableProfileRow {
  profileId: string;
  userId: string;
  taxYear: number;
  filingStatus: string;
  taxPayableLiability: number;
  taxWithheldTotal: number;
  isExemptUnder50k: boolean;
  email: string;
  fullName: string;
}

export class NotificationRepository {
  public async listByUserId(
    client: PoolClient,
    userId: string,
    limit = 50
  ): Promise<UserNotificationEntity[]> {
    const res = await client.query<UserNotificationEntity>(
      `
      SELECT
        id,
        user_id AS "userId",
        type,
        severity,
        title,
        message,
        dedupe_key AS "dedupeKey",
        metadata,
        is_read AS "isRead",
        created_at AS "createdAt"
      FROM user_notifications
      WHERE user_id = $1
      ORDER BY created_at DESC
      LIMIT $2;
      `,
      [userId, limit]
    );
    return res.rows;
  }

  public async countUnreadByUserId(client: PoolClient, userId: string): Promise<number> {
    const res = await client.query<{ count: string }>(
      `
      SELECT COUNT(*)::text AS count
      FROM user_notifications
      WHERE user_id = $1 AND is_read = false;
      `,
      [userId]
    );
    return Number(res.rows[0]?.count || 0);
  }

  public async markAsRead(
    client: PoolClient,
    userId: string,
    notificationId: string
  ): Promise<UserNotificationEntity | null> {
    const res = await client.query<UserNotificationEntity>(
      `
      UPDATE user_notifications
      SET is_read = true
      WHERE id = $1 AND user_id = $2
      RETURNING
        id,
        user_id AS "userId",
        type,
        severity,
        title,
        message,
        dedupe_key AS "dedupeKey",
        metadata,
        is_read AS "isRead",
        created_at AS "createdAt";
      `,
      [notificationId, userId]
    );
    return res.rows[0] || null;
  }

  public async markAllAsRead(client: PoolClient, userId: string): Promise<number> {
    const res = await client.query(
      `
      UPDATE user_notifications
      SET is_read = true
      WHERE user_id = $1 AND is_read = false;
      `,
      [userId]
    );
    return res.rowCount || 0;
  }

  public async insertWithDedupe(
    client: PoolClient,
    input: InsertNotificationInput
  ): Promise<UserNotificationEntity | null> {
    const res = await client.query<UserNotificationEntity>(
      `
      INSERT INTO user_notifications (
        user_id,
        type,
        severity,
        title,
        message,
        dedupe_key,
        metadata
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
      ON CONFLICT (dedupe_key) DO NOTHING
      RETURNING
        id,
        user_id AS "userId",
        type,
        severity,
        title,
        message,
        dedupe_key AS "dedupeKey",
        metadata,
        is_read AS "isRead",
        created_at AS "createdAt";
      `,
      [
        input.userId,
        input.type,
        input.severity,
        input.title,
        input.message,
        input.dedupeKey,
        JSON.stringify(input.metadata || {}),
      ]
    );
    return res.rows[0] || null;
  }

  public async findUnsubmittedPayableProfiles(
    client: PoolClient
  ): Promise<UnsubmittedPayableProfileRow[]> {
    const res = await client.query<UnsubmittedPayableProfileRow>(
      `
      SELECT
        tp.id AS "profileId",
        tp.user_id AS "userId",
        tp.tax_year AS "taxYear",
        tp.filing_status AS "filingStatus",
        COALESCE(tp.tax_payable, 0)::numeric AS "taxPayableLiability",
        COALESCE(tp.tax_withheld_total, 0)::numeric AS "taxWithheldTotal",
        COALESCE(tp.is_exempt_under_50k, false) AS "isExemptUnder50k",
        u.email AS "email",
        u.full_name AS "fullName"
      FROM tax_profiles tp
      INNER JOIN users u ON u.id = tp.user_id
      WHERE tp.filing_status NOT IN ('submitted', 'accepted', 'refund_processed')
        AND COALESCE(tp.is_exempt_under_50k, false) = false
        AND (COALESCE(tp.tax_payable, 0) - COALESCE(tp.tax_withheld_total, 0)) > 0
        AND u.status = 'active'
      ORDER BY tp.tax_year DESC;
      `
    );
    return res.rows.map((row) => ({
      ...row,
      taxPayableLiability: Number(row.taxPayableLiability),
      taxWithheldTotal: Number(row.taxWithheldTotal),
    }));
  }
}

export const notificationRepository = new NotificationRepository();
