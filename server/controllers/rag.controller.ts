// ==============================================================================
// Tầng Điều khiển Kho Tri thức RAG Pháp luật (RAG Controller)
// Hệ thống: ThuTra TNCN - Giai đoạn 4.2
// ==============================================================================

import { Request, Response, NextFunction } from 'express';
import { ragService, RagDocumentConflictError } from '../services/rag.service';
import type { ApiResponse } from '../types/api.types';
import { ValidationError, UnauthorizedError } from '../errors/app-error';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseStringArrayField(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item ?? '').trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === '[]' || trimmed === 'null' || trimmed === 'undefined') {
      return [];
    }
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((item) => String(item ?? '').trim()).filter(Boolean);
        }
      } catch {
        // fallback sang tách chuỗi dấu phẩy bên dưới
      }
    }
    return trimmed
      .split(',')
      .map((item) => item.trim())
      .filter((item) => Boolean(item) && item !== 'null' && item !== 'undefined');
  }
  return [];
}

function parseOptionalYear(val: unknown): number | null {
  if (val === undefined || val === null) return null;
  if (typeof val === 'number') {
    return Number.isInteger(val) && val >= 1900 && val <= 2100 ? val : null;
  }
  const str = String(val).trim();
  if (!str || str === 'null' || str === 'undefined' || str === 'NaN') {
    return null;
  }
  const num = Number(str);
  return Number.isInteger(num) && num >= 1900 && num <= 2100 ? num : null;
}

function parseOptionalPageNumber(val: unknown): number | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val === 'number') {
    return Number.isInteger(val) && val >= 1 && val <= 100000 ? val : undefined;
  }
  const str = String(val).trim();
  if (!str || str === 'null' || str === 'undefined' || str === 'NaN') {
    return undefined;
  }
  const num = Number(str);
  return Number.isInteger(num) && num >= 1 && num <= 100000 ? num : undefined;
}

function parseBooleanFlag(val: unknown, defaultValue: boolean = true): boolean {
  if (val === undefined || val === null) return defaultValue;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  const normalized = String(val).trim().toLowerCase();
  if (!normalized || normalized === 'null' || normalized === 'undefined') {
    return defaultValue;
  }
  if (normalized === 'false' || normalized === '0' || normalized === 'no') {
    return false;
  }
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') {
    return true;
  }
  return defaultValue;
}

export class RagController {
  /**
   * Endpoint: GET /api/admin/rag/documents
   * Lấy danh sách văn bản trong kho tri thức kèm số lượng chunks
   */
  public async getDocuments(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Phiên xác thực không tồn tại.');
      }
      if (!req.dbClient) {
        throw new Error('Database Session Client không được khởi tạo.');
      }

      const docs = await ragService.getDocuments(req.dbClient);

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');

      const response: ApiResponse = {
        success: true,
        statusCode: 200,
        message: 'Lấy danh mục văn bản tri thức RAG thành công.',
        data: docs,
        timestamp: new Date().toISOString(),
      };

