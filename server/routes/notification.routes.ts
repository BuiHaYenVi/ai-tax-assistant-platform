import { Router } from 'express';
import { notificationController } from '../controllers/notification.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { dbSessionMiddleware } from '../middlewares/db-session.middleware';

const router = Router();

router.get('/stream', (req, res) => notificationController.stream(req, res));

router.get(
  '/deadline-status',
  authMiddleware,
  dbSessionMiddleware,
  (req, res, next) => notificationController.getDeadlineStatus(req, res, next)
);

router.get(
  '/',
  authMiddleware,
  dbSessionMiddleware,
  (req, res, next) => notificationController.listNotifications(req, res, next)
);

router.patch(
  '/read-all',
  authMiddleware,
  dbSessionMiddleware,
  (req, res, next) => notificationController.markAllAsRead(req, res, next)
);

router.patch(
  '/:id/read',
  authMiddleware,
  dbSessionMiddleware,
  (req, res, next) => notificationController.markAsRead(req, res, next)
);

export const notificationRouter = router;
