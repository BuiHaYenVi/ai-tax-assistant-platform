// ==============================================================================
// Tầng Dịch vụ Quản lý Gói Freemium, Thanh toán Sandbox & Quản trị Pro
// Hệ thống: ThuTra TNCN
// ==============================================================================

import { PoolClient } from 'pg';
import crypto from 'crypto';
import { pool, withUserContext } from '../config/database';
import { AppError, ForbiddenError, NotFoundError, ValidationError } from '../errors/app-error';
import { PaymentGatewayFactory, PaymentGatewayType } from './payment/payment.strategy';
import type { UserContext } from '../types/auth.types';

export type AdminSubscriptionAction = 'grant_pro' | 'revoke_pro' | 'restore_pro' | 'reset_quota';

export interface SubscriptionRecord {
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
  updated_at: string;
}

export class SubscriptionService {
  /**
   * Lấy hoặc tự động khởi tạo bản ghi subscription mặc định (Free 3 lượt)
   */
  public async getOrCreateSubscription(client: PoolClient, userId: string): Promise<SubscriptionRecord> {
    const existing = await client.query<SubscriptionRecord>(
      `SELECT * FROM user_subscriptions WHERE user_id = $1`,
      [userId]
    );
    if (existing.rows.length > 0) {
      return existing.rows[0];
    }

    const inserted = await client.query<SubscriptionRecord>(
      `INSERT INTO user_subscriptions (user_id, plan_type, status, grant_source, amount_vnd, free_audits_used, free_audits_limit)
       VALUES ($1, 'free', 'active', 'free_tier', 0, 0, 3)
       ON CONFLICT (user_id) DO UPDATE SET updated_at = user_subscriptions.updated_at
       RETURNING *`,
      [userId]
    );
    return inserted.rows[0];
  }

  /**
   * Kiểm tra gói Pro hoặc hạn mức 3 lượt miễn phí (chặn cứng từ lượt thứ 4)
   */
  public async checkAndConsumeAuditQuota(
    client: PoolClient,
    userId: string,
    role: string
  ): Promise<SubscriptionRecord> {
    if (role === 'super_admin') {
      return this.getOrCreateSubscription(client, userId);
    }

    await this.getOrCreateSubscription(client, userId);
    const locked = await client.query<SubscriptionRecord>(
      `SELECT * FROM user_subscriptions WHERE user_id = $1 FOR UPDATE`,
      [userId]
    );
    const sub = locked.rows[0];

    const isProActive =
      sub.plan_type === 'pro_yearly' &&
      sub.status === 'active' &&
      (!sub.expires_at || new Date(sub.expires_at) > new Date());

    if (isProActive) {
      return sub;
    }

    if (sub.free_audits_used >= sub.free_audits_limit) {
      throw new AppError(
        `Bạn đã sử dụng hết ${sub.free_audits_limit} lượt thẩm tra miễn phí. Vui lòng nâng cấp gói Pro (99.000đ/năm) để tiếp tục.`,
        402,
        'FREEMIUM_QUOTA_EXCEEDED'
      );
    }

    const updated = await client.query<SubscriptionRecord>(
      `UPDATE user_subscriptions
       SET free_audits_used = free_audits_used + 1, updated_at = CLOCK_TIMESTAMP()
       WHERE user_id = $1
       RETURNING *`,
      [userId]
    );
    return updated.rows[0];
  }

