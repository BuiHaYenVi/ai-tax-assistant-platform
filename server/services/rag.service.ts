// ==============================================================================
// Dịch vụ Xử lý & Nạp Kho Tri thức RAG Pháp lý Thuế (RAG Service)
// Hệ thống: ThuTra TNCN - Giai đoạn 4.2
// ==============================================================================

import { PoolClient } from 'pg';
import { pool } from '../config/database';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { env } from '../config/env.config';
import { settingService } from './setting.service';
import { ValidationError, NotFoundError, AppError } from '../errors/app-error';

export interface IngestDocumentOptions {
  fileBuffer: Buffer;
  mimeType: string;
  fileName: string;
  code?: string;
  title?: string;
  category?: string;
  userId?: string;
  effectiveFromYear?: number | null;
  effectiveToYear?: number | null;
  isActive?: boolean;
  replacedDocumentCodes?: string[];
  deactivateDocumentIds?: string[];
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
}

export interface ReplacedDocumentConflict {
  id: string;
  code: string;
  title: string;
  conflictType: 'repealed' | 'amended';
  isActive: boolean;
}

export interface ProposedSettingChange {
  settingKey: string;
  label: string;
  oldValue: number | string | any;
  newValue: number | string | any;
  unit: string;
  citation: string;
  effectiveDate?: string | null;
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
  chunksCountPreview: number;
  usedFallback: boolean;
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

  constructor() {
    if (env.GEMINI.apiKey) {
      this.genAI = new GoogleGenerativeAI(env.GEMINI.apiKey);
    }
  }

  private getClient(): GoogleGenerativeAI {
    if (!this.genAI) {
      if (!env.GEMINI.apiKey) {
        throw new AppError('Chưa cấu hình GEMINI_API_KEY trong hệ thống.', 500, 'GEMINI_KEY_MISSING');
      }
      this.genAI = new GoogleGenerativeAI(env.GEMINI.apiKey);
    }
    return this.genAI;
  }

