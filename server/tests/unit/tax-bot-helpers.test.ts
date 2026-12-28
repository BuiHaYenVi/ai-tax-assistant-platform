import { formatLegalReferenceLabel, TaxBotService } from '../../services/tax-bot.service';
import { RagService } from '../../services/rag.service';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`[ASSERTION FAILED] ${message}`);
  }
}

async function runTests() {
  console.log('\n=== UNIT TEST: TAX BOT HELPERS & RAG LEXICAL MATCHING ===\n');
  let passed = 0;
  let total = 0;

  async function runCase(name: string, fn: () => Promise<void> | void) {
    total++;
    await fn();
    console.log(`  ✓ ${name}`);
    passed++;
  }

  await runCase('formatLegalReferenceLabel ưu tiên VBHN trước Luật', () => {
    const vbhnLabel = formatLegalReferenceLabel(
      '112/VBHN-VPQH',
      'Văn bản hợp nhất Luật Thuế thu nhập cá nhân'
    );
    assert(
      vbhnLabel === 'Văn bản hợp nhất 112/VBHN-VPQH',
      `Phải là Văn bản hợp nhất 112/VBHN-VPQH, nhận "${vbhnLabel}"`
    );

    const ndLabel = formatLegalReferenceLabel('253/2026/ND-CP');
    assert(ndLabel === 'Nghị định 253/2026/NĐ-CP', `Phải chuẩn hóa NĐ-CP, nhận "${ndLabel}"`);

    const ttLabel = formatLegalReferenceLabel('87/2026/TT-BTC');
    assert(ttLabel === 'Thông tư 87/2026/TT-BTC', `Phải nhận Thông tư 87/2026/TT-BTC, nhận "${ttLabel}"`);
  });

  await runCase('extractLegalReferences chỉ giữ văn bản có trích dẫn trong responseText và chuẩn hóa Đ/D', () => {
    const bot = new TaxBotService();
    const refs = bot.extractLegalReferences(
      'Theo Điều 3 Thông tư 87/2026/TT-BTC và Nghị định 253/2026/ND-CP, ngưỡng thu nhập người phụ thuộc là 3 triệu đồng/tháng.',
      [
        'Thông tư 87/2026/TT-BTC',
        'Nghị định 253/2026/NĐ-CP',
        'Luật 41/2024/QH15',
        'Bộ luật 45/2019/QH14',
      ],
      2026
    );
    assert(
      refs.includes('Thông tư 87/2026/TT-BTC'),
      'Phải giữ Thông tư 87/2026/TT-BTC'
    );
    assert(
      refs.includes('Nghị định 253/2026/NĐ-CP'),
      'Phải giữ Nghị định 253/2026/NĐ-CP khi responseText viết 253/2026/ND-CP'
    );
    assert(
      !refs.some((r) => r.includes('41/2024') || r.includes('45/2019')),
      `Không được lộ 41/2024 hoặc 45/2019 không có trong câu trả lời: ${JSON.stringify(refs)}`
    );
  });

  await runCase('extractLegalReferences fallback tối đa 2 mục RAG khi câu trả lời không nêu mã văn bản', () => {
    const bot = new TaxBotService();
    const refs = bot.extractLegalReferences(
      'Mức giảm trừ gia cảnh bản thân năm 2026 là 15,5 triệu đồng/tháng.',
      [
        'Nghị quyết 110/2025/UBTVQH15',
        'Thông tư 87/2026/TT-BTC',
        'Nghị định 253/2026/NĐ-CP',
      ],
      2026
    );
    assert(refs.length === 2, `Fallback phải giới hạn tối đa 2 mục, thực tế ${refs.length}`);
  });

  await runCase('scoreChunkLexically chuẩn hóa Cyrillic С/Р và khớp tiếng Việt có lỗi dấu OCR nhẹ', () => {
    const rag = new RagService();
    const scoreFn = (rag as any).scoreChunkLexically.bind(rag);

    const cyrillicResult = scoreFn(
      'Căn cứ Nghị định 253/2026/N\u0110-\u0421\u0420 ngày 20/05/2026 hướng dẫn thu nhập tính thuế.',
      '253/2026/ND-CP',
      'Nghị định hướng dẫn Luật Thuế TNCN',
      2026,
      {
        keywords: ['thu nhập', 'tính thuế'],
        bigrams: ['thu nhập'],
        priorityPhrases: [],
        docCodes: ['253/2026/nd-cp'],
      },
      2026
    );
    assert(cyrillicResult.rawScore >= 3.0, `Phải cộng điểm docCode sau khi chuẩn hóa С/Р, thực tế ${cyrillicResult.rawScore}`);

    const ocrTypoResult = scoreFn(
      'Quy định về dự án đầu tự tượng lai và biện pháp cưỡng chể chỉ tiết theo điều khoản mới.',
      '108/2025/QH15',
      'Luật Quản lý thuế',
      2026,
      {
        keywords: ['đầu tư', 'tương lai', 'cưỡng chế', 'chi tiết'],
        bigrams: ['đầu tư', 'cưỡng chế'],
        priorityPhrases: [],
        docCodes: [],
      },
      2026
    );
    assert(ocrTypoResult.rawScore > 0.8, `Phải khớp được chuỗi lỗi dấu OCR nhẹ, thực tế ${ocrTypoResult.rawScore}`);
  });

  console.log(`\nKết quả: ${passed}/${total} test cases ĐẠT.\n`);
}

runTests().catch((err) => {
  console.error('Unit test tax-bot-helpers thất bại:', err);
  process.exit(1);
});
