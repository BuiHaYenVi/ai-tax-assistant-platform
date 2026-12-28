import assert from 'node:assert';
import type { PoolClient } from 'pg';
import { RagService, RagDocumentConflictError } from '../../services/rag.service';
import { settingService } from '../../services/setting.service';
import { ValidationError } from '../../errors/app-error';
import { env } from '../../config/env.config';

function buildMinimalPdfBuffer(textContent: string): Buffer {
  const escaped = textContent.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const streamBody = `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'latin1')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

function makeVector(seed: number): number[] {
  return Array.from({ length: 768 }, (_, idx) => Number((((seed + idx) % 13) * 0.01 + 0.001).toFixed(6)));
}

async function runTests() {
  let passed = 0;
  const pass = (label: string) => {
    passed++;
    console.log(`  [PASS] ${label}`);
  };

  const service = new RagService();

  const scanText = '-- 1 of 8 --\n-- 2 of 8 --\n-- 3 of 8 --\n-- 4 of 8 --\n-- 5 of 8 --\n-- 6 of 8 --\n-- 7 of 8 --\n-- 8 of 8 --';
  assert.strictEqual(service.extractMeaningfulWords(scanText).length, 0);
  pass('1a. extractMeaningfulWords loai bo hoan toan chuoi phan trang -- N of M --');

  const scanPdfBuffer = buildMinimalPdfBuffer(scanText);
  const prevOcrFlag = process.env.RAG_PDF_OCR_FALLBACK;
  process.env.RAG_PDF_OCR_FALLBACK = 'false';
  try {
    await assert.rejects(
      async () => service.parseAndChunkDocument(scanPdfBuffer, 'application/pdf', '21-btc.pdf'),
      (err: unknown) => err instanceof ValidationError && err.statusCode === 400
    );
  } finally {
    if (prevOcrFlag === undefined) {
      delete process.env.RAG_PDF_OCR_FALLBACK;
    } else {
      process.env.RAG_PDF_OCR_FALLBACK = prevOcrFlag;
    }
  }
  pass('1b. Chan PDF scan chi chua -- 1 of 8 -- ... -- 8 of 8 -- khi tat OCR fallback (HTTP 400)');

  const shortBuffer = Buffer.from('Van ban qua ngan chi co tam tu thoi.', 'utf-8');
  await assert.rejects(
    async () => service.parseAndChunkDocument(shortBuffer, 'text/plain', 'ngan.txt'),
    (err: unknown) => err instanceof ValidationError && err.statusCode === 400
  );
  pass('1c. Chan van ban co it hon 15 tu chu cai hop le (HTTP 400)');

  const validParagraph1 = Array.from({ length: 180 }, (_, i) => `TuMot${i}`).join(' ');
  const validParagraph2 = Array.from({ length: 420 }, (_, i) => `TuHai${i}`).join(' ');
  const lastMarker = 'DieuKhoanThiHanhCuoiCungCuaVanBanPhapLuat';
  const validParagraph3 = `${Array.from({ length: 80 }, (_, i) => `TuBa${i}`).join(' ')} ${lastMarker}`;
  const chunkingText = `${validParagraph1}\n\n${validParagraph2}\n\n${validParagraph3}`;
  const parsed = await service.parseAndChunkDocument(Buffer.from(chunkingText, 'utf-8'), 'text/plain', 'long.txt');
  assert.ok(parsed.chunks.length >= 3, 'Phai chia thanh nhieu chunk theo tran 450 tu');
  const firstWords = parsed.chunks[0].split(/\s+/).filter(Boolean).length;
  assert.ok(firstWords <= 450, `Chunk dau tien phai <= 450 tu (nhan ${firstWords})`);
  for (let i = 1; i < parsed.chunks.length; i++) {
    const wc = parsed.chunks[i].split(/\s+/).filter(Boolean).length;
    assert.ok(wc <= 495, `Chunk #${i + 1} co overlap <= 495 tu (nhan ${wc})`);
  }
  assert.ok(parsed.chunks[parsed.chunks.length - 1].includes(lastMarker), 'Khong duoc roi doan cuoi');
  pass('2. Chunking giu dung tran 450 tu + overlap 45 tu va khong roi doan cuoi');

  const validContent = Buffer.from(
    'Thong tu huong dan thuc hien quyet toan thue thu nhap ca nhan nam 2026 ap dung cho nguoi lao dong cu tru tai Viet Nam co thu nhap tu tien luong tien cong.',
    'utf-8'
  );
  const queriesLog: string[] = [];
  const fakeClientNoOp = {
    query: async (sql: string) => {
      queriesLog.push(sql);
      return { rows: [], rowCount: 0 };
    },
  } as unknown as PoolClient;

  await assert.rejects(
    async () =>
      service.ingestDocument(
        { fileBuffer: validContent, mimeType: 'text/plain', fileName: 'doc.txt', code: '   ' },
        fakeClientNoOp
      ),
    (err: unknown) => err instanceof ValidationError && err.statusCode === 400
  );
  await assert.rejects(
    async () =>
      service.ingestDocument(
        { fileBuffer: validContent, mimeType: 'text/plain', fileName: 'doc.txt', code: 'N/A' },
        fakeClientNoOp
      ),
    (err: unknown) => err instanceof ValidationError && err.statusCode === 400
  );
  await assert.rejects(
    async () =>
      service.ingestDocument(
        {
          fileBuffer: validContent,
          mimeType: 'text/plain',
          fileName: 'doc.txt',
          code: '99/2026/TT-BTC',
          effectiveFromYear: 2026,
          effectiveToYear: 2024,
        },
        fakeClientNoOp
      ),
    (err: unknown) => err instanceof ValidationError && err.statusCode === 400
  );
  assert.strictEqual(queriesLog.length, 0, 'Khong duoc cham DB khi code hoac nam khong hop le');
  pass('3. Chan code rong, N/A, < 3 ky tu va effectiveToYear < effectiveFromYear (HTTP 400)');

  let embedCallCount = 0;
  let mockFallbackMode = false;
  (service as any).generateEmbeddingsBatch = async (chunks: string[]) => {
    embedCallCount++;
    return chunks.map((_, i) => ({
      embedding: makeVector(i + 1),
      usedFallback: mockFallbackMode,
      errorReason: mockFallbackMode ? '429 RESOURCE_EXHAUSTED' : undefined,
    }));
  };

  const existingRowCode = {
    id: '11111111-1111-4111-8111-111111111111',
    code: '110/2025/UBTVQH15',
    title: 'Nghi quyet 110',
    effective_from_year: 2026,
    effective_to_year: null,
    vector_status: 'Ready',
    chunks_count: 10,
    upload_count: 1,
    is_active: true,
    content_hash: 'other-hash',
  };
  let chunkDeleted = false;
  let docUpdated = false;
  const conflictClient = {
    query: async (sql: string) => {
      if (sql.includes('DELETE FROM rag_legal_chunks')) chunkDeleted = true;
      if (sql.includes('UPDATE rag_legal_documents')) docUpdated = true;
      if (sql.includes('FROM rag_legal_documents')) {
        return { rows: [existingRowCode], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as PoolClient;

  await assert.rejects(
    async () =>
      service.ingestDocument(
        {
          fileBuffer: validContent,
          mimeType: 'text/plain',
          fileName: '110.txt',
          code: '110/2025/UBTVQH15',
          conflictMode: 'reject',
        },
        conflictClient
      ),
    (err: unknown) =>
      err instanceof RagDocumentConflictError &&
      err.statusCode === 409 &&
      err.conflictPayload.conflictType === 'code' &&
      err.conflictPayload.existingDocument.code === '110/2025/UBTVQH15'
  );
  assert.strictEqual(embedCallCount, 0, 'Reject conflict phai chan truoc khi goi Gemini embedding');
  assert.strictEqual(chunkDeleted, false);
  assert.strictEqual(docUpdated, false);
  pass('4a. conflictMode=reject tra 409 khi trung code, khong dot quota va khong xoa chunks');

  const validHash = (service as any).computeContentHash(validContent.toString('utf-8'));
  const existingRowHash = {
    ...existingRowCode,
    code: 'KHAC-MA-999',
    content_hash: validHash,
  };
  const hashConflictClient = {
    query: async (sql: string) => {
      if (sql.includes('FROM rag_legal_documents')) {
        return { rows: [existingRowHash], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as PoolClient;

  await assert.rejects(
    async () =>
      service.ingestDocument(
        {
          fileBuffer: validContent,
          mimeType: 'text/plain',
          fileName: 'copy.txt',
          code: 'MA-MOI-2026',
          conflictMode: 'reject',
        },
        hashConflictClient
      ),
    (err: unknown) =>
      err instanceof RagDocumentConflictError &&
      err.statusCode === 409 &&
      err.conflictPayload.conflictType === 'content_hash' &&
      err.conflictPayload.existingDocument.code === 'KHAC-MA-999'
  );
  pass('4b. conflictMode=reject tra 409 khi trung content_hash o ma khac');

  mockFallbackMode = true;
  await assert.rejects(
    async () =>
      service.ingestDocument(
        {
          fileBuffer: validContent,
          mimeType: 'text/plain',
          fileName: '110.txt',
          code: '110/2025/UBTVQH15',
          conflictMode: 'overwrite',
        },
        conflictClient
      ),
    (err: any) => err?.errorCode === 'RAG_OVERWRITE_DEGRADED_BLOCKED'
  );
  assert.strictEqual(chunkDeleted, false, 'Khong duoc xoa chunks cu khi Ready bi ghi de thanh Degraded');
  assert.strictEqual(docUpdated, false, 'Khong duoc ha cap vector_status Ready xuong Degraded');
  pass('4c. conflictMode=overwrite bao ve ban Ready khong bi ghi de xuong Degraded');

  mockFallbackMode = false;
  const overwriteSuccessResult = await service.ingestDocument(
    {
      fileBuffer: validContent,
      mimeType: 'text/plain',
      fileName: '110.txt',
      code: '110/2025/UBTVQH15',
      conflictMode: 'overwrite',
    },
    {
      query: async (sql: string) => {
        if (sql.includes('SELECT id, code, title')) return { rows: [existingRowCode], rowCount: 1 };
        if (sql.includes('UPDATE rag_legal_documents')) {
          return { rows: [{ id: existingRowCode.id, upload_count: 2 }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      },
    } as unknown as PoolClient
  );
  assert.strictEqual(overwriteSuccessResult.wasUpdated, true);
  assert.strictEqual(overwriteSuccessResult.uploadCount, 2);
  assert.strictEqual(overwriteSuccessResult.vectorStatus, 'Ready');
  pass('4d. conflictMode=overwrite ghi de thanh cong khi luot moi dat Ready');

  assert.strictEqual((service as any).classifyRateLimitError({ status: 429, message: 'RESOURCE_EXHAUSTED quota RPM' }), 'minute_rate_limit');
  assert.strictEqual((service as any).classifyRateLimitError({ status: 429, message: 'Quota exceeded for quota metric GenerateRequestsPerDay' }), 'daily_quota');
  assert.strictEqual((service as any).parseRetryDelayMs('Please retryDelay: "18s"'), 19000);
  assert.strictEqual(service.isValidProposedSettingValue('personal_deduction_monthly', 15500000), true);
  assert.strictEqual(service.isValidProposedSettingValue('personal_deduction_monthly', -5000), false);
  assert.strictEqual(service.isValidProposedSettingValue('withholding_flat_rate', 105), false);
  assert.strictEqual(service.isValidProposedSettingValue('personal_deduction_monthly', 99000000000), false);
  assert.strictEqual(
    service.validateNormalizedBrackets([
      { bracket: 1, level: 1, tier: 1, min: 0, minIncome: 0, max: 10000000, maxIncome: 10000000, rate: 5, quickDeduction: 0 },
      { bracket: 2, level: 2, tier: 2, min: 10000000, minIncome: 10000000, max: null, maxIncome: null, rate: 10, quickDeduction: 500000 },
    ]),
    true
  );
  assert.strictEqual(
    service.validateNormalizedBrackets([
      { bracket: 1, level: 1, tier: 1, min: 10000000, minIncome: 10000000, max: 5000000, maxIncome: 5000000, rate: 120, quickDeduction: 0 },
    ]),
    false
  );
  pass('5. Phan loai 429 (minute vs daily), retryDelay va validate bien proposedSettingChanges');

  assert.strictEqual(service.isPlaceholderDocumentCode('Chưa xác định'), true);
  assert.strictEqual(service.isPlaceholderDocumentCode('  KHÔNG XÁC ĐỊNH  '), true);
  assert.strictEqual(service.isPlaceholderDocumentCode('n/a'), true);
  assert.strictEqual(service.isPlaceholderDocumentCode('99/2026/TT-BTC'), false);

  await assert.rejects(
    async () =>
      service.ingestDocument(
        { fileBuffer: validContent, mimeType: 'text/plain', fileName: 'doc.txt', code: 'Chưa xác định' },
        fakeClientNoOp
      ),
    (err: unknown) => err instanceof ValidationError && err.statusCode === 400
  );
  await assert.rejects(
    async () =>
      service.ingestDocument(
        { fileBuffer: validContent, mimeType: 'text/plain', fileName: 'doc.txt', code: 'Không xác định' },
        fakeClientNoOp
      ),
    (err: unknown) => err instanceof ValidationError && err.statusCode === 400
  );
  pass('6. Chan placeholder "Chưa xác định" / "Không xác định" trong isPlaceholderDocumentCode & ingestDocument');

  assert.strictEqual(service.normalizeDocumentCode('Số 99/2026/NĐ-CP'), 'So 99/2026/ND-CP');
  assert.strictEqual(service.normalizeDocumentCode('Tờ_1'), 'To_1');
  assert.strictEqual(service.normalizeDocumentCode('Đề án 06 - Ước lượng'), 'De an 06 - Uoc luong');
  pass('7. Chuan hoa bo dau tieng Viet cho ma hieu (Đ -> D, ê -> e, ư -> u)');

  const corruptedPdfBuffer = Buffer.from('%PDF-1.4 invalid corrupted pdf binary without xref', 'utf-8');
  await assert.rejects(
    async () => service.parseAndChunkDocument(corruptedPdfBuffer, 'application/pdf', 'hong.pdf'),
    (err: unknown) =>
      err instanceof ValidationError &&
      err.statusCode === 400 &&
      err.message.includes('hỏng định dạng')
  );
  pass('8. Tach ro thong bao loi PDF hong dinh dang khoi loi PDF scan anh');

  const origInvokeGeminiPdfOcr = (service as any).invokeGeminiPdfOcr;
  const origGetClient = (service as any).getClient;
  const origGetPublicSettings = settingService.getPublicSettings;
  const ocrSampleText =
    'BO TAI CHINH - THONG TU SO 21/2026/TT-BTC. Dieu 1. Pham vi dieu chinh huong dan quyet toan thue thu nhap ca nhan doi voi ca nhan cu tru co thu nhap tu tien luong tien cong trong nam tai chinh.';
  let ocrCallCount = 0;

  try {
    (settingService as any).getPublicSettings = async () => ({
      personalMonthly: 15500000,
      personalYearly: 186000000,
      dependentMonthly: 6200000,
      dependentYearly: 74400000,
      baseSalary: 2530000,
      exemptionThreshold: 50000,
      withholdingThreshold: 2000000,
      withholdingRate: 10,
      maxPensionYearly: 12000000,
      progressiveBrackets: [],
      updatedAt: null,
    });
    (service as any).getClient = () => ({
      getGenerativeModel: () => ({
        generateContent: async () => ({
          response: {
            text: () =>
              JSON.stringify({
                extractedMetadata: {
                  code: '21/2026/TT-BTC',
                  title: 'Thong tu huong dan quyet toan thue TNCN 2026',
                  category: 'Thông tư Bộ Tài Chính',
                  effectiveFromYear: 2026,
                  effectiveToYear: null,
                  summary: 'Huong dan quyet toan thue TNCN nam 2026',
                },
                replacedDocuments: [],
                proposedSettingChanges: [],
              }),
          },
        }),
      }),
    });

    (service as any).ocrPdfCache.clear();
    (service as any).invokeGeminiPdfOcr = async () => {
      ocrCallCount++;
      return { text: ocrSampleText, finishReason: 'STOP' };
    };
    const previewOcr = await service.previewDocument(
      { fileBuffer: scanPdfBuffer, mimeType: 'application/pdf', fileName: '21-btc.pdf' },
      fakeClientNoOp
    );
    assert.strictEqual(previewOcr.extractionMethod, 'gemini_ocr');
    assert.strictEqual(previewOcr.ocrTruncated, false);
    assert.strictEqual(previewOcr.ocrWarnings?.length ?? 0, 0);
    assert.ok(previewOcr.chunksCountPreview >= 1);
    pass('9a. PDF scan kich hoat Gemini OCR fallback va tra ve extractionMethod=gemini_ocr + chunks hop le');

    (service as any).ocrPdfCache.clear();
    const scanMaxTokensPdf = buildMinimalPdfBuffer('-- 1 of 3 --\n-- 2 of 3 --\n-- 3 of 3 --');
    (service as any).invokeGeminiPdfOcr = async () => {
      ocrCallCount++;
      return { text: ocrSampleText, finishReason: 'MAX_TOKENS' };
    };
    const previewTruncated = await service.previewDocument(
      { fileBuffer: scanMaxTokensPdf, mimeType: 'application/pdf', fileName: '21-btc-long.pdf' },
      fakeClientNoOp
    );
    assert.strictEqual(previewTruncated.extractionMethod, 'gemini_ocr');
    assert.strictEqual(previewTruncated.ocrTruncated, true);
    assert.ok((previewTruncated.ocrWarnings?.length ?? 0) > 0);
    pass('9b. Canh bao MAX_TOKENS khi Gemini OCR cham gioi han token dau ra');

    (service as any).ocrPdfCache.clear();
    const blurryPdfBuffer = buildMinimalPdfBuffer('-- 1 of 4 --\n-- 2 of 4 --');
    (service as any).invokeGeminiPdfOcr = async () => ({
      text: '--- 12345 ??? ===',
      finishReason: 'STOP',
    });
    await assert.rejects(
      async () => service.parseAndChunkDocument(blurryPdfBuffer, 'application/pdf', 'mo-nhoe.pdf'),
      (err: unknown) => err instanceof ValidationError && err.statusCode === 400
    );
    pass('10. Chan PDF scan khi ket qua Gemini OCR van duoi 15 tu chu cai hop le (HTTP 400)');

    (service as any).ocrPdfCache.clear();
    let cacheOcrHits = 0;
    const cachedScanPdfBuffer = buildMinimalPdfBuffer('-- 1 of 6 --\n-- 2 of 6 --');
    (service as any).invokeGeminiPdfOcr = async () => {
      cacheOcrHits++;
      return { text: ocrSampleText, finishReason: 'STOP' };
    };
    const cacheClient = {
      query: async (sql: string) => {
        if (sql.includes('INSERT INTO rag_legal_documents')) {
          return {
            rows: [
              {
                id: '33333333-3333-4333-8333-333333333333',
                code: '21/2026/TT-BTC',
                title: 'Thong tu 21',
                category: 'Thông tư Bộ Tài Chính',
                chunks_count: 1,
                vector_status: 'Ready',
                is_active: true,
                effective_from_year: 2026,
                effective_to_year: null,
                replaced_document_codes: [],
                upload_count: 1,
                content_hash: 'mock',
                created_at: new Date().toISOString(),
                last_embedded_at: new Date().toISOString(),
              },
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      },
    } as unknown as PoolClient;

    await service.previewDocument(
      { fileBuffer: cachedScanPdfBuffer, mimeType: 'application/pdf', fileName: '21-btc-cache.pdf' },
      cacheClient
    );
    assert.strictEqual(cacheOcrHits, 1, 'Preview phai goi Gemini OCR dung 1 lan');

    const ingestOcrResult = await service.ingestDocument(
      {
        fileBuffer: cachedScanPdfBuffer,
        mimeType: 'application/pdf',
        fileName: '21-btc-cache.pdf',
        code: '21/2026/TT-BTC',
        title: 'Thong tu 21',
        conflictMode: 'reject',
      },
      cacheClient
    );
    assert.strictEqual(cacheOcrHits, 1, 'Upload cung file ngay sau Preview phai dung SHA-256 cache va khong goi lai OCR');
    assert.strictEqual(ingestOcrResult.chunksCount, 1);
    pass('11. SHA-256 cache tai su dung ket qua Gemini OCR giua Preview va Upload');

    const origOcrKey = env.OCR.apiKey;
    const origGeminiKey = env.GEMINI.apiKey;
    const origOcrModel = env.OCR.model;
    try {
      env.OCR.apiKey = 'test-mock-gemini-key';
      env.GEMINI.apiKey = 'test-mock-gemini-key';

      const tessService = new RagService();
      const ocrModelsTried: string[] = [];
      let workerTerminateCount = 0;
      let tesseractRecognizeCalls = 0;

      (tessService as any).getClient = () => ({
        getGenerativeModel: ({ model }: { model: string }) => ({
          generateContent: async (arg: unknown) => {
            if (Array.isArray(arg)) {
              ocrModelsTried.push(model);
              return {
                response: {
                  candidates: [{ finishReason: 'RECITATION' }],
                  text: () => {
                    throw new Error('Candidate was blocked due to RECITATION');
                  },
                },
              };
            }
            return {
              response: {
                text: () =>
                  JSON.stringify({
                    extractedMetadata: {
                      code: '21/2026/TT-BTC',
                      title: 'Thong tu 21 quyet toan thue',
                      category: 'Thông tư Bộ Tài Chính',
                      effectiveFromYear: 2026,
                      effectiveToYear: null,
                      summary: 'Noi dung OCR tu Tesseract',
                    },
                    replacedDocuments: [],
                    proposedSettingChanges: [],
                  }),
              },
            };
          },
        }),
      });
      (tessService as any).openPdfScreenshotSession = async () => ({
        totalPages: 1,
        renderBatch: async () => [{ data: Uint8Array.from([137, 80, 78, 71]), pageNumber: 1 }],
        close: async () => {},
      });
      (tessService as any).createTesseractScheduler = async () => ({
        addJob: async () => {
          tesseractRecognizeCalls++;
          return { data: { text: ocrSampleText } };
        },
        terminate: async () => {
          workerTerminateCount++;
        },
      });
      (tessService as any).generateEmbeddingsBatch = async (chunks: string[]) =>
        chunks.map((_, i) => ({ embedding: makeVector(i + 1), usedFallback: false }));

      const recitationPdf = buildMinimalPdfBuffer('-- 1 of 5 --\n-- 2 of 5 --');
      const prevRes = await tessService.previewDocument(
        { fileBuffer: recitationPdf, mimeType: 'application/pdf', fileName: '21-btc-recit.pdf' },
        cacheClient
      );
      assert.strictEqual(ocrModelsTried.length, 1, 'Khong duoc thu model Gemini thu 2 khi gap RECITATION');
      assert.strictEqual(prevRes.extractionMethod, 'tesseract_ocr');
      assert.strictEqual(tesseractRecognizeCalls, 1);
      assert.strictEqual(workerTerminateCount, 1);
      assert.ok(prevRes.chunksCountPreview >= 1);
      pass('12. RECITATION dung som Gemini va chuyen thang sang tesseract_ocr (terminate worker)');

      const uploadRes = await tessService.ingestDocument(
        {
          fileBuffer: recitationPdf,
          mimeType: 'application/pdf',
          fileName: '21-btc-recit.pdf',
          code: '21/2026/TT-BTC',
          title: 'Thong tu 21',
          conflictMode: 'reject',
        },
        {
          query: async (sql: string) => {
            if (sql.includes('INSERT INTO rag_legal_documents')) {
              return {
                rows: [
                  {
                    id: '44444444-4444-4444-8444-444444444444',
                    code: '21/2026/TT-BTC',
                    title: 'Thong tu 21',
                    category: 'Thông tư Bộ Tài Chính',
                    chunks_count: 1,
                    vector_status: 'Ready',
                    is_active: true,
                    effective_from_year: 2026,
                    effective_to_year: null,
                    replaced_document_codes: [],
                    upload_count: 1,
                    content_hash: 'mock',
                    created_at: new Date().toISOString(),
                    last_embedded_at: new Date().toISOString(),
                  },
                ],
                rowCount: 1,
              };
            }
            return { rows: [], rowCount: 0 };
          },
        } as unknown as PoolClient
      );
      assert.strictEqual(tesseractRecognizeCalls, 1, 'Upload ngay sau Preview phai dung SHA-256 cache cua tesseract_ocr');
      assert.strictEqual(uploadRes.chunksCount, 1);
      pass('13. SHA-256 cache tai su dung ket qua tesseract_ocr giua Preview va Upload');

      const abortService = new RagService();
      const capturedSignals: AbortSignal[] = [];
      let capturedEmbedSignal: AbortSignal | undefined;
      let capturedEmbedTimeout: number | undefined;
      (abortService as any).GEMINI_OCR_TIMEOUT_MS = 35;
      (abortService as any).getClient = () => ({
        getGenerativeModel: () => ({
          generateContent: async (_payload: unknown, reqOpts?: { signal?: AbortSignal; timeout?: number }) => {
            if (reqOpts?.signal) {
              capturedSignals.push(reqOpts.signal);
            }
            return new Promise(() => {});
          },
          embedContent: async (_payload: unknown, reqOpts?: { signal?: AbortSignal; timeout?: number }) => {
            capturedEmbedSignal = reqOpts?.signal;
            capturedEmbedTimeout = reqOpts?.timeout;
            return { embedding: { values: makeVector(1) } };
          },
        }),
      });
      await assert.rejects(
        async () => (abortService as any).invokeGeminiPdfOcr(Buffer.from('pdf'), 'timeout.pdf'),
        (err: any) => err?.errorCode === 'GEMINI_OCR_TIMEOUT'
      );
      assert.ok(capturedSignals.length >= 1, 'Phai truyen AbortSignal vao generateContent');
      assert.strictEqual(capturedSignals.every((s) => s instanceof AbortSignal && s.aborted), true);
      const embedRes = await (abortService as any).generateEmbeddingDetailed('Noi dung kiem tra embed signal');
      assert.ok(capturedEmbedSignal instanceof AbortSignal, 'Phai truyen AbortSignal vao embedContent');
      assert.strictEqual(capturedEmbedTimeout, 8000);
      assert.strictEqual(embedRes.usedFallback, false);
      pass('14. AbortSignal duoc truyen vao generateContent/embedContent va abort khi timeout');

      const orderService = new RagService();
      env.OCR.model = 'gemini-flash-latest';
      const ocrChain: string[] = (orderService as any).getOcrCandidateModels();
      const metaChain: string[] = (orderService as any).getMetadataCandidateModels();
      assert.ok(ocrChain[0].includes('flash-lite'), 'Flash Lite phai dung dau chuoi OCR');
      assert.ok(ocrChain.indexOf('gemini-flash-lite-latest') < ocrChain.indexOf('gemini-flash-latest'));
      assert.ok(metaChain.length <= 2 && metaChain.every((m) => m.includes('flash-lite')));
      pass('15. Thu tu model uu tien Flash Lite truoc gemini-flash-latest');

      const prevIntervalEnv = process.env.RAG_EMBEDDING_MIN_INTERVAL_MS;
      const prevMaxTpmEnv = process.env.RAG_EMBEDDING_MAX_TPM;
      try {
        delete process.env.RAG_EMBEDDING_MIN_INTERVAL_MS;
        delete process.env.RAG_EMBEDDING_MAX_TPM;
        const rateService = new RagService();
        assert.strictEqual((rateService as any).resolveEmbeddingMinIntervalMs(), 2200);
        assert.strictEqual((rateService as any).resolveEmbeddingMaxTpm(), 24000);

        process.env.RAG_EMBEDDING_MIN_INTERVAL_MS = '0';
        process.env.RAG_EMBEDDING_MAX_TPM = '1200';
        (rateService as any).embeddingTokenWindow = [
          { timestamp: Date.now() - 59850, tokens: 900 },
        ];
        const tStart = Date.now();
        await (rateService as any).acquireEmbeddingSlot(500);
        const waitedMs = Date.now() - tStart;
        assert.ok(waitedMs >= 100, `Phai cho cua so truot 60s xa bot token cu (waited=${waitedMs}ms)`);
        const currentWindow = (rateService as any).embeddingTokenWindow as Array<{ tokens: number }>;
        assert.strictEqual(currentWindow.length, 1);
        assert.strictEqual(currentWindow[0].tokens, 500);
        pass('16. Bo dieu phoi Embedding mac dinh 2200ms va cua so truot 24K TPM');
      } finally {
        if (prevIntervalEnv === undefined) {
          delete process.env.RAG_EMBEDDING_MIN_INTERVAL_MS;
        } else {
          process.env.RAG_EMBEDDING_MIN_INTERVAL_MS = prevIntervalEnv;
        }
        if (prevMaxTpmEnv === undefined) {
          delete process.env.RAG_EMBEDDING_MAX_TPM;
        } else {
          process.env.RAG_EMBEDDING_MAX_TPM = prevMaxTpmEnv;
        }
      }

      const prevMaxPagesEnv = process.env.RAG_TESSERACT_MAX_PAGES;
      try {
        delete process.env.RAG_TESSERACT_MAX_PAGES;
        const batchService = new RagService();
        assert.strictEqual((batchService as any).resolveTesseractMaxPages(), 120);

        const renderedBatches: number[][] = [];
        let sessionClosed83 = false;
        let schedulerTerminated83 = false;
        (batchService as any).invokeGeminiPdfOcr = async () => {
          const { AppError } = await import('../../errors/app-error');
          throw new AppError('RECITATION', 422, 'GEMINI_OCR_RECITATION');
        };
        (batchService as any).openPdfScreenshotSession = async () => ({
          totalPages: 83,
          renderBatch: async (pageNums: number[]) => {
            renderedBatches.push([...pageNums]);
            return pageNums.map((p) => ({
              data: Uint8Array.from([p]),
              pageNumber: p,
            }));
          },
          close: async () => {
            sessionClosed83 = true;
          },
        });
        (batchService as any).createTesseractScheduler = async () => ({
          addJob: async (_action: string, imgBuf: Buffer) => {
            const pageNum = imgBuf[0];
            await new Promise((r) => setTimeout(r, (7 - (pageNum % 6)) % 5));
            return {
              data: {
                text: `TrangSo${pageNum} Noi dung quyet toan thue thu nhap ca nhan ap dung cho nguoi lao dong cu tru.`,
              },
            };
          },
          terminate: async () => {
            schedulerTerminated83 = true;
          },
        });

        const pdf83 = buildMinimalPdfBuffer('-- 1 of 83 --\n-- 2 of 83 --');
        const res83 = await batchService.parseAndChunkDocument(
          pdf83,
          'application/pdf',
          '45.signed.pdf'
        );
        assert.strictEqual(res83.extractionMethod, 'tesseract_ocr');
        assert.strictEqual(res83.totalPages, 83);
        assert.strictEqual(res83.ocrStartPage, 1);
        assert.strictEqual(res83.ocrEndPage, 83);
        assert.strictEqual(res83.ocrTruncated, false);
        assert.strictEqual(res83.ocrWarnings.length, 0);
        assert.strictEqual(renderedBatches.length, 14, '83 trang chia batch 6 phai gom 14 lo');
        assert.ok(renderedBatches.every((b) => b.length <= 6));
        assert.strictEqual(sessionClosed83, true);
        assert.strictEqual(schedulerTerminated83, true);
        const idx1 = res83.fullText.indexOf('TrangSo1 ');
        const idx42 = res83.fullText.indexOf('TrangSo42 ');
        const idx83 = res83.fullText.indexOf('TrangSo83 ');
        assert.ok(idx1 >= 0 && idx42 > idx1 && idx83 > idx42, 'Noi dung phai giu dung thu tu trang 1..83');
        pass('17. Quet 83 trang theo lo (batch=6) bang Tesseract scheduler giu dung thu tu va khong cat o moc 30');

        const rangeService = new RagService();
        let schedulerCreateCount839 = 0;
        const renderedPages839: number[] = [];
        (rangeService as any).openPdfScreenshotSession = async () => ({
          totalPages: 839,
          renderBatch: async (pageNums: number[]) => {
            renderedPages839.push(...pageNums);
            return pageNums.map((p) => ({
              data: Uint8Array.from([Math.floor(p / 256), p % 256]),
              pageNumber: p,
            }));
          },
          close: async () => {},
        });
        (rangeService as any).createTesseractScheduler = async () => {
          schedulerCreateCount839++;
          return {
            addJob: async (_action: string, imgBuf: Buffer) => {
              const pageNum = imgBuf[0] * 256 + imgBuf[1];
              return {
                data: {
                  text: `TrangTaiLieu${pageNum} Nghi dinh quy dinh chi tiet thi hanh luat quan ly thue.`,
                },
              };
            },
            terminate: async () => {},
          };
        };

        const pdf839 = buildMinimalPdfBuffer('-- 1 of 839 --\n-- 2 of 839 --');
        const range1 = await rangeService.parseAndChunkDocument(
          pdf839,
          'application/pdf',
          '839-pages.pdf',
          { startPage: 1, endPage: 100 }
        );
        assert.strictEqual(range1.totalPages, 839);
        assert.strictEqual(range1.ocrStartPage, 1);
        assert.strictEqual(range1.ocrEndPage, 100);
        assert.strictEqual(range1.ocrTruncated, true);
        assert.ok(range1.ocrWarnings.length > 0 && range1.ocrWarnings[0].includes('839'));
        assert.strictEqual(renderedPages839.length, 100);
        assert.strictEqual(renderedPages839[0], 1);
        assert.strictEqual(renderedPages839[renderedPages839.length - 1], 100);
        assert.strictEqual(schedulerCreateCount839, 1);

        const range1Cached = await rangeService.parseAndChunkDocument(
          pdf839,
          'application/pdf',
          '839-pages.pdf',
          { startPage: 1, endPage: 100 }
        );
        assert.strictEqual(schedulerCreateCount839, 1, 'Cung dai trang 1-100 phai trung cache');
        assert.strictEqual(range1Cached.fullText, range1.fullText);

        const range2 = await rangeService.parseAndChunkDocument(
          pdf839,
          'application/pdf',
          '839-pages.pdf',
          { startPage: 101, endPage: 200 }
        );
        assert.strictEqual(schedulerCreateCount839, 2, 'Dai trang 101-200 phai co cache rieng va quet lai dung dai');
        assert.strictEqual(range2.ocrStartPage, 101);
        assert.strictEqual(range2.ocrEndPage, 200);
        assert.ok(range2.fullText.includes('TrangTaiLieu101 '));
        assert.ok(range2.fullText.includes('TrangTaiLieu200 '));

        await assert.rejects(
          async () =>
            rangeService.parseAndChunkDocument(
              pdf839,
              'application/pdf',
              '839-pages.pdf',
              { startPage: 1, endPage: 150 }
            ),
          (err: unknown) => err instanceof ValidationError && err.statusCode === 400
        );
        pass('18. Tep 839 trang ho tro dai trang 1-100 vs 101-200, canh bao ro va tach biet cache');
      } finally {
        if (prevMaxPagesEnv === undefined) {
          delete process.env.RAG_TESSERACT_MAX_PAGES;
        } else {
          process.env.RAG_TESSERACT_MAX_PAGES = prevMaxPagesEnv;
        }
      }
    } finally {
      env.OCR.apiKey = origOcrKey;
      env.GEMINI.apiKey = origGeminiKey;
      env.OCR.model = origOcrModel;
    }
  } finally {
    (service as any).invokeGeminiPdfOcr = origInvokeGeminiPdfOcr;
    (service as any).getClient = origGetClient;
    (settingService as any).getPublicSettings = origGetPublicSettings;
  }

  console.log(`\nTONG KET: ${passed}/24 TEST CASES RAG INGESTION PASS 100%!`);
}

runTests().catch((err) => {
  console.error('RAG ingestion test failed:', err);
  process.exit(1);
});
