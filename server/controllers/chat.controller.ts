// ==============================================================================
// Tầng Điều khiển Trợ lý AI Thuế (Tax Chat AI Controller)
// Hệ thống: ThuTra TNCN
// ==============================================================================

import { Request, Response, NextFunction } from 'express';
import { taxBotService } from '../services/tax-bot.service';
import type { ApiResponse } from '../types/api.types';
import { BadRequestError } from '../errors/app-error';

export class ChatController {
  /**
   * Endpoint: POST /api/chat/ask
   * Nhận câu hỏi và ngữ cảnh hội thoại, trả về tư vấn thuế từ Trợ lý AI ThuTra
   * Tự động lưu trữ lịch sử vào CSDL nếu người dùng đã đăng nhập
   */
  public async ask(req: Request, res: Response, next: NextFunction): Promise<void> {
    const startTime = Date.now();
    try {
      const { message, history, taxYear } = req.body;
      const userId = req.user?.id;
      const parsedTaxYear =
        typeof taxYear === 'number' && Number.isInteger(taxYear)
          ? taxYear
          : typeof taxYear === 'string' && /^\d{4}$/.test(taxYear.trim())
            ? Number(taxYear.trim())
            : undefined;

      if (!message || typeof message !== 'string' || !message.trim()) {
        throw new BadRequestError('Vui lòng cung cấp nội dung câu hỏi.');
      }

      console.log(`[ChatPerf] T0: Nhận request POST /api/chat/ask`);
      const result = await taxBotService.askAndPersist(
        userId,
        message.trim(),
        Array.isArray(history) ? history : [],
        startTime,
        parsedTaxYear
      );

      const response: ApiResponse<{
        reply: string;
        conversationId: string | null;
        legalReferences: string[];
      }> = {
        success: true,
        statusCode: 200,
        message: 'Trợ lý AI đã trả lời thành công.',
        data: result,
        timestamp: new Date().toISOString(),
      };

      res.status(200).json(response);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Endpoint: POST /api/chat/stream
   * Stream câu trả lời của Trợ lý AI ThuTra theo chuẩn Server-Sent Events (SSE)
   * Tự động lưu lịch sử vào CSDL và giải phóng tài nguyên khi ngắt kết nối
   */
  public async stream(req: Request, res: Response, next: NextFunction): Promise<void> {
    const startTime = Date.now();
    try {
      const { message, history, taxYear } = req.body;
      const userId = req.user?.id;
      const parsedTaxYear =
        typeof taxYear === 'number' && Number.isInteger(taxYear)
          ? taxYear
          : typeof taxYear === 'string' && /^\d{4}$/.test(taxYear.trim())
            ? Number(taxYear.trim())
            : undefined;

      if (!message || typeof message !== 'string' || !message.trim()) {
        res.status(400).json({
          success: false,
          statusCode: 400,
          message: 'Vui lòng cung cấp nội dung câu hỏi.',
        });
        return;
      }

      // 1. Thiết lập Header chuẩn SSE và vô hiệu hóa buffering
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('Content-Encoding', 'none');
      res.flushHeaders?.();

      let isClosed = false;
      // Trong HTTP POST streaming, sự kiện 'close' trên request stream (IncomingMessage) 
      // sẽ phát ngay khi request body hoàn tất upload. Ta phải lắng nghe trên response (res.on('close'))
      // và chỉ coi là client ngắt kết nối nếu res chưa kết thúc (writableEnded === false).
      res.on('close', () => {
        if (!res.writableEnded) {
          isClosed = true;
        }
      });

      const sendEvent = (payload: any) => {
        if (!isClosed && !res.writableEnded) {
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
          if (typeof (res as any).flush === 'function') {
            (res as any).flush();
          }
        }
      };

      console.log(`[ChatPerf] T0: Nhận request POST /api/chat/stream, thiết lập SSE headers (+${Date.now() - startTime}ms)`);
      // Gửi event khởi tạo ngay lập tức để thông báo kết nối SSE đã sẵn sàng
      sendEvent({ type: 'init' });

      // Gửi heartbeat định kỳ 15s để giữ kết nối ổn định qua mọi proxy/trình duyệt
      const heartbeatInterval = setInterval(() => {
        if (!isClosed && !res.writableEnded) {
          res.write(': keep-alive\n\n');
        } else {
          clearInterval(heartbeatInterval);
        }
      }, 15000);

      try {
        // 2. Chạy luồng Stream từ TaxBotService
        const result = await taxBotService.askStreamAndPersist(
          userId,
          message.trim(),
          Array.isArray(history) ? history : [],
          (chunkText: string) => {
            sendEvent({ type: 'chunk', content: chunkText });
          },
          () => isClosed,
          startTime,
          parsedTaxYear
        );

        // 3. Gửi sự kiện done chứa kết quả hoàn chỉnh và căn cứ pháp lý
        sendEvent({
          type: 'done',
          reply: result.reply,
          conversationId: result.conversationId,
          legalReferences: result.legalReferences,
        });
      } finally {
        clearInterval(heartbeatInterval);
      }

      // 4. Gửi tín hiệu kết thúc chuẩn SSE và đóng kết nối HTTP
      if (!res.writableEnded) {
        if (!isClosed) {
          res.write('data: [DONE]\n\n');
        }
        res.end();
      }
    } catch (error: any) {
      if (!res.headersSent) {
        next(error);
      } else if (!res.writableEnded) {
        res.write(
          `data: ${JSON.stringify({
            type: 'error',
            message: error?.message || 'Có lỗi xảy ra trong quá trình xử lý luồng stream.',
          })}\n\n`
        );
        res.write('data: [DONE]\n\n');
        res.end();
      }
    }
  }

  /**
   * Endpoint: GET /api/chat/history
   * Tải lại lịch sử tin nhắn của phiên hội thoại gần nhất
   */
  public async getHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id;

      if (!userId) {
        const response: ApiResponse<{ conversationId: string | null; messages: any[] }> = {
          success: true,
          statusCode: 200,
          message: 'Chế độ khách (chưa đăng nhập), không có lịch sử lưu trên máy chủ.',
          data: { conversationId: null, messages: [] },
          timestamp: new Date().toISOString(),
        };
        res.status(200).json(response);
        return;
      }

      const data = await taxBotService.getHistory(userId);

      const response: ApiResponse<typeof data> = {
        success: true,
        statusCode: 200,
        message: 'Lấy lịch sử hội thoại thành công.',
        data,
        timestamp: new Date().toISOString(),
      };

      res.status(200).json(response);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Endpoint: POST /api/chat/reset
   * Tạo phiên hội thoại mới khi người dùng bấm nút Làm mới
   */
  public async reset(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id;

      if (!userId) {
        const response: ApiResponse<{ conversationId: string | null }> = {
          success: true,
          statusCode: 200,
          message: 'Đã làm mới phiên hội thoại tạm thời (chế độ khách).',
          data: { conversationId: null },
          timestamp: new Date().toISOString(),
        };
        res.status(200).json(response);
        return;
      }

      const data = await taxBotService.resetSession(userId);

      const response: ApiResponse<typeof data> = {
        success: true,
        statusCode: 200,
        message: 'Đã khởi tạo phiên hội thoại mới thành công.',
        data,
        timestamp: new Date().toISOString(),
      };

      res.status(200).json(response);
    } catch (error) {
      next(error);
    }
  }
}

export const chatController = new ChatController();
