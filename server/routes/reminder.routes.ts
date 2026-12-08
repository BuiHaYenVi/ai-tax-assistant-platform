// ==============================================================================
// Định tuyến API Cảnh báo Deadline Quyết toán (31/3 & 30/4)
// Hệ thống: ThuTra TNCN
// ==============================================================================

import { Router, Request, Response, NextFunction } from 'express';
import { authMiddleware } from '../middlewares/auth.middleware';
import { dbSessionMiddleware } from '../middlewares/db-session.middleware';
import { deadlineReminderService } from '../services/reminder.service';

const router = Router();

router.get(
  '/',
  authMiddleware,
  dbSessionMiddleware,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const reminders = await deadlineReminderService.getAndSyncUserReminders(
        req.dbClient!,
        req.user!.id
      );
      res.status(200).json({
        success: true,
        statusCode: 200,
        data: reminders,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:id/read',
  authMiddleware,
  dbSessionMiddleware,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await deadlineReminderService.markAsRead(req.dbClient!, req.user!.id, req.params.id as string);
      res.status(200).json({ success: true, statusCode: 200, message: 'Đã đánh dấu đã đọc.' });
    } catch (err) {
      next(err);
    }
  }
);

export const reminderRouter = router;