  /**
   * 1. Đọc nội dung tệp (PDF, Word DOCX, Text) và chia nhỏ thành các chunk (300-500 từ)
   */
  public async parseAndChunkDocument(
    fileBuffer: Buffer,
    mimeType: string,
    originalName: string = ''
  ): Promise<{ fullText: string; chunks: string[] }> {
    let rawText = '';
    const lowerName = originalName.toLowerCase();

    // 1.1. Trích xuất text tùy theo định dạng tệp
    if (
      mimeType === 'text/plain' ||
      mimeType.startsWith('text/') ||
      lowerName.endsWith('.txt')
    ) {
      rawText = fileBuffer.toString('utf-8');
    } else if (mimeType === 'application/pdf' || lowerName.endsWith('.pdf')) {
      try {
        const { PDFParse } = await import('pdf-parse');
        const parser = new PDFParse(new Uint8Array(fileBuffer));
        await parser.load();
        const parsed = await parser.getText();
        rawText = parsed?.text || '';
      } catch (err: unknown) {
        console.warn('[RagService] PDFParse cảnh báo, thử bóc tách text thô:', err);
        rawText = fileBuffer.toString('utf-8');
      }
    } else if (
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      mimeType === 'application/msword' ||
      lowerName.endsWith('.docx') ||
      lowerName.endsWith('.doc')
    ) {
      try {
        const mammoth = await import('mammoth');
        const res = await mammoth.extractRawText({ buffer: fileBuffer });
        rawText = res?.value || '';
      } catch (err: unknown) {
        console.warn('[RagService] Mammoth DOCX parsing error:', err);
        rawText = fileBuffer.toString('utf-8');
      }
    } else {
      rawText = fileBuffer.toString('utf-8');
    }

    // Làm sạch ký tự lạ, loại bỏ BOM và chuẩn hóa ngắt dòng
    const cleanedText = rawText
      .replace(/^\uFEFF/, '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/\t/g, ' ')
      .replace(/[ \u00a0]+/g, ' ')
      .trim();

    if (!cleanedText || cleanedText.length < 5) {
      throw new ValidationError('Tệp tải lên không chứa văn bản hợp lệ hoặc không thể bóc tách nội dung.');
    }

    // 1.2. Phân đoạn thông minh (Chunking) theo cấu trúc đoạn văn bản pháp quy
    // Khoảng 300 - 500 từ / chunk, ưu tiên ngắt theo dấu xuống dòng hoặc kết thúc câu
    const paragraphs = cleanedText
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    const chunks: string[] = [];
    let currentChunkWords: string[] = [];

    const flushChunk = () => {
      if (currentChunkWords.length > 0) {
        const chunkStr = currentChunkWords.join(' ').trim();
        if (chunkStr.length > 0) {
          chunks.push(chunkStr);
        }
        currentChunkWords = [];
      }
    };

    for (const paragraph of paragraphs) {
      const pWords = paragraph.split(/\s+/).filter(Boolean);

      // Nếu đoạn văn bản quá dài (> 500 từ), chia nhỏ tiếp theo câu
      if (pWords.length > 500) {
        flushChunk();
        const sentences = paragraph.split(/(?<=[.!?])\s+/).filter(Boolean);
        for (const sentence of sentences) {
          const sWords = sentence.split(/\s+/).filter(Boolean);
          if (currentChunkWords.length + sWords.length > 450) {
            flushChunk();
          }
          currentChunkWords.push(...sWords);
        }
        flushChunk();
        continue;
      }

      // Nếu cộng thêm đoạn này mà vượt quá 450 từ -> chốt chunk hiện tại
      if (currentChunkWords.length + pWords.length > 450 && currentChunkWords.length >= 200) {
        flushChunk();
      }

      currentChunkWords.push(...pWords);
    }

    flushChunk();

    // Dự phòng trường hợp tài liệu chỉ có 1 đoạn không phân dòng
    if (chunks.length === 0 && cleanedText.length > 0) {
      chunks.push(cleanedText);
    }

    return {
      fullText: cleanedText,
      chunks,
    };
  }

  /**
   * 2. Sinh vector embeddings 768 chiều từ Gemini AI
   */
  public async generateEmbeddings(text: string): Promise<number[]> {
    try {
      const client = this.getClient();
      // Sử dụng gemini-embedding-001 với outputDimensionality 768
      const model = client.getGenerativeModel({ model: 'gemini-embedding-001' });

      const embedPromise = model.embedContent({
        content: { parts: [{ text }] },
        outputDimensionality: 768,
      });

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Timeout generateEmbeddings (8000ms)')), 8000)
      );

      const res = await Promise.race([embedPromise, timeoutPromise]);

      if (res?.embedding?.values && res.embedding.values.length > 0) {
        const values = res.embedding.values;
        if (values.length === 768) {
          return values;
        }
        // Chuẩn hóa về đúng 768 phần tử nếu model trả về kích thước khác
        if (values.length > 768) {
          return values.slice(0, 768);
        }
        return [...values, ...new Array(768 - values.length).fill(0)];
      }
      throw new Error('Không nhận được vector embedding từ Gemini API');
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      if (errMsg.includes('429') || errMsg.includes('quota') || errMsg.includes('ResourceExhausted')) {
        console.warn('[RagService] API Gemini embedding chạm hạn mức (429 Quota), kích hoạt ngay vector dự phòng...');
      } else {
        console.warn(`[RagService] Lỗi hoặc timeout (${errMsg.slice(0, 80)}), dùng vector dự phòng...`);
      }
      // Fallback vector 768 chiều dựa trên hash nội dung để đảm bảo không lỗi DB
      return this.createDeterministicFallbackEmbedding(text, 768);
    }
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
    chunksCount: number,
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
      chunksCountPreview: chunksCount,
      usedFallback: true,
    };
  }

  /**
   * 2.5. Tiền kiểm văn bản pháp luật bằng AI (Human-in-the-Loop Preview)
   */
  public async previewDocument(
    options: { fileBuffer: Buffer; mimeType: string; fileName: string },
    client: PoolClient
  ): Promise<PreviewRagDocumentResult> {
    const { fullText, chunks } = await this.parseAndChunkDocument(
      options.fileBuffer,
      options.mimeType,
      options.fileName
    );
    const currentSettings = await settingService.getPublicSettings(client);
    const existingDocs = await this.getDocuments(client);

    const fallback = this.buildDeterministicPreviewFallback(
      fullText,
      options.fileName,
      chunks.length,
      currentSettings,
      existingDocs
    );

    if (!env.GEMINI.apiKey) {
      return fallback;
    }

    const existingListText = existingDocs
      .map((d) => `- ${d.code}: ${d.title} (active=${d.is_active !== false})`)
      .join('\n');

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
      "newValue": number hoặc mảng 7 bậc [{bracket,min,max,rate}],
      "unit": "VNĐ/tháng | VNĐ/năm | VNĐ | % | bậc",
      "citation": "Trích nguyên văn ngắn gọn Điều/Khoản chứa số liệu",
      "effectiveDate": "YYYY-MM-DD hoặc null"
    }
  ]
}

