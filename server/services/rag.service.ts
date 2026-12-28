// ==============================================================================
// Dịch vụ Xử lý & Nạp Kho Tri thức RAG Pháp lý Thuế (RAG Service)
// Hệ thống: ThuTra TNCN - Giai đoạn 4.2
// ==============================================================================

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PoolClient } from 'pg';
import { withUserContext } from '../config/database';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { env } from '../config/env.config';
import { settingService } from './setting.service';
import { ValidationError, NotFoundError, AppError, ConflictError } from '../errors/app-error';
import type { UserContext } from '../types/auth.types';

export interface RagConflictPayload {
  conflictType: 'code' | 'content_hash';
  existingDocument: {
    id: string;
    code: string;
    title: string;
    effectiveFromYear: number | null;
    effectiveToYear: number | null;
    vectorStatus: string;
    chunksCount: number;
    uploadCount: number;
    isActive: boolean;
  };
}

export class RagDocumentConflictError extends ConflictError {
  public readonly conflictPayload: RagConflictPayload;

  constructor(message: string, conflictPayload: RagConflictPayload) {
    super(message, 'RAG_DOCUMENT_CONFLICT');
    this.conflictPayload = conflictPayload;
  }
}

export interface IngestDocumentOptions {
  fileBuffer: Buffer;
  mimeType: string;
  fileName: string;
  code?: string;
  title?: string;
  category?: string;
  userId?: string;
  userContext?: UserContext;
  effectiveFromYear?: number | null;
  effectiveToYear?: number | null;
  isActive?: boolean;
  replacedDocumentCodes?: string[];
  deactivateDocumentIds?: string[];
  conflictMode?: 'reject' | 'overwrite';
  ocrStartPage?: number;
  ocrEndPage?: number;
}

export interface IngestResult {
  documentId: string;
  code: string;
  title: string;
  chunksCount: number;
  category: string;
  effectiveFromYear: number | null;
  effectiveToYear: number | null;
  isActive: boolean;
  replacedDocumentCodes: string[];
  deactivatedCount: number;
  vectorStatus: 'Ready' | 'Degraded';
  degradedChunksCount: number;
  uploadCount: number;
  contentHash: string;
  wasUpdated: boolean;
  warning?: string;
}

export interface ReplacedDocumentConflict {
  id: string;
  code: string;
  title: string;
  conflictType: 'repealed' | 'amended';
  isActive: boolean;
}

export interface NormalizedTaxBracketPreview {
  bracket: number;
  level: number;
  tier: number;
  min: number;
  minIncome: number;
  max: number | null;
  maxIncome: number | null;
  rate: number;
  quickDeduction: number;
}

export interface ProposedSettingChange {
  settingKey: string;
  label: string;
  oldValue: number | string | NormalizedTaxBracketPreview[] | any;
  newValue: number | string | NormalizedTaxBracketPreview[] | any;
  unit: string;
  citation: string;
  effectiveDate?: string | null;
  comparisonSummary?: string;
}

export interface PreviewChunkItem {
  index: number;
  wordCount: number;
  content: string;
}

export interface PreviewDuplicateMatch {
  id: string;
  code: string;
  title: string;
  matchReason: 'content' | 'title';
}

export interface PreviewRagDocumentResult {
  extractedMetadata: {
    code: string;
    title: string;
    category: string;
    effectiveFromYear: number | null;
    effectiveToYear: number | null;
    summary: string;
  };
  replacedDocuments: ReplacedDocumentConflict[];
  unmatchedReplacedCodes: string[];
  proposedSettingChanges: ProposedSettingChange[];
  suggestedSettings?: ProposedSettingChange[];
  chunksCountPreview: number;
  chunksPreview: PreviewChunkItem[];
  contentHash: string;
  duplicateMatches: PreviewDuplicateMatch[];
  usedFallback: boolean;
  extractionMethod?: 'pdf_text' | 'gemini_ocr' | 'tesseract_ocr';
  ocrTruncated?: boolean;
  ocrWarnings?: string[];
  totalPages?: number;
  ocrStartPage?: number;
  ocrEndPage?: number;
}

export interface SimilarChunkResult {
  documentTitle: string;
  documentCode: string;
  content: string;
  similarity: number;
  effectiveFromYear: number | null;
  effectiveToYear: number | null;
  isActive: boolean;
}

export class RagService {
  private genAI: GoogleGenerativeAI | null = null;
  private ocrPdfCache = new Map<
    string,
    {
      text: string;
      method: 'gemini_ocr' | 'tesseract_ocr';
      truncated: boolean;
      warnings: string[];
      totalPages?: number;
      startPage?: number;
      endPage?: number;
      cachedAt: number;
    }
  >();
  private readonly OCR_CACHE_TTL_MS = 15 * 60 * 1000;
  private readonly OCR_CACHE_MAX_ITEMS = 10;
  private readonly MAX_PDF_OCR_BYTES = 18 * 1024 * 1024;
  private readonly PDF_PARSE_TIMEOUT_MS = 20000;
  private readonly GEMINI_OCR_TIMEOUT_MS = 45000;
  private readonly TESSERACT_BATCH_SIZE = 6;
  private readonly AI_METADATA_TIMEOUT_MS = 15000;
  private readonly VERIFIED_OCR_MODELS = [
    'gemini-flash-lite-latest',
    'gemini-2.5-flash-lite',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-flash-latest',
    'gemini-2.5-flash',
  ];
  private embeddingTokenWindow: Array<{ timestamp: number; tokens: number }> = [];
  private lastEmbeddingDispatchAt = 0;
  private embeddingSlotGate: Promise<void> = Promise.resolve();
  private queryEmbeddingCache = new Map<
    string,
    { embedding: number[]; usedFallback: boolean; cachedAt: number }
  >();
  private readonly QUERY_EMBED_CACHE_TTL_MS = 10 * 60 * 1000;

  constructor() {
    if (env.GEMINI.apiKey) {
      this.genAI = new GoogleGenerativeAI(env.GEMINI.apiKey);
    }
  }

  private getClient(customApiKey?: string): GoogleGenerativeAI {
    const trimmedCustom = (customApiKey || '').trim();
    if (trimmedCustom && trimmedCustom !== env.GEMINI.apiKey) {
      return new GoogleGenerativeAI(trimmedCustom);
    }
    if (!this.genAI) {
      if (!env.GEMINI.apiKey) {
        throw new AppError('Chưa cấu hình GEMINI_API_KEY trong hệ thống.', 500, 'GEMINI_KEY_MISSING');
      }
      this.genAI = new GoogleGenerativeAI(env.GEMINI.apiKey);
    }
    return this.genAI;
  }

  private isPdfOcrFallbackEnabled(): boolean {
    const raw = process.env.RAG_PDF_OCR_FALLBACK;
    if (raw === undefined || raw === null || raw.trim() === '') {
      return true;
    }
    const normalized = raw.trim().toLowerCase();
    return normalized !== 'false' && normalized !== '0' && normalized !== 'no';
  }

  private isTesseractOcrFallbackEnabled(): boolean {
    const raw = process.env.RAG_PDF_TESSERACT_FALLBACK;
    if (raw === undefined || raw === null || raw.trim() === '') {
      return true;
    }
    const normalized = raw.trim().toLowerCase();
    return normalized !== 'false' && normalized !== '0' && normalized !== 'no';
  }

  private resolveTesseractMaxPages(): number {
    const raw = process.env.RAG_TESSERACT_MAX_PAGES;
    if (raw !== undefined && raw !== '') {
      const parsed = Number(raw);
      if (Number.isInteger(parsed) && parsed > 0) {
        return Math.min(500, parsed);
      }
    }
    return 120;
  }

  private resolveTesseractWorkers(): number {
    const raw = process.env.RAG_TESSERACT_WORKERS;
    if (raw !== undefined && raw !== '') {
      const parsed = Number(raw);
      if (Number.isInteger(parsed) && parsed > 0) {
        return Math.min(4, parsed);
      }
    }
    return Math.min(3, Math.max(1, os.cpus().length - 1));
  }

  private getOcrCandidateModels(): string[] {
    const envModel = (env.OCR.model || '').trim();
    const rawList = [
      'gemini-flash-lite-latest',
      'gemini-2.5-flash-lite',
      envModel,
      'gemini-flash-latest',
    ];
    return Array.from(
      new Set(
        rawList.filter(
          (m): m is string => Boolean(m && this.VERIFIED_OCR_MODELS.includes(m))
        )
      )
    );
  }

  private getMetadataCandidateModels(): string[] {
    const envModel = (env.OCR.model || '').trim();
    const rawList = [
      'gemini-flash-lite-latest',
      'gemini-2.5-flash-lite',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      envModel,
    ];
    return Array.from(
      new Set(
        rawList.filter(
          (m): m is string => Boolean(m && this.VERIFIED_OCR_MODELS.includes(m))
        )
      )
    ).slice(0, 2);
  }

