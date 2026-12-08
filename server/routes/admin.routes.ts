// ==============================================================================
// Định tuyến Endpoint Quản trị Hệ thống & Kiểm toán (Admin Routes)
// Hệ thống: ThuTra TNCN - Giai đoạn 4.2
// ==============================================================================

import { Router, Request, Response, NextFunction } from 'express';
import { adminController } from '../controllers/admin.controller';
import { ragRouter } from './rag.routes';
import { authMiddleware, requireRoles } from '../middlewares/auth.middleware';
import { dbSessionMiddleware } from '../middlewares/db-session.middleware';
import { subscriptionService, AdminSubscriptionAction } from '../services/subscription.service';

const router = Router();

// Gắn nhánh router Kho tri thức RAG (/api/admin/rag)
router.use('/rag', ragRouter);

/**
 * @route   GET /api/admin/rules
 * @desc    Lấy danh sách toàn bộ quy tắc thẩm tra kèm trạng thái và căn cứ pháp lý
 * @access  Private (admin_manager, super_admin)
 */
router.get(
  '/rules',
  authMiddleware,
  requireRoles('admin_manager', 'super_admin'),
  dbSessionMiddleware,
  adminController.getRules
);

/**
 * @route   GET /api/admin/rules/:id
 * @desc    Xem chi tiết cấu hình và ngưỡng kiểm tra của 1 quy tắc theo ID hoặc Code
 * @access  Private (admin_manager, super_admin)
 */
router.get(
  '/rules/:id',
  authMiddleware,
  requireRoles('admin_manager', 'super_admin'),
  dbSessionMiddleware,
  adminController.getRuleById
);

/**
 * @route   PUT /api/admin/rules/:id
 * @desc    Cập nhật quy tắc thẩm tra, tự động tăng version và ghi bản ghi vào tax_rule_history
 * @access  Private (super_admin)
 */
router.put(
  '/rules/:id',
  authMiddleware,
  requireRoles('super_admin'),
  dbSessionMiddleware,
  adminController.updateRule
);

/**
 * @route   GET /api/admin/audit-logs
 * @desc    Lấy danh sách nhật ký kiểm toán hệ thống có phân trang và che mờ dữ liệu Nghị định 13
 * @access  Private (admin_manager, super_admin)
 */
router.get(
  '/audit-logs',
  authMiddleware,
  requireRoles('admin_manager', 'super_admin'),
  dbSessionMiddleware,
  adminController.getAuditLogs
);

/**
 * @route   GET /api/admin/subscriptions
 * @desc    [Super Admin] Xem danh sách trạng thái gói Pro/Free của người dùng
 */
router.get(
  '/subscriptions',
  authMiddleware,
  requireRoles('super_admin'),
  dbSessionMiddleware,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const list = await subscriptionService.listAllSubscriptions(req.dbClient!);
      res.status(200).json({ success: true, statusCode: 200, data: list });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @route   POST /api/admin/subscriptions/:userId/manage
 * @desc    [Super Admin] Bật/tắt Pro, khôi phục Pro hoặc reset lượt dùng (tuân thủ 4 ràng buộc an toàn)
 */
router.post(
  '/subscriptions/:userId/manage',
  authMiddleware,
  requireRoles('super_admin'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { userId } = req.params;
      const { action, reason } = req.body as { action: AdminSubscriptionAction; reason: string };
      const updated = await subscriptionService.adminManageSubscription(
        req.user!,
        userId as string,
        action,
        reason,
        req.ip
      );
      res.status(200).json({
        success: true,
        statusCode: 200,
        message: 'Đã cập nhật trạng thái gói người dùng và ghi nhật ký kiểm toán.',
        data: updated,
      });
    } catch (err) {
      next(err);
    }
  }
);

export const adminRouter = router;
