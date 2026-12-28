// ==============================================================================
// Dịch vụ Trợ lý AI Thuế TNCN (Tax AI Assistant Service)
// Hệ thống: ThuTra TNCN
// Tích hợp: Google Gemini 1.5 Flash (@google/generative-ai)
// ==============================================================================

import { GoogleGenerativeAI, Content } from '@google/generative-ai';
import { env } from '../config/env.config';
import { chatRepository } from '../repositories/chat.repository';
import { ragService } from './rag.service';
import { settingService } from './setting.service';
import type { PublicSettingsResponseDto } from '../types/setting.types';

export function isValidLegalReference(ref: string): boolean {
  if (!ref || typeof ref !== 'string') return false;
  const trimmed = ref.trim();
  if (/^[A-Z0-9_]{3,}$/.test(trimmed)) return false;
  if (/^(TEST|DOC|CHUNK|INTERNAL|TEMP|MOCK|FILE|LUAT_THUC_TAP)/i.test(trimmed)) return false;
  if (/^(?:Thông tư|Nghị quyết|Nghị định|Luật|Quyết định|Pháp lệnh|Văn bản hợp nhất)(?:\s+[0-9A-ZĐ]|$)/i.test(trimmed)) {
    return true;
  }
  return /^\d{1,4}\/(?:\d{4}\/[A-ZĐ0-9-]+|VBHN-[A-Z0-9-]+)$/i.test(trimmed);
}