QUY TẮC BÓC TÁCH BẮT BUỘC:
1. Chỉ trích xuất các tham số MỚI ĐƯỢC QUY ĐỊNH trong văn bản (ví dụ cụm "từ ... lên X đồng" phải lấy số MỚI X, không lấy số cũ).
2. Bắt buộc bóc tách đầy đủ nếu xuất hiện:
   - Mức giảm trừ bản thân người nộp thuế/tháng -> "personal_deduction_monthly" (VNĐ).
   - Mức giảm trừ mỗi người phụ thuộc/tháng -> "dependent_deduction_monthly" (VNĐ).
   - Ngưỡng miễn thuế quyết toán ("miễn thuế ... từ Z đồng trở xuống") -> "exemption_threshold" (VNĐ).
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
})}

DANH MỤC VĂN BẢN HIỆN CÓ TRONG KHO RAG:
${existingListText || '(Trống)'}

NỘI DUNG VĂN BẢN MỚI:
${fullText.slice(0, 24000)}`;

    const candidateModels = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest'];
    const genClient = this.getClient();

    for (const modelName of candidateModels) {
      try {
        const model = genClient.getGenerativeModel({
          model: modelName,
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
          },
        });

        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout previewDocument (${modelName})`)), 8000)
        );
        const res = await Promise.race([model.generateContent(prompt), timeoutPromise]);
        const rawJson = res.response.text();
        const parsed = JSON.parse(rawJson);

        const meta = parsed.extractedMetadata || {};
        const aiReplaced = Array.isArray(parsed.replacedDocuments) ? parsed.replacedDocuments : [];
        const matchedResult = this.matchReplacedDocuments(aiReplaced, existingDocs);

        const aiChanges = Array.isArray(parsed.proposedSettingChanges) ? parsed.proposedSettingChanges : [];
        const proposedSettingChanges: ProposedSettingChange[] = [];
        for (const ch of aiChanges) {
          if (!ch?.settingKey || ch.newValue === undefined || ch.newValue === null) continue;
          const resolved = this.resolveCurrentSettingValue(String(ch.settingKey), currentSettings);
          proposedSettingChanges.push({
            settingKey: resolved.canonicalKey,
            label: ch.label || resolved.label,
            oldValue: resolved.oldValue,
            newValue: ch.newValue,
            unit: ch.unit || resolved.unit,
            citation: ch.citation || 'Theo nội dung văn bản tải lên',
            effectiveDate: ch.effectiveDate || null,
          });
        }

        return {
          extractedMetadata: {
            code: String(meta.code || fallback.extractedMetadata.code).trim(),
            title: String(meta.title || fallback.extractedMetadata.title).trim(),
            category: String(meta.category || fallback.extractedMetadata.category).trim(),
            effectiveFromYear: meta.effectiveFromYear ? Number(meta.effectiveFromYear) : fallback.extractedMetadata.effectiveFromYear,
            effectiveToYear: meta.effectiveToYear ? Number(meta.effectiveToYear) : null,
            summary: String(meta.summary || fallback.extractedMetadata.summary).trim(),
          },
          replacedDocuments: matchedResult.replacedDocuments.length > 0 ? matchedResult.replacedDocuments : fallback.replacedDocuments,
          unmatchedReplacedCodes: matchedResult.unmatchedReplacedCodes,
          proposedSettingChanges: (() => {
            const merged = [...proposedSettingChanges];
            const existingKeys = new Set(merged.map((m) => m.settingKey));
            for (const fbItem of fallback.proposedSettingChanges) {
              if (!existingKeys.has(fbItem.settingKey)) {
                merged.push(fbItem);
              }
            }
            return merged;
          })(),
          chunksCountPreview: chunks.length,
          usedFallback: false,
        };
      } catch (err: any) {
        const msg = String(err?.message || err);
        console.warn(`[RagService.previewDocument] Model ${modelName} lỗi (${msg.slice(0, 80)})`);
        if (msg.includes('429') || msg.includes('quota') || msg.includes('ResourceExhausted')) {
          break;
        }
      }
    }

    return fallback;
  }

  /**
   * 3. Nạp tài liệu toàn trình: Parse -> Chunk -> Embed -> Insert Database -> Cập nhật vòng đời văn bản cũ
   */
  public async ingestDocument(options: IngestDocumentOptions, client: PoolClient): Promise<IngestResult> {
    const { fileBuffer, mimeType, fileName, userId } = options;

    // 3.1. Bóc tách và chunking văn bản
    const { fullText, chunks } = await this.parseAndChunkDocument(fileBuffer, mimeType, fileName);

    if (chunks.length === 0) {
      throw new ValidationError('Không thể phân đoạn văn bản từ tệp này.');
    }

    // 3.2. Chuẩn hóa mã hiệu, tiêu đề và metadata vòng đời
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
            // bỏ qua lỗi parse, tách theo dấu phẩy
          }
        }
        return trimmed.split(',').map((s) => s.trim()).filter(Boolean);
      }
      return [];
    };

    const cleanFileName = fileName.replace(/\.[^/.]+$/, '').trim() || 'VAN_BAN_PHAP_LY';
    const rawCode = (options.code?.trim() || cleanFileName)
      .replace(/[^a-zA-Z0-9_\-\.\/ ]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 90);
    const docCode = rawCode || `DOC_${Date.now()}`;
    const docTitle = (options.title?.trim() || cleanFileName).slice(0, 500);
    const docCategory = (options.category?.trim() || 'Thông tư Bộ Tài Chính').slice(0, 100);
    const effectiveFromYear = parseNullableYear(options.effectiveFromYear);
    const effectiveToYear = parseNullableYear(options.effectiveToYear);
    const isActive =
      options.isActive === undefined || options.isActive === null
        ? true
        : String(options.isActive).trim().toLowerCase() !== 'false';
    const replacedDocumentCodes = normalizeTextArray(options.replacedDocumentCodes);
    const deactivateDocumentIds = normalizeTextArray(options.deactivateDocumentIds).filter((id) =>
      uuidRegex.test(id)
    );
    const safeUserId = userId && uuidRegex.test(String(userId)) ? String(userId) : null;

    // 3.3. Sinh vector embeddings cho từng chunk (Xử lý batch tuần tự để tránh rate limit)
    const chunkEmbeddings: number[][] = [];
    for (let i = 0; i < chunks.length; i++) {
      const embedding = await this.generateEmbeddings(chunks[i]);
      chunkEmbeddings.push(embedding);
    }

    // 3.4. Lưu hoặc Cập nhật bảng rag_legal_documents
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
        last_embedded_at,
        created_at,
        updated_at
      )
      VALUES ($1, $2, $3, $4, 'Ready', $5, $6, $7, $8, $9, $10::text[], NOW(), NOW(), NOW())
      ON CONFLICT (code) DO UPDATE
      SET title = EXCLUDED.title,
          category = EXCLUDED.category,
          chunks_count = EXCLUDED.chunks_count,
          vector_status = 'Ready',
          full_content = EXCLUDED.full_content,
          is_active = EXCLUDED.is_active,
          effective_from_year = EXCLUDED.effective_from_year,
          effective_to_year = EXCLUDED.effective_to_year,
          replaced_document_codes = EXCLUDED.replaced_document_codes,
          last_embedded_at = NOW(),
          updated_at = NOW()
      RETURNING id;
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
    ]);

    const documentId = docResult.rows[0].id;

    // 3.5. Xóa các chunks cũ của văn bản này (nếu là cập nhật lại)
    await client.query('DELETE FROM rag_legal_chunks WHERE document_id = $1', [documentId]);

    // 3.6. Chèn toàn bộ các chunks mới vào bảng rag_legal_chunks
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

    // 3.7. Chuyển các văn bản cũ Admin xác nhận thay thế sang hết hiệu lực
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
    };
  }

  /**
   * 4. Lấy danh sách văn bản trong kho tri thức RAG kèm số lượng chunks & vòng đời hiệu lực
   */
  public async listDocuments(client: PoolClient): Promise<any[]> {
    const query = `
      SELECT 
        d.id,
        d.code,
        d.title,
        d.category,
        COALESCE(COUNT(c.id), d.chunks_count, 0)::int AS chunks_count,
        d.vector_status,
        d.is_active,
        d.effective_from_year,
        d.effective_to_year,
        COALESCE(d.replaced_document_codes, '{}') AS replaced_document_codes,
        COALESCE(d.cosine_similarity_avg, 0.950)::float AS cosine_similarity_avg,
        d.last_embedded_at,
        d.created_at,
        d.updated_at
      FROM rag_legal_documents d
      LEFT JOIN rag_legal_chunks c ON d.id = c.document_id
      GROUP BY d.id
      ORDER BY d.created_at DESC;
    `;
    const res = await client.query(query);
    return res.rows.map((row: any) => ({
      ...row,
      isActive: Boolean(row.is_active),
      effectiveFromYear: row.effective_from_year !== null ? Number(row.effective_from_year) : null,
      effectiveToYear: row.effective_to_year !== null ? Number(row.effective_to_year) : null,
      replacedDocumentCodes: Array.isArray(row.replaced_document_codes) ? row.replaced_document_codes : [],
    }));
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
  public async searchSimilarChunks(
    queryText: string,
    limit: number = 3,
    taxYearOrClient?: number | PoolClient,
    clientArg?: PoolClient
  ): Promise<SimilarChunkResult[]> {
    const trimmed = (queryText || '').trim();
    if (!trimmed || trimmed.length < 6) return [];

    // Bỏ qua RAG đối với câu chào hỏi thông thường để giảm độ trễ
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
        const queryEmbedding = await this.generateEmbeddings(trimmed);

        const sql = taxYear !== undefined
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

        const params = taxYear !== undefined ? [queryEmbedding, limit, taxYear] : [queryEmbedding, limit];

        const mapRows = (rows: any[]): SimilarChunkResult[] =>
          rows.map((r: any) => ({
            documentTitle: r.document_title,
            documentCode: r.document_code,
            content: r.content,
            similarity: Number(r.similarity || 0),
            effectiveFromYear: r.effective_from_year !== null && r.effective_from_year !== undefined ? Number(r.effective_from_year) : null,
            effectiveToYear: r.effective_to_year !== null && r.effective_to_year !== undefined ? Number(r.effective_to_year) : null,
            isActive: Boolean(r.is_active),
          }));

        if (client) {
          const res = await client.query(sql, params);
          return mapRows(res.rows);
        } else {
          const poolClient = await pool.connect();
          try {
            const res = await poolClient.query(sql, params);
            return mapRows(res.rows);
          } finally {
            poolClient.release();
          }
        }
      };

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('RAG search timeout (4000ms)')), 4000)
      );

      return await Promise.race([searchOperation(), timeoutPromise]);
    } catch (err: unknown) {
      console.error('[RagService.searchSimilarChunks Error]:', err);
      return [];
    }
  }
}

export const ragService = new RagService();