  private async withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    timeoutMessage: string,
    onTimeout?: () => void
  ): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          if (onTimeout) {
            try {
              onTimeout();
            } catch {
            }
          }
          reject(new Error(timeoutMessage));
        }, timeoutMs);
      });
      return await Promise.race([promise, timeoutPromise]);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  private getCachedPdfOcr(
    cacheKey: string
  ): {
    text: string;
    method: 'gemini_ocr' | 'tesseract_ocr';
    truncated: boolean;
    warnings: string[];
    totalPages?: number;
    startPage?: number;
    endPage?: number;
  } | null {
    const entry = this.ocrPdfCache.get(cacheKey);
    if (!entry) return null;
    if (Date.now() - entry.cachedAt > this.OCR_CACHE_TTL_MS) {
      this.ocrPdfCache.delete(cacheKey);
      return null;
    }
    return {
      text: entry.text,
      method: entry.method,
      truncated: entry.truncated,
      warnings: [...entry.warnings],
      totalPages: entry.totalPages,
      startPage: entry.startPage,
      endPage: entry.endPage,
    };
  }

  private setCachedPdfOcr(
    cacheKey: string,
    payload: {
      text: string;
      method: 'gemini_ocr' | 'tesseract_ocr';
      truncated: boolean;
      warnings: string[];
      totalPages?: number;
      startPage?: number;
      endPage?: number;
    }
  ): void {
    const now = Date.now();
    for (const [k, v] of this.ocrPdfCache.entries()) {
      if (now - v.cachedAt > this.OCR_CACHE_TTL_MS) {
        this.ocrPdfCache.delete(k);
      }
    }
    while (this.ocrPdfCache.size >= this.OCR_CACHE_MAX_ITEMS) {
      const oldestKey = this.ocrPdfCache.keys().next().value;
      if (oldestKey === undefined) break;
      this.ocrPdfCache.delete(oldestKey);
    }
    this.ocrPdfCache.set(cacheKey, {
      text: payload.text,
      method: payload.method,
      truncated: payload.truncated,
      warnings: [...payload.warnings],
      totalPages: payload.totalPages,
      startPage: payload.startPage,
      endPage: payload.endPage,
      cachedAt: now,
    });
  }

  private async openPdfScreenshotSession(fileBuffer: Buffer): Promise<{
    totalPages: number;
    renderBatch: (
      pageNumbers: number[]
    ) => Promise<Array<{ data: Uint8Array; pageNumber: number }>>;
    close: () => Promise<void>;
  }> {
    const { PDFParse } = await import('pdf-parse');
    const parser = new PDFParse({ data: new Uint8Array(fileBuffer) });
    const info = (await this.withTimeout(
      parser.getInfo(),
      this.PDF_PARSE_TIMEOUT_MS,
      'Timeout đọc số trang tài liệu PDF (20s)'
    )) as { total?: number };
    const totalPages = Math.max(0, Number(info?.total || 0));

    return {
      totalPages,
      renderBatch: async (pageNumbers: number[]) => {
        const screenshotRes = (await this.withTimeout(
          parser.getScreenshot({
            partial: pageNumbers,
            scale: 1.4,
            imageBuffer: true,
            imageDataUrl: false,
          }),
          45000,
          'Timeout kết xuất lô ảnh trang PDF (45s)'
        )) as {
          pages?: Array<{ data: Uint8Array; pageNumber: number }>;
        };
        return Array.isArray(screenshotRes?.pages) ? screenshotRes.pages : [];
      },
      close: async () => {
        if (typeof parser.destroy === 'function') {
          await this.withTimeout(
            parser.destroy().catch(() => {}),
            5000,
            'Timeout dọn tài nguyên pdf-parse'
          ).catch(() => {});
        }
      },
    };
  }

  private async createTesseractScheduler(
    workerCount: number,
    cachePath: string
  ): Promise<{
    addJob: (action: 'recognize', image: Buffer) => Promise<{ data?: { text?: string } }>;
    terminate: () => Promise<unknown>;
  }> {
    const tesseract = await import('tesseract.js');
    const createWorkerFn =
      tesseract.createWorker || (tesseract as any).default?.createWorker;
    const createSchedulerFn =
      tesseract.createScheduler || (tesseract as any).default?.createScheduler;
    if (typeof createWorkerFn !== 'function' || typeof createSchedulerFn !== 'function') {
      throw new AppError(
        'Không thể khởi tạo Tesseract scheduler/worker.',
        500,
        'TESSERACT_INIT_ERROR'
      );
    }

    const scheduler = createSchedulerFn();
    const createdWorkers: Array<{ terminate: () => Promise<unknown> }> = [];
    try {
      for (let i = 0; i < workerCount; i++) {
        const w = await createWorkerFn('vie', undefined, { cachePath });
        createdWorkers.push(w);
        scheduler.addWorker(w);
      }
      return scheduler as unknown as {
        addJob: (action: 'recognize', image: Buffer) => Promise<{ data?: { text?: string } }>;
        terminate: () => Promise<unknown>;
      };
    } catch (err) {
      await Promise.allSettled(createdWorkers.map((w) => w.terminate()));
      await Promise.resolve(scheduler.terminate()).catch(() => {});
      throw err;
    }
  }

  private async ocrPdfWithTesseract(
    fileBuffer: Buffer,
    fileName: string,
    ocrRange?: { startPage?: number; endPage?: number }
  ): Promise<{
    text: string;
    truncated: boolean;
    warnings: string[];
    totalPages: number;
    startPage: number;
    endPage: number;
  }> {
    const startedAt = Date.now();
    const maxPages = this.resolveTesseractMaxPages();
    const workerCount = this.resolveTesseractWorkers();
    const session = await this.openPdfScreenshotSession(fileBuffer);

    const totalPages = session.totalPages;
    if (totalPages <= 0) {
      await session.close();
      throw new ValidationError(
        'Không thể kết xuất hình ảnh trang PDF để thực hiện OCR offline.'
      );
    }

    const startPage =
      ocrRange?.startPage !== undefined ? Math.floor(ocrRange.startPage) : 1;
    const endPage =
      ocrRange?.endPage !== undefined
        ? Math.floor(ocrRange.endPage)
        : Math.min(totalPages, startPage + maxPages - 1);

    if (
      !Number.isInteger(startPage) ||
      !Number.isInteger(endPage) ||
      startPage < 1 ||
      endPage < startPage ||
      endPage > totalPages
    ) {
      await session.close();
      throw new ValidationError(
        `Khoảng trang cần quét (${startPage}–${endPage}) không hợp lệ với tài liệu ${totalPages} trang.`
      );
    }

    const pagesToProcess = endPage - startPage + 1;
    if (pagesToProcess > maxPages) {
      await session.close();
      throw new ValidationError(
        `Phạm vi quét ${pagesToProcess} trang vượt giới hạn tối đa ${maxPages} trang mỗi lượt. Vui lòng thu hẹp "Từ trang" – "Đến trang" (tối đa ${maxPages} trang) hoặc chuyển sang bản .docx / .txt.`
      );
    }

    const dynamicTimeoutMs = Math.min(600000, Math.max(180000, pagesToProcess * 7000));
    console.info(
      `[RAG Pipeline] [tesseract-ocr] start file=${fileName} range=${startPage}-${endPage}/${totalPages} workers=${workerCount} batchSize=${this.TESSERACT_BATCH_SIZE} timeoutMs=${dynamicTimeoutMs}`
    );

    const tessCacheDir = path.resolve(process.cwd(), 'storage/uploads/.tessdata');
    fs.mkdirSync(tessCacheDir, { recursive: true });

    let scheduler: {
      addJob: (action: 'recognize', image: Buffer) => Promise<{ data?: { text?: string } }>;
      terminate: () => Promise<unknown>;
    } | null = null;
    const warnings: string[] = [];
    let truncated = false;

    if (startPage > 1 || endPage < totalPages) {
      truncated = true;
      warnings.push(
        `Tệp PDF có ${totalPages} trang; đã trích xuất phạm vi trang ${startPage}–${endPage} (giới hạn ${maxPages} trang/lượt). Khuyến nghị dùng bản .docx/.txt hoặc nhập khoảng trang cần trích xuất.`
      );
    }

    const pageTextMap = new Map<number, string>();
    let processedPages = 0;

    try {
      scheduler = await this.withTimeout(
        this.createTesseractScheduler(workerCount, tessCacheDir),
        90000,
        'Timeout khởi tạo bộ OCR tiếng Việt Tesseract (90s)'
      );

      for (let batchStart = startPage; batchStart <= endPage; batchStart += this.TESSERACT_BATCH_SIZE) {
        const elapsed = Date.now() - startedAt;
        const remaining = dynamicTimeoutMs - elapsed;
        if (remaining <= 1000) {
          truncated = true;
          warnings.push(
            `OCR offline (Tesseract) chạm ngưỡng tối đa ${Math.round(dynamicTimeoutMs / 1000)}s ở trang ${startPage + processedPages - 1}/${endPage}; các trang sau chưa được quét.`
          );
          break;
        }

        const batchEnd = Math.min(endPage, batchStart + this.TESSERACT_BATCH_SIZE - 1);
        const batchPageNumbers: number[] = [];
        for (let p = batchStart; p <= batchEnd; p++) {
          batchPageNumbers.push(p);
        }

        let batchPages = await session.renderBatch(batchPageNumbers);
        try {
          const batchJobs = batchPages.map(async (page) => {
            const recognizeRes = await scheduler!.addJob(
              'recognize',
              Buffer.from(page.data)
            );
            return {
              pageNumber: page.pageNumber,
              text: String(recognizeRes?.data?.text || '').trim(),
            };
          });

          const batchResults = await this.withTimeout(
            Promise.all(batchJobs),
            remaining,
            `Timeout OCR offline Tesseract (${Math.round(dynamicTimeoutMs / 1000)}s)`
          );

          for (const item of batchResults) {
            if (item.text) {
              pageTextMap.set(item.pageNumber, item.text);
            }
          }
          processedPages += batchResults.length;
        } finally {
          batchPages.length = 0;
          batchPages = [];
        }

        console.info(
          `[Tesseract OCR] file=${fileName} progress=${processedPages}/${pagesToProcess} range=${startPage}-${endPage} elapsed=${Date.now() - startedAt}ms`
        );
      }
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      if (/Timeout OCR offline Tesseract/i.test(msg) && pageTextMap.size > 0) {
        truncated = true;
        warnings.push(
          `OCR offline (Tesseract) chạm ngưỡng tối đa ${Math.round(dynamicTimeoutMs / 1000)}s sau ${processedPages}/${pagesToProcess} trang; phần sau chưa được quét.`
        );
      } else {
        throw err;
      }
    } finally {
      if (scheduler && typeof scheduler.terminate === 'function') {
        await scheduler.terminate().catch(() => {});
      }
      await session.close();
    }

    const orderedTexts: string[] = [];
    for (let p = startPage; p <= endPage; p++) {
      const txt = pageTextMap.get(p);
      if (txt) {
        orderedTexts.push(txt);
      }
    }

    const combinedText = orderedTexts.join('\n\n').trim();
    console.info(
      `[RAG Pipeline] [tesseract-ocr] done file=${fileName} pages=${processedPages}/${pagesToProcess} totalPages=${totalPages} durationMs=${Date.now() - startedAt}`
    );
    return {
      text: combinedText,
      truncated,
      warnings,
      totalPages,
      startPage,
      endPage,
    };
  }

  private async invokeGeminiPdfOcr(
    fileBuffer: Buffer,
    fileName: string
  ): Promise<{ text: string; finishReason?: string }> {
    const apiKey = env.OCR.apiKey || env.GEMINI.apiKey;
    if (!apiKey) {
      throw new AppError(
        'Chưa cấu hình GEMINI_API_KEY để thực hiện OCR cho tệp PDF bản quét ảnh.',
        500,
        'GEMINI_KEY_MISSING'
      );
    }

    const ocrClient = this.getClient(apiKey);
    const candidateModels = this.getOcrCandidateModels();

    const ocrPrompt = `Hãy đọc và trích xuất NGUYÊN VĂN 100% toàn bộ nội dung văn bản tiếng Việt từ tệp PDF đính kèm theo đúng thứ tự từng trang.
Yêu cầu bắt buộc:
- Giữ đầy đủ tiêu đề, Quốc hiệu tiêu ngữ, Số hiệu ("Số: ..."), ngày tháng ban hành, phần Căn cứ, toàn bộ Chương, Mục, Điều, Khoản, Điểm, nội dung bảng biểu và phụ lục (nếu có).
- Trình bày thành văn bản thuần tiếng Việt có dấu chính xác, giữ ngắt dòng hợp lý giữa các Điều/Khoản và dòng bảng biểu.
- Tuyệt đối KHÔNG tóm tắt, KHÔNG suy diễn hay bịa thêm chữ không có trong trang scan.
- Bỏ qua các dấu phân trang kiểu "-- 1 of N --" và bỏ qua các khung chữ ký số đóng đè bên ngoài.`;

    const filePart = {
      inlineData: {
        mimeType: 'application/pdf',
        data: fileBuffer.toString('base64'),
      },
    };

    let lastError: any = null;
    for (const modelName of candidateModels) {
      const attemptStart = Date.now();
      const abortController = new AbortController();
      console.info(
        `[RAG Pipeline] [gemini-ocr] start file=${fileName} model=${modelName} timeoutMs=${this.GEMINI_OCR_TIMEOUT_MS}`
      );
      try {
        const model = ocrClient.getGenerativeModel({
          model: modelName,
          generationConfig: {
            temperature: 0.0,
            maxOutputTokens: 65536,
          },
        });

        const res = await this.withTimeout(
          model.generateContent([ocrPrompt, filePart], {
            signal: abortController.signal,
            timeout: this.GEMINI_OCR_TIMEOUT_MS,
          }),
          this.GEMINI_OCR_TIMEOUT_MS,
          `Gemini PDF OCR timeout sau ${this.GEMINI_OCR_TIMEOUT_MS / 1000}s (${modelName})`,
          () => abortController.abort(new Error(`Timeout Gemini PDF OCR (${modelName})`))
        );

        const candidate = res?.response?.candidates?.[0];
        const finishReason = candidate?.finishReason ? String(candidate.finishReason) : undefined;
        if (finishReason === 'RECITATION') {
          console.warn(
            `[RAG Pipeline] [gemini-ocr] blocked=RECITATION file=${fileName} model=${modelName} durationMs=${Date.now() - attemptStart}`
          );
          throw new AppError(
            'Gemini từ chối xuất nguyên văn tài liệu công khai do bộ lọc RECITATION.',
            422,
            'GEMINI_OCR_RECITATION'
          );
        }

        const text = res?.response?.text ? String(res.response.text() || '') : '';
        if (text.trim().length > 0) {
          console.info(
            `[RAG Pipeline] [gemini-ocr] done file=${fileName} model=${modelName} finishReason=${finishReason || 'STOP'} durationMs=${Date.now() - attemptStart}`
          );
          return { text, finishReason };
        }
        lastError = new Error(
          `Model ${modelName} trả về nội dung OCR rỗng (${finishReason || 'UNKNOWN'})`
        );
      } catch (err: any) {
        if (err instanceof AppError && err.errorCode === 'GEMINI_OCR_RECITATION') {
          throw err;
        }
        const safeMsg = String(err?.message || err || '').replace(/key=[^&\s]+/gi, 'key=[REDACTED]');
        if (/RECITATION/i.test(safeMsg)) {
          console.warn(
            `[RAG Pipeline] [gemini-ocr] blocked=RECITATION file=${fileName} model=${modelName} durationMs=${Date.now() - attemptStart}`
          );
          throw new AppError(
            'Gemini từ chối xuất nguyên văn tài liệu công khai do bộ lọc RECITATION.',
            422,
            'GEMINI_OCR_RECITATION'
          );
        }
        lastError = err;
        console.warn(
          `[RAG Pipeline] [gemini-ocr] error file=${fileName} model=${modelName} durationMs=${Date.now() - attemptStart} error=${safeMsg.slice(0, 140)}`
        );
        const errStatus = Number(err?.status || err?.statusCode || 0);
        if (errStatus === 404 || /\b404\b|not\s+found/i.test(safeMsg)) {
          break;
        }
        if (this.classifyRateLimitError(err) === 'daily_quota') {
          break;
        }
      }
    }

    const rawErrMsg = String(lastError?.message || lastError || '').replace(
      /key=[^&\s]+/gi,
      'key=[REDACTED]'
    );
    if (/timeout/i.test(rawErrMsg)) {
      throw new AppError(
        'Quá thời gian xử lý Gemini OCR cho tệp PDF bản quét ảnh. Vui lòng tách nhỏ tệp hoặc chuyển sang .docx / .txt.',
        503,
        'GEMINI_OCR_TIMEOUT'
      );
    }
    const rateClass = this.classifyRateLimitError(lastError);
    if (
      rateClass === 'daily_quota' ||
      rateClass === 'minute_rate_limit' ||
      /429|quota|RESOURCE_EXHAUSTED/i.test(rawErrMsg)
    ) {
      throw new AppError(
        'Hệ thống Gemini OCR đang tạm quá tải hoặc hết hạn mức (429/Quota). Vui lòng thử lại sau ít phút hoặc chuyển tệp sang .docx / .txt.',
        429,
        'GEMINI_OCR_QUOTA_EXCEEDED'
      );
    }
    throw new AppError(
      `Không thể thực hiện Gemini OCR cho tệp PDF lúc này (${rawErrMsg.slice(0, 120)}). Vui lòng thử lại hoặc dùng tệp .docx / .txt.`,
      503,
      'GEMINI_OCR_UNAVAILABLE'
    );
  }

  private async ocrPdfWithGemini(
    fileBuffer: Buffer,
    fileName: string,
    ocrRange?: { startPage?: number; endPage?: number }
  ): Promise<{
    text: string;
    method: 'gemini_ocr' | 'tesseract_ocr';
    truncated: boolean;
    warnings: string[];
    totalPages?: number;
    startPage?: number;
    endPage?: number;
  }> {
    const fileHash = crypto.createHash('sha256').update(fileBuffer).digest('hex');
    const hasExplicitRange =
      ocrRange?.startPage !== undefined || ocrRange?.endPage !== undefined;
    const requestedRangeKey = hasExplicitRange
      ? `${fileHash}:${ocrRange?.startPage ?? 1}:${ocrRange?.endPage ?? 'auto'}`
      : `${fileHash}:auto:auto`;

    const cached = this.getCachedPdfOcr(requestedRangeKey);
    if (cached) {
      console.info(
        `[RAG Pipeline] [ocr-cache] hit sha256=${fileHash.slice(0, 12)} key=${requestedRangeKey.slice(fileHash.length + 1)} method=${cached.method} file=${fileName}`
      );
      return cached;
    }

    const runTesseractFallback = async (reason: string) => {
      console.info(
        `[RAG Pipeline] [gemini-ocr] fallback-to-tesseract file=${fileName} reason=${reason}`
      );
      const tessOutput = await this.ocrPdfWithTesseract(fileBuffer, fileName, ocrRange);
      if (this.extractMeaningfulWords(tessOutput.text).length < 15) {
        throw new ValidationError(
          'PDF là bản quét ảnh quá mờ hoặc không chứa chữ đọc được sau khi chạy OCR offline (Tesseract). Vui lòng dùng bản rõ nét hơn hoặc chuyển sang .docx / .txt.'
        );
      }
      const tessResult = {
        text: tessOutput.text,
        method: 'tesseract_ocr' as const,
        truncated: tessOutput.truncated,
        warnings: tessOutput.warnings,
        totalPages: tessOutput.totalPages,
        startPage: tessOutput.startPage,
        endPage: tessOutput.endPage,
      };
      const exactKey = `${fileHash}:${tessOutput.startPage}:${tessOutput.endPage}`;
      this.setCachedPdfOcr(exactKey, tessResult);
      if (!hasExplicitRange) {
        this.setCachedPdfOcr(`${fileHash}:auto:auto`, tessResult);
      }
      if (hasExplicitRange && requestedRangeKey !== exactKey) {
        this.setCachedPdfOcr(requestedRangeKey, tessResult);
      }
      return tessResult;
    };

    if (hasExplicitRange) {
      if (!this.isTesseractOcrFallbackEnabled()) {
        throw new ValidationError(
          'Tùy chọn quét theo dải trang yêu cầu bật OCR offline (Tesseract).'
        );
      }
      return runTesseractFallback('EXPLICIT_PAGE_RANGE_REQUESTED');
    }

    if (fileBuffer.length > this.MAX_PDF_OCR_BYTES) {
      if (this.isTesseractOcrFallbackEnabled()) {
        return runTesseractFallback('FILE_OVER_18MB_FOR_GEMINI_INLINE');
      }
      throw new ValidationError(
        'Tệp PDF bản quét ảnh vượt quá dung lượng an toàn 18MB cho Gemini OCR. Vui lòng nén nhỏ tệp, chia thành nhiều phần hoặc chuyển sang .docx / .txt.'
      );
    }

    try {
      const ocrOutput = await this.invokeGeminiPdfOcr(fileBuffer, fileName);
      const truncated = ocrOutput.finishReason === 'MAX_TOKENS';
      const warnings: string[] = [];
      if (truncated) {
        warnings.push(
          'Phản hồi Gemini OCR chạm giới hạn độ dài (MAX_TOKENS), đoạn cuối văn bản có thể bị cắt cụt. Khuyến nghị kiểm tra phần cuối hoặc tách nhỏ tệp / dùng .docx, .txt.'
        );
        console.warn(`[RagService.ocrPdfWithGemini] Truncated (MAX_TOKENS) file=${fileName}`);
      }

      if (this.extractMeaningfulWords(ocrOutput.text).length < 15) {
        throw new ValidationError(
          'PDF là bản quét ảnh quá mờ hoặc không chứa chữ đọc được sau khi chạy Gemini OCR. Vui lòng dùng bản rõ nét hơn hoặc chuyển sang .docx / .txt.'
        );
      }

      const result = {
        text: ocrOutput.text,
        method: 'gemini_ocr' as const,
        truncated,
        warnings,
      };
      this.setCachedPdfOcr(`${fileHash}:auto:auto`, result);
      return result;
    } catch (err: any) {
      if (err instanceof ValidationError) {
        throw err;
      }
      const errCode = String(err?.errorCode || err?.code || 'GEMINI_OCR_ERROR');
      if (!this.isTesseractOcrFallbackEnabled()) {
        throw err;
      }
      return runTesseractFallback(errCode);
    }
  }

  public async parseAndChunkDocument(
    fileBuffer: Buffer,
    mimeType: string,
    originalName: string = '',
    ocrRange?: { startPage?: number; endPage?: number }
  ): Promise<{
    fullText: string;
    chunks: string[];
    extractionMethod: 'pdf_text' | 'gemini_ocr' | 'tesseract_ocr';
    ocrTruncated: boolean;
    ocrWarnings: string[];
    totalPages?: number;
    ocrStartPage?: number;
    ocrEndPage?: number;
  }> {
    let rawText = '';
    let extractionMethod: 'pdf_text' | 'gemini_ocr' | 'tesseract_ocr' = 'pdf_text';
    let ocrTruncated = false;
    let ocrWarnings: string[] = [];
    let totalPages: number | undefined;
    let ocrStartPage: number | undefined;
    let ocrEndPage: number | undefined;
    const lowerName = originalName.toLowerCase();

    if (
      mimeType === 'text/plain' ||
      mimeType === 'text/markdown' ||
      lowerName.endsWith('.txt') ||
      lowerName.endsWith('.md')
    ) {
      rawText = fileBuffer.toString('utf-8');
    } else if (mimeType === 'application/pdf' || lowerName.endsWith('.pdf')) {
      const pdfParseStart = Date.now();
      console.info(`[RAG Pipeline] [pdf-parse] start file=${originalName}`);
      let parser: any = null;
      try {
        const { PDFParse } = await import('pdf-parse');
        parser = new PDFParse({ data: new Uint8Array(fileBuffer) });
        const parsed = (await this.withTimeout(
          parser.getText(),
          this.PDF_PARSE_TIMEOUT_MS,
          'Quá thời gian đọc lớp văn bản PDF (pdf-parse 20s)'
        )) as { text?: string; total?: number };
        rawText = parsed?.text || '';
        if (typeof parsed?.total === 'number' && parsed.total > 0) {
          totalPages = parsed.total;
        }
      } catch (err: any) {
        const errMsg = String(err?.message || err || '');
        console.warn(`[RagService.parseAndChunkDocument PDF Error]: ${errMsg.slice(0, 160)}`);
        if (/password|encrypted/i.test(errMsg)) {
          throw new ValidationError(
            'Tệp PDF đang được bảo vệ bằng mật khẩu. Vui lòng mở khóa mật khẩu trước khi tải lên.'
          );
        }
        throw new ValidationError(
          'Tệp PDF bị hỏng định dạng hoặc không thể đọc cấu trúc nội dung. Vui lòng kiểm tra lại tệp hoặc chuyển sang .docx / .txt.'
        );
      } finally {
        if (parser && typeof parser.destroy === 'function') {
          await this.withTimeout(
            parser.destroy().catch(() => {}),
            5000,
            'Timeout dọn tài nguyên pdf-parse'
          ).catch(() => {});
        }
      }

      const pdfWordCount = this.extractMeaningfulWords(rawText).length;
      console.info(
        `[RAG Pipeline] [pdf-parse] done file=${originalName} words=${pdfWordCount} durationMs=${Date.now() - pdfParseStart}`
      );

      if (pdfWordCount < 15) {
        if (!this.isPdfOcrFallbackEnabled()) {
          throw new ValidationError(
            'PDF là bản quét ảnh hoặc không có lớp văn bản đọc được. Vui lòng sử dụng PDF có lớp văn bản hoặc chuyển đổi sang .docx / .txt.'
          );
        }
        const ocrRes = await this.ocrPdfWithGemini(fileBuffer, originalName, ocrRange);
        rawText = ocrRes.text;
        extractionMethod = ocrRes.method;
        ocrTruncated = ocrRes.truncated;
        ocrWarnings = ocrRes.warnings;
        if (ocrRes.totalPages !== undefined) totalPages = ocrRes.totalPages;
        if (ocrRes.startPage !== undefined) ocrStartPage = ocrRes.startPage;
        if (ocrRes.endPage !== undefined) ocrEndPage = ocrRes.endPage;
      }
    } else if (mimeType === 'application/msword' || lowerName.endsWith('.doc')) {
      throw new ValidationError(
        'Định dạng .doc nhị phân cũ không được hỗ trợ. Vui lòng chuyển tệp sang .docx, .pdf, .txt hoặc .md.'
      );
    } else if (
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      lowerName.endsWith('.docx')
    ) {
      try {
        const mammoth = await import('mammoth');
        const res = await mammoth.extractRawText({ buffer: fileBuffer });
        rawText = res?.value || '';
      } catch {
        throw new ValidationError(
          'Không thể đọc nội dung tệp .docx. Vui lòng kiểm tra lại định dạng tệp Word hợp lệ.'
        );
      }
    } else {
      throw new ValidationError(
        'Định dạng tệp không được hỗ trợ. Chỉ chấp nhận .pdf, .docx, .txt hoặc .md.'
      );
    }

    const chunkStart = Date.now();
    const cleanedText = rawText
      .replace(/^\uFEFF/, '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/\t/g, ' ')
      .replace(/[ \u00a0]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    if (!cleanedText || this.extractMeaningfulWords(cleanedText).length < 15) {
      throw new ValidationError(
        'Tệp tải lên không chứa lớp văn bản hợp lệ (cần tối thiểu 15 từ chữ cái đọc được, tránh tệp scan ảnh hoặc rỗng).'
      );
    }

    const structuredText = cleanedText.replace(
      /\n(?=(?:Chương|CHƯƠNG|Phần|PHẦN|Mục|MỤC|Điều|ĐIỀU)\s+(?:[IVXLC\d]+)\b)/g,
      '\n\n'
    );

    const paragraphs = structuredText
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    const isLegalHeader = (text: string): boolean =>
      /^(?:Chương|CHƯƠNG|Phần|PHẦN|Mục|MỤC|Điều|ĐIỀU)\s+[IVXLC\d]+\b/.test(text);

    const hardSplitWords = (words: string[], maxWords: number = 450): string[][] => {
      const slices: string[][] = [];
      for (let idx = 0; idx < words.length; idx += maxWords) {
        slices.push(words.slice(idx, idx + maxWords));
      }
      return slices;
    };

    const baseChunks: string[] = [];
    let currentChunkWords: string[] = [];

    const flushChunk = () => {
      if (currentChunkWords.length > 0) {
        const chunkStr = currentChunkWords.join(' ').trim();
        if (chunkStr.length > 0) {
          baseChunks.push(chunkStr);
        }
        currentChunkWords = [];
      }
    };

    for (const paragraph of paragraphs) {
      const pWords = paragraph.split(/\s+/).filter(Boolean);
      if (pWords.length === 0) continue;

      if (isLegalHeader(paragraph) && currentChunkWords.length >= 250) {
        flushChunk();
      }

      if (pWords.length > 450) {
        flushChunk();
        const sentences = paragraph.split(/(?<=[.!?])\s+/).filter(Boolean);
        for (const sentence of sentences) {
          const sWords = sentence.split(/\s+/).filter(Boolean);
          if (sWords.length > 450) {
            flushChunk();
            const slices = hardSplitWords(sWords, 450);
            for (const slice of slices) {
              if (slice.length > 0) {
                baseChunks.push(slice.join(' ').trim());
              }
            }
            continue;
          }
          if (currentChunkWords.length + sWords.length > 450) {
            flushChunk();
          }
          currentChunkWords.push(...sWords);
        }
        flushChunk();
        continue;
      }

      if (currentChunkWords.length > 0 && currentChunkWords.length + pWords.length > 450) {
        flushChunk();
      }

      currentChunkWords.push(...pWords);
    }

    flushChunk();

    if (baseChunks.length === 0 && cleanedText.length > 0) {
      const fallbackSlices = hardSplitWords(cleanedText.split(/\s+/).filter(Boolean), 450);
      for (const slice of fallbackSlices) {
        baseChunks.push(slice.join(' ').trim());
      }
    }

    const OVERLAP_WORDS = 45;
    const chunks = baseChunks.map((chunk, idx) => {
      if (idx === 0) return chunk;
      const prevWords = baseChunks[idx - 1].split(/\s+/).filter(Boolean);
      const overlapSlice = prevWords.slice(-OVERLAP_WORDS);
      if (overlapSlice.length === 0) return chunk;
      return `${overlapSlice.join(' ')} ${chunk}`.trim();
    });

    console.info(
      `[RAG Pipeline] [chunking] done file=${originalName} chunks=${chunks.length} words=${cleanedText.split(/\s+/).filter(Boolean).length} durationMs=${Date.now() - chunkStart}`
    );

    return {
      fullText: cleanedText,
      chunks,
      extractionMethod,
      ocrTruncated,
      ocrWarnings,
      totalPages,
      ocrStartPage,
      ocrEndPage,
    };
  }

  public isPlaceholderDocumentCode(raw: string | undefined | null): boolean {
    const normalized = (raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!normalized) return true;
    const placeholders = new Set([
      'n/a',
      'na',
      'n_a',
      'none',
      'null',
      'undefined',
      'chưa xác định',
      'chua xac dinh',
      'không xác định',
      'khong xac dinh',
    ]);
    return placeholders.has(normalized);
  }

  public normalizeDocumentCode(raw: string | undefined | null): string {
    return (raw || '')
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .replace(/[^a-zA-Z0-9_\-\.\/ ]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 90);
  }

  public extractMeaningfulWords(rawText: string): string[] {
    const stripped = (rawText || '')
      .replace(/--\s*\d+\s*of\s*\d+\s*--/gi, ' ')
      .replace(/\btrang\s+\d+(?:\s*\/\s*\d+)?\b/gi, ' ')
      .replace(/\bpage\s+\d+(?:\s*(?:of|\/)\s*\d+)?\b/gi, ' ');
    return stripped.match(/\p{L}{2,}/gu) || [];
  }

  public isValidProposedSettingValue(canonicalKey: string, val: unknown): boolean {
    if (canonicalKey === 'progressive_tax_brackets') {
      return Array.isArray(val) && val.length > 0;
    }
    if (val === null || val === undefined || typeof val === 'boolean') {
      return false;
    }
    const rawStr = typeof val === 'string' ? val.trim() : String(val);
    if (!rawStr) {
      return false;
    }
    const num = Number(rawStr);
    if (!Number.isFinite(num)) {
      return false;
    }
    if (canonicalKey === 'withholding_flat_rate') {
      return num >= 0 && num <= 100;
    }
    if (canonicalKey === 'exemption_threshold') {
      return num >= 0 && num <= 10_000_000_000;
    }
    const positiveMoneyKeys = new Set([
      'personal_deduction_monthly',
      'personal_deduction_yearly',
      'dependent_deduction_monthly',
      'dependent_deduction_yearly',
      'base_salary',
      'withholding_threshold',
      'max_voluntary_pension_yearly',
    ]);
    if (positiveMoneyKeys.has(canonicalKey)) {
      return num > 0 && num <= 10_000_000_000;
    }
    return num >= 0 && num <= 10_000_000_000;
  }

  public validateNormalizedBrackets(brackets: NormalizedTaxBracketPreview[]): boolean {
    if (!Array.isArray(brackets) || brackets.length === 0) {
      return false;
    }
    return brackets.every(
      (b) =>
        Number.isFinite(b.rate) &&
        b.rate >= 0 &&
        b.rate <= 100 &&
        Number.isFinite(b.min) &&
        b.min >= 0 &&
        (b.max === null || (Number.isFinite(b.max) && b.max > b.min))
    );
  }

  private resolveEmbeddingMinIntervalMs(): number {
    const raw = process.env.RAG_EMBEDDING_MIN_INTERVAL_MS;
    if (raw !== undefined && raw !== '') {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0) {
        return Math.floor(parsed);
      }
    }
    return 2200;
  }

  private resolveEmbeddingMaxTpm(): number {
    const raw = process.env.RAG_EMBEDDING_MAX_TPM;
    if (raw !== undefined && raw !== '') {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0) {
        return Math.floor(parsed);
      }
    }
    return 24000;
  }

  private estimateEmbeddingTokens(text: string): number {
    return Math.ceil((text || '').length / 2.2) + 32;
  }

  private async acquireEmbeddingSlot(estimatedTokens: number): Promise<void> {
    const runAcquire = async () => {
      const minIntervalMs = this.resolveEmbeddingMinIntervalMs();
      const maxTpm = this.resolveEmbeddingMaxTpm();
      const clampedTokens = Math.min(Math.max(1, estimatedTokens), maxTpm);

      while (true) {
        const now = Date.now();
        const elapsedSinceLast = now - this.lastEmbeddingDispatchAt;
        const intervalWaitMs =
          this.lastEmbeddingDispatchAt > 0 && minIntervalMs > elapsedSinceLast
            ? minIntervalMs - elapsedSinceLast
            : 0;

        if (intervalWaitMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, intervalWaitMs));
          continue;
        }

        const cutoff = now - 60000;
        this.embeddingTokenWindow = this.embeddingTokenWindow.filter(
          (item) => item.timestamp > cutoff
        );
        const usedTokens = this.embeddingTokenWindow.reduce(
          (sum, item) => sum + item.tokens,
          0
        );

        if (usedTokens + clampedTokens <= maxTpm || this.embeddingTokenWindow.length === 0) {
          const dispatchAt = Date.now();
          this.embeddingTokenWindow.push({ timestamp: dispatchAt, tokens: clampedTokens });
          this.lastEmbeddingDispatchAt = dispatchAt;
          return;
        }

        const oldest = this.embeddingTokenWindow[0];
        const windowWaitMs = Math.max(50, oldest.timestamp + 60000 - now + 25);
        console.info(
          `[RAG Pipeline] [embedding-tpm] waiting=${windowWaitMs}ms usedTokens=${usedTokens} nextTokens=${clampedTokens} maxTpm=${maxTpm}`
        );
        await new Promise((resolve) => setTimeout(resolve, windowWaitMs));
      }
    };

    const nextGate = this.embeddingSlotGate.then(runAcquire, runAcquire);
    this.embeddingSlotGate = nextGate.catch(() => {});
    return nextGate;
  }

  private parseRetryDelayMs(message: string): number | null {
    const secMatch =
      message.match(/retryDelay["']?\s*[:=]\s*["']?(\d+(?:\.\d+)?)s/i) ||
      message.match(/retry(?:\s+after|\s+in)?\s+(\d+(?:\.\d+)?)s/i);
    if (secMatch && secMatch[1]) {
      const seconds = Number(secMatch[1]);
      if (Number.isFinite(seconds) && seconds > 0) {
        return Math.min(120000, Math.max(1000, Math.ceil(seconds * 1000) + 1000));
      }
    }
    return null;
  }

  private classifyRateLimitError(
    error: any
  ): 'daily_quota' | 'minute_rate_limit' | 'non_retryable' {
    const message = String(error?.message || error || '');
    const status = Number(error?.status || error?.statusCode || 0);
    if (
      /per_?day|per\s+day|requests\s*per\s*day|daily|rpd|limit.*day/i.test(message)
    ) {
      return 'daily_quota';
    }
    if (
      status === 429 ||
      /429|RESOURCE_EXHAUSTED|quota|rate\s*limit|too\s+many\s+requests|RPM|TPM|Timeout/i.test(
        message
      )
    ) {
      return 'minute_rate_limit';
    }
    return 'non_retryable';
  }

  private async generateEmbeddingDetailed(
    text: string
  ): Promise<{ embedding: number[]; usedFallback: boolean; errorReason?: string }> {
    const minuteBackoffs = [15000, 30000, 65000];
    const maxAttempts = minuteBackoffs.length + 1;
    let lastErrorReason = '';

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const abortController = new AbortController();
      try {
        const client = this.getClient();
        const model = client.getGenerativeModel({ model: 'gemini-embedding-001' });

        const res = await this.withTimeout(
          model.embedContent(
            {
              content: { parts: [{ text }] },
              outputDimensionality: 768,
            },
            {
              signal: abortController.signal,
              timeout: 8000,
            }
          ),
          8000,
          'Timeout generateEmbeddings (8000ms)',
          () => abortController.abort(new Error('Timeout generateEmbeddings (8000ms)'))
        );

        if (res?.embedding?.values && res.embedding.values.length > 0) {
          const values = res.embedding.values;
          if (values.length === 768) {
            return { embedding: values, usedFallback: false };
          }
          if (values.length > 768) {
            return { embedding: values.slice(0, 768), usedFallback: false };
          }
          return {
            embedding: [...values, ...new Array(768 - values.length).fill(0)],
            usedFallback: false,
          };
        }
        throw new Error('Không nhận được vector embedding từ Gemini API');
      } catch (err: any) {
        const rawMessage = String(err?.message || err || '');
        lastErrorReason = rawMessage.replace(/key=[^&\s]+/gi, 'key=[REDACTED]');
        const classification = this.classifyRateLimitError(err);

        if (classification === 'daily_quota') {
          console.warn(
            `[RagService] Đã chạm hạn mức ngày (RPD) Gemini Embedding API, chuyển ngay sang fallback an toàn (${lastErrorReason.slice(0, 120)}).`
          );
          break;
        }

        if (classification === 'minute_rate_limit' && attempt < minuteBackoffs.length) {
          const parsedDelay = this.parseRetryDelayMs(lastErrorReason);
          const delayMs = parsedDelay ?? minuteBackoffs[attempt];
          console.warn(
            `[RagService] Chạm giới hạn tốc độ theo phút (429/RPM/TPM), chờ ${delayMs}ms trước lần thử ${attempt + 2}/${maxAttempts}.`
          );
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          continue;
        }
        break;
      }
    }

    console.warn(`[RagService] Embedding fallback kích hoạt (${lastErrorReason.slice(0, 120)})`);
    return {
      embedding: this.createDeterministicFallbackEmbedding(text, 768),
      usedFallback: true,
      errorReason: lastErrorReason,
    };
  }

  public async generateEmbeddings(text: string): Promise<number[]> {
    const detailed = await this.generateEmbeddingDetailed(text);
    return detailed.embedding;
  }

  private async generateEmbeddingsBatch(
    chunks: string[],
    concurrency: number = 1
  ): Promise<Array<{ embedding: number[]; usedFallback: boolean; errorReason?: string }>> {
    if (chunks.length === 0) {
      return [];
    }

    const batchStart = Date.now();
    console.info(
      `[RAG Pipeline] [embedding] start chunks=${chunks.length} minIntervalMs=${this.resolveEmbeddingMinIntervalMs()} maxTpm=${this.resolveEmbeddingMaxTpm()}`
    );

    const results: Array<{ embedding: number[]; usedFallback: boolean; errorReason?: string }> =
      new Array(chunks.length);
    let cursor = 0;

    const workerCount = Math.min(Math.max(1, concurrency), chunks.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < chunks.length) {
        const currentIndex = cursor++;
        await this.acquireEmbeddingSlot(this.estimateEmbeddingTokens(chunks[currentIndex]));
        results[currentIndex] = await this.generateEmbeddingDetailed(chunks[currentIndex]);
      }
    });

    await Promise.all(workers);
    const fallbackCount = results.filter((r) => r.usedFallback).length;
    console.info(
      `[RAG Pipeline] [embedding] done chunks=${chunks.length} ok=${chunks.length - fallbackCount} fallback=${fallbackCount} durationMs=${Date.now() - batchStart}`
    );
    return results;
  }

  /**
   * Tạo vector chuẩn hóa 768 chiều dự phòng nếu API Gemini gặp sự cố mạng/quota
   */
  private createDeterministicFallbackEmbedding(text: string, dimensions: number = 768): number[] {
    const vector = new Array(dimensions).fill(0);
    let hash = 0;
    for (let i = 0; i < text.length; i++) {
      hash = (hash << 5) - hash + text.charCodeAt(i);
      hash |= 0;
      const idx = Math.abs(hash) % dimensions;
      vector[idx] += 0.05 * (1 + (i % 7));
    }
    // Chuẩn hóa vector độ dài chuẩn L2
    const norm = Math.sqrt(vector.reduce((sum, val) => sum + val * val, 0)) || 1;
    return vector.map((val) => Number((val / norm).toFixed(6)));
  }

  private computeContentHash(fullText: string): string {
    const normalized = (fullText || '').replace(/\s+/g, ' ').trim().toLowerCase();
    return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
  }

  private normalizeTitleForCompare(title: string): string {
    return (title || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  private findDuplicateMatches(
    contentHash: string,
    title: string,
    existingDocs: any[]
  ): PreviewDuplicateMatch[] {
    const normalizedTitle = this.normalizeTitleForCompare(title);
    const matches: PreviewDuplicateMatch[] = [];
    for (const doc of existingDocs) {
      const docHash = doc.contentHash || doc.content_hash || '';
      const docTitleNorm = this.normalizeTitleForCompare(String(doc.title || ''));
      if (docHash && docHash === contentHash) {
        matches.push({
          id: doc.id,
          code: doc.code,
          title: doc.title,
          matchReason: 'content',
        });
      } else if (normalizedTitle && docTitleNorm === normalizedTitle) {
        matches.push({
          id: doc.id,
          code: doc.code,
          title: doc.title,
          matchReason: 'title',
        });
      }
    }
    return matches;
  }

  private stripLeadingDocType(raw: string): string {
    return (raw || '')
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/Đ/g, 'D')
      .replace(/^(?:THONG\s*TU|NGHI\s*DINH|NGHI\s*QUYET|QUYET\s*DINH|LUAT|TT|ND|NQ|QD)\s*(?:SO\s*)?/i, '')
      .trim();
  }

  private normalizeDocCodeForMatch(raw: string): string {
    return this.stripLeadingDocType(raw).replace(/[^A-Z0-9]/g, '');
  }

  private extractCoreDocNumber(raw: string): string {
    const match = (raw || '').match(/\d+\s*\/\s*\d{4}/);
    return match ? match[0].replace(/\s+/g, '') : '';
  }

  private extractDocSuffix(raw: string): string {
    const cleaned = this.stripLeadingDocType(raw).replace(/\s+/g, '');
    const match = cleaned.match(/\d+\/\d{4}\/([A-Z0-9\-]+)/i);
    return match ? match[1].replace(/[^A-Z0-9]/gi, '').toUpperCase() : '';
  }

  private matchReplacedDocuments(
    candidates: Array<{ code: string; conflictType?: string }>,
    existingDocs: any[]
  ): {
    replacedDocuments: ReplacedDocumentConflict[];
    unmatchedReplacedCodes: string[];
  } {
    const replacedDocuments: ReplacedDocumentConflict[] = [];
    const unmatchedReplacedCodes: string[] = [];
    const seenIds = new Set<string>();

    for (const item of candidates) {
      const rawCode = (item.code || '').trim();
      if (!rawCode) continue;

      const normCandidate = this.normalizeDocCodeForMatch(rawCode);
      const coreCandidate = this.extractCoreDocNumber(rawCode);
      const suffixCandidate = this.extractDocSuffix(rawCode);

      const matched = existingDocs.find((doc) => {
        const docCode = String(doc.code || '');
        const normDoc = this.normalizeDocCodeForMatch(docCode);
        const coreDoc = this.extractCoreDocNumber(docCode);
        const suffixDoc = this.extractDocSuffix(docCode);
        if (
          normCandidate &&
          normDoc &&
          (normDoc === normCandidate || normDoc.includes(normCandidate) || normCandidate.includes(normDoc))
        ) {
          return true;
        }
        if (coreCandidate && coreDoc && coreCandidate === coreDoc) {
          if (!suffixCandidate || !suffixDoc || suffixCandidate === suffixDoc) {
            return true;
          }
        }
        return false;
      });

      if (matched) {
        if (!seenIds.has(matched.id)) {
          seenIds.add(matched.id);
          replacedDocuments.push({
            id: matched.id,
            code: matched.code,
            title: matched.title,
            conflictType: item.conflictType === 'amended' ? 'amended' : 'repealed',
            isActive: matched.is_active !== false,
          });
        }
      } else {
        unmatchedReplacedCodes.push(rawCode);
      }
    }

    return { replacedDocuments, unmatchedReplacedCodes };
  }

  private normalizeProgressiveBrackets(rawInput: any): NormalizedTaxBracketPreview[] {
    let list: any[] = [];
    if (Array.isArray(rawInput)) {
      list = rawInput;
    } else if (typeof rawInput === 'string') {
      try {
        const parsed = JSON.parse(rawInput);
        if (Array.isArray(parsed)) list = parsed;
      } catch {
        return [];
      }
    }
    if (list.length === 0) return [];

    const mapped = list
      .map((item: any, idx: number) => {
        const bracket = Number(item?.bracket ?? item?.level ?? item?.tier ?? item?.bracketLevel ?? idx + 1);
        const min = Number(item?.min ?? item?.minIncome ?? item?.monthlyMin ?? item?.monthly_min ?? 0);
        const rawMax =
          item?.max !== undefined
            ? item.max
            : item?.maxIncome !== undefined
            ? item.maxIncome
            : item?.monthlyMax !== undefined
            ? item.monthlyMax
            : item?.monthly_max;
        const max = rawMax !== null && rawMax !== undefined && rawMax !== '' ? Number(rawMax) : null;
        const rate = Number(item?.rate ?? item?.taxRate ?? item?.tax_rate ?? 0);
        const providedQuick =
          item?.quickDeduction !== undefined && item?.quickDeduction !== null && item?.quickDeduction !== ''
            ? Number(item.quickDeduction)
            : item?.subtractionAmount !== undefined && item?.subtractionAmount !== null && item?.subtractionAmount !== ''
            ? Number(item.subtractionAmount)
            : null;
        return { bracket, min, max, rate, providedQuick };
      })
      .filter((b) => Number.isInteger(b.bracket) && b.bracket >= 1 && !Number.isNaN(b.min) && !Number.isNaN(b.rate))
      .sort((a, b) => a.bracket - b.bracket);

    let prevSub = 0;
    let prevRate = 0;
    return mapped.map((item, idx) => {
      const quickDeduction =
        idx === 0 ? 0 : prevSub + Math.round((item.min * (item.rate - prevRate)) / 100);
      prevSub = quickDeduction;
      prevRate = item.rate;
      return {
        bracket: item.bracket,
        level: item.bracket,
        tier: item.bracket,
        min: item.min,
        minIncome: item.min,
        max: item.max,
        maxIncome: item.max,
        rate: item.rate,
        quickDeduction,
      };
    });
  }

  private buildBracketComparisonSummary(
    oldBrackets: NormalizedTaxBracketPreview[],
    newBrackets: NormalizedTaxBracketPreview[]
  ): string {
    const oldRates = oldBrackets.map((b) => `${b.rate}%`).join(', ');
    const newRates = newBrackets.map((b) => `${b.rate}%`).join(', ');
    const topNew = newBrackets[newBrackets.length - 1];
    const topThreshold = topNew ? `${(topNew.min / 1_000_000).toLocaleString('vi-VN')} triệu/tháng` : '';
    return `${oldBrackets.length} bậc (${oldRates}) -> ${newBrackets.length} bậc (${newRates})${topThreshold ? `, bậc cao nhất > ${topThreshold}` : ''}`;
  }

  private extractProgressiveBracketsFromText(fullText: string): {
    brackets: NormalizedTaxBracketPreview[];
    citation: string;
  } {
    const lines = fullText.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const extracted: Array<{ bracket: number; min: number; max: number | null; rate: number; rawLine: string }> = [];
    const seenLevels = new Set<number>();

    const parseThresholdValue = (numStr: string, hasMillionUnit: boolean): number => {
      const raw = Number(numStr.replace(/\./g, '').replace(',', '.'));
      if (Number.isNaN(raw)) return 0;
      if (hasMillionUnit || raw < 1000) return Math.round(raw * 1_000_000);
      return Math.round(raw);
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const levelMatch = line.match(/^(?:bậc\s*(?:thuế\s*)?(?:số\s*)?|b\.?\s*)([1-7])\b[\s:|\-]*(.*)$/i);
      if (!levelMatch) continue;

      const bracket = Number(levelMatch[1]);
      if (seenLevels.has(bracket)) continue;

      let candidateText = levelMatch[2] || '';
      if (!candidateText.includes('%') && i + 1 < lines.length && lines[i + 1].includes('%')) {
        candidateText = `${candidateText} ${lines[i + 1]}`.trim();
      }
      if (!candidateText.includes('%') && i + 2 < lines.length && lines[i + 2].includes('%')) {
        candidateText = `${candidateText} ${lines[i + 2]}`.trim();
      }

      const rateMatch = candidateText.match(/(\d+(?:[.,]\d+)?)\s*%/);
      if (!rateMatch) continue;
      const rate = Number(rateMatch[1].replace(',', '.'));
      const hasMillionContext = /triệu|tr\b/i.test(candidateText);

      let min = 0;
      let max: number | null = null;

      const rangeMatch = candidateText.match(
        /(?:trên|từ)\s*(\d+(?:[.,]\d+)*)\s*(?:triệu(?:\s*đồng)?)?\s*(?:đến|-|–)\s*(\d+(?:[.,]\d+)*)\s*(triệu(?:\s*đồng)?|đồng|VNĐ)?/i
      );
      const uptoMatch = candidateText.match(
        /(?:đến|tới|dưới|<=)\s*(\d+(?:[.,]\d+)*)\s*(triệu(?:\s*đồng)?|đồng|VNĐ)?/i
      );
      const aboveMatch = candidateText.match(
        /(?:trên|từ|lớn\s*hơn|>)\s*(\d+(?:[.,]\d+)*)\s*(triệu(?:\s*đồng)?|đồng|VNĐ)?/i
      );

      if (rangeMatch) {
        const unitFlag = hasMillionContext || /triệu/i.test(rangeMatch[3] || '');
        min = parseThresholdValue(rangeMatch[1], unitFlag);
        max = parseThresholdValue(rangeMatch[2], unitFlag);
      } else if (uptoMatch && bracket === 1) {
        const unitFlag = hasMillionContext || /triệu/i.test(uptoMatch[2] || '');
        min = 0;
        max = parseThresholdValue(uptoMatch[1], unitFlag);
      } else if (aboveMatch) {
        const unitFlag = hasMillionContext || /triệu/i.test(aboveMatch[2] || '');
        min = parseThresholdValue(aboveMatch[1], unitFlag);
        max = null;
      } else {
        continue;
      }

      seenLevels.add(bracket);
      extracted.push({ bracket, min, max, rate, rawLine: line });
    }

    if (extracted.length < 2) {
      return { brackets: [], citation: '' };
    }

    const sorted = this.normalizeProgressiveBrackets(extracted);
    const citationLines = extracted.map((e) => e.rawLine).join('; ').slice(0, 260);
    return { brackets: sorted, citation: citationLines };
  }

  private resolveCurrentSettingValue(
    settingKey: string,
    currentSettings: Awaited<ReturnType<typeof settingService.getPublicSettings>>
  ): { canonicalKey: string; oldValue: any; label: string; unit: string } {
    const map: Record<string, { canonicalKey: string; oldValue: any; label: string; unit: string }> = {
      personal_deduction_monthly: {
        canonicalKey: 'personal_deduction_monthly',
        oldValue: currentSettings.personalDeductionMonthly,
        label: 'Giảm trừ gia cảnh bản thân (tháng)',
        unit: 'VNĐ/tháng',
      },
      personal_deduction_yearly: {
        canonicalKey: 'personal_deduction_yearly',
        oldValue: currentSettings.personalDeductionYearly,
        label: 'Giảm trừ gia cảnh bản thân (năm)',
        unit: 'VNĐ/năm',
      },
      dependent_deduction_monthly: {
        canonicalKey: 'dependent_deduction_monthly',
        oldValue: currentSettings.dependentDeductionMonthly,
        label: 'Giảm trừ người phụ thuộc (tháng)',
        unit: 'VNĐ/tháng',
      },
      dependent_deduction_yearly: {
        canonicalKey: 'dependent_deduction_yearly',
        oldValue: currentSettings.dependentDeductionYearly,
        label: 'Giảm trừ người phụ thuộc (năm)',
        unit: 'VNĐ/năm',
      },
      base_salary: {
        canonicalKey: 'base_salary',
        oldValue: currentSettings.baseSalary,
        label: 'Mức lương cơ sở',
        unit: 'VNĐ/tháng',
      },
      exemption_threshold: {
        canonicalKey: 'exemption_threshold',
        oldValue: currentSettings.exemptionThreshold,
        label: 'Ngưỡng miễn thuế quyết toán',
        unit: 'VNĐ',
      },
      tax_exemption_threshold: {
        canonicalKey: 'exemption_threshold',
        oldValue: currentSettings.exemptionThreshold,
        label: 'Ngưỡng miễn thuế quyết toán',
        unit: 'VNĐ',
      },
      withholding_threshold: {
        canonicalKey: 'withholding_threshold',
        oldValue: currentSettings.withholdingThreshold,
        label: 'Ngưỡng khấu trừ vãng lai',
        unit: 'VNĐ/lần',
      },
      withholding_flat_rate: {
        canonicalKey: 'withholding_flat_rate',
        oldValue: currentSettings.withholdingFlatRate,
        label: 'Thuế suất khấu trừ vãng lai',
        unit: '%',
      },
      max_voluntary_pension_yearly: {
        canonicalKey: 'max_voluntary_pension_yearly',
        oldValue: currentSettings.maxVoluntaryPensionYearly,
        label: 'Trần giảm trừ hưu trí tự nguyện (năm)',
        unit: 'VNĐ/năm',
      },
      progressive_tax_brackets: {
        canonicalKey: 'progressive_tax_brackets',
        oldValue: currentSettings.progressiveTaxBrackets,
        label: 'Biểu thuế lũy tiến từng phần',
        unit: 'bậc',
      },
    };

    return (
      map[settingKey] || {
        canonicalKey: settingKey,
        oldValue: null,
        label: settingKey,
        unit: '',
      }
    );
  }

  private parseVietnameseAmount(rawNum: string, unitWord?: string): number {
    const cleaned = rawNum.replace(/\s+/g, '');
    let val = Number(cleaned.replace(/\./g, '').replace(',', '.'));
    if (isNaN(val)) {
      val = Number(cleaned.replace(/[^0-9]/g, '')) || 0;
    }
    const lowerUnit = (unitWord || '').toLowerCase();
    if (lowerUnit.includes('triệu') || lowerUnit.includes('tr')) {
      val = Math.round(val * 1_000_000);
    }
    return Math.round(val);
  }

  private extractHeaderDocumentCode(fullText: string, cleanFileName: string): string {
    const headerSlice = fullText.slice(0, 1500);

    // 1. Ưu tiên tuyệt đối dòng "Số: XX/YYYY/..." ở phần đầu văn bản
    const soHeaderMatch = headerSlice.match(
      /(?:^|\n|\s)(?:Số|Ký\s*hiệu)\s*[:.]?\s*([0-9]{1,4}\/[0-9]{4}\/[A-ZĐ0-9\-]+)/i
    );
    if (soHeaderMatch?.[1]) {
      return soHeaderMatch[1].trim();
    }

    // 2. Quét từng dòng phần đầu (loại trừ các dòng nhắc đến văn bản cũ bị bãi bỏ/thay thế/căn cứ)
    const headerLines = headerSlice.split('\n');
    for (const line of headerLines) {
      if (/(?:bãi\s*bỏ|thay\s*thế|hết\s*hiệu\s*lực|sửa\s*đổi|bổ\s*sung|căn\s*cứ)/i.test(line)) {
        continue;
      }
      const lineCodeMatch = line.match(
        /(?:Thông\s*tư|Nghị\s*định|Nghị\s*quyết|Luật|Quyết\s*định|TT|NĐ|NQ|QĐ)?\s*(?:số\s*)?([0-9]{1,4}\/[0-9]{4}\/[A-ZĐ0-9\-]+)/i
      );
      if (lineCodeMatch?.[1]) {
        return lineCodeMatch[1].trim();
      }
    }

    // 3. Dự phòng từ tên file
    const fileCodeMatch = cleanFileName.match(/([0-9]{1,4}[\/_-][0-9]{4}[\/_-][A-ZĐ0-9\-]+)/i);
    if (fileCodeMatch?.[1]) {
      return fileCodeMatch[1].replace(/_/g, '/').trim();
    }

    return cleanFileName.slice(0, 90);
  }

  private buildDeterministicPreviewFallback(
    fullText: string,
    fileName: string,
    chunksPreview: PreviewChunkItem[],
    contentHash: string,
    currentSettings: Awaited<ReturnType<typeof settingService.getPublicSettings>>,
    existingDocs: any[]
  ): PreviewRagDocumentResult {
    const cleanFileName = fileName.replace(/\.[^/.]+$/, '').trim();
    const extractedCode = this.extractHeaderDocumentCode(fullText, cleanFileName);

    const firstLines = fullText
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 10)
      .slice(0, 4);
    const extractedTitle = firstLines.join(' — ').slice(0, 220) || cleanFileName;

    let category = 'Thông tư Bộ Tài Chính';
    if (/nghị\s*định|nđ-cp/i.test(extractedCode) || /nghị\s*định|nđ-cp/i.test(fullText.slice(0, 800))) {
      category = 'Nghị định Chính phủ';
    } else if (/nghị\s*quyết|ubtvqh/i.test(extractedCode) || /nghị\s*quyết|ubtvqh/i.test(fullText.slice(0, 800))) {
      category = 'Nghị quyết UBTVQH';
    } else if (/luật\s+thuế|qh\d+/i.test(extractedCode) || /luật\s+thuế|qh\d+/i.test(fullText.slice(0, 800))) {
      category = 'Luật Quốc hội';
    }

    const effectiveYearMatch =
      fullText.match(/hiệu\s*lực\s*(?:thi\s*hành\s*)?(?:kể\s*)?từ\s*(?:ngày\s*\d{1,2}\/\d{1,2}\/|năm\s*)?(20\d{2})/i) ||
      fullText.match(/áp\s*dụng\s*(?:cho\s*)?(?:kỳ\s*tính\s*thuế\s*)?năm\s*(20\d{2})/i);
    const effectiveFromYear = effectiveYearMatch ? Number(effectiveYearMatch[1]) : null;

    const repealedCandidates: Array<{ code: string; conflictType: 'repealed' | 'amended' }> = [];
    const seenCandidateKeys = new Set<string>();
    const collectConflictsFromSegment = (segment: string) => {
      const isRepeal = /(?:bãi\s*bỏ|thay\s*thế|hết\s*hiệu\s*lực)/i.test(segment);
      const isAmend = /(?:sửa\s*đổi|bổ\s*sung)/i.test(segment);
      if (!isRepeal && !isAmend) return;
      const refs = segment.matchAll(
        /\b(?:TT|NĐ|NQ|QĐ|Thông\s*tư|Nghị\s*định|Nghị\s*quyết|Quyết\s*định)?\s*(?:số\s*)?([0-9]{1,4}\/[0-9]{4}(?:\/[A-ZĐ0-9\-]+)?)/gi
      );
      for (const m of refs) {
        const foundCode = m[1].trim();
        const normFound = this.normalizeDocCodeForMatch(foundCode);
        if (normFound && normFound !== this.normalizeDocCodeForMatch(extractedCode) && !seenCandidateKeys.has(normFound)) {
          seenCandidateKeys.add(normFound);
          repealedCandidates.push({
            code: foundCode,
            conflictType: isRepeal ? 'repealed' : 'amended',
          });
        }
      }
    };

    const sentences = fullText.split(/(?<=[\.\n;])\s+/);
    for (const s of sentences) {
      collectConflictsFromSegment(s);
    }
    const keywordWindows = fullText.matchAll(/(?:bãi\s*bỏ|thay\s*thế|hết\s*hiệu\s*lực|sửa\s*đổi|bổ\s*sung)[^\n.]{0,200}/gi);
    for (const w of keywordWindows) {
      collectConflictsFromSegment(w[0]);
    }

    const { replacedDocuments, unmatchedReplacedCodes } = this.matchReplacedDocuments(repealedCandidates, existingDocs);

    const proposedSettingChanges: ProposedSettingChange[] = [];
    const addedSettingKeys = new Set<string>();
    const pushProposedSetting = (key: string, newVal: number, citation: string) => {
      if (newVal <= 0 || addedSettingKeys.has(key)) return;
      const meta = this.resolveCurrentSettingValue(key, currentSettings);
      if (newVal !== meta.oldValue) {
        addedSettingKeys.add(key);
        proposedSettingChanges.push({
          settingKey: meta.canonicalKey,
          label: meta.label,
          oldValue: meta.oldValue,
          newValue: newVal,
          unit: meta.unit,
          citation: citation.trim().slice(0, 220),
          effectiveDate: effectiveFromYear ? `${effectiveFromYear}-01-01` : null,
        });
      }
    };

    const personalMatch =
      fullText.match(
        /(?:bản\s*thân\s*người\s*nộp\s*thuế|đối\s*tượng\s*nộp\s*thuế|giảm\s*trừ[^\n;]{0,60}bản\s*thân)[^\n;]{0,150}?(?:lên|thành)\s*(?:mức\s*)?(\d+(?:[\.,]\d+)*)\s*(triệu\s*đồng|triệu|đồng|VNĐ|đ)(?:\s*\/\s*tháng)?/i
      ) ||
      fullText.match(
        /(?:bản\s*thân\s*người\s*nộp\s*thuế|đối\s*tượng\s*nộp\s*thuế|giảm\s*trừ[^\n;]{0,60}bản\s*thân)[^\n;]{0,80}?(?:là|mức)\s*(\d+(?:[\.,]\d+)*)\s*(triệu\s*đồng|triệu|đồng|VNĐ|đ)(?:\s*\/\s*tháng)?/i
      ) ||
      fullText.match(
        /(?:giảm\s*trừ[^\n;]{0,40}bản\s*thân|người\s*nộp\s*thuế)[^0-9\n;]{0,40}(\d+(?:[\.,]\d+)*)\s*(triệu\s*đồng|triệu|đồng|VNĐ)(?:\s*\/\s*tháng)?/i
      );
    if (personalMatch) {
      const newVal = this.parseVietnameseAmount(personalMatch[1], personalMatch[2]);
      pushProposedSetting('personal_deduction_monthly', newVal, personalMatch[0]);
    }

    const depMatch =
      fullText.match(
        /(?:mỗi\s*người\s*phụ\s*thuộc|người\s*phụ\s*thuộc)[^\n;]{0,150}?(?:lên|thành)\s*(?:mức\s*)?(\d+(?:[\.,]\d+)*)\s*(triệu\s*đồng|triệu|đồng|VNĐ|đ)(?:\s*\/\s*tháng)?/i
      ) ||
      fullText.match(
        /(?:mỗi\s*người\s*phụ\s*thuộc|người\s*phụ\s*thuộc)[^\n;]{0,80}?(?:là|mức)\s*(\d+(?:[\.,]\d+)*)\s*(triệu\s*đồng|triệu|đồng|VNĐ|đ)(?:\s*\/\s*tháng)?/i
      ) ||
      fullText.match(
        /(?:mỗi\s*người\s*phụ\s*thuộc|người\s*phụ\s*thuộc)[^0-9\n;]{0,40}(\d+(?:[\.,]\d+)*)\s*(triệu\s*đồng|triệu|đồng|VNĐ)(?:\s*\/\s*tháng)?/i
      );
    if (depMatch) {
      const newVal = this.parseVietnameseAmount(depMatch[1], depMatch[2]);
      pushProposedSetting('dependent_deduction_monthly', newVal, depMatch[0]);
    }

    const exemptionMatch =
      fullText.match(
        /miễn\s*thuế[^\n;]{0,150}?từ\s*(\d+(?:[\.,]\d+)*)\s*(triệu\s*đồng|triệu|đồng|VNĐ|đ)\s*trở\s*xuống/i
      ) ||
      fullText.match(
        /từ\s*(\d+(?:[\.,]\d+)*)\s*(triệu\s*đồng|triệu|đồng|VNĐ|đ)\s*trở\s*xuống[^\n;]{0,100}?miễn\s*thuế/i
      );
    if (exemptionMatch) {
      const newVal = this.parseVietnameseAmount(exemptionMatch[1], exemptionMatch[2]);
      pushProposedSetting('exemption_threshold', newVal, exemptionMatch[0]);
    }

    const baseSalaryMatch = fullText.match(
      /lương\s*cơ\s*sở[^\n;]{0,80}?(?:lên|thành|là|mức)?\s*(\d+(?:[\.,]\d+)*)\s*(triệu\s*đồng|triệu|đồng|VNĐ|đ)/i
    );
    if (baseSalaryMatch) {
      const newVal = this.parseVietnameseAmount(baseSalaryMatch[1], baseSalaryMatch[2]);
      pushProposedSetting('base_salary', newVal, baseSalaryMatch[0]);
    }

    const extractedBracketsResult = this.extractProgressiveBracketsFromText(fullText);
    if (extractedBracketsResult.brackets.length >= 2) {
      const normalizedOldBrackets = this.normalizeProgressiveBrackets(currentSettings.progressiveTaxBrackets);
      const oldSig = JSON.stringify(normalizedOldBrackets.map((b) => ({ b: b.bracket, min: b.min, max: b.max, r: b.rate })));
      const newSig = JSON.stringify(extractedBracketsResult.brackets.map((b) => ({ b: b.bracket, min: b.min, max: b.max, r: b.rate })));
      if (oldSig !== newSig) {
        proposedSettingChanges.push({
          settingKey: 'progressive_tax_brackets',
          label: 'Biểu thuế lũy tiến từng phần',
          oldValue: normalizedOldBrackets,
          newValue: extractedBracketsResult.brackets,
          unit: 'bậc',
          citation: extractedBracketsResult.citation || 'Biểu thuế lũy tiến từng phần trong văn bản',
          effectiveDate: effectiveFromYear ? `${effectiveFromYear}-01-01` : null,
          comparisonSummary: this.buildBracketComparisonSummary(normalizedOldBrackets, extractedBracketsResult.brackets),
        });
      }
    }

    return {
      extractedMetadata: {
        code: extractedCode,
        title: extractedTitle,
        category,
        effectiveFromYear,
        effectiveToYear: null,
        summary: fullText.slice(0, 320).replace(/\s+/g, ' ').trim(),
      },
      replacedDocuments,
      unmatchedReplacedCodes,
      proposedSettingChanges,
      suggestedSettings: proposedSettingChanges,
      chunksCountPreview: chunksPreview.length,
      chunksPreview,
      contentHash,
      duplicateMatches: this.findDuplicateMatches(contentHash, extractedTitle, existingDocs),
      usedFallback: true,
    };
  }

  public async previewDocument(
    options: {
      fileBuffer: Buffer;
      mimeType: string;
      fileName: string;
      userContext?: UserContext;
      ocrStartPage?: number;
      ocrEndPage?: number;
    },
    externalClient?: PoolClient
  ): Promise<PreviewRagDocumentResult> {
    const {
      fullText,
      chunks,
      extractionMethod,
      ocrTruncated,
      ocrWarnings,
      totalPages,
      ocrStartPage,
      ocrEndPage,
    } = await this.parseAndChunkDocument(
      options.fileBuffer,
      options.mimeType,
      options.fileName,
      {
        startPage: options.ocrStartPage,
        endPage: options.ocrEndPage,
      }
    );

    const contentHash = this.computeContentHash(fullText);

    const chunksPreview: PreviewChunkItem[] = chunks.map((content, idx) => ({
      index: idx + 1,
      wordCount: content.split(/\s+/).filter(Boolean).length,
      content,
    }));

    const dbStart = Date.now();
    console.info(`[RAG Pipeline] [db-context] start file=${options.fileName}`);
    const loadContextFromDb = async (client: PoolClient) => {
      const settings = await settingService.getPublicSettings(client);
      const docs = await this.getDocuments(client);
      return { settings, docs };
    };

    const { settings: currentSettings, docs: existingDocs } = externalClient
      ? await loadContextFromDb(externalClient)
      : await withUserContext(options.userContext, loadContextFromDb);
    console.info(
      `[RAG Pipeline] [db-context] done file=${options.fileName} docs=${existingDocs.length} durationMs=${Date.now() - dbStart}`
    );

    const fallback: PreviewRagDocumentResult = {
      ...this.buildDeterministicPreviewFallback(
        fullText,
        options.fileName,
        chunksPreview,
        contentHash,
        currentSettings,
        existingDocs
      ),
      extractionMethod,
      ocrTruncated,
      ocrWarnings,
      totalPages,
      ocrStartPage,
      ocrEndPage,
    };

    if (!env.GEMINI.apiKey) {
      return fallback;
    }

    const existingListText = existingDocs
      .map((d) => `- ${d.code}: ${d.title} (active=${d.is_active !== false})`)
      .join('\n');

    const analysisText =
      fullText.length > 11000
        ? `${fullText.slice(0, 8000)}\n\n[... PHẦN GIỮA VĂN BẢN ĐƯỢC LƯỢC BỚT (${fullText.length - 11000} KÝ TỰ) ...]\n\n${fullText.slice(-3000)}`
        : fullText;

    const prompt = `Bạn là Chuyên gia Pháp chế Thuế TNCN Việt Nam. Hãy phân tích văn bản quy phạm pháp luật sau và trả về DUY NHẤT một JSON object hợp lệ (không markdown) theo đúng schema:
{
  "extractedMetadata": {
    "code": "Số hiệu CHÍNH THỨC ở dòng tiêu đề đầu văn bản này (VD: 'Số: 99/2026/TT-BTC' -> '99/2026/TT-BTC'). TUYỆT ĐỐI KHÔNG lấy mã văn bản cũ được nhắc ở điều khoản bãi bỏ/thay thế/căn cứ.",
    "title": "Tên trích yếu văn bản",
    "category": "Thông tư Bộ Tài Chính | Nghị định Chính phủ | Nghị quyết UBTVQH | Luật Quốc hội",
    "effectiveFromYear": number | null,
    "effectiveToYear": number | null,
    "summary": "Tóm tắt ngắn gọn phạm vi áp dụng trong 1-2 câu"
  },
  "replacedDocuments": [
    { "code": "Số hiệu văn bản cũ bị bãi bỏ/thay thế/hết hiệu lực/sửa đổi (VD: 111/2013/TT-BTC hoặc TT 111/2013/TT-BTC)", "conflictType": "repealed" | "amended" }
  ],
  "proposedSettingChanges": [
    {
      "settingKey": "personal_deduction_monthly | personal_deduction_yearly | dependent_deduction_monthly | dependent_deduction_yearly | base_salary | exemption_threshold | withholding_threshold | withholding_flat_rate | max_voluntary_pension_yearly | progressive_tax_brackets",
      "label": "Tên tham số tiếng Việt",
      "newValue": "number cho các tham số đơn lẻ, HOẶC mảng các bậc cho progressive_tax_brackets: [{\"bracket\":1,\"level\":1,\"minIncome\":0,\"maxIncome\":10000000,\"rate\":5,\"quickDeduction\":0}, ...] (đơn vị VNĐ/tháng, bậc cao nhất maxIncome: null, hỗ trợ mọi số lượng bậc như 5 bậc hoặc 7 bậc)",
      "unit": "VNĐ/tháng | VNĐ/năm | VNĐ | % | bậc",
      "citation": "Trích nguyên văn ngắn gọn Điều/Khoản chứa số liệu",
      "effectiveDate": "YYYY-MM-DD hoặc null",
      "comparisonSummary": "Mô tả so sánh ngắn gọn giữa quy định cũ và mới nếu có"
    }
  ]
}

QUY TẮC BÓC TÁCH BẮT BUỘC:
1. Chỉ trích xuất các tham số MỚI ĐƯỢC QUY ĐỊNH trong văn bản (ví dụ cụm "từ ... lên X đồng" phải lấy số MỚI X, không lấy số cũ).
2. Bắt buộc bóc tách đầy đủ nếu xuất hiện:
   - Mức giảm trừ bản thân người nộp thuế/tháng -> "personal_deduction_monthly" (VNĐ).
   - Mức giảm trừ mỗi người phụ thuộc/tháng -> "dependent_deduction_monthly" (VNĐ).
   - Ngưỡng miễn thuế quyết toán ("miễn thuế ... từ Z đồng trở xuống") -> "exemption_threshold" (VNĐ).
   - Ngưỡng thu nhập chịu thuế / ngưỡng khấu trừ tại nguồn -> "withholding_threshold" (VNĐ) hoặc "withholding_flat_rate" (%).
   - Thay đổi biểu thuế lũy tiến từng phần (ví dụ rút gọn 7 bậc xuống 5 bậc hoặc đổi ngưỡng thu nhập/thuế suất từng bậc) -> "progressive_tax_brackets" với newValue là mảng đầy đủ các bậc (bracket, level, minIncome, maxIncome, rate, quickDeduction tính theo VNĐ/tháng).
3. Với mỗi văn bản bị thay thế/bãi bỏ/sửa đổi, đối chiếu với DANH MỤC VĂN BẢN HIỆN CÓ bên dưới và ưu tiên ghi đúng số hiệu xuất hiện cạnh từ khóa đó.

THAM SỐ THUẾ HIỆN HÀNH TRONG HỆ THỐNG:
${JSON.stringify({
  personal_deduction_monthly: currentSettings.personalDeductionMonthly,
  personal_deduction_yearly: currentSettings.personalDeductionYearly,
  dependent_deduction_monthly: currentSettings.dependentDeductionMonthly,
  dependent_deduction_yearly: currentSettings.dependentDeductionYearly,
  base_salary: currentSettings.baseSalary,
  exemption_threshold: currentSettings.exemptionThreshold,
  withholding_threshold: currentSettings.withholdingThreshold,
  withholding_flat_rate: currentSettings.withholdingFlatRate,
  max_voluntary_pension_yearly: currentSettings.maxVoluntaryPensionYearly,
  progressive_tax_brackets: currentSettings.progressiveTaxBrackets,
})}

DANH MỤC VĂN BẢN HIỆN CÓ TRONG KHO RAG:
${existingListText || '(Trống)'}

NỘI DUNG VĂN BẢN MỚI:
${analysisText}`;

    const candidateModels = this.getMetadataCandidateModels();
    const genClient = this.getClient();

    for (const modelName of candidateModels) {
      const aiStart = Date.now();
      const abortController = new AbortController();
      console.info(`[RAG Pipeline] [ai-metadata] start file=${options.fileName} model=${modelName}`);
      try {
        const model = genClient.getGenerativeModel({
          model: modelName,
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
          },
        });

        const res = await this.withTimeout(
          model.generateContent(prompt, {
            signal: abortController.signal,
            timeout: this.AI_METADATA_TIMEOUT_MS,
          }),
          this.AI_METADATA_TIMEOUT_MS,
          `Timeout previewDocument (${modelName})`,
          () => abortController.abort(new Error(`Timeout previewDocument (${modelName})`))
        );
        const rawJson = res.response.text();
        console.info(
          `[RAG Pipeline] [ai-metadata] done file=${options.fileName} model=${modelName} durationMs=${Date.now() - aiStart}`
        );
        const cleanedJson = rawJson
          .trim()
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/```$/i, '')
          .trim();
        const parsed = JSON.parse(cleanedJson);

        const meta = parsed.extractedMetadata || {};
        const aiReplaced = Array.isArray(parsed.replacedDocuments) ? parsed.replacedDocuments : [];
        const matchedResult = this.matchReplacedDocuments(aiReplaced, existingDocs);

        const aiChanges = Array.isArray(parsed.proposedSettingChanges) ? parsed.proposedSettingChanges : [];
        const proposedSettingChanges: ProposedSettingChange[] = [];
        for (const ch of aiChanges) {
          if (!ch?.settingKey || ch.newValue === undefined || ch.newValue === null) continue;
          const resolved = this.resolveCurrentSettingValue(String(ch.settingKey), currentSettings);
          if (resolved.canonicalKey === 'progressive_tax_brackets') {
            const normalizedOld = this.normalizeProgressiveBrackets(resolved.oldValue);
            const normalizedNew = this.normalizeProgressiveBrackets(ch.newValue);
            if (!this.validateNormalizedBrackets(normalizedNew)) continue;
            proposedSettingChanges.push({
              settingKey: resolved.canonicalKey,
              label: ch.label || resolved.label,
              oldValue: normalizedOld,
              newValue: normalizedNew,
              unit: ch.unit || resolved.unit,
              citation: ch.citation || 'Theo nội dung văn bản tải lên',
              effectiveDate: ch.effectiveDate || null,
              comparisonSummary:
                ch.comparisonSummary || this.buildBracketComparisonSummary(normalizedOld, normalizedNew),
            });
            continue;
          }
          if (!this.isValidProposedSettingValue(resolved.canonicalKey, ch.newValue)) {
            continue;
          }
          proposedSettingChanges.push({
            settingKey: resolved.canonicalKey,
            label: ch.label || resolved.label,
            oldValue: resolved.oldValue,
            newValue: Number(ch.newValue),
            unit: ch.unit || resolved.unit,
            citation: ch.citation || 'Theo nội dung văn bản tải lên',
            effectiveDate: ch.effectiveDate || null,
            comparisonSummary: ch.comparisonSummary || undefined,
          });
        }

        const mergedSettingChanges = (() => {
          const merged = [...proposedSettingChanges];
          const existingKeys = new Set(merged.map((m) => m.settingKey));
          for (const fbItem of fallback.proposedSettingChanges) {
            if (!existingKeys.has(fbItem.settingKey)) {
              merged.push(fbItem);
            }
          }
          return merged;
        })();

        const resolvedTitle = String(meta.title || fallback.extractedMetadata.title).trim();
        const aiCode = String(meta.code || '').trim();
        const fallbackCode = String(fallback.extractedMetadata.code || '').trim();
        const resolvedCode = !this.isPlaceholderDocumentCode(aiCode)
          ? aiCode
          : !this.isPlaceholderDocumentCode(fallbackCode)
          ? fallbackCode
          : '';
        return {
          extractedMetadata: {
            code: resolvedCode,
            title: resolvedTitle,
            category: String(meta.category || fallback.extractedMetadata.category).trim(),
            effectiveFromYear: meta.effectiveFromYear ? Number(meta.effectiveFromYear) : fallback.extractedMetadata.effectiveFromYear,
            effectiveToYear: meta.effectiveToYear ? Number(meta.effectiveToYear) : null,
            summary: String(meta.summary || fallback.extractedMetadata.summary).trim(),
          },
          replacedDocuments: matchedResult.replacedDocuments.length > 0 ? matchedResult.replacedDocuments : fallback.replacedDocuments,
          unmatchedReplacedCodes: matchedResult.unmatchedReplacedCodes,
          proposedSettingChanges: mergedSettingChanges,
          suggestedSettings: mergedSettingChanges,
          chunksCountPreview: chunks.length,
          chunksPreview,
          contentHash,
          duplicateMatches: this.findDuplicateMatches(contentHash, resolvedTitle, existingDocs),
          usedFallback: false,
          extractionMethod,
          ocrTruncated,
          ocrWarnings,
          totalPages,
          ocrStartPage,
          ocrEndPage,
        };
      } catch (err: any) {
        const msg = String(err?.message || err).replace(/key=[^&\s]+/gi, 'key=[REDACTED]');
        console.warn(
          `[RAG Pipeline] [ai-metadata] error file=${options.fileName} model=${modelName} durationMs=${Date.now() - aiStart} error=${msg.slice(0, 80)}`
        );
        const errStatus = Number(err?.status || err?.statusCode || 0);
        if (
          errStatus === 404 ||
          msg.includes('429') ||
          msg.includes('quota') ||
          msg.includes('ResourceExhausted') ||
          this.classifyRateLimitError(err) === 'daily_quota'
        ) {
          break;
        }
      }
    }

    return fallback;
  }

  /**
   * 3. Nạp tài liệu toàn trình: Parse -> Chunk -> Embed -> Insert Database -> Cập nhật vòng đời văn bản cũ
   */
  public async ingestDocument(
    options: IngestDocumentOptions,
    externalClient?: PoolClient
  ): Promise<IngestResult> {
    const { fileBuffer, mimeType, fileName, userId } = options;

    const { fullText, chunks } = await this.parseAndChunkDocument(
      fileBuffer,
      mimeType,
      fileName,
      {
        startPage: options.ocrStartPage,
        endPage: options.ocrEndPage,
      }
    );

    if (chunks.length === 0) {
      throw new ValidationError('Không thể phân đoạn văn bản từ tệp này.');
    }

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const parseNullableYear = (val: unknown): number | null => {
      if (val === undefined || val === null) return null;
      const s = String(val).trim();
      if (!s || s === 'null' || s === 'undefined' || s === 'NaN') return null;
      const n = Number(s);
      return Number.isInteger(n) && n >= 1900 && n <= 2100 ? n : null;
    };
    const normalizeTextArray = (val: unknown): string[] => {
      if (Array.isArray(val)) {
        return val.map((item) => String(item ?? '').trim()).filter(Boolean);
      }
      if (typeof val === 'string') {
        const trimmed = val.trim();
        if (!trimmed || trimmed === '[]' || trimmed === 'null' || trimmed === 'undefined') return [];
        if (trimmed.startsWith('[')) {
          try {
            const parsed = JSON.parse(trimmed);
            if (Array.isArray(parsed)) {
              return parsed.map((item) => String(item ?? '').trim()).filter(Boolean);
            }
          } catch {
          }
        }
        return trimmed.split(',').map((s) => s.trim()).filter(Boolean);
      }
      return [];
    };

    const cleanFileName = fileName.replace(/\.[^/.]+$/, '').trim() || '';
    if (options.code !== undefined) {
      const explicitCode = options.code.trim();
      if (!explicitCode) {
        throw new ValidationError('Số hiệu văn bản không được để trống.');
      }
      if (this.isPlaceholderDocumentCode(explicitCode)) {
        throw new ValidationError(
          'Số hiệu văn bản không được đặt là giá trị giữ chỗ ("N/A", "Chưa xác định", "Không xác định"). Vui lòng nhập số hiệu văn bản chính thức.'
        );
      }
    } else if (this.isPlaceholderDocumentCode(cleanFileName)) {
      throw new ValidationError(
        'Tên tệp không chứa số hiệu văn bản hợp lệ. Vui lòng nhập số hiệu chính thức.'
      );
    }

    const rawCode = this.normalizeDocumentCode(options.code?.trim() || cleanFileName);
    if (!rawCode || this.isPlaceholderDocumentCode(rawCode) || rawCode.length < 3) {
      throw new ValidationError(
        'Số hiệu văn bản phải có tối thiểu 3 ký tự hợp lệ và không được dùng giá trị giữ chỗ ("N/A", "Chưa xác định").'
      );
    }
    const docCode = rawCode;
    const docTitle = (options.title?.trim() || cleanFileName || docCode).slice(0, 500);
    const docCategory = (options.category?.trim() || 'Thông tư Bộ Tài Chính').slice(0, 100);
    const effectiveFromYear = parseNullableYear(options.effectiveFromYear);
    const effectiveToYear = parseNullableYear(options.effectiveToYear);
    if (
      effectiveFromYear !== null &&
      effectiveToYear !== null &&
      effectiveToYear < effectiveFromYear
    ) {
      throw new ValidationError('Năm hết hiệu lực phải lớn hơn hoặc bằng năm bắt đầu hiệu lực.');
    }
    const isActive =
      options.isActive === undefined || options.isActive === null
        ? true
        : String(options.isActive).trim().toLowerCase() !== 'false';
    const replacedDocumentCodes = normalizeTextArray(options.replacedDocumentCodes);
    const deactivateDocumentIds = normalizeTextArray(options.deactivateDocumentIds).filter((id) =>
      uuidRegex.test(id)
    );
    const safeUserId = userId && uuidRegex.test(String(userId)) ? String(userId) : null;
    const conflictMode: 'reject' | 'overwrite' =
      options.conflictMode === 'overwrite' ? 'overwrite' : 'reject';
    const contentHash = this.computeContentHash(fullText);

    const dbUserContext: UserContext | undefined =
      options.userContext ||
      (safeUserId
        ? { id: safeUserId, email: 'admin@thutra.local', role: 'super_admin' }
        : undefined);

    const lookupExistingConflicts = async (client: PoolClient) => {
      const conflictRes = await client.query<{
        id: string;
        code: string;
        title: string;
        effective_from_year: number | null;
        effective_to_year: number | null;
        vector_status: string;
        chunks_count: number;
        upload_count: number;
        is_active: boolean;
        content_hash: string | null;
      }>(
        `SELECT id, code, title, effective_from_year, effective_to_year, vector_status,
                chunks_count, COALESCE(upload_count, 1) AS upload_count, is_active, content_hash
         FROM rag_legal_documents
         WHERE LOWER(code) = LOWER($1)
            OR (content_hash IS NOT NULL AND content_hash = $2)
         ORDER BY CASE WHEN LOWER(code) = LOWER($1) THEN 0 ELSE 1 END, created_at DESC;`,
        [docCode, contentHash]
      );
      return conflictRes.rows;
    };

    const existingConflicts = externalClient
      ? await lookupExistingConflicts(externalClient)
      : await withUserContext(dbUserContext, lookupExistingConflicts);

    const codeMatch = existingConflicts.find(
      (row) => row.code.trim().toLowerCase() === docCode.toLowerCase()
    );
    const hashMatch = existingConflicts.find(
      (row) =>
        row.content_hash === contentHash &&
        row.code.trim().toLowerCase() !== docCode.toLowerCase()
    );
    const primaryConflict = codeMatch || hashMatch;

    if (primaryConflict && conflictMode === 'reject') {
      const conflictType: 'code' | 'content_hash' = codeMatch ? 'code' : 'content_hash';
      const existingDocument = {
        id: primaryConflict.id,
        code: primaryConflict.code,
        title: primaryConflict.title,
        effectiveFromYear:
          primaryConflict.effective_from_year !== null
            ? Number(primaryConflict.effective_from_year)
            : null,
        effectiveToYear:
          primaryConflict.effective_to_year !== null
            ? Number(primaryConflict.effective_to_year)
            : null,
        vectorStatus: primaryConflict.vector_status || 'Ready',
        chunksCount: Number(primaryConflict.chunks_count || 0),
        uploadCount: Number(primaryConflict.upload_count || 1),
        isActive: Boolean(primaryConflict.is_active),
      };
      const conflictMsg =
        conflictType === 'code'
          ? `Số hiệu văn bản "${existingDocument.code}" đã tồn tại trong kho RAG ("${existingDocument.title}"). Vui lòng chọn ghi đè hoặc đổi sang số hiệu khác.`
          : `Nội dung tệp tải lên trùng hoàn toàn (SHA-256) với văn bản "${existingDocument.code}" (${existingDocument.title}) đã có trong kho RAG.`;
      throw new RagDocumentConflictError(conflictMsg, {
        conflictType,
        existingDocument,
      });
    }

    const embeddedResults = await this.generateEmbeddingsBatch(chunks, 1);
    const chunkEmbeddings = embeddedResults.map((item) => item.embedding);
    const degradedChunksCount = embeddedResults.filter((item) => item.usedFallback).length;
    const succeededChunksCount = chunks.length - degradedChunksCount;
    const lastEmbeddingError = embeddedResults
      .map((item) => item.errorReason)
      .filter((reason): reason is string => Boolean(reason))
      .pop();
    const vectorStatus: 'Ready' | 'Degraded' = degradedChunksCount > 0 ? 'Degraded' : 'Ready';

    if (
      conflictMode === 'overwrite' &&
      primaryConflict &&
      primaryConflict.vector_status === 'Ready' &&
      degradedChunksCount > 0
    ) {
      throw new AppError(
        `Không thể ghi đè văn bản đang ở trạng thái Ready ("${primaryConflict.code}") vì có ${degradedChunksCount}/${chunks.length} phân đoạn không thể nhúng vector Gemini. Dữ liệu và vector cũ trong kho vẫn được giữ nguyên.`,
        503,
        'RAG_OVERWRITE_DEGRADED_BLOCKED'
      );
    }

    console.log(
      `[RagService.ingestDocument] code=${docCode} chunks=${chunks.length} ok=${succeededChunksCount} fallback=${degradedChunksCount} vectorStatus=${vectorStatus}${lastEmbeddingError ? ` lastError=${lastEmbeddingError.slice(0, 120)}` : ''}`
    );

    const persistWrites = async (
      client: PoolClient
    ): Promise<{ documentId: string; deactivatedCount: number; wasUpdated: boolean; uploadCount: number }> => {
      let documentId: string;
      let wasUpdated = false;
      let uploadCount = 1;

      if (conflictMode === 'overwrite' && primaryConflict) {
        const updateExistingQuery = `
          UPDATE rag_legal_documents
          SET code = $2,
              title = $3,
              category = $4,
              chunks_count = $5,
              vector_status = $6,
              full_content = $7,
              is_active = $8,
              effective_from_year = $9,
              effective_to_year = $10,
              replaced_document_codes = $11::text[],
              upload_count = COALESCE(upload_count, 1) + 1,
              content_hash = $12,
              last_embedded_at = NOW(),
              updated_at = NOW()
          WHERE id = $1
          RETURNING id, upload_count;
        `;
        const updRes = await client.query(updateExistingQuery, [
          primaryConflict.id,
          docCode,
          docTitle,
          docCategory,
          chunks.length,
          vectorStatus,
          fullText.slice(0, 100000),
          isActive,
          effectiveFromYear,
          effectiveToYear,
          replacedDocumentCodes,
          contentHash,
        ]);
        documentId = updRes.rows[0].id;
        wasUpdated = true;
        uploadCount = Number(updRes.rows[0].upload_count || 1);
      } else {
        const docUpsertQuery = `
          INSERT INTO rag_legal_documents (
            code,
            title,
            category,
            chunks_count,
            vector_status,
            full_content,
            created_by,
            is_active,
            effective_from_year,
            effective_to_year,
            replaced_document_codes,
            upload_count,
            content_hash,
            last_embedded_at,
            created_at,
            updated_at
          )
          VALUES ($1, $2, $3, $4, $11, $5, $6, $7, $8, $9, $10::text[], 1, $12, NOW(), NOW(), NOW())
          ON CONFLICT (code) DO UPDATE
          SET title = EXCLUDED.title,
              category = EXCLUDED.category,
              chunks_count = EXCLUDED.chunks_count,
              vector_status = EXCLUDED.vector_status,
              full_content = EXCLUDED.full_content,
              is_active = EXCLUDED.is_active,
              effective_from_year = EXCLUDED.effective_from_year,
              effective_to_year = EXCLUDED.effective_to_year,
              replaced_document_codes = EXCLUDED.replaced_document_codes,
              upload_count = COALESCE(rag_legal_documents.upload_count, 1) + 1,
              content_hash = EXCLUDED.content_hash,
              last_embedded_at = NOW(),
              updated_at = NOW()
          RETURNING id, upload_count, (xmax = 0) AS is_new_insert;
        `;

        const docResult = await client.query(docUpsertQuery, [
          docCode,
          docTitle,
          docCategory,
          chunks.length,
          fullText.slice(0, 100000),
          safeUserId,
          isActive,
          effectiveFromYear,
          effectiveToYear,
          replacedDocumentCodes,
          vectorStatus,
          contentHash,
        ]);

        documentId = docResult.rows[0].id;
        wasUpdated = docResult.rows[0].is_new_insert === false;
        uploadCount = Number(docResult.rows[0].upload_count || 1);
      }

      await client.query('DELETE FROM rag_legal_chunks WHERE document_id = $1', [documentId]);

      for (let i = 0; i < chunks.length; i++) {
        const chunkInsertQuery = `
          INSERT INTO rag_legal_chunks (
            document_id,
            chunk_index,
            content,
            embedding,
            created_at
          ) VALUES ($1, $2, $3, $4, NOW());
        `;

        await client.query(chunkInsertQuery, [
          documentId,
          i + 1,
          chunks[i],
          chunkEmbeddings[i],
        ]);
      }

      let deactivatedCount = 0;
      const targetDeactivateIds = deactivateDocumentIds.filter((id) => id !== documentId);
      if (targetDeactivateIds.length > 0) {
        const endYearForOld = effectiveFromYear ? effectiveFromYear - 1 : null;
        const deactRes = await client.query(
          `UPDATE rag_legal_documents
           SET is_active = false,
               effective_to_year = COALESCE($2, effective_to_year),
               updated_at = NOW()
           WHERE id = ANY($1::uuid[]);`,
          [targetDeactivateIds, endYearForOld]
        );
        deactivatedCount = deactRes.rowCount ?? 0;
      }

      return { documentId, deactivatedCount, wasUpdated, uploadCount };
    };

    const { documentId, deactivatedCount, wasUpdated, uploadCount } = externalClient
      ? await persistWrites(externalClient)
      : await withUserContext(dbUserContext, persistWrites);

    const warning =
      degradedChunksCount > 0
        ? `Có ${degradedChunksCount}/${chunks.length} phân đoạn sử dụng vector dự phòng do lỗi/quá hạn mức Gemini Embedding; văn bản được đánh dấu trạng thái Degraded.`
        : undefined;

    return {
      documentId,
      code: docCode,
      title: docTitle,
      chunksCount: chunks.length,
      category: docCategory,
      effectiveFromYear,
      effectiveToYear,
      isActive,
      replacedDocumentCodes,
      deactivatedCount,
      vectorStatus,
      degradedChunksCount,
      uploadCount,
      contentHash,
      wasUpdated,
      warning,
    };
  }

  private isChunkEmbeddingBroken(
    content: string,
    embedding: number[] | null | undefined
  ): boolean {
    if (!Array.isArray(embedding) || embedding.length !== 768) {
      return true;
    }
    const fallback = this.createDeterministicFallbackEmbedding(content, 768);
    return fallback.every((val, idx) => Math.abs(val - Number(embedding[idx])) < 1e-6);
  }

  public async repairDegradedDocumentEmbeddings(
    documentId: string,
    externalClient?: PoolClient
  ): Promise<{
    documentId: string;
    code: string;
    totalChunks: number;
    brokenDetected: number;
    repairedCount: number;
    remainingDegraded: number;
    vectorStatus: 'Ready' | 'Degraded';
  }> {
    const cleanId = (documentId || '').trim();
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(cleanId)) {
      throw new ValidationError('Mã tài liệu (documentId) không hợp lệ.');
    }

    const systemAdminContext: UserContext = {
      id: '00000000-0000-0000-0000-000000000000',
      email: 'rag-repair@thutra.local',
      role: 'super_admin',
    };

    const loadChunks = async (client: PoolClient) => {
      const docRes = await client.query<{ id: string; code: string }>(
        `SELECT id, code FROM rag_legal_documents WHERE id = $1 LIMIT 1;`,
        [cleanId]
      );
      if (docRes.rows.length === 0) {
        throw new NotFoundError('Không tìm thấy tài liệu pháp lý để phục hồi vector.');
      }
      const chunkRes = await client.query<{
        id: string;
        chunk_index: number;
        content: string;
        embedding: number[] | null;
      }>(
        `SELECT id, chunk_index, content, embedding
         FROM rag_legal_chunks
         WHERE document_id = $1
         ORDER BY chunk_index ASC;`,
        [cleanId]
      );
      return {
        code: docRes.rows[0].code,
        chunks: chunkRes.rows,
      };
    };

    const { code, chunks } = externalClient
      ? await loadChunks(externalClient)
      : await withUserContext(systemAdminContext, loadChunks);

    const brokenChunks = chunks.filter((c) =>
      this.isChunkEmbeddingBroken(c.content, c.embedding)
    );

    let repairedCount = 0;
    const embeddedResults =
      brokenChunks.length > 0
        ? await this.generateEmbeddingsBatch(
            brokenChunks.map((c) => c.content),
            1
          )
        : [];

    const persistRepairs = async (client: PoolClient) => {
      for (let i = 0; i < brokenChunks.length; i++) {
        const res = embeddedResults[i];
        if (res && !res.usedFallback && Array.isArray(res.embedding) && res.embedding.length === 768) {
          await client.query(
            `UPDATE rag_legal_chunks SET embedding = $2 WHERE id = $1;`,
            [brokenChunks[i].id, res.embedding]
          );
          repairedCount++;
        }
      }

      const verifyRes = await client.query<{
        content: string;
        embedding: number[] | null;
      }>(
        `SELECT content, embedding
         FROM rag_legal_chunks
         WHERE document_id = $1
         ORDER BY chunk_index ASC;`,
        [cleanId]
      );

      let remainingDegraded = 0;
      for (const row of verifyRes.rows) {
        if (this.isChunkEmbeddingBroken(row.content, row.embedding)) {
          remainingDegraded++;
        }
      }

      const vectorStatus: 'Ready' | 'Degraded' = remainingDegraded === 0 ? 'Ready' : 'Degraded';
      await client.query(
        `UPDATE rag_legal_documents
         SET vector_status = $2,
             last_embedded_at = NOW(),
             updated_at = NOW()
         WHERE id = $1;`,
        [cleanId, vectorStatus]
      );

      return { remainingDegraded, vectorStatus };
    };

    const { remainingDegraded, vectorStatus } = externalClient
      ? await persistRepairs(externalClient)
      : await withUserContext(systemAdminContext, persistRepairs);

    console.log(
      `[RagService.repairDegradedDocumentEmbeddings] code=${code} total=${chunks.length} broken=${brokenChunks.length} repaired=${repairedCount} remainingDegraded=${remainingDegraded} vectorStatus=${vectorStatus}`
    );

    return {
      documentId: cleanId,
      code,
      totalChunks: chunks.length,
      brokenDetected: brokenChunks.length,
      repairedCount,
      remainingDegraded,
      vectorStatus,
    };
  }

  public async listDocuments(client: PoolClient): Promise<any[]> {
    const query = `
      SELECT 
        d.id,
        d.code,
        d.title,
        d.category,
        CASE
          WHEN COUNT(c.id) > 0 THEN COUNT(c.id)
          ELSE COALESCE(d.chunks_count, 0)
        END::int AS chunks_count,
        d.vector_status,
        d.is_active,
        d.effective_from_year,
        d.effective_to_year,
        COALESCE(d.replaced_document_codes, '{}') AS replaced_document_codes,
        COALESCE(d.upload_count, 1)::int AS upload_count,
        d.content_hash,
        COALESCE(d.cosine_similarity_avg, 0.950)::float AS cosine_similarity_avg,
        d.last_embedded_at,
        d.created_at,
        d.updated_at
      FROM rag_legal_documents d
      LEFT JOIN rag_legal_chunks c ON d.id = c.document_id
      GROUP BY d.id
      ORDER BY COALESCE(d.last_embedded_at, d.created_at) DESC, d.updated_at DESC, d.created_at DESC;
    `;
    const res = await client.query(query);
    const rows = res.rows;
    return rows.map((row: any) => {
      const rowTitleNorm = this.normalizeTitleForCompare(String(row.title || ''));
      const duplicateOfCodes = rows
        .filter((other: any) => {
          if (other.id === row.id) return false;
          const sameHash = Boolean(row.content_hash && other.content_hash && other.content_hash === row.content_hash);
          const sameTitle = Boolean(
            rowTitleNorm && this.normalizeTitleForCompare(String(other.title || '')) === rowTitleNorm
          );
          return sameHash || sameTitle;
        })
        .map((other: any) => String(other.code));

      return {
        ...row,
        isActive: Boolean(row.is_active),
        effectiveFromYear: row.effective_from_year !== null ? Number(row.effective_from_year) : null,
        effectiveToYear: row.effective_to_year !== null ? Number(row.effective_to_year) : null,
        replacedDocumentCodes: Array.isArray(row.replaced_document_codes) ? row.replaced_document_codes : [],
        uploadCount: Number(row.upload_count || 1),
        contentHash: row.content_hash || null,
        duplicateOfCodes,
      };
    });
  }

  public async getDocuments(client: PoolClient): Promise<any[]> {
    return this.listDocuments(client);
  }

  /**
   * 4.5. Cập nhật trạng thái hiệu lực và mốc năm áp dụng cho văn bản RAG
   */
  public async updateDocumentStatus(
    id: string,
    payload: {
      isActive?: boolean;
      effectiveFromYear?: number | null;
      effectiveToYear?: number | null;
    },
    client: PoolClient
  ): Promise<any> {
    const sets: string[] = [];
    const values: any[] = [id];
    let idx = 2;

    if (typeof payload.isActive === 'boolean') {
      sets.push(`is_active = $${idx++}`);
      values.push(payload.isActive);
    }
    if (payload.effectiveFromYear !== undefined) {
      sets.push(`effective_from_year = $${idx++}`);
      values.push(payload.effectiveFromYear);
    }
    if (payload.effectiveToYear !== undefined) {
      sets.push(`effective_to_year = $${idx++}`);
      values.push(payload.effectiveToYear);
    }

    if (sets.length === 0) {
      throw new ValidationError('Vui lòng cung cấp ít nhất một trường cần cập nhật trạng thái.');
    }

    sets.push('updated_at = NOW()');

    const res = await client.query(
      `UPDATE rag_legal_documents
       SET ${sets.join(', ')}
       WHERE id = $1
       RETURNING id, code, title, category, chunks_count, vector_status, is_active, effective_from_year, effective_to_year, replaced_document_codes, updated_at;`,
      values
    );

    if (res.rowCount === 0) {
      throw new NotFoundError(`Không tìm thấy văn bản pháp luật có ID: ${id}`);
    }

    const row = res.rows[0];
    return {
      ...row,
      isActive: Boolean(row.is_active),
      effectiveFromYear: row.effective_from_year !== null ? Number(row.effective_from_year) : null,
      effectiveToYear: row.effective_to_year !== null ? Number(row.effective_to_year) : null,
      replacedDocumentCodes: Array.isArray(row.replaced_document_codes) ? row.replaced_document_codes : [],
    };
  }

  /**
   * 5. Xóa văn bản pháp luật (Tự động CASCADE xóa toàn bộ chunks trong rag_legal_chunks)
   */
  public async deleteDocument(id: string, client: PoolClient): Promise<void> {
    const res = await client.query(
      'DELETE FROM rag_legal_documents WHERE id = $1 RETURNING id, title',
      [id]
    );
    if (res.rowCount === 0) {
      throw new NotFoundError(`Không tìm thấy văn bản pháp luật có ID: ${id}`);
    }
  }

  /**
   * 6. Tìm kiếm các chunks có độ tương đồng Cosine cao nhất (Lớp 1: SQL Pre-filtering theo hiệu lực & năm quyết toán)
   */
  private extractLegalSearchTerms(queryText: string): {
    keywords: string[];
    bigrams: string[];
    priorityPhrases: string[];
    docCodes: string[];
  } {
    const stopWords = new Set([
      'theo', 'quy', 'dinh', 'moi', 'ap', 'dung', 'cho', 'ky', 'tinh', 'thue',
      'la', 'bao', 'nhieu', 'neu', 'ai', 'cua', 'va', 'hoac', 'cac', 'mot',
      'nhung', 'tu', 'de', 'duoc', 'voi', 'trong', 'khi', 'nay', 'do', 've',
      'thi', 'co', 'khong', 'nhu', 'the', 'nao', 'tai', 'vi', 'sao', 'gi',
      'hay', 'ban', 'toi', 'minh', 'nam', 'truong', 'hop', 'nguoi', 'de',
    ]);
    const rawDocCodes = queryText.match(/\b\d{1,4}\/\d{4}(?:\/[A-ZĐ0-9-]+)?/gi) || [];
    const docCodes = Array.from(new Set(rawDocCodes.map((c) => c.trim().toLowerCase())));

    const cleaned = queryText
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const rawTokens = cleaned.split(' ').filter((w) => w.length >= 2);
    const normalizeAccents = (s: string) =>
      s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');

    const meaningfulTokens: string[] = [];
    for (const tok of rawTokens) {
      const ascii = normalizeAccents(tok);
      if (stopWords.has(ascii) || /^(202\d|203\d)$/.test(ascii)) continue;
      if (!meaningfulTokens.includes(tok)) {
        meaningfulTokens.push(tok);
      }
    }

    const bigrams: string[] = [];
    for (let i = 0; i < rawTokens.length - 1; i++) {
      const a = normalizeAccents(rawTokens[i]);
      const b = normalizeAccents(rawTokens[i + 1]);
      if (stopWords.has(a) || stopWords.has(b)) continue;
      const pair = `${rawTokens[i]} ${rawTokens[i + 1]}`;
      if (!bigrams.includes(pair)) {
        bigrams.push(pair);
      }
    }

    const priorityCandidates = [
      'thu nhập bình quân',
      'bình quân tháng',
      'người phụ thuộc',
      'giảm trừ gia cảnh',
      'chịu trách nhiệm',
      'kê khai sai',
      'kê khai không đúng',
      'không vượt quá',
      'mức thu nhập',
      'triệu đồng',
      'hồ sơ chứng minh',
    ];
    const normalizedQuery = queryText.toLowerCase();
    const priorityPhrases = priorityCandidates.filter((p) => normalizedQuery.includes(p));
    if (normalizedQuery.includes('phụ thuộc') && !priorityPhrases.includes('người phụ thuộc')) {
      priorityPhrases.push('người phụ thuộc');
    }
    if (normalizedQuery.includes('kê khai') && !priorityPhrases.includes('kê khai')) {
      priorityPhrases.push('kê khai');
    }

    return { keywords: meaningfulTokens, bigrams, priorityPhrases, docCodes };
  }

  private scoreChunkLexically(
    content: string,
    documentCode: string,
    documentTitle: string,
    effectiveFromYear: number | null,
    terms: {
      keywords: string[];
      bigrams: string[];
      priorityPhrases: string[];
      docCodes: string[];
    },
    taxYear?: number
  ): { rawScore: number; displayScore: number } {
    const normalizeCyrillic = (s: string) =>
      s
        .replace(/\u0421/g, 'C')
        .replace(/\u0441/g, 'c')
        .replace(/\u0420/g, 'P')
        .replace(/\u0440/g, 'p');
    const toAscii = (s: string) =>
      normalizeCyrillic(s)
        .toLowerCase()
        .replace(/đ/g, 'd')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

    const contentLower = normalizeCyrillic(content || '').toLowerCase();
    const titleLower = normalizeCyrillic(documentTitle || '').toLowerCase();
    const codeLower = normalizeCyrillic(documentCode || '').toLowerCase();
    const contentAscii = toAscii(content || '');
    const titleAscii = toAscii(documentTitle || '');
    const codeAscii = toAscii(documentCode || '');
    let score = 0;

    for (const dc of terms.docCodes) {
      const dcLower = normalizeCyrillic(dc).toLowerCase();
      const dcAscii = toAscii(dc);
      if (
        codeLower.includes(dcLower) ||
        contentLower.includes(dcLower) ||
        codeAscii.includes(dcAscii) ||
        contentAscii.includes(dcAscii)
      ) {
        score += 3.0;
      }
    }

    let priorityHits = 0;
    for (const phrase of terms.priorityPhrases) {
      const phraseLower = normalizeCyrillic(phrase).toLowerCase();
      const phraseAscii = toAscii(phrase);
      if (contentLower.includes(phraseLower)) {
        priorityHits++;
        score += 1.2;
      } else if (phraseAscii && contentAscii.includes(phraseAscii)) {
        priorityHits++;
        score += 0.95;
      }
      if (titleLower.includes(phraseLower)) {
        score += 0.5;
      } else if (phraseAscii && titleAscii.includes(phraseAscii)) {
        score += 0.4;
      }
    }

    let bigramHits = 0;
    for (const bg of terms.bigrams) {
      const bgLower = normalizeCyrillic(bg).toLowerCase();
      const bgAscii = toAscii(bg);
      if (contentLower.includes(bgLower)) {
        bigramHits++;
        score += 0.45;
      } else if (bgAscii && contentAscii.includes(bgAscii)) {
        bigramHits++;
        score += 0.32;
      }
      if (titleLower.includes(bgLower)) {
        score += 0.2;
      } else if (bgAscii && titleAscii.includes(bgAscii)) {
        score += 0.14;
      }
    }

    let keywordHits = 0;
    for (const kw of terms.keywords) {
      const kwLower = normalizeCyrillic(kw).toLowerCase();
      const kwAscii = toAscii(kw);
      if (contentLower.includes(kwLower)) {
        keywordHits++;
        score += 0.12;
      } else if (kwAscii && contentAscii.includes(kwAscii)) {
        keywordHits++;
        score += 0.08;
      }
      if (titleLower.includes(kwLower)) {
        score += 0.08;
      } else if (kwAscii && titleAscii.includes(kwAscii)) {
        score += 0.05;
      }
    }

    if (priorityHits === 0 && bigramHits === 0 && keywordHits < 2 && terms.docCodes.length === 0) {
      return { rawScore: 0, displayScore: 0 };
    }

    if (
      (terms.priorityPhrases.includes('thu nhập bình quân') ||
        terms.priorityPhrases.includes('mức thu nhập')) &&
      (contentLower.includes('người phụ thuộc') || contentAscii.includes('nguoi phu thuoc')) &&
      /(?:0?3\s*triệu|triệu\s*đồng|không vượt quá|khong vuot qua)/i.test(contentLower)
    ) {
      score += 2.5;
    }

    if (/kính gửi:|nơi nhận:|kt\. bộ trưởng|tờ khai đăng ký|thông báo về việc/i.test(contentLower)) {
      score -= 1.0;
    }

    if (effectiveFromYear !== null) {
      if (taxYear !== undefined && effectiveFromYear === taxYear) {
        score += 0.35;
      } else if (effectiveFromYear >= 2026) {
        score += 0.25;
      }
    }

    const boundedRaw = Math.max(0, score);
    const displayScore = boundedRaw > 0 ? Math.min(0.99, boundedRaw / (boundedRaw + 1.8)) : 0;
    return { rawScore: boundedRaw, displayScore };
  }

  private pickDiversifiedTopChunks<T extends { documentCode: string }>(
    sortedItems: T[],
    limit: number,
    maxPerDocument: number = 2
  ): T[] {
    if (limit <= 0) return [];
    const chosen: T[] = [];
    const chosenSet = new Set<T>();
    const perDocCounts = new Map<string, number>();

    for (const item of sortedItems) {
      if (chosen.length >= limit) break;
      const key = (item.documentCode || '').toLowerCase();
      const count = perDocCounts.get(key) || 0;
      if (count < maxPerDocument) {
        chosen.push(item);
        chosenSet.add(item);
        perDocCounts.set(key, count + 1);
      }
    }

    if (chosen.length < limit) {
      for (const item of sortedItems) {
        if (chosen.length >= limit) break;
        if (!chosenSet.has(item)) {
          chosen.push(item);
          chosenSet.add(item);
        }
      }
    }

    return chosen;
  }

  private async getQueryEmbeddingCached(
    queryText: string
  ): Promise<{ embedding: number[]; usedFallback: boolean }> {
    const key = queryText.trim().toLowerCase();
    const now = Date.now();
    const cached = this.queryEmbeddingCache.get(key);
    if (cached && now - cached.cachedAt < this.QUERY_EMBED_CACHE_TTL_MS) {
      return { embedding: cached.embedding, usedFallback: cached.usedFallback };
    }
    const detailed = await this.generateEmbeddingDetailed(queryText);
    if (!detailed.usedFallback) {
      if (this.queryEmbeddingCache.size >= 50) {
        const firstKey = this.queryEmbeddingCache.keys().next().value;
        if (firstKey !== undefined) this.queryEmbeddingCache.delete(firstKey);
      }
      this.queryEmbeddingCache.set(key, {
        embedding: detailed.embedding,
        usedFallback: false,
        cachedAt: now,
      });
    }
    return { embedding: detailed.embedding, usedFallback: detailed.usedFallback };
  }

  public async searchSimilarChunks(
    queryText: string,
    limit: number = 3,
    taxYearOrClient?: number | PoolClient,
    clientArg?: PoolClient
  ): Promise<SimilarChunkResult[]> {
    const trimmed = (queryText || '').trim();
    if (!trimmed || trimmed.length < 6) return [];

    if (/^(chào|xin chào|hello|hi|bạn là ai|tôi cần giúp|help)[\s!\.]*$/i.test(trimmed)) {
      return [];
    }

    const taxYear =
      typeof taxYearOrClient === 'number' && !isNaN(taxYearOrClient)
        ? taxYearOrClient
        : undefined;
    const client =
      clientArg ||
      (taxYearOrClient && typeof (taxYearOrClient as PoolClient).query === 'function'
        ? (taxYearOrClient as PoolClient)
        : undefined);

    try {
      const searchOperation = async () => {
        const terms = this.extractLegalSearchTerms(trimmed);
        const { embedding: queryEmbedding, usedFallback } =
          await this.getQueryEmbeddingCached(trimmed);

        const yearWhere =
          taxYear !== undefined
            ? `WHERE d.vector_status = 'Ready'
                 AND (d.effective_from_year IS NULL OR d.effective_from_year <= $2)
                 AND (d.effective_to_year IS NULL OR d.effective_to_year >= $2)
                 AND NOT (d.effective_from_year IS NULL AND d.effective_to_year IS NULL AND d.is_active = false)`
            : `WHERE d.is_active = true AND d.vector_status = 'Ready'`;

        const runWithClient = async (dbClient: PoolClient): Promise<SimilarChunkResult[]> => {
          const mapRow = (r: any, simScore: number): SimilarChunkResult => ({
            documentTitle: r.document_title,
            documentCode: r.document_code,
            content: r.content,
            similarity: Number(simScore || 0),
            effectiveFromYear:
              r.effective_from_year !== null && r.effective_from_year !== undefined
                ? Number(r.effective_from_year)
                : null,
            effectiveToYear:
              r.effective_to_year !== null && r.effective_to_year !== undefined
                ? Number(r.effective_to_year)
                : null,
            isActive: Boolean(r.is_active),
          });

          if (usedFallback) {
            const lexicalSql = `
              SELECT
                d.title AS document_title,
                d.code AS document_code,
                d.effective_from_year,
                d.effective_to_year,
                d.is_active,
                c.content
              FROM rag_legal_chunks c
              JOIN rag_legal_documents d ON c.document_id = d.id
              ${yearWhere.replace(/\$2/g, '$1')};
            `;
            const res = await dbClient.query(
              lexicalSql,
              taxYear !== undefined ? [taxYear] : []
            );
            const scored = res.rows
              .map((row: any) => {
                const effYear =
                  row.effective_from_year !== null && row.effective_from_year !== undefined
                    ? Number(row.effective_from_year)
                    : null;
                const { rawScore, displayScore } = this.scoreChunkLexically(
                  row.content,
                  row.document_code,
                  row.document_title,
                  effYear,
                  terms,
                  taxYear
                );
                return {
                  row,
                  documentCode: String(row.document_code || ''),
                  rawScore,
                  displayScore,
                  effYear: effYear ?? 0,
                };
              })
              .filter((item) => item.rawScore > 0.25)
              .sort((a, b) => b.rawScore - a.rawScore || b.effYear - a.effYear);

            const diversified = this.pickDiversifiedTopChunks(scored, limit, limit >= 3 ? 2 : limit);
            const results = diversified.map((item) => mapRow(item.row, item.displayScore));
            console.info(
              `[RAG Search] mode=lexical-fallback taxYear=${taxYear ?? 'active'} hits=[${results
                .map((r) => `${r.documentCode}:${r.similarity.toFixed(3)}`)
                .join(', ')}]`
            );
            return results;
          }

          const candidateLimit = Math.max(limit * 4, 20);
          const vectorSql =
            taxYear !== undefined
              ? `
                SELECT
                  d.title AS document_title,
                  d.code AS document_code,
                  d.effective_from_year,
                  d.effective_to_year,
                  d.is_active,
                  c.content,
                  cosine_similarity(c.embedding, $1::float8[]) AS similarity
                FROM rag_legal_chunks c
                JOIN rag_legal_documents d ON c.document_id = d.id
                WHERE d.vector_status = 'Ready'
                  AND (d.effective_from_year IS NULL OR d.effective_from_year <= $3)
                  AND (d.effective_to_year IS NULL OR d.effective_to_year >= $3)
                  AND NOT (d.effective_from_year IS NULL AND d.effective_to_year IS NULL AND d.is_active = false)
                ORDER BY similarity DESC
                LIMIT $2;
              `
              : `
                SELECT
                  d.title AS document_title,
                  d.code AS document_code,
                  d.effective_from_year,
                  d.effective_to_year,
                  d.is_active,
                  c.content,
                  cosine_similarity(c.embedding, $1::float8[]) AS similarity
                FROM rag_legal_chunks c
                JOIN rag_legal_documents d ON c.document_id = d.id
                WHERE d.is_active = true AND d.vector_status = 'Ready'
                ORDER BY similarity DESC
                LIMIT $2;
              `;
          const vecParams =
            taxYear !== undefined
              ? [queryEmbedding, candidateLimit, taxYear]
              : [queryEmbedding, candidateLimit];
          const vecRes = await dbClient.query(vectorSql, vecParams);

          const ranked = vecRes.rows
            .map((row: any) => {
              const effYear =
                row.effective_from_year !== null && row.effective_from_year !== undefined
                  ? Number(row.effective_from_year)
                  : null;
              const vecSim = Number(row.similarity || 0);
              const lex = this.scoreChunkLexically(
                row.content,
                row.document_code,
                row.document_title,
                effYear,
                terms,
                taxYear
              );
              const yearBoost = effYear !== null && effYear >= 2026 ? 0.02 : 0;
              const combinedScore = Math.min(0.999, vecSim + lex.displayScore * 0.25 + yearBoost);
              return {
                row,
                documentCode: String(row.document_code || ''),
                vecSim,
                combinedScore,
                effYear: effYear ?? 0,
              };
            })
            .sort((a, b) => b.combinedScore - a.combinedScore || b.effYear - a.effYear);

          const diversified = this.pickDiversifiedTopChunks(ranked, limit, limit >= 3 ? 2 : limit);
          const results = diversified.map((item) => mapRow(item.row, item.combinedScore));
          console.info(
            `[RAG Search] mode=hybrid-vector taxYear=${taxYear ?? 'active'} hits=[${results
              .map((r) => `${r.documentCode}:${r.similarity.toFixed(3)}`)
              .join(', ')}]`
          );
          return results;
        };

        if (client) {
          return await runWithClient(client);
        }
        return await withUserContext(
          {
            id: '00000000-0000-0000-0000-000000000000',
            email: 'rag-reader@thutra.vn',
            role: 'user',
          },
          runWithClient
        );
      };

      return await this.withTimeout(
        searchOperation(),
        9500,
        'RAG search timeout (9500ms)'
      );
    } catch (err: unknown) {
      console.error('[RagService.searchSimilarChunks Error]:', err);
      return [];
    }
  }
}

export const ragService = new RagService();