      res.status(200).json(response);
    } catch (error) {
      next(error);
    }
  }

  public async preview(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Phiên xác thực không tồn tại.');
      }
      if (!req.file) {
        throw new ValidationError('Vui lòng chọn tệp văn bản pháp quy để phân tích.');
      }

      const previewResult = await ragService.previewDocument({
        fileBuffer: req.file.buffer,
        mimeType: req.file.mimetype,
        fileName: Buffer.from(req.file.originalname, 'latin1').toString('utf8'),
        userContext: req.user,
        ocrStartPage: parseOptionalPageNumber(req.body?.ocrStartPage),
        ocrEndPage: parseOptionalPageNumber(req.body?.ocrEndPage),
      });

      const response: ApiResponse = {
        success: true,
        statusCode: 200,
        message: 'Phân tích tiền kiểm văn bản pháp luật thành công.',
        data: previewResult,
        timestamp: new Date().toISOString(),
      };

      res.status(200).json(response);
    } catch (error) {
      next(error);
    }
  }

  public async upload(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Phiên xác thực không tồn tại.');
      }
      if (!req.file) {
        throw new ValidationError('Vui lòng chọn tệp văn bản pháp quy để tải lên.');
      }

      const options = {
        fileBuffer: req.file.buffer,
        mimeType: req.file.mimetype,
        fileName: Buffer.from(req.file.originalname, 'latin1').toString('utf8'),
        code: typeof req.body?.code === 'string' ? req.body.code.trim() : undefined,
        title: typeof req.body?.title === 'string' ? req.body.title.trim() : undefined,
        category: typeof req.body?.category === 'string' ? req.body.category.trim() : undefined,
        userId: req.user.id,
        userContext: req.user,
        effectiveFromYear: parseOptionalYear(req.body?.effectiveFromYear),
        effectiveToYear: parseOptionalYear(req.body?.effectiveToYear),
        isActive: parseBooleanFlag(req.body?.isActive, true),
        replacedDocumentCodes: parseStringArrayField(req.body?.replacedDocumentCodes),
        deactivateDocumentIds: parseStringArrayField(req.body?.deactivateDocumentIds).filter((id) =>
          UUID_REGEX.test(id)
        ),
        conflictMode:
          typeof req.body?.conflictMode === 'string' &&
          req.body.conflictMode.trim().toLowerCase() === 'overwrite'
            ? ('overwrite' as const)
            : ('reject' as const),
        ocrStartPage: parseOptionalPageNumber(req.body?.ocrStartPage),
        ocrEndPage: parseOptionalPageNumber(req.body?.ocrEndPage),
      };

      const result = await ragService.ingestDocument(options);

      const responseMessage =
        result.degradedChunksCount > 0
          ? `Đã ${result.wasUpdated ? 'cập nhật' : 'nạp'} ${result.chunksCount} phân đoạn cho "${result.code}" nhưng có ${result.degradedChunksCount} phân đoạn dùng vector dự phòng (Degraded).`
          : result.wasUpdated
            ? `Đã cập nhật đè lên văn bản có sẵn mã "${result.code}" (${result.chunksCount} phân đoạn).`
            : `Đã nạp và sinh vector thành công cho ${result.chunksCount} phân đoạn văn bản.`;

      const response: ApiResponse = {
        success: true,
        statusCode: 201,
        message: responseMessage,
        data: result,
        timestamp: new Date().toISOString(),
      };

      res.status(201).json(response);
    } catch (error) {
      if (error instanceof RagDocumentConflictError) {
        res.status(409).json({
          success: false,
          statusCode: 409,
          message: error.message,
          errorCode: error.errorCode,
          data: error.conflictPayload,
          timestamp: new Date().toISOString(),
        });
        return;
      }
      console.error('[RagController.upload Error]:', error);
      next(error);
    }
  }

  /**
   * Endpoint: PATCH /api/admin/rag/documents/:id/status
   * Cập nhật nhanh trạng thái hiệu lực và mốc năm áp dụng
   */
  public async updateStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Phiên xác thực không tồn tại.');
      }
      if (!req.dbClient) {
        throw new Error('Database Session Client không được khởi tạo.');
      }

      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const { isActive, effectiveFromYear, effectiveToYear } = req.body || {};

      const updated = await ragService.updateDocumentStatus(
        id,
        {
          isActive: isActive !== undefined ? parseBooleanFlag(isActive, true) : undefined,
          effectiveFromYear:
            effectiveFromYear !== undefined ? parseOptionalYear(effectiveFromYear) : undefined,
          effectiveToYear:
            effectiveToYear !== undefined ? parseOptionalYear(effectiveToYear) : undefined,
        },
        req.dbClient
      );

      const response: ApiResponse = {
        success: true,
        statusCode: 200,
        message: `Đã cập nhật trạng thái hiệu lực văn bản thành công.`,
        data: updated,
        timestamp: new Date().toISOString(),
      };

      res.status(200).json(response);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Endpoint: DELETE /api/admin/rag/documents/:id
   * Xóa văn bản pháp luật và cascade xóa toàn bộ chunks
   */
  public async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Phiên xác thực không tồn tại.');
      }
      if (!req.dbClient) {
        throw new Error('Database Session Client không được khởi tạo.');
      }

      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      await ragService.deleteDocument(id, req.dbClient);

      const response: ApiResponse = {
        success: true,
        statusCode: 200,
        message: 'Đã xóa văn bản pháp lý và toàn bộ vector liên quan thành công.',
        data: { id },
        timestamp: new Date().toISOString(),
      };

      res.status(200).json(response);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Endpoint: POST /api/admin/rag/query
   * Thử nghiệm truy vấn vector ngữ nghĩa (Semantic Search Playground)
   */
  public async repair(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Phiên xác thực không tồn tại.');
      }
      if (!req.dbClient) {
        throw new Error('Database Session Client không được khởi tạo.');
      }

      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      if (!id || !UUID_REGEX.test(id)) {
        throw new ValidationError('Mã tài liệu (id) không hợp lệ.');
      }

      const result = await ragService.repairDegradedDocumentEmbeddings(id, req.dbClient);
      const response: ApiResponse = {
        success: true,
        statusCode: 200,
        message:
          result.remainingDegraded === 0
            ? `Đã phục hồi thành công ${result.repairedCount} phân đoạn cho "${result.code}" (trạng thái Ready).`
            : `Đã phục hồi ${result.repairedCount}/${result.brokenDetected} phân đoạn cho "${result.code}", còn ${result.remainingDegraded} phân đoạn chưa nhúng được.`,
        data: result,
        timestamp: new Date().toISOString(),
      };

      res.status(200).json(response);
    } catch (error) {
      next(error);
    }
  }

  public async query(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Phiên xác thực không tồn tại.');
      }
      if (!req.dbClient) {
        throw new Error('Database Session Client không được khởi tạo.');
      }

      const { query, taxYear } = req.body;
      if (!query || typeof query !== 'string' || !query.trim()) {
        throw new ValidationError('Nội dung câu hỏi truy vấn không được để trống.');
      }

      const parsedTaxYear =
        taxYear !== undefined && taxYear !== null && taxYear !== '' && !isNaN(Number(taxYear))
          ? Number(taxYear)
          : undefined;

      const results = await ragService.searchSimilarChunks(query.trim(), 3, parsedTaxYear, req.dbClient);

      const response: ApiResponse = {
        success: true,
        statusCode: 200,
        message: 'Truy vấn vector ngữ nghĩa RAG thành công.',
        data: results,
        timestamp: new Date().toISOString(),
      };

      res.status(200).json(response);
    } catch (error) {
      next(error);
    }
  }
}

export const ragController = new RagController();

