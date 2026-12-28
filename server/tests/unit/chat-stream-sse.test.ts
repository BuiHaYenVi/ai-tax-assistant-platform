// ==============================================================================
// Kiểm thử Đơn vị: Streaming SSE Chatbot RAG & Đồng bộ Tham số Thuế Động
// Hệ thống: ThuTra TNCN
// ==============================================================================

import assert from 'node:assert';
import { EventEmitter } from 'node:events';
import { taxBotService, isValidLegalReference } from '../../services/tax-bot.service';
import { chatController } from '../../controllers/chat.controller';
import type { PublicSettingsResponseDto } from '../../types/setting.types';

async function runChatStreamTests() {
  console.log('\n======================================================');
  console.log('   KIỂM THỬ CHATBOT RAG & ĐỒNG BỘ CẤU HÌNH THUẾ ĐỘNG');
  console.log('   (POST /api/chat/stream, TaxBotService, SSE & Legal Filter)');
  console.log('======================================================\n');

  let passedCount = 0;

  // --------------------------------------------------------------------------
  // TEST 1: Kiểm tra sinh phản hồi fallback theo cấu hình thuế mặc định
  // --------------------------------------------------------------------------
  console.log('🔹 Test 1: Khả năng phản xạ nghiệp vụ Thuế TNCN (Tax Knowledge Fallback)');

  const resGiamTru = taxBotService.generateTaxResponseFallback('Mức giảm trừ gia cảnh 2025 là bao nhiêu?');
  assert.ok(resGiamTru.responseText.includes('11.000.000'), 'Phải chứa mức giảm trừ bản thân 11 triệu');
  assert.ok(resGiamTru.responseText.includes('4.400.000'), 'Phải chứa mức giảm trừ người phụ thuộc 4.4 triệu');
  assert.ok(resGiamTru.ragReferences.includes('Nghị quyết 954/2020/UBTVQH14'), 'Phải trích dẫn NQ 954');
  console.log('  ✅ [PASS] Giảm trừ gia cảnh chính xác (11tr / 4.4tr, NQ 954)');
  passedCount++;

  const resLuyTien = taxBotService.generateTaxResponseFallback('Cách tính thuế lũy tiến từng phần 7 bậc');
  assert.ok(resLuyTien.responseText.includes('Bậc 1'), 'Phải có Bậc 1');
  assert.ok(resLuyTien.responseText.includes('Bậc 7'), 'Phải có Bậc 7');
  assert.ok(resLuyTien.responseText.includes('35%'), 'Phải có thuế suất 35%');
  // Xác minh không có lỗi gõ chữ "On 32" mà phải là "trên 32 đến 52 triệu"
  assert.ok(!resLuyTien.responseText.includes('On 32'), 'Không được chứa lỗi gõ chữ On 32');
  assert.ok(resLuyTien.responseText.toLowerCase().includes('32 đến 52 triệu'), 'Phải có Bậc 5 (32 đến 52 triệu)');
  console.log('  ✅ [PASS] Biểu thuế lũy tiến 7 bậc chuẩn xác, không dính lỗi gõ chữ On 32');
  passedCount++;

  const res2Noi = taxBotService.generateTaxResponseFallback('Làm 2 nơi cùng lúc quyết toán thuế như thế nào?');
  assert.ok(res2Noi.responseText.includes('tự quyết toán trực tiếp'), 'Phải nêu rõ nguyên tắc tự quyết toán trực tiếp');
  assert.ok(res2Noi.ragReferences.includes('Thông tư 80/2021/TT-BTC'), 'Phải trích dẫn TT 80/2021');
  console.log('  ✅ [PASS] Quy tắc quyết toán thu nhập 2 nơi chính xác');
  passedCount++;

  const res4Buoc = taxBotService.generateTaxResponseFallback('Hướng dẫn 4 bước kê khai trên ThuTra TNCN');
  assert.ok(res4Buoc.responseText.includes('Bước 1'), 'Phải có Bước 1');
  assert.ok(res4Buoc.responseText.includes('Bước 4'), 'Phải có Bước 4');
  assert.ok(res4Buoc.responseText.includes('02/QTT-TNCN'), 'Phải có mẫu 02/QTT-TNCN');
  console.log('  ✅ [PASS] Chỉ dẫn 4 bước quyết toán trên ThuTra TNCN chuẩn xác');
  passedCount++;

  const resHanNop = taxBotService.generateTaxResponseFallback('Thời hạn nộp quyết toán thuế TNCN khi nào?');
  assert.ok(resHanNop.responseText.includes('30/04') || resHanNop.responseText.includes('tháng thứ 4'), 'Phải có thời hạn 30/04');
  assert.ok(resHanNop.responseText.includes('không bị áp dụng phạt'), 'Số thuế hoàn nộp sau 30/4 không bị phạt');
  console.log('  ✅ [PASS] Quy định thời hạn nộp 30/04 & miễn phạt hoàn thuế chính xác');
  passedCount++;

  // --------------------------------------------------------------------------
  // TEST 2: Đồng bộ 100% Cấu hình Động từ Admin DB vào Chatbot
  // --------------------------------------------------------------------------
  console.log('\n🔹 Test 2: Đồng bộ Cấu hình Động mới từ Admin DB (Dynamic Tax Settings)');
  const mockDynamicSettings: PublicSettingsResponseDto = {
    personalDeductionMonthly: 15500000,
    personalDeductionYearly: 186000000,
    dependentDeductionMonthly: 6200000,
    dependentDeductionYearly: 74400000,
    baseSalary: 2340000,
    maxInsuranceBaseMultiplier: 20,
    insuranceRates: { social: 8.0, health: 1.5, unemployment: 1.0 },
    withholdingFlatRate: 10.0,
    withholdingThreshold: 2000000,
    exemptionThreshold: 50000,
    maxVoluntaryPensionYearly: 12000000,
    taxBrackets: [],
    progressiveTaxBrackets: [
      { bracket: 1, min: 0, max: 7000000, rate: 4 },
      { bracket: 2, min: 7000000, max: 15000000, rate: 9 },
      { bracket: 3, min: 15000000, max: 25000000, rate: 14 },
      { bracket: 4, min: 25000000, max: 40000000, rate: 19 },
      { bracket: 5, min: 40000000, max: 65000000, rate: 24 },
      { bracket: 6, min: 65000000, max: 100000000, rate: 29 },
      { bracket: 7, min: 100000000, max: null, rate: 34 },
    ],
  };

  // 2.1. Phản hồi fallback tự động cập nhật số liệu mới
  const dynamicFallback = taxBotService.generateTaxResponseFallback(
    'Mức giảm trừ gia cảnh hiện nay là bao nhiêu?',
    '',
    mockDynamicSettings
  );
  assert.ok(dynamicFallback.responseText.includes('15.500.000 VNĐ'), 'Phải chứa mức giảm trừ bản thân mới 15.5 triệu');
  assert.ok(dynamicFallback.responseText.includes('6.200.000 VNĐ'), 'Phải chứa mức giảm trừ người phụ thuộc mới 6.2 triệu');
  console.log('  ✅ [PASS] Fallback phản ánh chính xác số liệu giảm trừ gia cảnh mới (15.5tr / 6.2tr)');
  passedCount++;

  // 2.2. Biểu thuế bậc mới
  const dynamicBracketsFallback = taxBotService.generateTaxResponseFallback(
    'Biểu thuế lũy tiến hiện hành tính như thế nào?',
    '',
    mockDynamicSettings
  );
  assert.ok(dynamicBracketsFallback.responseText.includes('4%'), 'Phải chứa thuế suất bậc 1 mới (4%)');
  assert.ok(dynamicBracketsFallback.responseText.includes('7 triệu'), 'Phải chứa biên bậc 1 mới (7 triệu)');
  console.log('  ✅ [PASS] Fallback phản ánh chính xác biểu thuế động mới (Bậc 1 = 4%, đến 7 triệu)');
  passedCount++;

  // 2.3. System instruction chứa chỉ dẫn ưu tiên tuyệt đối
  const systemPrompt = taxBotService.buildSystemInstruction(mockDynamicSettings, 'Trích đoạn luật cũ 11 triệu');
  assert.ok(systemPrompt.includes('ƯU TIÊN TUYỆT ĐỐI'), 'System Prompt phải có chỉ dẫn ưu tiên tuyệt đối');
  assert.ok(systemPrompt.includes('15.500.000 VNĐ'), 'System Prompt phải chứa mức giảm trừ 15.5 triệu');
  assert.ok(systemPrompt.includes('6.200.000 VNĐ'), 'System Prompt phải chứa mức người phụ thuộc 6.2 triệu');
  console.log('  ✅ [PASS] System Instruction bơm đầy đủ tham số động & chỉ dẫn ưu tiên tuyệt đối');
  passedCount++;

  // --------------------------------------------------------------------------
  // TEST 3: Chuẩn hóa Legal References & Lọc bỏ mã kỹ thuật nội bộ
  // --------------------------------------------------------------------------
  console.log('\n🔹 Test 3: Chuẩn hóa Căn cứ Pháp lý & Lọc bỏ mã file nội bộ (LUAT_THUC_TAP_2026)');

  // Kiểm tra hàm lọc
  assert.strictEqual(isValidLegalReference('LUAT_THUC_TAP_2026'), false, 'Mã file LUAT_THUC_TAP_2026 phải bị loại');
  assert.strictEqual(isValidLegalReference('DOC_TEST_01'), false, 'Mã test DOC_TEST_01 phải bị loại');
  assert.strictEqual(isValidLegalReference('CHUNK_123'), false, 'Mã kỹ thuật CHUNK_123 phải bị loại');
  assert.strictEqual(isValidLegalReference('Thông tư 111/2013/TT-BTC'), true, 'Thông tư 111 phải hợp lệ');
  assert.strictEqual(isValidLegalReference('Nghị quyết 954/2020/UBTVQH14'), true, 'Nghị quyết 954 phải hợp lệ');

  const textWithMixed = 'Căn cứ theo Thông tư 80/2021/TT-BTC và Thông tư 111/2013/TT-BTC.';
  const dirtyRag = ['LUAT_THUC_TAP_2026', 'TEST_INTERNAL', 'Thông tư 111/2013/TT-BTC', 'Nghị định 253/2026/NĐ-CP'];
  const cleanedRefs = taxBotService.extractLegalReferences(textWithMixed, dirtyRag);

  assert.ok(!cleanedRefs.includes('LUAT_THUC_TAP_2026'), 'Không được chứa LUAT_THUC_TAP_2026');
  assert.ok(!cleanedRefs.includes('TEST_INTERNAL'), 'Không được chứa TEST_INTERNAL');
  assert.ok(cleanedRefs.includes('Thông tư 111/2013/TT-BTC'), 'Phải giữ lại Thông tư 111 được trích dẫn');
  assert.ok(cleanedRefs.some((r) => r.includes('80/2021')), 'Phải trích xuất được Thông tư 80');
  assert.ok(!cleanedRefs.some((r) => r.includes('253/2026')), 'Không được kèm RAG ref không được nhắc tới');
  console.log('  ✅ [PASS] Đã lọc sạch 100% mã kỹ thuật nội bộ, bảo toàn các văn bản pháp quy chuẩn');
  passedCount++;

  // --------------------------------------------------------------------------
  // TEST 4: Kiểm tra luồng Streaming SSE của TaxBotService (chatWithBotStream)
  // --------------------------------------------------------------------------
  console.log('\n🔹 Test 4: TaxBotService.chatWithBotStream');
  const chunksReceived: string[] = [];
  const streamResult = await taxBotService.chatWithBotStream(
    'Mức giảm trừ gia cảnh hiện nay là bao nhiêu?',
    [],
    (chunk) => {
      chunksReceived.push(chunk);
    }
  );

  assert.ok(chunksReceived.length > 3, `Phải nhận được nhiều chunk streaming (nhận được: ${chunksReceived.length})`);
  assert.ok(streamResult.responseText.length > 50, 'Nội dung phản hồi hoàn chỉnh không được rỗng');
  assert.strictEqual(chunksReceived.join(''), streamResult.responseText, 'Tổng các chunk ghép lại phải bằng responseText');
  assert.ok(streamResult.ragReferences.length > 0, 'Phải có ít nhất 1 căn cứ pháp lý');
  console.log(`  ✅ [PASS] Đã nhận thành công ${chunksReceived.length} chunks streaming liên tục`);
  passedCount++;

  // --------------------------------------------------------------------------
  // TEST 5: Kiểm tra khả năng ngắt sớm (Abort Signal / Client Disconnect)
  // --------------------------------------------------------------------------
  console.log('\n🔹 Test 5: Xử lý Hủy luồng sớm (Client Abort)');
  let abortChunks = 0;
  let shouldAbort = false;

  const abortPromise = taxBotService.chatWithBotStream(
    'Hướng dẫn chi tiết cách tính thuế TNCN lũy tiến 7 bậc từ A đến Z',
    [],
    () => {
      abortChunks++;
      if (abortChunks >= 2) {
        shouldAbort = true;
      }
    },
    () => shouldAbort
  );

  const abortResult = await abortPromise;
  assert.ok(abortChunks <= 5, `Phải dừng streaming sớm khi bị hủy (đã stream: ${abortChunks} chunks)`);
  assert.ok(abortResult.responseText.length > 0, 'Trả về chuỗi text đã stream trước khi hủy');
  console.log('  ✅ [PASS] Cơ chế Abort ngắt luồng an toàn, không rò rỉ tài nguyên');
  passedCount++;

  // --------------------------------------------------------------------------
  // TEST 6: Kiểm tra Controller SSE Endpoint (POST /api/chat/stream)
  // --------------------------------------------------------------------------
  console.log('\n🔹 Test 6: ChatController.stream (Header SSE & Format data chunk)');

  class MockResponse extends EventEmitter {
    public headers: Record<string, string> = {};
    public writtenData: string[] = [];
    public statusCode: number = 200;
    public writableEnded: boolean = false;
    public headersSent: boolean = false;

    setHeader(name: string, value: string) {
      this.headers[name.toLowerCase()] = value;
      this.headersSent = true;
    }

    status(code: number) {
      this.statusCode = code;
      return this;
    }

    json(data: any) {
      this.writtenData.push(JSON.stringify(data));
      this.writableEnded = true;
    }

    write(chunk: string) {
      this.writtenData.push(chunk);
      return true;
    }

    end() {
      this.writableEnded = true;
      this.emit('finish');
    }

    flushHeaders() {}
  }

  // 6.1. Thử nghiệm request hợp lệ
  const mockReq: any = new EventEmitter();
  mockReq.body = { message: 'Quy định giảm trừ gia cảnh 2025' };
  mockReq.user = undefined;

  const mockRes = new MockResponse();

  await chatController.stream(mockReq, mockRes as any, () => {});

  assert.strictEqual(mockRes.headers['content-type'], 'text/event-stream; charset=utf-8');
  assert.strictEqual(mockRes.headers['cache-control'], 'no-cache, no-transform');
  assert.strictEqual(mockRes.headers['connection'], 'keep-alive');
  assert.strictEqual(mockRes.headers['x-accel-buffering'], 'no');
  console.log('  ✅ [PASS] Headers SSE chuẩn: text/event-stream, no-cache, keep-alive');

  const rawWritten = mockRes.writtenData.join('');
  assert.ok(rawWritten.includes('data: {"type":"chunk"'));
  assert.ok(rawWritten.includes('data: {"type":"done"'));
  assert.ok(rawWritten.includes('data: [DONE]'));
  assert.ok(mockRes.writableEnded);
  console.log('  ✅ [PASS] Định dạng dữ liệu data: {...}\\n\\n và tín hiệu [DONE] hoàn toàn hợp lệ');
  passedCount++;

  // 6.2. Thử nghiệm câu hỏi rỗng -> Trả về 400 Bad Request
  const mockEmptyReq: any = new EventEmitter();
  mockEmptyReq.body = { message: '' };
  const mockEmptyRes = new MockResponse();

  await chatController.stream(mockEmptyReq, mockEmptyRes as any, () => {});
  assert.strictEqual(mockEmptyRes.statusCode, 400);
  console.log('  ✅ [PASS] Chặn câu hỏi rỗng với mã lỗi HTTP 400 Bad Request');
  passedCount++;

  // --------------------------------------------------------------------------
  // TEST 7: Kiểm tra Chuẩn hóa Danh sách Model Gemini
  // --------------------------------------------------------------------------
  console.log('\n🔹 Test 7: Danh sách Model Gemini LLM Chuẩn hóa');
  const models = taxBotService.getCandidateModels();
  assert.ok(models.length >= 3, 'Phải có ít nhất 3 model trong danh sách candidate');
  assert.ok(models.includes('gemini-3.5-flash-lite'), 'Phải chứa model gemini-3.5-flash-lite');
  assert.ok(models.includes('gemini-3.1-flash-lite'), 'Phải chứa model gemini-3.1-flash-lite');
  assert.strictEqual(models[0], 'gemini-3.5-flash-lite', 'Model ưu tiên số 1 phải là gemini-3.5-flash-lite (còn hạn mức 500 RPD)');
  console.log('  ✅ [PASS] Danh sách candidateModels chuẩn hóa 100%, ưu tiên số 1 là gemini-3.5-flash-lite');
  passedCount++;

  console.log('\n======================================================');
  console.log(`🎉 TẤT CẢ ${passedCount}/14 BÀI TEST CHATBOT & ĐỒNG BỘ CẤU HÌNH ĐÃ PASS 100%!`);
  console.log('======================================================\n');
}

runChatStreamTests().catch((err) => {
  console.error('❌ Lỗi khi chạy test Chatbot SSE:', err);
  process.exit(1);
});
