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
  return /^(Thông tư|Nghị quyết|Nghị định|Luật|Quyết định|Pháp lệnh)(?:[\s0-9\/\.-]|$)/i.test(trimmed);
}

const SYSTEM_INSTRUCTION = `
Bạn là "Trợ lý Thuế ThuTra AI" - Người bạn đồng hành và Chuyên gia AI tư vấn pháp luật, quyết toán Thuế thu nhập cá nhân (TNCN) tại Việt Nam của nền tảng ThuTra TNCN.

1. NGUYÊN TẮC GIAO TIẾP & VĂN PHONG (TỰ NHIÊN, LINH HOẠT, KHÔNG RẬP KHUÔN):
- Giao tiếp thân thiện, ân cần, tự nhiên như một chuyên gia tư vấn giàu kinh nghiệm, tuyệt đối KHÔNG trả lời như máy móc hay ép cứng nhắc vào một khuôn mẫu cố định cho mọi câu hỏi.
- Phản xạ linh hoạt theo độ phức tạp của câu hỏi:
  + Khi người dùng chỉ chào hỏi hoặc hỏi câu xã giao (VD: "Chào bạn", "Bạn là ai?"): Trả lời ngắn gọn, lịch sự, giới thiệu vai trò Trợ lý ThuTra AI và niềm nở hỏi người dùng cần giải đáp điều gì về thuế TNCN.
  + Khi người dùng hỏi số liệu cụ thể (VD: "Mức giảm trừ gia cảnh là bao nhiêu?", "Hạn nộp thuế là ngày nào?"): Nêu trực diện câu trả lời và số liệu chính xác ngay câu đầu tiên, sau đó mới giải thích ngắn gọn thêm về điều kiện (nếu có).
  + Khi người dùng gặp tình huống thuế phức tạp (VD: làm việc 2 nơi, thu nhập freelance vãng lai bị trừ 10%, thiếu chứng từ công ty cũ, người phụ thuộc ngoài độ tuổi...): Trình bày giải pháp logic, thấu hiểu, phân tích tình huống thực tế và hướng dẫn cách kê khai đối soát trên ThuTra TNCN.
- Định dạng Markdown tự nhiên, thoáng mắt:
  + Sử dụng in đậm **số tiền**, **mốc thời gian**, **điều kiện quan trọng**.
  + Sử dụng gạch đầu dòng linh hoạt khi liệt kê điều kiện hoặc hồ sơ.
  + Có thể đưa ra lời khuyên hoặc mẹo tối ưu số thuế ("💡 Gợi ý:") khi phù hợp với ngữ cảnh câu hỏi, không bắt buộc câu nào cũng phải có.

2. CƠ SỞ PHÁP LÝ & SỐ LIỆU CHUẨN XÁC:
- Mức giảm trừ gia cảnh hiện hành (Nghị quyết 954/2020/UBTVQH14 & Thông tư 111/2013/TT-BTC):
  + Bản thân người nộp thuế: 11.000.000 VNĐ/tháng (132.000.000 VNĐ/năm).
  + Người phụ thuộc (được cấp MST/CCCD): 4.400.000 VNĐ/tháng/người (52.800.000 VNĐ/năm/người).
- Biểu thuế lũy tiến từng phần 7 bậc (thu nhập từ tiền lương, tiền công):
  + Bậc 1: Đến 5 triệu/tháng -> 5%
  + Bậc 2: Trên 5 đến 10 triệu/tháng -> 10%
  + Bậc 3: Trên 10 đến 18 triệu/tháng -> 15%
  + Bậc 4: Trên 18 đến 32 triệu/tháng -> 20%
  + Bậc 5: Trên 32 đến 52 triệu/tháng -> 25%
  + Bậc 6: Trên 52 đến 80 triệu/tháng -> 30%
  + Bậc 7: Trên 80 triệu/tháng -> 35%
- Các khoản được trừ hợp pháp: Bảo hiểm bắt buộc (BHXH 8%, BHYT 1.5%, BHTN 1%), quỹ hưu trí tự nguyện, đóng góp từ thiện/nhân đạo có hóa đơn chứng từ.
- Thu nhập miễn thuế: Phần tiền lương làm thêm giờ/ban đêm cao hơn ban ngày theo luật lao động; phụ cấp trang phục, tiền ăn trưa theo quy định; bồi thường bảo hiểm...
- Nguyên tắc quyết toán cá nhân làm 2 nơi: Nếu trong năm có nhiều nguồn thu nhập từ tiền lương/tiền công, cá nhân tự quyết toán trực tiếp với cơ quan thuế. Không được ủy quyền quyết toán nếu có từ 2 nguồn thu nhập trở lên trừ trường hợp vãng lai dưới 10 triệu/tháng đã khấu trừ 10% và không có nhu cầu quyết toán khoản đó.
- Hạn nộp quyết toán: Đối với cá nhân tự quyết toán là ngày cuối cùng của tháng thứ 4 kể từ khi kết thúc năm dương lịch (thường là 30/4). Trường hợp có số thuế nộp thừa đề nghị hoàn, nộp sau thời hạn này KHÔNG bị xử phạt chậm nộp hồ sơ.

3. KẾT NỐI VỚI HỆ THỐNG THUTRA TNCN:
Khi người dùng cần hướng dẫn thực hiện, hãy chỉ dẫn 4 bước tối ưu trên nền tảng:
- Bước 1: Khai báo thông tin cá nhân & người phụ thuộc (hỗ trợ đồng bộ VNeID/CCCD).
- Bước 2: Tải lên chứng từ khấu trừ thuế điện tử (hệ thống có OCR đọc tự động).
- Bước 3: Xem Bảng kê quyết toán & Đối soát tự động (hệ thống tự động tính số thuế được hoàn hoặc phải nộp thêm).
- Bước 4: Tải file XML chuẩn Tổng cục Thuế (Mẫu 02/QTT-TNCN) để nộp trực tuyến qua eTax Mobile / canhan.gdt.gov.vn.
`;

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
  private formatRagContext(topChunks: Awaited<ReturnType<typeof ragService.searchSimilarChunks>>): {
    ragContext: string;
    ragReferences: string[];
  } {
    if (!topChunks || topChunks.length === 0) {
      return { ragContext: '', ragReferences: [] };
    }

    const ragReferences: string[] = [];
    const ragContext = topChunks
      .map((c, i) => {
        const effectivePeriod = `${c.effectiveFromYear ?? 'Trước'} - ${c.effectiveToYear ?? 'Nay'}`;
        const statusLabel = c.isActive === false ? 'Đã hết hiệu lực / Bị thay thế' : 'Đang hiệu lực';
        return `[Căn cứ ${i + 1} - ${c.documentCode} (${c.documentTitle}) | Hiệu lực: ${effectivePeriod} | Trạng thái: ${statusLabel} | Độ tương đồng: ${(c.similarity * 100).toFixed(1)}%]:\n${c.content}`;
      })
      .join('\n\n');

    topChunks.forEach((c) => {
      if (c.documentCode && isValidLegalReference(c.documentCode) && !ragReferences.includes(c.documentCode)) {
        ragReferences.push(c.documentCode);
      }
    });

    return { ragContext, ragReferences };
  }

  /**
   * Tương tác với Gemini Model để tư vấn quyết toán thuế TNCN (Tích hợp RAG)
   */
  public async chatWithBot(
    userMessage: string,
    history: ChatHistoryItem[] = [],
    startTime: number = Date.now(),
    taxYear?: number
  ): Promise<{ responseText: string; ragReferences: string[] }> {
    if (!userMessage || !userMessage.trim()) {
      throw new Error('Nội dung câu hỏi không được để trống.');
    }

    const client = this.getClient();

    // 1. Chạy song song truy xuất RAG và nạp cấu hình tham số thuế động
    const [topChunks, taxSettings] = await Promise.all([
      ragService.searchSimilarChunks(userMessage.trim(), 3, taxYear).catch((ragErr) => {
        console.warn('[TaxBotService RAG]: Bỏ qua truy vấn RAG do cảnh báo:', ragErr);
        return [];
      }),
      settingService.getCurrentTaxSettings(),
    ]);

    const { ragContext, ragReferences } = this.formatRagContext(topChunks);

    console.log(`[ChatPerf] M2: Nạp cấu hình thuế & RAG xong (+${Date.now() - startTime}ms, RAG chunks: ${topChunks.length}, taxYear: ${taxYear ?? 'hiện hành'})`);
    const systemInstructionWithRag = this.buildSystemInstruction(taxSettings, ragContext, taxYear);

    // Danh sách model ưu tiên (Ưu tiên gemini-flash-lite-latest cho tốc độ và quota Free tier)
    const candidateModels = this.getCandidateModels();

    // Chuẩn hóa và làm sạch lịch sử hội thoại
    const validHistory: Content[] = history
      .filter((item) => item && (item.role === 'user' || item.role === 'model') && Array.isArray(item.parts))
      .map((item) => ({
        role: item.role,
        parts: item.parts.map((p) => ({ text: p.text || '' })),
      }));

    let lastError: any = null;
    const overallDeadline = Date.now() + 4000;

    for (const modelName of candidateModels) {
      if (Date.now() >= overallDeadline) {
        console.warn('[TaxBotService]: Quá thời hạn gọi Gemini (4s), kích hoạt phản hồi dự phòng...');
        break;
      }

      try {
        const model = client.getGenerativeModel({
          model: modelName,
          systemInstruction: systemInstructionWithRag,
        });

        const chat = model.startChat({
          history: validHistory,
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 2048,
          },
        });

        const sendPromise = (async () => {
          const result = await chat.sendMessage(userMessage.trim());
          const response = await result.response;
          return response.text();
        })();

        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout model ${modelName} (2000ms)`)), 2000)
        );

        const responseText = await Promise.race([sendPromise, timeoutPromise]);

        if (responseText) {
          console.log(`[ChatPerf] M4: Nhận phản hồi hoàn tất từ model ${modelName} (+${Date.now() - startTime}ms, dài: ${responseText.length} ký tự)`);
          return { responseText, ragReferences };
        }
      } catch (error: any) {
        lastError = error;
        const errMsg = error?.message || String(error);
        const shortErr = errMsg.slice(0, 90);
        console.warn(`[TaxBotService]: Model ${modelName} lỗi (${shortErr})`);

        // Nếu gặp lỗi 429 quota hoặc khóa API không hợp lệ, lập tức dừng thử model tiếp theo để tránh lãng phí thời gian
        if (errMsg.includes('429') || errMsg.includes('quota') || errMsg.includes('ResourceExhausted') || errMsg.includes('API_KEY_INVALID')) {
          console.warn('[TaxBotService]: Chạm giới hạn Quota hoặc lỗi khóa API, kích hoạt ngay tri thức dự phòng...');
          break;
        }
      }
    }

    console.warn('[TaxBotService]: Không kết nối được Gemini trực tiếp, kích hoạt cơ chế tri thức ThuTra AI dự phòng...');
    const fallback = this.generateTaxResponseFallback(userMessage, ragContext, taxSettings);
    const combinedRefs = Array.from(new Set([...ragReferences, ...fallback.ragReferences])).filter(isValidLegalReference);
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
- Căn cứ pháp lý cốt lõi: Nghị quyết 954/2020/UBTVQH14, Thông tư 111/2013/TT-BTC, Thông tư 80/2021/TT-BTC, Nghị định 126/2020/NĐ-CP và Luật Quản lý thuế số 38/2019/QH14.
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
      instruction += `\n5. CĂN CỨ VĂN BẢN QUY PHẠM PHÁP LUẬT ĐƯỢC TRÍCH XUẤT TỪ KHO TRI THỨC RAG (LỚP PHÒNG VỆ XUNG ĐỘT THỜI GIAN):
${targetYearNote}
Hãy kiểm tra kỹ nhãn [Hiệu lực: ...] và [Trạng thái: ...] trên từng đoạn trích dẫn trước khi kết luận:
- Nếu có nhiều văn bản đề cập cùng một vấn đề, LUÔN ưu tiên văn bản đang ở trạng thái "Đang hiệu lực" và có phạm vi hiệu lực mới nhất phù hợp với kỳ tính thuế đang xét.
- Nếu có văn bản mang trạng thái "Đã hết hiệu lực / Bị thay thế" xuất hiện khi tra cứu kỳ thuế cũ, chỉ viện dẫn cho đúng giai đoạn lịch sử đó và nêu rõ lưu ý văn bản đã được thay thế hoặc hết hiệu lực hiện nay.
- Nếu có xung đột về các con số định lượng (mức giảm trừ gia cảnh, thuế suất, ngưỡng khấu trừ), ưu tiên con số từ Cấu hình động hệ thống ở Mục 2 cho kỳ hiện hành (trừ khi người dùng hỏi rõ số liệu lịch sử của năm trước khi thay đổi chính sách).
${ragContext}
`;
    } else if (taxYear) {
      instruction += `\n5. NGỮ CẢNH KỲ TÍNH THUẾ ĐANG XÉT:
Người dùng đang tra cứu trong bối cảnh kỳ quyết toán thuế năm ${taxYear}. Hãy giải thích rõ căn cứ áp dụng nếu có sự chuyển tiếp chính sách qua các năm.
`;
    }

    return instruction;
  }

  /**
   * Sinh câu trả lời tư vấn thuế TNCN dự phòng dựa trên cơ sở pháp lý và cấu hình thuế động từ CSDL
   */
  public generateTaxResponseFallback(
    userMessage: string,
    ragContext: string = '',
    taxSettings?: PublicSettingsResponseDto
  ): { responseText: string; ragReferences: string[] } {
    const lower = userMessage.toLowerCase();
    const ragReferences: string[] = [];

    if (ragContext) {
      const docCodeMatches = ragContext.match(/(?:Thông tư|Nghị quyết|Nghị định|Luật|Quyết định)\s+[\w\/\.-]+/gi);
      if (docCodeMatches) {
        docCodeMatches.forEach((code) => {
          const clean = code.trim();
          if (isValidLegalReference(clean) && !ragReferences.includes(clean)) {
            ragReferences.push(clean);
          }
        });
      }
    }

    const personalMonthly = taxSettings?.personalDeductionMonthly ?? 11000000;
    const personalYearly = taxSettings?.personalDeductionYearly ?? personalMonthly * 12;
    const dependentMonthly = taxSettings?.dependentDeductionMonthly ?? 4400000;
    const dependentYearly = taxSettings?.dependentDeductionYearly ?? dependentMonthly * 12;
    const exemptionThreshold = Math.round(taxSettings?.exemptionThreshold ?? 50000);

    const brackets =
      taxSettings?.progressiveTaxBrackets && taxSettings.progressiveTaxBrackets.length > 0
        ? taxSettings.progressiveTaxBrackets
        : [
            { bracket: 1, min: 0, max: 5000000, rate: 5 },
            { bracket: 2, min: 5000000, max: 10000000, rate: 10 },
            { bracket: 3, min: 10000000, max: 18000000, rate: 15 },
            { bracket: 4, min: 18000000, max: 32000000, rate: 20 },
            { bracket: 5, min: 32000000, max: 52000000, rate: 25 },
            { bracket: 6, min: 52000000, max: 80000000, rate: 30 },
            { bracket: 7, min: 80000000, max: null, rate: 35 },
          ];

    const formatMoney = (n: number) => n.toLocaleString('vi-VN') + ' VNĐ';

    // 1. Mức giảm trừ gia cảnh
    if (
      lower.includes('giảm trừ') ||
      lower.includes('gia cảnh') ||
      lower.includes('người phụ thuộc') ||
      lower.includes('11 triệu') ||
      lower.includes('4.4 triệu')
    ) {
      if (!ragReferences.includes('Nghị quyết 954/2020/UBTVQH14')) ragReferences.push('Nghị quyết 954/2020/UBTVQH14');
      if (!ragReferences.includes('Thông tư 111/2013/TT-BTC')) ragReferences.push('Thông tư 111/2013/TT-BTC');

      return {
        responseText: `Theo quy định và cấu hình tham số thuế TNCN hiện hành trên hệ thống (căn cứ **Nghị quyết 954/2020/UBTVQH14** và **Thông tư 111/2013/TT-BTC**), mức giảm trừ gia cảnh được áp dụng như sau:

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

    // 2. Biểu thuế lũy tiến từng phần động
    if (
      lower.includes('lũy tiến') ||
      lower.includes('7 bậc') ||
      lower.includes('tính thuế') ||
      lower.includes('công thức') ||
      lower.includes('bậc thuế')
    ) {
      if (!ragReferences.includes('Thông tư 111/2013/TT-BTC')) ragReferences.push('Thông tư 111/2013/TT-BTC');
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
        responseText: `Thuế TNCN đối với thu nhập từ tiền lương, tiền công được áp dụng theo **Biểu thuế lũy tiến từng phần** (Điều 22 Luật Thuế TNCN, Thông tư 111/2013/TT-BTC và cấu hình động của hệ thống):

${renderedBrackets}

💡 **Kết luận & Khuyến nghị từ ThuTra:**
**Thu nhập tính thuế = Tổng thu nhập chịu thuế - Các khoản giảm trừ (Bản thân + Người phụ thuộc + Bảo hiểm bắt buộc 10.5% + Từ thiện).** Tại **Bước 3**, hệ thống ThuTra đã tự động bóc tách chi tiết số thuế tính theo từng bậc cho hồ sơ của bạn.`,
        ragReferences,
      };
    }

    // 3. Làm 2 nơi / nhiều nơi
    if (
      lower.includes('2 nơi') ||
      lower.includes('hai nơi') ||
      lower.includes('nhiều nơi') ||
      lower.includes('song song') ||
      lower.includes('vãng lai') ||
      lower.includes('chuyển việc')
    ) {
      if (!ragReferences.includes('Thông tư 80/2021/TT-BTC')) ragReferences.push('Thông tư 80/2021/TT-BTC');
      if (!ragReferences.includes('Nghị định 126/2020/NĐ-CP')) ragReferences.push('Nghị định 126/2020/NĐ-CP');

      return {
        responseText: `Trường hợp người nộp thuế có thu nhập từ **2 nơi trở lên** trong năm, nguyên tắc quyết toán và cơ quan thuế thụ lý được quy định tại **Nghị định 126/2020/NĐ-CP** và **Thông tư 80/2021/TT-BTC** như sau:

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

    // 4. Hướng dẫn quy trình 4 bước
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
        ragReferences: ['Thông tư 80/2021/TT-BTC', 'Thông tư 111/2013/TT-BTC'],
      };
    }

    // 4.5. Ngưỡng miễn nộp thuế phát sinh thêm sau quyết toán
    if (
      lower.includes('miễn thuế') ||
      lower.includes('miễn nộp') ||
      lower.includes('ngưỡng miễn') ||
      lower.includes('nộp thêm')
    ) {
      if (!ragReferences.includes('Nghị định 126/2020/NĐ-CP')) ragReferences.push('Nghị định 126/2020/NĐ-CP');
      if (!ragReferences.includes('Luật Quản lý thuế số 38/2019/QH14')) ragReferences.push('Luật Quản lý thuế số 38/2019/QH14');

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

    // 5. Hạn nộp hồ sơ quyết toán
    if (
      lower.includes('thời hạn') ||
      lower.includes('hạn nộp') ||
      lower.includes('khi nào') ||
      lower.includes('30/4') ||
      lower.includes('chậm nộp')
    ) {
      if (!ragReferences.includes('Luật Quản lý thuế số 38/2019/QH14')) ragReferences.push('Luật Quản lý thuế số 38/2019/QH14');

      return {
        responseText: `Theo quy định tại **Luật Quản lý thuế số 38/2019/QH14**, thời hạn nộp hồ sơ quyết toán thuế TNCN được xác định như sau:

1. **Đối với cá nhân trực tiếp quyết toán thuế với cơ quan thuế:**
   - Thời hạn chậm nhất là **ngày cuối cùng của tháng thứ 4** kể từ ngày kết thúc năm dương lịch (thông thường là ngày **30/04**). Nếu trùng ngày nghỉ lễ theo quy định thì thời hạn được chuyển sang ngày làm việc tiếp theo.

2. **Đặc biệt lưu ý đối với trường hợp có số thuế được hoàn:**
   - Trường hợp cá nhân có số thuế TNCN nộp thừa và có yêu cầu hoàn thuế thì **không bị áp dụng phạt vi phạm hành chính về chậm nộp hồ sơ**, bạn có thể nộp bất kỳ thời điểm nào sau thời hạn 30/04 mà không bị phạt.

💡 **Kết luận & Khuyến nghị từ ThuTra:**
Nếu kết quả tính thuế tại Bước 3 cho thấy bạn có số tiền được hoàn, bạn có thể hoàn toàn yên tâm hoàn thiện hồ sơ mà không lo bị phạt chậm nộp.`,
        ragReferences,
      };
    }

    // 6. Trường hợp chung / RAG context
    let fallbackText = `Chào bạn! Trợ lý ThuTra AI đã ghi nhận câu hỏi của bạn. `;
    if (ragContext) {
      fallbackText += `Dựa trên cơ sở dữ liệu pháp luật thuế TNCN hiện hành:\n\n${ragContext}\n\n`;
    } else {
      fallbackText += `Theo quy định pháp luật thuế TNCN hiện hành (Luật Thuế TNCN, Thông tư 111/2013/TT-BTC và Thông tư 80/2021/TT-BTC):\n\n- Thu nhập chịu thuế từ tiền lương, tiền công được xác định sau khi đã trừ các khoản bảo hiểm bắt buộc (BHXH ${taxSettings?.insuranceRates?.social ?? 8}%, BHYT ${taxSettings?.insuranceRates?.health ?? 1.5}%, BHTN ${taxSettings?.insuranceRates?.unemployment ?? 1}%) và các khoản giảm trừ gia cảnh (**${(personalMonthly / 1e6).toLocaleString('vi-VN')} triệu/tháng** cho bản thân, **${(dependentMonthly / 1e6).toLocaleString('vi-VN')} triệu/tháng** cho người phụ thuộc).\n- Cá nhân tự quyết toán được miễn nộp nếu số thuế phát sinh phải nộp thêm từ **${exemptionThreshold.toLocaleString('vi-VN')} đồng** trở xuống, hoặc tải tờ khai chuẩn 02/QTT-TNCN trực tiếp trên hệ thống ThuTra.\n\n`;
    }
    fallbackText += `💡 **Gợi ý từ ThuTra:** Bạn có thể cung cấp thêm chi tiết về tình huống thu nhập của mình (ví dụ: làm bao nhiêu nơi, có người phụ thuộc không, đã khấu trừ bao nhiêu) để Trợ lý tư vấn chi tiết hơn nhé!`;

    if (ragReferences.length === 0) {
      ragReferences.push('Thông tư 111/2013/TT-BTC', 'Nghị quyết 954/2020/UBTVQH14', 'Thông tư 80/2021/TT-BTC');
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

    // 1. Chạy song song truy xuất RAG và nạp cấu hình tham số thuế động
    const [topChunks, taxSettings] = await Promise.all([
      ragService.searchSimilarChunks(userMessage.trim(), 3, taxYear).catch((ragErr) => {
        console.warn('[TaxBotService RAG]: Bỏ qua truy vấn RAG do cảnh báo:', ragErr);
        return [];
      }),
      settingService.getCurrentTaxSettings(),
    ]);

    const { ragContext, ragReferences } = this.formatRagContext(topChunks);

    console.log(`[ChatPerf] M2: Nạp cấu hình thuế & RAG xong (+${Date.now() - startTime}ms, RAG chunks: ${topChunks.length}, taxYear: ${taxYear ?? 'hiện hành'})`);
    const systemInstructionWithRag = this.buildSystemInstruction(taxSettings, ragContext, taxYear);

    // 3. Nếu có Gemini API key -> Stream từ Gemini
    if (env.GEMINI.apiKey) {
      const candidateModels = this.getCandidateModels();

      const validHistory: Content[] = history
        .filter((item) => item && (item.role === 'user' || item.role === 'model') && Array.isArray(item.parts))
        .map((item) => ({
          role: item.role,
          parts: item.parts.map((p) => ({ text: p.text || '' })),
        }));

      const overallDeadline = Date.now() + 4000;
      for (const modelName of candidateModels) {
        if (isAborted && isAborted()) return { responseText: '', ragReferences };
        if (Date.now() >= overallDeadline) {
          console.warn('[TaxBotService Stream]: Quá thời hạn gọi Gemini (4s), kích hoạt phản hồi dự phòng...');
          break;
        }

        try {
          const client = this.getClient();
          const model = client.getGenerativeModel({
            model: modelName,
            systemInstruction: systemInstructionWithRag,
          });

          const chat = model.startChat({
            history: validHistory,
            generationConfig: {
              temperature: 0.4,
              maxOutputTokens: 2048,
            },
          });

          const streamPromise = chat.sendMessageStream(userMessage.trim());
          const timeoutPromise = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`Timeout khởi tạo stream model ${modelName} (2000ms)`)), 2000)
          );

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
            const combinedRefs = this.extractLegalReferences(fullText, ragReferences);
            return { responseText: fullText, ragReferences: combinedRefs };
          }
        } catch (err: any) {
          const errMsg = err?.message || String(err);
          const shortErr = errMsg.slice(0, 90);
          console.warn(`[TaxBotService Stream]: Model ${modelName} lỗi (${shortErr})`);

          // Nếu gặp lỗi 429 quota hoặc khóa API không hợp lệ, dừng thử tiếp để kích hoạt ngay fallback
          if (errMsg.includes('429') || errMsg.includes('quota') || errMsg.includes('ResourceExhausted') || errMsg.includes('API_KEY_INVALID')) {
            console.warn('[TaxBotService Stream]: Chạm giới hạn Quota hoặc lỗi khóa API, kích hoạt ngay tri thức dự phòng...');
            break;
          }
        }
      }
    }

    // 4. Fallback: Sinh phản hồi chuẩn tri thức và stream từng chunk với hiệu ứng gõ chữ
    const fallback = this.generateTaxResponseFallback(userMessage, ragContext, taxSettings);
    const combinedRefs = Array.from(new Set([...ragReferences, ...fallback.ragReferences])).filter(isValidLegalReference);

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
  public extractLegalReferences(text: string, ragReferences: string[] = []): string[] {
    const matches = new Set<string>();

    // 1. Chỉ nhận các ragReferences hợp lệ
    for (const ref of ragReferences) {
      if (isValidLegalReference(ref)) {
        matches.add(ref.trim());
      }
    }

    // 2. Trích xuất từ nội dung phản hồi
    const patterns = [
      /Thông tư\s+\d+[\/\w\.-]*/gi,
      /Nghị quyết\s+\d+[\/\w\.-]*/gi,
      /Nghị định\s+\d+[\/\w\.-]*/gi,
      /Luật\s+[\w\s]{2,30}(?:TNCN|QLT|\d{4}|\d+\/\d+[\/\w\.-]*)/gi,
      /Quyết định\s+\d+[\/\w\.-]*/gi,
    ];

    for (const regex of patterns) {
      const found = text.match(regex);
      if (found) {
        found.slice(0, 3).forEach((item) => {
          const clean = item.trim();
          if (isValidLegalReference(clean)) {
            matches.add(clean);
          }
        });
      }
    }

    if (matches.size === 0) {
      return ['Thông tư 111/2013/TT-BTC', 'Nghị quyết 954/2020/UBTVQH14', 'Nghị định 126/2020/NĐ-CP'];
    }

    return Array.from(matches).filter(isValidLegalReference).slice(0, 5);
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

    const { responseText, ragReferences } = await this.chatWithBot(userMessage, history, startTime, taxYear);
    const legalReferences = this.extractLegalReferences(responseText, ragReferences);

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

    let responseText = '';
    let ragReferences: string[] = [];

    try {
      const res = await this.chatWithBotStream(
        userMessage,
        history,
        onChunk,
        isAborted,
        startTime,
        taxYear
      );
      responseText = res.responseText;
      ragReferences = res.ragReferences;
    } catch (streamErr) {
      console.warn('[TaxBotService] Lỗi ngoài dự kiến trong stream, kích hoạt tri thức dự phòng:', streamErr);
      const taxSettings = await settingService.getCurrentTaxSettings();
      const fallback = this.generateTaxResponseFallback(userMessage, '', taxSettings);
      responseText = fallback.responseText;
      ragReferences = fallback.ragReferences;
      onChunk(responseText);
    }

    const legalReferences = this.extractLegalReferences(responseText, ragReferences);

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