  /**
   * Tạo giao dịch thanh toán Sandbox VNPay / MoMo kèm chữ ký HMAC-SHA256
   */
  public async createCheckout(
    client: PoolClient,
    userId: string,
    gateway: PaymentGatewayType,
    returnUrl: string
  ) {
    if (gateway !== 'vnpay_sandbox' && gateway !== 'momo_sandbox') {
      throw new ValidationError('Cổng thanh toán không hợp lệ. Chỉ hỗ trợ vnpay_sandbox hoặc momo_sandbox.');
    }

    const amountVnd = 99000;
    const txnRef = `THUTRA_${Date.now()}_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const strategy = PaymentGatewayFactory.getStrategy(gateway);
    const checkout = strategy.createCheckout({
      txnRef,
      userId,
      amountVnd,
      orderInfo: 'Nang cap goi ThuTra Pro 1 nam (99.000 VND)',
      returnUrl: returnUrl || 'http://localhost:5173',
    });

    const inserted = await client.query(
      `INSERT INTO payment_transactions (user_id, txn_ref, gateway, amount_vnd, status, signature_hmac)
       VALUES ($1, $2, $3, $4, 'pending', $5)
       RETURNING *`,
      [userId, txnRef, gateway, amountVnd, checkout.signatureHmac]
    );

    return {
      transaction: inserted.rows[0],
      checkout,
    };
  }

  /**
   * Xác nhận thanh toán Sandbox & Tự động kích hoạt gói Pro
   * - Kiểm tra chữ ký HMAC-SHA256
   * - Chống xử lý trùng giao dịch (Idempotent)
   * - Chạy chung trong 1 Database Transaction
   */
  public async confirmSandboxPayment(user: UserContext, txnRef: string, signatureHmac: string) {
    if (!txnRef || !signatureHmac) {
      throw new ValidationError('Thiếu mã giao dịch (txnRef) hoặc chữ ký bảo mật (signatureHmac).');
    }

    return withUserContext(user, async (client) => {
      const txRes = await client.query(
        `SELECT * FROM payment_transactions WHERE txn_ref = $1 FOR UPDATE`,
        [txnRef]
      );
      if (txRes.rows.length === 0) {
        throw new NotFoundError('Không tìm thấy giao dịch thanh toán.');
      }

      const tx = txRes.rows[0];
      if (tx.user_id !== user.id) {
        throw new NotFoundError('Không tìm thấy giao dịch thanh toán.');
      }

      const strategy = PaymentGatewayFactory.getStrategy(tx.gateway as PaymentGatewayType);
      const isValidSig = strategy.verifySignature(
        tx.txn_ref,
        Number(tx.amount_vnd),
        tx.user_id,
        signatureHmac
      );
      if (!isValidSig) {
        throw new ForbiddenError('Chữ ký xác thực HMAC-SHA256 không hợp lệ.');
      }

      // Chống xử lý trùng giao dịch (Idempotent)
      if (tx.status === 'paid') {
        const currentSub = await this.getOrCreateSubscription(client, user.id);
        return {
          alreadyProcessed: true,
          transaction: tx,
          subscription: currentSub,
        };
      }

      const updatedTx = await client.query(
        `UPDATE payment_transactions
         SET status = 'paid',
             paid_at = CLOCK_TIMESTAMP(),
             gateway_response = jsonb_build_object('verified_hmac', true, 'sandbox_confirmed_at', CLOCK_TIMESTAMP()),
             updated_at = CLOCK_TIMESTAMP()
         WHERE id = $1
         RETURNING *`,
        [tx.id]
      );

      const updatedSub = await client.query<SubscriptionRecord>(
        `INSERT INTO user_subscriptions (
           user_id, plan_type, status, grant_source, amount_vnd, expires_at, last_action_reason
         )
         VALUES ($1, 'pro_yearly', 'active', 'payment_gateway', $2, CLOCK_TIMESTAMP() + INTERVAL '365 days', $3)
         ON CONFLICT (user_id) DO UPDATE SET
           plan_type = 'pro_yearly',
           status = 'active',
           grant_source = 'payment_gateway',
           amount_vnd = EXCLUDED.amount_vnd,
           expires_at = CLOCK_TIMESTAMP() + INTERVAL '365 days',
           last_action_reason = EXCLUDED.last_action_reason,
           updated_at = CLOCK_TIMESTAMP()
         RETURNING *`,
        [user.id, Number(tx.amount_vnd), `Thanh toán thành công qua ${tx.gateway} (${tx.txn_ref})`]
      );

      return {
        alreadyProcessed: false,
        transaction: updatedTx.rows[0],
        subscription: updatedSub.rows[0],
      };
    });
  }

  /**
   * [Super Admin] Lấy danh sách người dùng kèm trạng thái gói Pro/Free
   */
  public async listAllSubscriptions(client: PoolClient) {
    const res = await client.query(`
      SELECT
        u.id AS user_id,
        u.email,
        u.full_name,
        u.role,
        COALESCE(s.plan_type, 'free') AS plan_type,
        COALESCE(s.status, 'active') AS status,
        COALESCE(s.grant_source, 'free_tier') AS grant_source,
        COALESCE(s.amount_vnd, 0) AS amount_vnd,
        COALESCE(s.free_audits_used, 0) AS free_audits_used,
        COALESCE(s.free_audits_limit, 3) AS free_audits_limit,
        s.expires_at,
        s.last_action_reason,
        s.updated_at
      FROM users u
      LEFT JOIN user_subscriptions s ON s.user_id = u.id
      ORDER BY u.created_at ASC
    `);
    return res.rows;
  }

  /**
   * [Super Admin] Quản lý gói Pro / Reset lượt dùng với 4 ràng buộc an toàn:
   * 1. Không tự thao tác trên chính tài khoản của mình
   * 2. Phân tách admin_grant (0đ) với payment_gateway (99.000đ)
   * 3. Revoke chỉ đổi status='revoked', giữ nguyên expires_at gốc để hỗ trợ Restore
   * 4. Bắt buộc lý do & ghi audit_logs đầy đủ trạng thái trước/sau
   */
  public async adminManageSubscription(
    adminUser: UserContext,
    targetUserId: string,
    action: AdminSubscriptionAction,
    reason: string,
    clientIp?: string
  ) {
    // Ràng buộc 1: Không cho tự thao tác trên chính tài khoản của mình
    if (adminUser.id === targetUserId) {
      throw new ForbiddenError(
        'Không thể tự thực hiện bật/tắt gói Pro hoặc reset lượt dùng trên chính tài khoản của bạn.'
      );
    }

    // Ràng buộc 4: Bắt buộc nhập lý do
    const trimmedReason = (reason || '').trim();
    if (trimmedReason.length < 3) {
      throw new ValidationError('Bắt buộc phải nhập lý do rõ ràng (ít nhất 3 ký tự) trước khi thực hiện.');
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `SELECT set_config('app.current_user_id', $1, true),
                set_config('app.current_user_role', $2, true);`,
        [adminUser.id, adminUser.role]
      );

      const userRes = await client.query(
        `SELECT id, email, full_name, cccd, mst FROM users WHERE id = $1`,
        [targetUserId]
      );
      if (userRes.rows.length === 0) {
        throw new NotFoundError('Không tìm thấy tài khoản người dùng mục tiêu.');
      }
      const targetUser = userRes.rows[0];

      await this.getOrCreateSubscription(client, targetUserId);
      const subRes = await client.query<SubscriptionRecord>(
        `SELECT * FROM user_subscriptions WHERE user_id = $1 FOR UPDATE`,
        [targetUserId]
      );
      const prevSub = subRes.rows[0];

      let updatedSub: SubscriptionRecord;

      if (action === 'grant_pro') {
        // Ràng buộc 2: admin_grant có amount_vnd = 0, tách biệt hoàn toàn với payment_gateway (99.000đ)
        const r = await client.query<SubscriptionRecord>(
          `UPDATE user_subscriptions
           SET plan_type = 'pro_yearly',
               status = 'active',
               grant_source = 'admin_grant',
               amount_vnd = 0,
               expires_at = CLOCK_TIMESTAMP() + INTERVAL '365 days',
               last_action_reason = $2,
               updated_by = $3,
               updated_at = CLOCK_TIMESTAMP()
           WHERE user_id = $1
           RETURNING *`,
          [targetUserId, trimmedReason, adminUser.id]
        );
        updatedSub = r.rows[0];
      } else if (action === 'revoke_pro') {
        if (prevSub.plan_type !== 'pro_yearly') {
          throw new ValidationError('Tài khoản này chưa ở gói Pro nên không thể thu hồi.');
        }
        // Ràng buộc 3: Chỉ đổi status sang revoked và giữ nguyên expires_at gốc
        const r = await client.query<SubscriptionRecord>(
          `UPDATE user_subscriptions
           SET status = 'revoked',
               last_action_reason = $2,
               updated_by = $3,
               updated_at = CLOCK_TIMESTAMP()
           WHERE user_id = $1
           RETURNING *`,
          [targetUserId, trimmedReason, adminUser.id]
        );
        updatedSub = r.rows[0];
      } else if (action === 'restore_pro') {
        // Ràng buộc 3: Khôi phục lại đúng hạn expires_at cũ
        if (prevSub.status !== 'revoked') {
          throw new ValidationError('Chỉ có thể khôi phục tài khoản đang ở trạng thái revoked.');
        }
        if (!prevSub.expires_at || new Date(prevSub.expires_at) <= new Date()) {
          throw new ValidationError('Gói Pro trước đây đã hết hạn, không thể khôi phục. Vui lòng cấp mới.');
        }
        const r = await client.query<SubscriptionRecord>(
          `UPDATE user_subscriptions
           SET status = 'active',
               last_action_reason = $2,
               updated_by = $3,
               updated_at = CLOCK_TIMESTAMP()
           WHERE user_id = $1
           RETURNING *`,
          [targetUserId, trimmedReason, adminUser.id]
        );
        updatedSub = r.rows[0];
      } else if (action === 'reset_quota') {
        const r = await client.query<SubscriptionRecord>(
          `UPDATE user_subscriptions
           SET free_audits_used = 0,
               last_action_reason = $2,
               updated_by = $3,
               updated_at = CLOCK_TIMESTAMP()
           WHERE user_id = $1
           RETURNING *`,
          [targetUserId, trimmedReason, adminUser.id]
        );
        updatedSub = r.rows[0];
      } else {
        throw new ValidationError('Hành động quản trị gói không hợp lệ.');
      }

      // Ràng buộc 4: Ghi audit_logs đầy đủ
      const auditDetail = {
        admin_id: adminUser.id,
        admin_email: adminUser.email,
        target_user_id: targetUserId,
        target_email: targetUser.email,
        action,
        previous_state: {
          plan_type: prevSub.plan_type,
          status: prevSub.status,
          grant_source: prevSub.grant_source,
          amount_vnd: prevSub.amount_vnd,
          free_audits_used: prevSub.free_audits_used,
          expires_at: prevSub.expires_at,
        },
        new_state: {
          plan_type: updatedSub.plan_type,
          status: updatedSub.status,
          grant_source: updatedSub.grant_source,
          amount_vnd: updatedSub.amount_vnd,
          free_audits_used: updatedSub.free_audits_used,
          expires_at: updatedSub.expires_at,
        },
        reason: trimmedReason,
        timestamp: new Date().toISOString(),
      };

      await client.query(
        `INSERT INTO audit_logs (
           user_id, operator, purpose, action_type, masked_cccd, masked_mst,
           triggered_rules, violation_details, minimization_status, client_ip
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 'Tuân thủ 100%', $9)`,
        [
          targetUserId,
          adminUser.email || adminUser.id,
          trimmedReason,
          `SUBSCRIPTION_${action.toUpperCase()}`,
          targetUser.cccd || '000000000000',
          targetUser.mst || '0000000000',
          [],
          JSON.stringify(auditDetail),
          clientIp || null,
        ]
      );

      await client.query('COMMIT');
      return updatedSub;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
}

export const subscriptionService = new SubscriptionService();
