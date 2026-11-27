// ==============================================================================
// Middleware Giới hạn Tần suất Yêu cầu API (Rate Limiting Middleware)
// Hệ thống: ThuTra TNCN
// ==============================================================================

import { Request, Response, NextFunction } from 'express';

interface RateLimitOptions {
  windowMs: number;
  max: number;
  message: string;
}

interface ClientRecord {
  count: number;
  resetTime: number;
}

export function createRateLimiter(options: RateLimitOptions) {
  const { windowMs, max, message } = options;
  const clients = new Map<string, ClientRecord>();

  // Dọn dẹp định kỳ các bản ghi đã hết hạn mỗi 5 phút
  setInterval(() => {
    const now = Date.now();
    for (const [ip, record] of clients.entries()) {
      if (now > record.resetTime) {
        clients.delete(ip);
      }
    }
  }, 5 * 60 * 1000).unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    // Bỏ qua rate limit trong môi trường test tự động
    if (process.env.NODE_ENV === 'test') {
      return next();
    }

    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    let record = clients.get(ip);

    if (!record || now > record.resetTime) {
      record = {
        count: 1,
        resetTime: now + windowMs,
      };
      clients.set(ip, record);
    } else {
      record.count += 1;
    }

    const remaining = Math.max(0, max - record.count);
    const resetSeconds = Math.ceil((record.resetTime - now) / 1000);

    res.setHeader('RateLimit-Limit', max);
    res.setHeader('RateLimit-Remaining', remaining);
    res.setHeader('RateLimit-Reset', resetSeconds);

    if (record.count > max) {
      res.setHeader('Retry-After', resetSeconds);
      res.status(429).json({
        success: false,
        statusCode: 429,
        message,
        retryAfterSeconds: resetSeconds,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    next();
  };
}

// 1. Giới hạn tần suất cho phân hệ xác thực: tối đa 25 request / 15 phút mỗi IP
export const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: 'Quá nhiều yêu cầu xác thực từ địa chỉ IP của bạn. Vui lòng thử lại sau 15 phút.',
});

// 2. Giới hạn tần suất cho phân hệ Chatbot AI: tối đa 30 request / 1 phút mỗi IP
export const chatRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  message: 'Bạn đang gửi câu hỏi quá nhanh. Vui lòng chờ giây lát trước khi tiếp tục.',
});
