import type { Request, Response, NextFunction } from 'express';
import { withUserContext } from '../config/database';
import { UnauthorizedError, ValidationError, NotFoundError } from '../errors/app-error';
import { notificationRepository } from '../repositories/notification.repository';
import { deadlineAlertService } from '../services/deadline-alert.service';
import { tokenService } from '../services/token.service';
import type { ApiResponse } from '../types/api.types';

export class NotificationController {
  public async getDeadlineStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user || !req.dbClient) {
        throw new UnauthorizedError('Yêu cầu xác thực người dùng.');
      }

      const rawTaxYear = req.query.taxYear;
      let parsedTaxYear: number | undefined;
      if (rawTaxYear !== undefined && rawTaxYear !== '') {
        const candidate = Number(rawTaxYear);
        if (!Number.isInteger(candidate) || candidate < 2000 || candidate > 2100) {
          throw new ValidationError('Tham số taxYear không hợp lệ.');
        }
        parsedTaxYear = candidate;
      }

      const status = await deadlineAlertService.getDeadlineStatus(
        req.dbClient,
        req.user.id,
        parsedTaxYear
      );

      const response: ApiResponse<typeof status> = {
        success: true,
        statusCode: 200,
        message: 'Lấy trạng thái thời hạn quyết toán thuế thành công.',
        data: status,
        timestamp: new Date().toISOString(),
      };

      res.status(200).json(response);
    } catch (error) {
      next(error);
    }
  }

  public async listNotifications(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user || !req.dbClient) {
        throw new UnauthorizedError('Yêu cầu xác thực người dùng.');
      }

      const [items, unreadCount] = await Promise.all([
        notificationRepository.listByUserId(req.dbClient, req.user.id, 50),
        notificationRepository.countUnreadByUserId(req.dbClient, req.user.id),
      ]);

      const response: ApiResponse<{ items: typeof items; unreadCount: number }> = {
        success: true,
        statusCode: 200,
        message: 'Lấy danh sách thông báo thành công.',
        data: { items, unreadCount },
        timestamp: new Date().toISOString(),
      };

      res.status(200).json(response);
    } catch (error) {
      next(error);
    }
  }

  public async markAsRead(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user || !req.dbClient) {
        throw new UnauthorizedError('Yêu cầu xác thực người dùng.');
      }

      const notificationId = String(req.params.id || '').trim();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(notificationId)) {
        throw new ValidationError('Mã thông báo không hợp lệ.');
      }

      const updated = await notificationRepository.markAsRead(
        req.dbClient,
        req.user.id,
        notificationId
      );

      if (!updated) {
        throw new NotFoundError('Không tìm thấy thông báo cần cập nhật.');
      }

      const response: ApiResponse<typeof updated> = {
        success: true,
        statusCode: 200,
        message: 'Đã đánh dấu thông báo đã đọc.',
        data: updated,
        timestamp: new Date().toISOString(),
      };

      res.status(200).json(response);
    } catch (error) {
      next(error);
    }
  }

  public async markAllAsRead(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user || !req.dbClient) {
        throw new UnauthorizedError('Yêu cầu xác thực người dùng.');
      }

      const updatedCount = await notificationRepository.markAllAsRead(req.dbClient, req.user.id);

      const response: ApiResponse<{ updatedCount: number }> = {
        success: true,
        statusCode: 200,
        message: 'Đã đánh dấu tất cả thông báo là đã đọc.',
        data: { updatedCount },
        timestamp: new Date().toISOString(),
      };

      res.status(200).json(response);
    } catch (error) {
      next(error);
    }
  }

  public async stream(req: Request, res: Response): Promise<void> {
    const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const authHeader = req.headers.authorization;
    const headerToken =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const rawToken = queryToken || headerToken;

    if (!rawToken) {
      res.status(401).json({
        success: false,
        statusCode: 401,
        message: 'Thiếu token xác thực cho luồng SSE.',
      });
      return;
    }

    let decoded;
    try {
      decoded = tokenService.verifyAccessToken(rawToken);
    } catch {
      res.status(401).json({
        success: false,
        statusCode: 401,
        message: 'Token xác thực không hợp lệ hoặc đã hết hạn.',
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const userId = decoded.userId;
    deadlineAlertService.subscribeClient(userId, res);

    try {
      const initialDeadline = await withUserContext(
        { id: userId, email: decoded.email, role: decoded.role },
        async (client) => deadlineAlertService.getDeadlineStatus(client, userId)
      );
      res.write(
        `event: connected\ndata: ${JSON.stringify({
          serverTime: new Date().toISOString(),
          deadlineStatus: initialDeadline,
          upcomingDeadline: initialDeadline.upcomingDeadline,
        })}\n\n`
      );
    } catch {
      res.write(
        `event: connected\ndata: ${JSON.stringify({ serverTime: new Date().toISOString() })}\n\n`
      );
    }

    const heartbeatTimer = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keep-alive\n\n');
      }
    }, 15000);

    req.on('close', () => {
      clearInterval(heartbeatTimer);
      deadlineAlertService.unsubscribeClient(userId, res);
    });
  }
}

export const notificationController = new NotificationController();