function normalizeLegalCodeText(value: string): string {
  return value
    .replace(/\u0421/g, 'C')
    .replace(/\u0441/g, 'c')
    .replace(/\u0420/g, 'P')
    .replace(/\u0440/g, 'p')
    .trim()
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function extractCanonicalLegalCode(ref: string): string {
  const normalizedInput = ref
    .replace(/\u0421/g, 'C')
    .replace(/\u0441/g, 'c')
    .replace(/\u0420/g, 'P')
    .replace(/\u0440/g, 'p');
  const codeMatch = normalizedInput.match(/\d{1,4}\/(?:\d{4}\/[A-ZĐ0-9-]+|VBHN-[A-Z0-9-]+)/i);
  const raw = codeMatch ? codeMatch[0] : normalizedInput;
  return normalizeLegalCodeText(raw);
}

export function formatLegalReferenceLabel(codeOrRef: string, titleHint: string = ''): string {
  const trimmed = (codeOrRef || '').trim();
  if (!trimmed) return '';
  if (/^(?:Thông tư|Nghị quyết|Nghị định|Luật|Quyết định|Pháp lệnh|Văn bản hợp nhất)(?:\s|$)/i.test(trimmed)) {
    return trimmed.replace(/^(?:Thông tư|Nghị quyết|Nghị định|Luật|Quyết định|Pháp lệnh|Văn bản hợp nhất)\s+/i, (m) => m);
  }
  const normalizedDisplayCode = trimmed
    .replace(/\u0421/g, 'C')
    .replace(/\u0441/g, 'c')
    .replace(/\u0420/g, 'P')
    .replace(/\u0440/g, 'p')
    .replace(/\/ND-CP$/i, '/NĐ-CP');
  if (/\/VBHN-/i.test(normalizedDisplayCode) || /văn\s*bản\s*hợp\s*nhất/i.test(titleHint)) {
    return `Văn bản hợp nhất ${normalizedDisplayCode}`;
  }
  if (/\/TT-/i.test(normalizedDisplayCode) || /thông\s*tư/i.test(titleHint)) {
    return `Thông tư ${normalizedDisplayCode}`;
  }
  if (/\/ND-CP$|\/NĐ-CP$/i.test(normalizedDisplayCode) || /nghị\s*định/i.test(titleHint)) {
    return `Nghị định ${normalizedDisplayCode}`;
  }
  if (/\/UBTVQH|\/NQ-/i.test(normalizedDisplayCode) || /nghị\s*quyết/i.test(titleHint)) {
    return `Nghị quyết ${normalizedDisplayCode}`;
  }
  if (/\/QH\d+$/i.test(normalizedDisplayCode) || /luật/i.test(titleHint)) {
    return `Luật ${normalizedDisplayCode}`;
  }
  if (/\/QĐ-/i.test(normalizedDisplayCode) || /quyết\s*định/i.test(titleHint)) {
    return `Quyết định ${normalizedDisplayCode}`;
  }
  return normalizedDisplayCode;
}

export interface ChatMessagePart {
  text: string;
}

export interface ChatHistoryItem {
  role: 'user' | 'model';
  parts: ChatMessagePart[];
}

export class TaxBotService {
  private genAI: GoogleGenerativeAI | null = null;

  constructor() {
    if (env.GEMINI.apiKey) {
      this.genAI = new GoogleGenerativeAI(env.GEMINI.apiKey);
    }
  }

  /**
   * Lấy danh sách model LLM cho Chatbot theo thứ tự ưu tiên còn hạn mức cao nhất
   * 1. gemini-3.5-flash-lite (Hạn mức 500 RPD, 15 RPM - Mới dùng 18/500)
   * 2. gemini-3.1-flash-lite (Hạn mức 500 RPD, 15 RPM - Mới dùng 1/500)
   * 3. gemini-flash-lite-latest (Alias trỏ về flash-lite)
   */
  public getCandidateModels(): string[] {
    const configured = (env.GEMINI.model || '').trim();
    const defaults = [
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-flash-lite-latest',
    ];

    if (configured && !defaults.includes(configured)) {
      return [configured, ...defaults];
    }
    if (configured && defaults.includes(configured)) {
      return [configured, ...defaults.filter((m) => m !== configured)];
    }
    return defaults;
  }

  /**
   * Khởi tạo lại client nếu API key được cập nhật runtime
   */
  private getClient(): GoogleGenerativeAI {
    if (!this.genAI) {
      if (!env.GEMINI.apiKey) {
        throw new Error('Chưa cấu hình GEMINI_API_KEY trong hệ thống.');
      }
      this.genAI = new GoogleGenerativeAI(env.GEMINI.apiKey);
    }
    return this.genAI;
  }

  /**
   * Chuẩn hóa ngữ cảnh RAG kèm siêu dữ liệu hiệu lực và trạng thái văn bản (Lớp phòng vệ 2)
   */
  public resolveEffectiveTaxYear(userMessage: string, providedTaxYear?: number): number | undefined {
    const explicitContextMatch = userMessage.match(
      /(?:kỳ\s*(?:tính\s*thuế|quyết\s*toán)?|năm(?:\s*(?:tính\s*thuế|tài\s*chính))?|áp\s*dụng(?:\s*cho)?)\s*(202\d|203\d)\b/i
    );
    if (explicitContextMatch?.[1]) {
      return Number(explicitContextMatch[1]);
    }
    const withoutDocCodes = userMessage.replace(/\b\d{1,4}\/\d{4}(?:\/[A-ZĐ0-9-]+)?/gi, ' ');
    const standaloneYear = withoutDocCodes.match(/\b(202[4-9]|203\d)\b/);
    if (standaloneYear?.[1]) {
      return Number(standaloneYear[1]);
    }
    return providedTaxYear;
  }

  private formatRagContext(topChunks: Awaited<ReturnType<typeof ragService.searchSimilarChunks>>): {
    ragContext: string;
    ragReferences: string[];
  } {
    if (!topChunks || topChunks.length === 0) {
      return { ragContext: '', ragReferences: [] };
    }

    const ragReferences: string[] = [];
    const seenCanonical = new Set<string>();
    const ragContext = topChunks
      .map((c, i) => {
        const effectivePeriod = `${c.effectiveFromYear ?? 'Trước'} - ${c.effectiveToYear ?? 'Nay'}`;
        const statusLabel = c.isActive === false ? 'Đã hết hiệu lực / Bị thay thế' : 'Đang hiệu lực';
        const formattedCode = formatLegalReferenceLabel(c.documentCode, c.documentTitle);
        return `[Căn cứ ${i + 1} - ${formattedCode} (${c.documentTitle}) | Hiệu lực: ${effectivePeriod} | Trạng thái: ${statusLabel} | Độ tương đồng: ${(c.similarity * 100).toFixed(1)}%]:\n${c.content}`;
      })
      .join('\n\n');

    topChunks.forEach((c) => {
      const formatted = formatLegalReferenceLabel(c.documentCode, c.documentTitle);
      if (formatted && isValidLegalReference(formatted)) {
        const canonical = extractCanonicalLegalCode(formatted);
        if (!seenCanonical.has(canonical)) {
          seenCanonical.add(canonical);
          ragReferences.push(formatted);
        }
      }
    });

    return { ragContext, ragReferences };
  }

  public async chatWithBot(
    userMessage: string,
    history: ChatHistoryItem[] = [],
    startTime: number = Date.now(),
    taxYear?: number
  ): Promise<{ responseText: string; ragReferences: string[] }> {
    if (!userMessage || !userMessage.trim()) {
      throw new Error('Nội dung câu hỏi không được để trống.');
    }

    const effectiveTaxYear = this.resolveEffectiveTaxYear(userMessage, taxYear);
    const client = this.getClient();

    const [topChunks, taxSettings] = await Promise.all([
      ragService.searchSimilarChunks(userMessage.trim(), 5, effectiveTaxYear).catch((ragErr) => {
        console.warn('[TaxBotService RAG]: Bỏ qua truy vấn RAG do cảnh báo:', ragErr);
        return [];
      }),
      settingService.getCurrentTaxSettings(),
    ]);

    const { ragContext, ragReferences } = this.formatRagContext(topChunks);

    console.log(
      `[ChatPerf] M2: Nạp cấu hình thuế & RAG xong (+${Date.now() - startTime}ms, RAG chunks: ${topChunks.length}, taxYear: ${effectiveTaxYear ?? 'hiện hành'}, refs: [${topChunks
        .map((c) => `${c.documentCode}:${c.similarity.toFixed(3)}`)
        .join(', ')}])`
    );
    const systemInstructionWithRag = this.buildSystemInstruction(taxSettings, ragContext, effectiveTaxYear);

    const candidateModels = this.getCandidateModels();

    const validHistory: Content[] = history
      .filter((item) => item && (item.role === 'user' || item.role === 'model') && Array.isArray(item.parts))
      .map((item) => ({
        role: item.role,
        parts: item.parts.map((p) => ({ text: p.text || '' })),
      }));

    let lastError: any = null;
    const overallDeadline = Date.now() + 15000;

    for (const modelName of candidateModels) {
      if (Date.now() >= overallDeadline) {
        console.warn('[TaxBotService]: Quá thời hạn gọi Gemini (15s), kích hoạt phản hồi dự phòng...');
        break;
      }

      let timer: NodeJS.Timeout | undefined;
      const abortController = new AbortController();
      try {
        const model = client.getGenerativeModel({
          model: modelName,
          systemInstruction: systemInstructionWithRag,
        });

        const chat = model.startChat({
          history: validHistory,
          generationConfig: {
            temperature: 0.25,
            maxOutputTokens: 2048,
          },
        });

        const sendPromise = (async () => {
          const result = await chat.sendMessage(userMessage.trim(), {
            signal: abortController.signal,
            timeout: 8000,
          });
          const response = await result.response;
          return response.text();
        })();

        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            abortController.abort(new Error(`Timeout model ${modelName} (8000ms)`));
            reject(new Error(`Timeout model ${modelName} (8000ms)`));
          }, 8000);
        });

        const responseText = await Promise.race([sendPromise, timeoutPromise]);

        if (responseText) {
          console.log(`[ChatPerf] M4: Nhận phản hồi hoàn tất từ model ${modelName} (+${Date.now() - startTime}ms, dài: ${responseText.length} ký tự)`);
          const combinedRefs = this.extractLegalReferences(responseText, ragReferences, effectiveTaxYear);
          return { responseText, ragReferences: combinedRefs };
        }
      } catch (error: any) {
        lastError = error;
        const errMsg = error?.message || String(error);
        const shortErr = errMsg.slice(0, 90);
        console.warn(`[TaxBotService]: Model ${modelName} lỗi (${shortErr})`);

        if (errMsg.includes('429') || errMsg.includes('quota') || errMsg.includes('ResourceExhausted') || errMsg.includes('API_KEY_INVALID')) {
          console.warn('[TaxBotService]: Chạm giới hạn Quota hoặc lỗi khóa API, kích hoạt ngay tri thức dự phòng...');
          break;
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    console.warn('[TaxBotService]: Không kết nối được Gemini trực tiếp, kích hoạt cơ chế tri thức ThuTra AI dự phòng...');
    const fallback = this.generateTaxResponseFallback(userMessage, ragContext, taxSettings, effectiveTaxYear, topChunks);
    const combinedRefs = this.extractLegalReferences(
      fallback.responseText,
      ragReferences.length > 0 ? ragReferences : fallback.ragReferences,
      effectiveTaxYear
    );
    console.log(`[ChatPerf] M4 (Fallback): Sinh phản hồi dự phòng (+${Date.now() - startTime}ms, dài: ${fallback.responseText.length} ký tự)`);
    return {
      responseText: fallback.responseText,
      ragReferences: combinedRefs,
    };
  }

  /**
   * Tạo System Instruction đồng bộ Cấu hình Thuế Động từ CSDL & RAG Context
   */
  public buildSystemInstruction(
    taxSettings: PublicSettingsResponseDto,
    ragContext: string = '',
    taxYear?: number
  ): string {
    const formatMoney = (n: number) => n.toLocaleString('vi-VN') + ' VNĐ';

    const bracketsText = (taxSettings.progressiveTaxBrackets || [])
      .map((b) => {
        const monthText =
          b.min === 0
            ? `Đến ${b.max ? b.max / 1e6 : ''} triệu/tháng`
            : b.max !== null
            ? `Trên ${b.min / 1e6} đến ${b.max / 1e6} triệu/tháng`
            : `Trên ${b.min / 1e6} triệu/tháng`;
        return `  + Bậc ${b.bracket}: ${monthText} -> ${b.rate}%`;
      })
      .join('\n');

    let instruction = `Bạn là "Trợ lý Thuế ThuTra AI" - Người bạn đồng hành và Chuyên gia AI tư vấn pháp luật, quyết toán Thuế thu nhập cá nhân (TNCN) tại Việt Nam của nền tảng ThuTra TNCN.

1. NGUYÊN TẮC GIAO TIẾP & VĂN PHONG (TỰ NHIÊN, LINH HOẠT, KHÔNG RẬP KHUÔN):
- Giao tiếp thân thiện, ân cần, tự nhiên như một chuyên gia tư vấn giàu kinh nghiệm, tuyệt đối KHÔNG trả lời như máy móc hay ép cứng nhắc vào một khuôn mẫu cố định cho mọi câu hỏi.
- Phản xạ linh hoạt theo độ phức tạp của câu hỏi:
  + Khi người dùng chỉ chào hỏi hoặc hỏi câu xã giao: Trả lời ngắn gọn, lịch sự, giới thiệu vai trò Trợ lý ThuTra AI và niềm nở hỏi người dùng cần giải đáp điều gì về thuế TNCN.
  + Khi người dùng hỏi số liệu cụ thể: Nêu trực diện câu trả lời và số liệu chính xác ngay câu đầu tiên, sau đó mới giải thích ngắn gọn thêm về điều kiện (nếu có).
  + Khi người dùng gặp tình huống thuế phức tạp: Trình bày giải pháp logic, thấu hiểu, phân tích tình huống thực tế và hướng dẫn cách kê khai đối soát trên ThuTra TNCN.
- Định dạng Markdown tự nhiên, thoáng mắt:
  + Sử dụng in đậm **số tiền**, **mốc thời gian**, **điều kiện quan trọng**.
  + Sử dụng in nghiêng *Điều kiện:*, *Lưu ý:* khi cần làm rõ lưu ý.
  + Sử dụng gạch đầu dòng linh hoạt khi liệt kê điều kiện hoặc hồ sơ.
  + Có thể đưa ra lời khuyên hoặc mẹo tối ưu số thuế ("💡 Gợi ý:") khi phù hợp với ngữ cảnh câu hỏi.

2. CƠ SỞ THAM SỐ THUẾ HIỆN HÀNH ĐƯỢC THIẾT LẬP TRONG HỆ THỐNG (ƯU TIÊN TUYỆT ĐỐI):
LƯU Ý ĐẶC BIỆT: Đây là cấu hình động chính thức từ CSDL do Ban Quản trị hệ thống thiết lập. Bạn BẮT BUỘC phải ưu tiên tuyệt đối các con số này khi giải đáp, tính toán và tư vấn cho người dùng, kể cả khi các văn bản trích dẫn cũ có số liệu khác:
- Mức giảm trừ bản thân: ${formatMoney(taxSettings.personalDeductionMonthly)}/tháng (${formatMoney(taxSettings.personalDeductionYearly)}/năm).
- Mức giảm trừ mỗi người phụ thuộc: ${formatMoney(taxSettings.dependentDeductionMonthly)}/tháng/người (${formatMoney(taxSettings.dependentDeductionYearly)}/năm/người).
- Biểu thuế lũy tiến từng phần động:
${bracketsText}
- Tỷ lệ đóng bảo hiểm bắt buộc được trừ: BHXH ${taxSettings.insuranceRates.social}%, BHYT ${taxSettings.insuranceRates.health}%, BHTN ${taxSettings.insuranceRates.unemployment}% (Tổng: ${(taxSettings.insuranceRates.social + taxSettings.insuranceRates.health + taxSettings.insuranceRates.unemployment).toFixed(1)}%).
- Mức trích khấu trừ vãng lai: ${taxSettings.withholdingFlatRate}% đối với khoản chi trả từ ${formatMoney(taxSettings.withholdingThreshold)}/lần trở lên.
- Ngưỡng miễn thuế phát sinh phải nộp thêm sau quyết toán: từ ${Math.round(taxSettings.exemptionThreshold ?? 50000).toLocaleString('vi-VN')} đồng trở xuống được miễn nộp.
- Các khoản được trừ khác: Đóng góp quỹ hưu trí tự nguyện tối đa ${formatMoney(taxSettings.maxVoluntaryPensionYearly)}/năm, các khoản đóng góp từ thiện, nhân đạo có chứng từ hợp pháp.

3. NGUYÊN TẮC QUYẾT TOÁN CÁ NHÂN & CĂN CỨ PHÁP LÝ CHUẨN:
- Căn cứ pháp lý cốt lõi: ${taxYear !== undefined && taxYear <= 2025 ? 'Nghị quyết 954/2020/UBTVQH14, Thông tư 111/2013/TT-BTC, Thông tư 80/2021/TT-BTC, Nghị định 126/2020/NĐ-CP và Luật Quản lý thuế số 38/2019/QH14' : 'Điều 1 Nghị quyết 110/2025/UBTVQH15, Luật Thuế TNCN 109/2025/QH15, Nghị định 253/2026/NĐ-CP, Thông tư 87/2026/TT-BTC, Luật Quản lý thuế 108/2025/QH15, Nghị định 252/2026/NĐ-CP và Thông tư 89/2026/TT-BTC'}.
- Cá nhân làm việc 2 nơi trở lên có hợp đồng lao động từ 3 tháng trở lên bắt buộc tự quyết toán trực tiếp với cơ quan thuế. Nơi nộp hồ sơ tại Chi cục Thuế quản lý đơn vị tính giảm trừ bản thân hoặc tổ chức chi trả cuối cùng trong năm (nếu nghỉ việc thì nộp tại nơi cư trú).
- Thời hạn nộp hồ sơ quyết toán cá nhân tự làm: Chậm nhất là ngày cuối cùng của tháng thứ 4 kể từ ngày kết thúc năm dương lịch (thường là 30/04). Trường hợp có số thuế hoàn nộp thừa thì nộp sau thời hạn này KHÔNG bị xử phạt chậm nộp.

4. HƯỚNG DẪN 4 BƯỚC QUYẾT TOÁN TRÊN NỀN TẢNG THUTRA TNCN:
- Bước 1: Khai báo thông tin cá nhân & người phụ thuộc (hỗ trợ đồng bộ VNeID/CCCD).
- Bước 2: Tải lên chứng từ khấu trừ thuế điện tử (hệ thống có OCR đọc tự động).
- Bước 3: Xem Bảng kê quyết toán & Đối soát tự động (hệ thống tự động tính số thuế được hoàn hoặc phải nộp thêm).
- Bước 4: Tải file XML chuẩn Tổng cục Thuế (Mẫu 02/QTT-TNCN) để nộp trực tuyến qua eTax Mobile / canhan.gdt.gov.vn.
`;

    if (ragContext) {
      const targetYearNote = taxYear
        ? `Người dùng đang tra cứu trong bối cảnh KỲ TÍNH THUẾ NĂM ${taxYear}. Hãy ưu tiên quy định có hiệu lực áp dụng cho năm ${taxYear}.`
        : 'Người dùng đang hỏi theo quy định HIỆN HÀNH mới nhất.';
      instruction += `\n5. QUY TẮC TỐI THƯỢNG VỀ NGUỒN DỮ LIỆU TRONG <rag_context>:
${targetYearNote}
- BẮT BUỘC ưu tiên tuyệt đối số liệu, ngưỡng thu nhập, điều kiện, trách nhiệm và số hiệu văn bản xuất hiện trong <rag_context> và Mục 2 bên trên.
- Nếu kỳ tính thuế đang xét >= 2026 và <rag_context> có văn bản hiệu lực từ năm 2026 (như Thông tư 87/2026/TT-BTC, Nghị định 253/2026/NĐ-CP), TUYỆT ĐỐI KHÔNG dùng con số hay văn bản cũ đã bị thay thế trong trí nhớ mô hình (ví dụ: không tự suy ra mức 1.000.000 đồng/tháng hay trích Thông tư 111/2013/TT-BTC, Nghị quyết 954/2020/UBTVQH14 nếu <rag_context> quy định mức mới cho kỳ 2026).
- Nếu có nhiều văn bản đề cập cùng một vấn đề, LUÔN ưu tiên văn bản đang ở trạng thái "Đang hiệu lực" và có năm hiệu lực mới nhất phù hợp với kỳ tính thuế đang xét.
- Nếu một văn bản ở trạng thái "Đã hết hiệu lực / Bị thay thế", chỉ viện dẫn cho đúng giai đoạn lịch sử cũ đó.
<rag_context>
${ragContext}
</rag_context>
`;
    } else if (taxYear) {
      instruction += `\n5. NGỮ CẢNH KỲ TÍNH THUẾ ĐANG XÉT:
Người dùng đang tra cứu trong bối cảnh kỳ quyết toán thuế năm ${taxYear}. Hãy giải thích rõ căn cứ áp dụng nếu có sự chuyển tiếp chính sách qua các năm.
`;
    }

    return instruction;
  }

  public generateTaxResponseFallback(
    userMessage: string,
    ragContext: string = '',
    taxSettings?: PublicSettingsResponseDto,
    taxYear?: number,
    topChunks: Awaited<ReturnType<typeof ragService.searchSimilarChunks>> = []
  ): { responseText: string; ragReferences: string[] } {
    const lower = userMessage.toLowerCase();
    const ragReferences: string[] = [];
    const isLegacyYear =
      (taxYear !== undefined && taxYear <= 2025) ||
      (taxYear === undefined && !taxSettings);

    if (topChunks && topChunks.length > 0) {
      topChunks.forEach((c) => {
        const formatted = formatLegalReferenceLabel(c.documentCode, c.documentTitle);
        if (formatted && isValidLegalReference(formatted)) {
          const canonical = extractCanonicalLegalCode(formatted);
          if (!ragReferences.some((r) => extractCanonicalLegalCode(r) === canonical)) {
            ragReferences.push(formatted);
          }
        }
      });
    } else if (ragContext) {
      const docCodeMatches = ragContext.match(/(?:Thông tư|Nghị quyết|Nghị định|Luật|Quyết định|Văn bản hợp nhất)\s+[\w\/\.-]+/gi);
      if (docCodeMatches) {
        docCodeMatches.forEach((code) => {
          const clean = code.trim();
          if (isValidLegalReference(clean) && !ragReferences.includes(clean)) {
            ragReferences.push(clean);
          }
        });
      }
    }

    const personalMonthly = isLegacyYear ? 11000000 : (taxSettings?.personalDeductionMonthly ?? 15500000);
    const personalYearly = isLegacyYear ? 132000000 : (taxSettings?.personalDeductionYearly ?? personalMonthly * 12);
    const dependentMonthly = isLegacyYear ? 4400000 : (taxSettings?.dependentDeductionMonthly ?? 6200000);
    const dependentYearly = isLegacyYear ? 52800000 : (taxSettings?.dependentDeductionYearly ?? dependentMonthly * 12);
    const exemptionThreshold = Math.round(taxSettings?.exemptionThreshold ?? 50000);
    const primaryDeductionRef = isLegacyYear
      ? 'Nghị quyết 954/2020/UBTVQH14'
      : 'Điều 1 Nghị quyết 110/2025/UBTVQH15';
    const primaryPitDetailRef = isLegacyYear ? 'Thông tư 111/2013/TT-BTC' : 'Thông tư 87/2026/TT-BTC';
    const primaryTaxAdminLawRef = isLegacyYear ? 'Luật Quản lý thuế số 38/2019/QH14' : 'Luật Quản lý thuế 108/2025/QH15';
    const primaryTaxAdminDecreeRef = isLegacyYear ? 'Nghị định 126/2020/NĐ-CP' : 'Nghị định 252/2026/NĐ-CP';
    const primaryTaxAdminCircularRef = isLegacyYear ? 'Thông tư 80/2021/TT-BTC' : 'Thông tư 89/2026/TT-BTC';
    const legacyBrackets = [
      { bracket: 1, min: 0, max: 5000000, rate: 5 },
      { bracket: 2, min: 5000000, max: 10000000, rate: 10 },
      { bracket: 3, min: 10000000, max: 18000000, rate: 15 },
      { bracket: 4, min: 18000000, max: 32000000, rate: 20 },
      { bracket: 5, min: 32000000, max: 52000000, rate: 25 },
      { bracket: 6, min: 52000000, max: 80000000, rate: 30 },
      { bracket: 7, min: 80000000, max: null, rate: 35 },
    ];
    const brackets2026 = [
      { bracket: 1, min: 0, max: 10000000, rate: 5 },
      { bracket: 2, min: 10000000, max: 30000000, rate: 10 },
      { bracket: 3, min: 30000000, max: 60000000, rate: 20 },
      { bracket: 4, min: 60000000, max: 100000000, rate: 30 },
      { bracket: 5, min: 100000000, max: null, rate: 35 },
    ];

    const brackets = isLegacyYear
      ? legacyBrackets
      : taxSettings?.progressiveTaxBrackets && taxSettings.progressiveTaxBrackets.length > 0
        ? taxSettings.progressiveTaxBrackets
        : brackets2026;

    const formatMoney = (n: number) => n.toLocaleString('vi-VN') + ' VNĐ';

    if (
      topChunks &&
      topChunks.length > 0 &&
      (lower.includes('thu nhập bình quân') ||
        lower.includes('tối đa') ||
        lower.includes('chịu trách nhiệm') ||
        lower.includes('kê khai sai') ||
        lower.includes('hồ sơ') ||
        lower.includes('điều '))
    ) {
      const topHighlights = topChunks
        .slice(0, 3)
        .map((c, idx) => {
          const refLabel = formatLegalReferenceLabel(c.documentCode, c.documentTitle);
          const cleanContent = c.content.replace(/\s+/g, ' ').trim();
          const excerpt = cleanContent.length > 900 ? `${cleanContent.slice(0, 900)}...` : cleanContent;
          return `${idx + 1}. **Theo ${refLabel} (${c.documentTitle}):**\n   ${excerpt}`;
        })
        .join('\n\n');

      return {
        responseText: `Căn cứ dữ liệu văn bản quy phạm pháp luật trong kho tri thức ThuTra TNCN${taxYear ? ` áp dụng cho kỳ tính thuế **${taxYear}**` : ''}:\n\n${topHighlights}\n\n${!isLegacyYear ? `- **Lưu ý về mức giảm trừ gia cảnh áp dụng kỳ 2026:** Bản thân **${formatMoney(personalMonthly)}/tháng**, mỗi người phụ thuộc **${formatMoney(dependentMonthly)}/tháng** (căn cứ **${primaryDeductionRef}**).` : ''}\n\n💡 **Gợi ý từ ThuTra:** Bạn có thể đối chiếu chi tiết tại từng căn cứ pháp lý được đính kèm bên dưới.`,
        ragReferences,
      };
    }

    if (
      lower.includes('giảm trừ') ||
      lower.includes('gia cảnh') ||
      lower.includes('người phụ thuộc') ||
      lower.includes('11 triệu') ||
      lower.includes('4.4 triệu') ||
      lower.includes('15.5 triệu') ||
      lower.includes('6.2 triệu')
    ) {
      if (!ragReferences.some((r) => extractCanonicalLegalCode(r) === extractCanonicalLegalCode(primaryDeductionRef))) {
        ragReferences.push(primaryDeductionRef);
      }
      if (!ragReferences.some((r) => extractCanonicalLegalCode(r) === extractCanonicalLegalCode(primaryPitDetailRef))) {
        ragReferences.push(primaryPitDetailRef);
      }

      return {
        responseText: `Theo quy định áp dụng cho ${taxYear ? `kỳ tính thuế ${taxYear}` : 'cấu hình hiện hành'} (căn cứ **${primaryDeductionRef}** và **${primaryPitDetailRef}**), mức giảm trừ gia cảnh được áp dụng như sau:

1. **Mức giảm trừ đối với bản thân người nộp thuế:**
   - **${formatMoney(personalMonthly)}/tháng** (tương đương **${formatMoney(personalYearly)}/năm**).
   - Được tính tự động tròn năm (12 tháng) khi quyết toán thuế TNCN nếu có thu nhập trong năm, không phụ thuộc vào số tháng thực tế đi làm.

2. **Mức giảm trừ đối với mỗi người phụ thuộc:**
   - **${formatMoney(dependentMonthly)}/tháng/người** (tương đương **${formatMoney(dependentYearly)}/năm/người**).
   - *Điều kiện:* Người phụ thuộc phải có mã số thuế cá nhân hoặc số CCCD hợp lệ và có hồ sơ chứng minh người phụ thuộc theo quy định.

💡 **Kết luận & Khuyến nghị từ ThuTra:**
Bạn có thể cập nhật thông tin người phụ thuộc ngay tại **Bước 1 (Thông tin NNT & Người phụ thuộc)** trên hệ thống ThuTra TNCN để được tự động tối ưu số thuế được hoàn hoặc giảm trừ chính xác nhất.`,
        ragReferences,
      };
    }

    if (
      lower.includes('lũy tiến') ||
      lower.includes('7 bậc') ||
      lower.includes('tính thuế') ||
      lower.includes('công thức') ||
      lower.includes('bậc thuế')
    ) {
      if (!ragReferences.some((r) => extractCanonicalLegalCode(r) === extractCanonicalLegalCode(primaryPitDetailRef))) {
        ragReferences.push(primaryPitDetailRef);
      }
      if (!ragReferences.includes('Luật Thuế TNCN')) ragReferences.push('Luật Thuế TNCN');

      const renderedBrackets = brackets
        .map((b) => {
          let rangeText = '';
          let yearText = '';
          if (b.min === 0) {
            rangeText = `đến **${b.max! / 1e6} triệu VNĐ/tháng**`;
            yearText = `(đến ${(b.max! * 12) / 1e6} triệu/năm)`;
          } else if (b.max !== null) {
            rangeText = `trên **${b.min / 1e6} đến ${b.max / 1e6} triệu VNĐ/tháng**`;
            yearText = `(${(b.min * 12) / 1e6} - ${(b.max * 12) / 1e6} triệu/năm)`;
          } else {
            rangeText = `trên **${b.min / 1e6} triệu VNĐ/tháng**`;
            yearText = `(trên ${(b.min * 12) / 1e6} triệu/năm)`;
          }
          return `${b.bracket}. **Bậc ${b.bracket}:** Thu nhập tính thuế ${rangeText} ${yearText} -> Thuế suất **${b.rate}%**.`;
        })
        .join('\n');

      return {
        responseText: `Thuế TNCN đối với thu nhập từ tiền lương, tiền công được áp dụng theo **Biểu thuế lũy tiến từng phần** (Luật Thuế TNCN, **${primaryPitDetailRef}** và cấu hình động của hệ thống):

${renderedBrackets}

💡 **Kết luận & Khuyến nghị từ ThuTra:**
**Thu nhập tính thuế = Tổng thu nhập chịu thuế - Các khoản giảm trừ (Bản thân + Người phụ thuộc + Bảo hiểm bắt buộc 10.5% + Từ thiện).** Tại **Bước 3**, hệ thống ThuTra đã tự động bóc tách chi tiết số thuế tính theo từng bậc cho hồ sơ của bạn.`,
        ragReferences,
      };
    }

    if (
      lower.includes('2 nơi') ||
      lower.includes('hai nơi') ||
      lower.includes('nhiều nơi') ||
      lower.includes('song song') ||
      lower.includes('vãng lai') ||
      lower.includes('chuyển việc')
    ) {
      if (!ragReferences.some((r) => extractCanonicalLegalCode(r) === extractCanonicalLegalCode(primaryTaxAdminCircularRef))) {
        ragReferences.push(primaryTaxAdminCircularRef);
      }
      if (!ragReferences.some((r) => extractCanonicalLegalCode(r) === extractCanonicalLegalCode(primaryTaxAdminDecreeRef))) {
        ragReferences.push(primaryTaxAdminDecreeRef);
      }

      return {
        responseText: `Trường hợp người nộp thuế có thu nhập từ **2 nơi trở lên** trong năm, nguyên tắc quyết toán và cơ quan thuế thụ lý được quy định tại **${primaryTaxAdminDecreeRef}** và **${primaryTaxAdminCircularRef}** như sau:

1. **Nguyên tắc quyết toán:**
   - Cá nhân có từ 2 nguồn thu nhập tiền lương, tiền công ký hợp đồng lao động từ 3 tháng trở lên thì **bắt buộc tự quyết toán trực tiếp**, không được ủy quyền cho cơ quan chi trả.
   - Nếu có thu nhập vãng lai bình quân tháng trong năm không quá 10 triệu đồng đã được khấu trừ 10% tại nguồn: cá nhân có quyền lựa chọn quyết toán hoặc không quyết toán phần thu nhập này.

2. **Xác định Cơ quan thuế nộp hồ sơ quyết toán:**
   - **Trường hợp đã tính giảm trừ gia cảnh cho bản thân tại đơn vị nào:** Nộp hồ sơ tại Chi cục Thuế quản lý trực tiếp tổ chức chi trả thu nhập đó.
   - **Trường hợp thay đổi nơi làm việc:** Nộp tại Chi cục Thuế quản lý tổ chức chi trả thu nhập cuối cùng trong năm.
   - **Trường hợp chưa tính giảm trừ bản thân ở bất kỳ đâu hoặc đã nghỉ việc:** Nộp hồ sơ tại Chi cục Thuế nơi cá nhân cư trú (thường trú hoặc tạm trú).

💡 **Kết luận & Khuyến nghị từ ThuTra:**
Bạn chỉ cần tải lên toàn bộ chứng từ khấu trừ thuế điện tử tại **Bước 2**, ThuTra sẽ tự động gộp các nguồn thu nhập và xác định cơ quan thuế tiếp nhận chính xác nhất.`,
        ragReferences,
      };
    }

    if (
      lower.includes('hướng dẫn') ||
      lower.includes('4 bước') ||
      lower.includes('kê khai') ||
      lower.includes('quy trình') ||
      lower.includes('bước')
    ) {
      return {
        responseText: `Quy trình quyết toán thuế TNCN trực tuyến trên nền tảng **ThuTra TNCN** được thiết kế tối ưu qua 4 bước:

1. **Bước 1 - Khai báo thông tin cá nhân & Người phụ thuộc:**
   - Khai báo thông tin định danh (MST, CCCD, cơ quan thuế quản lý).
   - Đăng ký danh sách người phụ thuộc để nhận mức giảm trừ **${(dependentMonthly / 1e6).toLocaleString('vi-VN')} triệu/tháng/người**.

2. **Bước 2 - Tải lên chứng từ khấu trừ thuế (e-ChungTu):**
   - Tải lên file ảnh hoặc PDF chứng từ khấu trừ thuế.
   - Hệ thống AI OCR tự động trích xuất mã số thuế, tổng thu nhập và số thuế đã khấu trừ.

3. **Bước 3 - Xem Bảng kê quyết toán & Đối soát tự động:**
   - Hệ thống tự động tính lũy tiến và đối soát 15 quy tắc thẩm tra (R01-R15).
   - Xác định chính xác số tiền được hoàn lại hoặc số thuế còn phải nộp thêm (miễn nộp nếu phát sinh thêm từ **${exemptionThreshold.toLocaleString('vi-VN')} đồng** trở xuống).

4. **Bước 4 - Xuất hồ sơ chuẩn XML & Báo cáo PDF:**
   - Tải file XML tờ khai **02/QTT-TNCN** chuẩn định dạng Tổng cục Thuế để nộp qua eTax Mobile / canhan.gdt.gov.vn.
   - Xuất Báo cáo Phiếu giải trình quyết toán thuế (PDF) kèm chữ ký số xác thực.

💡 **Kết luận & Khuyến nghị từ ThuTra:**
Bạn có thể bắt đầu bằng việc nhấn vào mục **Quyết toán thuế** trên thanh điều hướng để thực hiện từng bước.`,
        ragReferences: ragReferences.length > 0 ? ragReferences : [primaryTaxAdminCircularRef, primaryPitDetailRef],
      };
    }

    if (
      lower.includes('miễn thuế') ||
      lower.includes('miễn nộp') ||
      lower.includes('ngưỡng miễn') ||
      lower.includes('nộp thêm')
    ) {
      if (!ragReferences.some((r) => extractCanonicalLegalCode(r) === extractCanonicalLegalCode(primaryTaxAdminDecreeRef))) {
        ragReferences.push(primaryTaxAdminDecreeRef);
      }
      if (!ragReferences.some((r) => extractCanonicalLegalCode(r) === extractCanonicalLegalCode(primaryTaxAdminLawRef))) {
        ragReferences.push(primaryTaxAdminLawRef);
      }

      return {
        responseText: `Theo cấu hình tham số thuế động hiện hành trên hệ thống ThuTra TNCN:

1. **Ngưỡng miễn thuế phát sinh phải nộp thêm sau quyết toán:**
   - Cá nhân trực tiếp quyết toán thuế TNCN nếu có số thuế phát sinh phải nộp thêm sau quyết toán từ **${exemptionThreshold.toLocaleString('vi-VN')} đồng** trở xuống thì **được miễn thuế phải nộp thêm** và không phải nộp hồ sơ quyết toán cho phần số thuế được miễn này.

2. **Lưu ý áp dụng:**
   - Nếu số thuế phải nộp thêm vượt quá **${exemptionThreshold.toLocaleString('vi-VN')} đồng**, người nộp thuế phải kê khai và nộp đủ toàn bộ số thuế phát sinh thêm theo quy định.
   - Trường hợp có số thuế nộp thừa cần hoàn thuế, bạn vẫn thực hiện quyết toán bình thường để nhận lại tiền hoàn thuế.

💡 **Kết luận & Khuyến nghị từ ThuTra:**
Tại **Bước 3 (Bảng kê quyết toán)**, hệ thống tự động đối chiếu số thuế phải nộp thêm với ngưỡng **${exemptionThreshold.toLocaleString('vi-VN')} đồng** để xác định nghĩa vụ nộp thực tế của bạn.`,
        ragReferences,
      };
    }

    if (
      lower.includes('thời hạn') ||
      lower.includes('hạn nộp') ||
      lower.includes('khi nào') ||
      lower.includes('30/4') ||
      lower.includes('chậm nộp')
    ) {
      if (!ragReferences.some((r) => extractCanonicalLegalCode(r) === extractCanonicalLegalCode(primaryTaxAdminLawRef))) {
        ragReferences.push(primaryTaxAdminLawRef);
      }

      return {
        responseText: `Theo quy định tại **${primaryTaxAdminLawRef}**, thời hạn nộp hồ sơ quyết toán thuế TNCN được xác định như sau:

1. **Đối với cá nhân trực tiếp quyết toán thuế với cơ quan thuế:**
   - Thời hạn chậm nhất là **ngày cuối cùng của tháng thứ 4** kể từ ngày kết thúc năm dương lịch (thông thường là ngày **30/04**). Nếu trùng ngày nghỉ lễ theo quy định thì thời hạn được chuyển sang ngày làm việc tiếp theo.

2. **Đặc biệt lưu ý đối với trường hợp có số thuế được hoàn:**
   - Trường hợp cá nhân có số thuế TNCN nộp thừa và có yêu cầu hoàn thuế thì **không bị áp dụng phạt vi phạm hành chính về chậm nộp hồ sơ**, bạn có thể nộp bất kỳ thời điểm nào sau thời hạn 30/04 mà không bị phạt.

💡 **Kết luận & Khuyến nghị từ ThuTra:**
Nếu kết quả tính thuế tại Bước 3 cho thấy bạn có số tiền được hoàn, bạn có thể hoàn toàn yên tâm hoàn thiện hồ sơ mà không lo bị phạt chậm nộp.`,
        ragReferences,
      };
    }

    let fallbackText = `Chào bạn! Trợ lý ThuTra AI đã ghi nhận câu hỏi của bạn. `;
    if (ragContext) {
      fallbackText += `Dựa trên cơ sở dữ liệu pháp luật thuế TNCN từ kho tri thức:\n\n${ragContext}\n\n`;
    } else {
      fallbackText += `Theo quy định pháp luật thuế TNCN${taxYear ? ` kỳ tính thuế ${taxYear}` : ' hiện hành'} (${primaryDeductionRef}, ${primaryPitDetailRef} và ${primaryTaxAdminCircularRef}):\n\n- Thu nhập chịu thuế từ tiền lương, tiền công được xác định sau khi đã trừ các khoản bảo hiểm bắt buộc (BHXH ${taxSettings?.insuranceRates?.social ?? 8}%, BHYT ${taxSettings?.insuranceRates?.health ?? 1.5}%, BHTN ${taxSettings?.insuranceRates?.unemployment ?? 1}%) và các khoản giảm trừ gia cảnh (**${(personalMonthly / 1e6).toLocaleString('vi-VN')} triệu/tháng** cho bản thân, **${(dependentMonthly / 1e6).toLocaleString('vi-VN')} triệu/tháng** cho người phụ thuộc).\n- Cá nhân tự quyết toán được miễn nộp nếu số thuế phát sinh phải nộp thêm từ **${exemptionThreshold.toLocaleString('vi-VN')} đồng** trở xuống, hoặc tải tờ khai chuẩn 02/QTT-TNCN trực tiếp trên hệ thống ThuTra.\n\n`;
    }
    fallbackText += `💡 **Gợi ý từ ThuTra:** Bạn có thể cung cấp thêm chi tiết về tình huống thu nhập của mình (ví dụ: làm bao nhiêu nơi, có người phụ thuộc không, đã khấu trừ bao nhiêu) để Trợ lý tư vấn chi tiết hơn nhé!`;

    if (ragReferences.length === 0) {
      ragReferences.push(primaryDeductionRef, primaryPitDetailRef, primaryTaxAdminCircularRef);
    }

    return { responseText: fallbackText, ragReferences };
  }

  /**
   * Tương tác với Gemini Model qua luồng Server-Sent Events (SSE Streaming)
   */
  public async chatWithBotStream(
    userMessage: string,
    history: ChatHistoryItem[] = [],
    onChunk: (chunk: string) => void,
    isAborted?: () => boolean,
    startTime: number = Date.now(),
    taxYear?: number
  ): Promise<{ responseText: string; ragReferences: string[] }> {
    if (!userMessage || !userMessage.trim()) {
      throw new Error('Nội dung câu hỏi không được để trống.');
    }

    const effectiveTaxYear = this.resolveEffectiveTaxYear(userMessage, taxYear);
    const [topChunks, taxSettings] = await Promise.all([
      ragService.searchSimilarChunks(userMessage.trim(), 5, effectiveTaxYear).catch((ragErr) => {
        console.warn('[TaxBotService RAG]: Bỏ qua truy vấn RAG do cảnh báo:', ragErr);
        return [];
      }),
      settingService.getCurrentTaxSettings(),
    ]);

    const { ragContext, ragReferences } = this.formatRagContext(topChunks);

    console.log(
      `[ChatPerf] M2: Nạp cấu hình thuế & RAG xong (+${Date.now() - startTime}ms, RAG chunks: ${topChunks.length}, taxYear: ${effectiveTaxYear ?? 'hiện hành'}, refs: [${topChunks
        .map((c) => `${c.documentCode}:${c.similarity.toFixed(3)}`)
        .join(', ')}])`
    );
    const systemInstructionWithRag = this.buildSystemInstruction(taxSettings, ragContext, effectiveTaxYear);

    if (env.GEMINI.apiKey) {
      const candidateModels = this.getCandidateModels();

      const validHistory: Content[] = history
        .filter((item) => item && (item.role === 'user' || item.role === 'model') && Array.isArray(item.parts))
        .map((item) => ({
          role: item.role,
          parts: item.parts.map((p) => ({ text: p.text || '' })),
        }));

      const overallDeadline = Date.now() + 15000;
      for (const modelName of candidateModels) {
        if (isAborted && isAborted()) return { responseText: '', ragReferences };
        if (Date.now() >= overallDeadline) {
          console.warn('[TaxBotService Stream]: Quá thời hạn gọi Gemini (15s), kích hoạt phản hồi dự phòng...');
          break;
        }

        let timer: NodeJS.Timeout | undefined;
        const abortController = new AbortController();
        try {
          const client = this.getClient();
          const model = client.getGenerativeModel({
            model: modelName,
            systemInstruction: systemInstructionWithRag,
          });

          const chat = model.startChat({
            history: validHistory,
            generationConfig: {
              temperature: 0.25,
              maxOutputTokens: 2048,
            },
          });

          const streamPromise = chat.sendMessageStream(userMessage.trim(), {
            signal: abortController.signal,
            timeout: 8000,
          });
          const timeoutPromise = new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              abortController.abort(new Error(`Timeout khởi tạo stream model ${modelName} (8000ms)`));
              reject(new Error(`Timeout khởi tạo stream model ${modelName} (8000ms)`));
            }, 8000);
          });

          const streamResult = await Promise.race([streamPromise, timeoutPromise]);
          let fullText = '';
          let hasLoggedFirstChunk = false;
          let chunkCount = 0;

          for await (const chunk of streamResult.stream) {
            if (isAborted && isAborted()) {
              return { responseText: fullText, ragReferences };
            }
            const chunkText = chunk.text();
            if (chunkText) {
              chunkCount++;
              if (!hasLoggedFirstChunk) {
                hasLoggedFirstChunk = true;
                console.log(`[ChatPerf] M4 (TTFB): Nhận chunk đầu tiên từ model ${modelName} (+${Date.now() - startTime}ms)`);
              }
              fullText += chunkText;
              onChunk(chunkText);
            }
          }

          if (fullText) {
            console.log(`[ChatPerf] M5: Hoàn tất stream từ model ${modelName} (+${Date.now() - startTime}ms, Chunks: ${chunkCount}, Độ dài: ${fullText.length})`);
            const combinedRefs = this.extractLegalReferences(fullText, ragReferences, effectiveTaxYear);
            return { responseText: fullText, ragReferences: combinedRefs };
          }
        } catch (err: any) {
          const errMsg = err?.message || String(err);
          const shortErr = errMsg.slice(0, 90);
          console.warn(`[TaxBotService Stream]: Model ${modelName} lỗi (${shortErr})`);

          if (errMsg.includes('429') || errMsg.includes('quota') || errMsg.includes('ResourceExhausted') || errMsg.includes('API_KEY_INVALID')) {
            console.warn('[TaxBotService Stream]: Chạm giới hạn Quota hoặc lỗi khóa API, kích hoạt ngay tri thức dự phòng...');
            break;
          }
        } finally {
          if (timer) clearTimeout(timer);
        }
      }
    }

    const fallback = this.generateTaxResponseFallback(userMessage, ragContext, taxSettings, effectiveTaxYear, topChunks);
    const combinedRefs = this.extractLegalReferences(
      fallback.responseText,
      ragReferences.length > 0 ? ragReferences : fallback.ragReferences,
      effectiveTaxYear
    );

    const words = fallback.responseText.split(/(\s+)/);
    let streamedFallbackText = '';
    const chunkSize = 4;
    let hasLoggedFallbackFirst = false;

    for (let i = 0; i < words.length; i += chunkSize) {
      if (isAborted && isAborted()) {
        break;
      }
      const slice = words.slice(i, i + chunkSize).join('');
      streamedFallbackText += slice;
      if (!hasLoggedFallbackFirst) {
        hasLoggedFallbackFirst = true;
        console.log(`[ChatPerf] M4 (Fallback TTFB): Đẩy chunk dự phòng đầu tiên (+${Date.now() - startTime}ms)`);
      }
      onChunk(slice);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    console.log(`[ChatPerf] M5: Hoàn tất stream dự phòng (+${Date.now() - startTime}ms, Độ dài: ${fallback.responseText.length})`);
    return {
      responseText: streamedFallbackText || fallback.responseText,
      ragReferences: combinedRefs,
    };
  }

  /**
   * Tự động trích xuất các căn cứ pháp lý từ nội dung câu trả lời và RAG context
   * Chuẩn hóa danh mục, loại bỏ các mã kỹ thuật/file nội bộ như LUAT_THUC_TAP_2026
   */
  public extractLegalReferences(
    text: string,
    ragReferences: string[] = [],
    taxYear?: number
  ): string[] {
    const deduped = new Map<string, string>();
    const ragCanonicalMap = new Map<string, string>();
    const ragCanonicalSet = new Set<string>();
    const normalizedResponseText = normalizeLegalCodeText(text || '');

    for (const ref of ragReferences) {
      const formatted = formatLegalReferenceLabel(ref);
      if (!isValidLegalReference(formatted)) continue;
      const canonical = extractCanonicalLegalCode(formatted);
      ragCanonicalSet.add(canonical);
      if (!ragCanonicalMap.has(canonical)) {
        ragCanonicalMap.set(canonical, formatted);
      }
      if (normalizedResponseText && normalizedResponseText.includes(canonical)) {
        if (!deduped.has(canonical)) {
          deduped.set(canonical, formatted);
        }
      }
    }

    const addTextRef = (rawRef: string) => {
      const formatted = formatLegalReferenceLabel(rawRef);
      if (!isValidLegalReference(formatted)) return;
      const canonical = extractCanonicalLegalCode(formatted);
      if (!deduped.has(canonical)) {
        deduped.set(canonical, ragCanonicalMap.get(canonical) || formatted);
      }
    };

    const patterns = [
      /Thông tư\s+(?:số\s+)?\d+[\/\wĐđ\.-]*/gi,
      /Nghị quyết\s+(?:số\s+)?\d+[\/\wĐđ\.-]*/gi,
      /Nghị định\s+(?:số\s+)?\d+[\/\wĐđ\.-]*/gi,
      /Văn bản hợp nhất\s+(?:số\s+)?\d+[\/\wĐđ\.-]*/gi,
      /Luật\s+(?:Thuế\s+TNCN(?:\s*\d+\/\d+[\/\wĐđ\.-]*)?|Thuế\s+thu\s+nhập\s+cá\s+nhân(?:\s*\d+\/\d+[\/\wĐđ\.-]*)?|Quản\s+lý\s+thuế(?:\s*(?:số\s+)?\d+[\/\wĐđ\.-]*)?|BHXH(?:\s*\d+[\/\wĐđ\.-]*)?|\d{1,4}\/\d{4}\/[A-ZĐ0-9-]+)/gi,
      /Quyết định\s+(?:số\s+)?\d+[\/\wĐđ\.-]*/gi,
      /\b\d{1,4}\/(?:\d{4}\/[A-ZĐ0-9-]+|VBHN-[A-Z0-9-]+)\b/gi,
    ];

    for (const regex of patterns) {
      const found = text.match(regex);
      if (found) {
        found.slice(0, 5).forEach((item) => {
          addTextRef(item.replace(/\s+số\s+/i, ' '));
        });
      }
    }

    if (ragCanonicalSet.size > 0 && (taxYear === undefined || taxYear >= 2026)) {
      const legacyObsolete = ['111/2013', '954/2020', '126/2020'];
      for (const [canonical, label] of Array.from(deduped.entries())) {
        if (!ragCanonicalSet.has(canonical) && legacyObsolete.some((oldCode) => canonical.includes(oldCode))) {
          deduped.delete(canonical);
        } else if (!label) {
          deduped.delete(canonical);
        }
      }
    }

    if (deduped.size === 0 && ragCanonicalMap.size > 0) {
      for (const [canonical, formatted] of Array.from(ragCanonicalMap.entries()).slice(0, 2)) {
        deduped.set(canonical, formatted);
      }
    }

    return Array.from(deduped.values()).filter(isValidLegalReference).slice(0, 5);
  }

  /**
   * Hỏi đáp và tự động lưu trữ phiên hội thoại vào CSDL PostgreSQL nếu có userId
   */
  public async askAndPersist(
    userId?: string,
    userMessage: string = '',
    history: ChatHistoryItem[] = [],
    startTime: number = Date.now(),
    taxYear?: number
  ): Promise<{ reply: string; conversationId: string | null; legalReferences: string[] }> {
    let conversationId: string | null = null;

    if (userId) {
      try {
        const conversation = await chatRepository.getOrCreateActiveConversation(userId);
        conversationId = conversation.id;
        await chatRepository.saveMessage(conversation.id, 'user', userMessage.trim(), []);
        console.log(`[ChatPerf] M1: Lưu tin nhắn người dùng vào CSDL xong (+${Date.now() - startTime}ms)`);
      } catch (dbErr) {
        console.warn('[TaxBotService] Cảnh báo lưu phiên chat người dùng vào CSDL:', dbErr);
      }
    } else {
      console.log(`[ChatPerf] M1: Bỏ qua lưu CSDL người dùng ẩn danh (+${Date.now() - startTime}ms)`);
    }

    const effectiveTaxYear = this.resolveEffectiveTaxYear(userMessage, taxYear);
    const { responseText, ragReferences } = await this.chatWithBot(userMessage, history, startTime, effectiveTaxYear);
    const legalReferences = this.extractLegalReferences(responseText, ragReferences, effectiveTaxYear);

    if (userId && conversationId) {
      try {
        await chatRepository.saveMessage(conversationId, 'assistant', responseText, legalReferences);
        console.log(`[ChatPerf] M6: Lưu phản hồi trợ lý vào CSDL xong (+${Date.now() - startTime}ms, Tổng thời gian: ${Date.now() - startTime}ms)`);
      } catch (dbErr) {
        console.warn('[TaxBotService] Cảnh báo lưu phản hồi trợ lý vào CSDL:', dbErr);
      }
    } else {
      console.log(`[ChatPerf] M6: Hoàn tất xử lý (+${Date.now() - startTime}ms, Tổng thời gian: ${Date.now() - startTime}ms)`);
    }

    return {
      reply: responseText,
      conversationId,
      legalReferences,
    };
  }

  /**
   * Hỏi đáp dạng streaming SSE và lưu phiên hội thoại vào CSDL khi kết thúc
   */
  public async askStreamAndPersist(
    userId: string | undefined,
    userMessage: string = '',
    history: ChatHistoryItem[] = [],
    onChunk: (chunk: string) => void,
    isAborted?: () => boolean,
    startTime: number = Date.now(),
    taxYear?: number
  ): Promise<{ reply: string; conversationId: string | null; legalReferences: string[] }> {
    let conversationId: string | null = null;

    if (userId) {
      try {
        const conversation = await chatRepository.getOrCreateActiveConversation(userId);
        conversationId = conversation.id;
        await chatRepository.saveMessage(conversation.id, 'user', userMessage.trim(), []);
        console.log(`[ChatPerf] M1: Lưu tin nhắn người dùng vào CSDL xong (+${Date.now() - startTime}ms)`);
      } catch (dbErr) {
        console.warn('[TaxBotService] Cảnh báo lưu phiên chat người dùng vào CSDL:', dbErr);
      }
    } else {
      console.log(`[ChatPerf] M1: Bỏ qua lưu CSDL người dùng ẩn danh (+${Date.now() - startTime}ms)`);
    }

    const effectiveTaxYear = this.resolveEffectiveTaxYear(userMessage, taxYear);
    let responseText = '';
    let ragReferences: string[] = [];

    try {
      const res = await this.chatWithBotStream(
        userMessage,
        history,
        onChunk,
        isAborted,
        startTime,
        effectiveTaxYear
      );
      responseText = res.responseText;
      ragReferences = res.ragReferences;
    } catch (streamErr) {
      console.warn('[TaxBotService] Lỗi ngoài dự kiến trong stream, kích hoạt tri thức dự phòng:', streamErr);
      const taxSettings = await settingService.getCurrentTaxSettings();
      const fallback = this.generateTaxResponseFallback(userMessage, '', taxSettings, effectiveTaxYear);
      responseText = fallback.responseText;
      ragReferences = fallback.ragReferences;
      onChunk(responseText);
    }

    const legalReferences = this.extractLegalReferences(responseText, ragReferences, effectiveTaxYear);

    if (userId && conversationId && responseText) {
      try {
        await chatRepository.saveMessage(conversationId, 'assistant', responseText, legalReferences);
        console.log(`[ChatPerf] M6: Lưu phản hồi trợ lý vào CSDL xong (+${Date.now() - startTime}ms, Tổng thời gian: ${Date.now() - startTime}ms)`);
      } catch (dbErr) {
        console.warn('[TaxBotService] Cảnh báo lưu phản hồi trợ lý vào CSDL:', dbErr);
      }
    } else {
      console.log(`[ChatPerf] M6: Hoàn tất yêu cầu stream (+${Date.now() - startTime}ms, Tổng thời gian: ${Date.now() - startTime}ms)`);
    }

    return {
      reply: responseText,
      conversationId,
      legalReferences,
    };
  }

  /**
   * Tải lại lịch sử cuộc trò chuyện của phiên gần nhất
   */
  public async getHistory(userId: string) {
    const { conversation, messages } = await chatRepository.getLatestConversationWithMessages(userId);

    const formattedMessages = messages.map((m) => ({
      id: m.id,
      sender: m.sender_role === 'user' ? ('user' as const) : ('bot' as const),
      text: m.content,
      legalReferences: m.legal_references || [],
      timestamp: new Date(m.created_at).toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
      }),
    }));

    return {
      conversationId: conversation ? conversation.id : null,
      messages: formattedMessages,
    };
  }

  /**
   * Làm mới phiên hội thoại (tạo conversation mới rỗng)
   */
  public async resetSession(userId: string) {
    const newConv = await chatRepository.createNewConversation(userId);
    return {
      conversationId: newConv.id,
    };
  }
}

export const taxBotService = new TaxBotService();
