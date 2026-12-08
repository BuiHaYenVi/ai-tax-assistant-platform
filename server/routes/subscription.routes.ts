// ==============================================================================
// Định tuyến API Gói Freemium & Thanh toán Sandbox VNPay / MoMo
// Hệ thống: ThuTra TNCN
// ==============================================================================

import { Router, Request, Response, NextFunction } from 'express';
import { authMiddleware } from '../middlewares/auth.middleware';
import { dbSessionMiddleware } from '../middlewares/db-session.middleware';
import { subscriptionService } from '../services/subscription.service';

const router = Router();

/**
 * @route   GET /api/subscriptions/me
 * @desc    Lấy thông tin gói hiện tại (Free 3 lượt / Pro 99.000đ/năm) và lịch sử giao dịch
 */
router.get(
  '/me',
  authMiddleware,
  dbSessionMiddleware,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = req.dbClient!;
      const userId = req.user!.id;
      const subscription = await subscriptionService.getOrCreateSubscription(client, userId);
      const txRes = await client.query(
        `SELECT id, txn_ref, gateway, amount_vnd, status, paid_at, created_at
         FROM payment_transactions
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 10`,
        [userId]
      );

      res.status(200).json({
        success: true,
        statusCode: 200,
        data: {
          subscription,
          transactions: txRes.rows,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @route   POST /api/subscriptions/checkout
 * @desc    Tạo giao dịch thanh toán Sandbox (VNPay / MoMo) kèm chữ ký HMAC-SHA256
 */
router.post(
  '/checkout',
  authMiddleware,
  dbSessionMiddleware,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { gateway, returnUrl } = req.body;
      const result = await subscriptionService.createCheckout(
        req.dbClient!,
        req.user!.id,
        gateway,
        returnUrl
      );

      res.status(201).json({
        success: true,
        statusCode: 201,
        message: 'Đã khởi tạo phiên thanh toán Sandbox thành công.',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @route   POST /api/subscriptions/sandbox-confirm
 * @desc    Xác nhận thanh toán Sandbox & tự động kích hoạt Pro (Idempotent, 1 Transaction)
 */
router.post(
  '/sandbox-confirm',
  authMiddleware,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { txnRef, signatureHmac } = req.body;
      const result = await subscriptionService.confirmSandboxPayment(
        req.user!,
        txnRef,
        signatureHmac
      );

      res.status(200).json({
        success: true,
        statusCode: 200,
        message: result.alreadyProcessed
          ? 'Giao dịch đã được xử lý trước đó (Idempotent).'
          : 'Thanh toán thành công! Tài khoản đã được nâng cấp lên gói Pro (1 năm).',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
);

export const subscriptionRouter = router;
