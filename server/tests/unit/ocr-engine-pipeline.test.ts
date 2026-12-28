// ==============================================================================
// Kiểm thử Đơn vị & Tích hợp: AI OCR Engine Đa tầng & Chống trùng lặp
// Hệ thống: ThuTra TNCN
// ==============================================================================

import fs from 'fs';
import path from 'path';
import { ocrService, GeminiOcrEngine, MockOcrEngine } from '../../services/ocr.service';
import { DocumentType } from '../../types/document.types';

let totalTests = 0;
let passedTests = 0;

function assert(condition: boolean, testName: string) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  ✅ [PASS] ${testName}`);
  } else {
    console.error(`  ❌ [FAIL] ${testName}`);
    throw new Error(`Test failed: ${testName}`);
  }
}

async function runOcrTestSuite() {
  console.log('\n======================================================');
  console.log('🧪 KIỂM THỬ PIPELINE AI BÓC TÁCH CHỨNG TỪ (OCR ENGINE)');
  console.log('======================================================\n');

  const tempDir = path.resolve(process.cwd(), 'storage/temp_ocr_test');
  if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
  }

  try {
    // --------------------------------------------------------------------------
    // Test 1: Chuẩn hóa và ép kiểu tiền tệ
    // --------------------------------------------------------------------------
    console.log('🔹 Test 1: Hàm chuẩn hóa chuỗi tiền tệ parseCurrencyString');
    const engine = new GeminiOcrEngine();
    const parseFn = (engine as any).parseCurrencyString.bind(engine);

    assert(parseFn('180.000.000 VNĐ') === 180000000, 'Parse 180.000.000 VNĐ -> 180000000');
    assert(parseFn('14,200,000 đ') === 14200000, 'Parse 14,200,000 đ -> 14200000');
    assert(parseFn('75000000') === 75000000, 'Parse 75000000 -> 75000000');
    assert(parseFn('180.000.000,50') === 180000001, 'Parse 180.000.000,50 làm tròn -> 180000001');
    assert(parseFn('') === 0, 'Chuỗi rỗng -> 0');
    assert(parseFn(undefined) === 0, 'undefined -> 0');
    assert(typeof parseFn('180.000.000 VNĐ') === 'number', 'Kết quả trả về bắt buộc kiểu number');

    // --------------------------------------------------------------------------
    // Test 2: Tầng 1 - Trích xuất từ văn bản Text Layer
    // --------------------------------------------------------------------------
    console.log('\n🔹 Test 2: Tầng 1 - Trích xuất từ PDF Text Layer');
    const sampleText = `
      CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
      CHỨNG TỪ KHẤU TRỪ THUẾ THU NHẬP CÁ NHÂN ĐIỆN TỬ
      Tổ chức chi trả thu nhập: Công ty Cổ phần Công nghệ Thông tin FPT
      Mã số thuế: 0101248141
      Ký hiệu: 1C24TTC
      Số chứng từ: CT09/2024/001
      Họ và tên người nộp thuế: NGUYỄN HOÀNG NAM
      Mã số thuế: 8492019482
      Năm tính thuế: 2024
      Tổng thu nhập chịu thuế đã chi trả: 240.000.000 VNĐ
      Số thuế thu nhập cá nhân đã khấu trừ: 21.500.000 VNĐ
      Bảo hiểm bắt buộc trích nộp: 25.200.000 VNĐ
    `;

    const samplePdfPath = path.join(tempDir, 'Chung_Tu_Digital.pdf');
    fs.writeFileSync(samplePdfPath, sampleText);

    const extFromTextFn = (engine as any).extractFromText.bind(engine);
    const textResult = extFromTextFn(sampleText, 'Chung_Tu_Digital.pdf', DocumentType.WITHHOLDING_TAX);

    assert(textResult !== null, 'Trích xuất text layer thành công');
    assert(textResult?.tax_code_issuer === '0101248141', 'MST tổ chức chi trả bóc tách chính xác: 0101248141');
    assert(textResult?.gross_income === 240000000, 'Tổng thu nhập bóc tách chính xác: 240.000.000 VNĐ');
    assert(textResult?.tax_deducted === 21500000, 'Số thuế đã khấu trừ bóc tách chính xác: 21.500.000 VNĐ');
    assert(textResult?.insurance_deducted === 25200000, 'Bảo hiểm trích nộp bóc tách chính xác: 25.200.000 VNĐ');
    assert(textResult?.tax_year === 2024, 'Năm tính thuế bóc tách chính xác: 2024');
    assert(textResult?.confidence_score >= 0.95, 'Điểm tin cậy đạt mức cao >= 0.95');
    assert(textResult?.extraction_tier === 'pdf_text', 'Đánh dấu đúng tầng extraction_tier = pdf_text');

    // --------------------------------------------------------------------------
    // Test 3: Tầng 3 - Cơ chế Fallback an toàn khi AI Vision lỗi
    // --------------------------------------------------------------------------
    console.log('\n🔹 Test 3: Tầng 3 - Cơ chế Fallback an toàn (Safe Fallback)');
    const sampleImgPath = path.join(tempDir, 'Scan_Mo_Khang_Thinh.jpg');
    fs.writeFileSync(sampleImgPath, 'Mock binary image bytes');

    // Giả lập extractData cho file ảnh
    const ocrResult = await engine.extractData(
      sampleImgPath,
      'Scan_Mo_Khang_Thinh.jpg',
      'image/jpeg',
      DocumentType.WITHHOLDING_TAX
    );

    assert(Boolean(ocrResult), 'OCR phản hồi kết quả hợp lệ, không quăng exception');
    assert(typeof ocrResult.gross_income === 'number' && ocrResult.gross_income === 0, 'gross_income an toàn bằng 0 khi fallback');
    assert(typeof ocrResult.tax_deducted === 'number' && ocrResult.tax_deducted === 0, 'tax_deducted an toàn bằng 0 khi fallback');
    assert(ocrResult.tax_code_issuer === '', 'Không tự bịa MST giả khi AI Vision dự phòng');
    assert(ocrResult.confidence_score === 0, 'Độ tin cậy về 0 khi chuyển sang nhập thủ công');
    assert(ocrResult.is_fallback === true, 'Bật cờ is_fallback = true khi AI Vision dự phòng');
    assert(typeof ocrResult.fallback_reason === 'string', 'Có thông điệp fallback_reason rõ ràng');

    console.log('\n🔹 Test 4: Tương thích ngược với MockOcrEngine');
    const mockEngine = new MockOcrEngine();
    const mockRes = await mockEngine.extractData(
      samplePdfPath,
      'Chung_tu_thue_ABC_2024.pdf',
      'application/pdf',
      DocumentType.WITHHOLDING_TAX
    );
    assert(mockRes.tax_code_issuer === '', 'MockEngine trả về chuỗi rỗng an toàn, không bịa MST giả');
    assert(mockRes.gross_income === 0 && mockRes.tax_deducted === 0, 'MockEngine trả về số tiền bằng 0');
    assert(mockRes.is_fallback === true && mockRes.confidence_score === 0, 'MockEngine bật cờ fallback với độ tin cậy 0');

    // --------------------------------------------------------------------------
    // Test 5: Kiểm tra chéo số liệu & cảnh báo rủi ro (validateExtractedDocument)
    // --------------------------------------------------------------------------
    console.log('\n🔹 Test 5: Kiểm tra chéo số liệu & cảnh báo rủi ro (validateExtractedDocument)');
    const validateFn = (engine as any).validateExtractedDocument.bind(engine);

    // Test 5.1: Thuế khấu trừ vượt quá 35% thu nhập
    const warningDoc1 = {
      tax_code_issuer: '0101248141',
      gross_income: 100000000,
      tax_deducted: 40000000, // 40% > 35%
      confidence_score: 0.95
    };
    const validated1 = validateFn(warningDoc1);
    assert(validated1.validation_warnings.some((w: string) => w.includes('vượt quá 35%')), 'Phát hiện cảnh báo thuế khấu trừ > 35% thu nhập');
    assert(validated1.low_confidence_fields.includes('tax_deducted'), 'Đưa tax_deducted vào low_confidence_fields');

    // Test 5.2: Thuế khấu trừ lớn hơn tổng thu nhập
    const warningDoc2 = {
      tax_code_issuer: '0101248141',
      gross_income: 50000000,
      tax_deducted: 60000000, // > gross
      confidence_score: 0.95
    };
    const validated2 = validateFn(warningDoc2);
    assert(validated2.validation_warnings.some((w: string) => w.toLowerCase().includes('lớn hơn tổng thu nhập')), 'Phát hiện thuế khấu trừ lớn hơn tổng thu nhập');

    // Test 5.3: Sai định dạng MST
    const warningDoc3 = {
      tax_code_issuer: '12345', // MST chỉ có 5 số
      gross_income: 100000000,
      tax_deducted: 10000000,
      confidence_score: 0.95
    };
    const validated3 = validateFn(warningDoc3);
    assert(validated3.validation_warnings.some((w: string) => w.toLowerCase().includes('mã số thuế')), 'Phát hiện MST không đúng định dạng');

    // --------------------------------------------------------------------------
    // Test 6: Tối ưu kích thước hình ảnh & Quản lý ngân sách Vision (Image Optimization)
    // --------------------------------------------------------------------------
    console.log('\n🔹 Test 6: Tối ưu hóa kích thước ảnh (Sharp Optimizer) & Ngân sách thời gian Vision');
    const optimizeFn = (engine as any).optimizeImageForOcr.bind(engine);

    // 6.1 Buffer nhỏ (< 1.2MB) -> không cần resize
    const smallBuffer = Buffer.from('Small mock image byte stream');
    const smallRes = await optimizeFn(smallBuffer, 'image/jpeg', 'small_cert.jpg');
    assert(smallRes.isOptimized === false, 'Ảnh dung lượng nhỏ (< 1.2MB) giữ nguyên buffer');
    assert(smallRes.optimizedBuffer.length === smallBuffer.length, 'Kích thước buffer nhỏ không đổi');

    // 6.2 Buffer lớn (> 1.2MB) -> được tự động nén tối ưu qua Sharp
    const sharp = (await import('sharp')).default;
    // Tạo 1 ảnh lớn 2400x2400 pixels giả lập ảnh camera 6.8MB
    const bigImageBuffer = await sharp({
      create: {
        width: 2400,
        height: 2400,
        channels: 3,
        background: { r: 255, g: 255, b: 255 }
      }
    }).jpeg({ quality: 95 }).toBuffer();

    // Giả lập dung lượng lớn bằng cách ghép thêm hoặc dùng buffer lớn
    const simulatedLargeBuffer = Buffer.concat([bigImageBuffer, Buffer.alloc(1.5 * 1024 * 1024)]);
    const largeRes = await optimizeFn(simulatedLargeBuffer, 'image/jpeg', 'large_camera_photo.jpg');
    assert(largeRes.isOptimized === true, 'Ảnh dung lượng lớn (> 1.2MB) được kích hoạt nén tự động');
    assert(largeRes.optimizedBuffer.length < simulatedLargeBuffer.length, 'Kích thước sau nén giảm rõ rệt so với ảnh ban đầu');
    assert(largeRes.optimizedMimeType === 'image/jpeg', 'Định dạng chuẩn hóa thành image/jpeg');

    // --------------------------------------------------------------------------
    // Test 7: Bóc tách thông tin cá nhân người nộp thuế & Tách biệt đơn vị chi trả
    // --------------------------------------------------------------------------
    console.log('\n🔹 Test 7: Bóc tách thông tin cá nhân NNT (Họ tên, MST, CCCD, Địa chỉ)');
    const sampleTaxpayerText = `
      CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
      CHỨNG TỪ KHẤU TRỪ THUẾ THU NHẬP CÁ NHÂN
      [01] Mẫu số: 03/TNCN
      [02] Ký hiệu: 1C24TTC
      [03] Số chứng từ: 0000128
      I. Thông tin tổ chức, cá nhân trả thu nhập:
      [04] Tên tổ chức trả thu nhập: CÔNG TY TNHH PHẦN MỀM THUẬN AN
      [05] Mã số thuế: 0319876543
      [06] Địa chỉ: 45 Lê Duẩn, Quận 1, TP. Hồ Chí Minh
      II. Thông tin người nộp thuế:
      [07] Họ và tên người nộp thuế: TRẦN VĂN AN
      [08] Mã số thuế: 8012345678
      [10] Số CCCD: 079201004567
      [11] Địa chỉ cư trú: 88 Nguyễn Đình Chiểu, Phường Đa Kao, Quận 1, TP. Hồ Chí Minh
      [12] Điện thoại cá nhân: 0918123456
      III. Thông tin thuế thu nhập cá nhân khấu trừ:
      [13] Năm tính thuế: 2024
      [14] Tổng thu nhập chịu thuế đã chi trả: 150.000.000 VNĐ
      [15] Số thuế thu nhập cá nhân đã khấu trừ: 10.500.000 VNĐ
    `;

    const taxpayerOcr = extFromTextFn(sampleTaxpayerText, 'Chung_Tu_03_TNCN.pdf', DocumentType.WITHHOLDING_TAX);
    assert(taxpayerOcr !== null, 'Trích xuất văn bản chứng từ mẫu 03/TNCN thành công');
    assert(taxpayerOcr?.document_number === '0000128', 'Phân biệt số chứng từ 0000128 với Mẫu số 03/TNCN');
    assert(taxpayerOcr?.issuer_name === 'CÔNG TY TNHH PHẦN MỀM THUẬN AN', 'Đơn vị chi trả không bị dính nhãn thừa: CÔNG TY TNHH PHẦN MỀM THUẬN AN');
    assert(taxpayerOcr?.tax_code_issuer === '0319876543', 'MST đơn vị chi trả: 0319876543');
    assert(taxpayerOcr?.employee_name === 'TRẦN VĂN AN', 'Họ tên NNT bóc tách chính xác: TRẦN VĂN AN');
    assert(taxpayerOcr?.employee_tax_code === '8012345678', 'MST cá nhân NNT bóc tách chính xác: 8012345678');
    assert(taxpayerOcr?.employee_cccd === '079201004567', 'Số CCCD NNT bóc tách chính xác: 079201004567');
    assert(taxpayerOcr?.employee_phone === '0918123456', 'Số điện thoại NNT bóc tách chính xác: 0918123456');
    assert(taxpayerOcr?.taxpayer_info?.fullName === 'TRẦN VĂN AN', 'Đối tượng taxpayer_info.fullName khớp');
    assert(taxpayerOcr?.taxpayer_info?.mst === '8012345678', 'Đối tượng taxpayer_info.mst khớp');

    // --------------------------------------------------------------------------
    // Test 8: An toàn dữ liệu - Không bịa thông tin khi chứng từ thiếu trường
    // --------------------------------------------------------------------------
    console.log('\n🔹 Test 8: An toàn dữ liệu - Trả về null/undefined khi chứng từ không có trường');
    const sampleNoPersonalInfo = `
      CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
      CHỨNG TỪ KHẤU TRỪ THUẾ THU NHẬP CÁ NHÂN
      Đơn vị chi trả: Công ty TNHH Giải Pháp Số
      Mã số thuế: 0300123456
      Số chứng từ: CT2024/099
      Tổng thu nhập chịu thuế: 80.000.000 VNĐ
      Số thuế đã khấu trừ: 8.000.000 VNĐ
    `;

    const noPersonalOcr = extFromTextFn(sampleNoPersonalInfo, 'Chung_Tu_Vang_Lai.pdf', DocumentType.WITHHOLDING_TAX);
    assert(noPersonalOcr !== null, 'Trích xuất văn bản chứng từ vãng lai thành công');
    assert(!noPersonalOcr?.employee_name, 'Không có họ tên NNT thì employee_name phải là undefined/rỗng');
    assert(!noPersonalOcr?.employee_tax_code, 'Không có MST cá nhân thì employee_tax_code phải là undefined/rỗng');
    assert(!noPersonalOcr?.employee_cccd, 'Không có CCCD thì employee_cccd phải là undefined/rỗng');

    // --------------------------------------------------------------------------
    // Test 9: Cơ chế chọn lọc từng trường khi đồng bộ & Áp dụng khi xuất giấy tờ
    // --------------------------------------------------------------------------
    console.log('\n🔹 Test 9: Cơ chế chọn lọc từng trường khi đồng bộ & Áp dụng khi xuất giấy tờ (XML / PDF)');
    
    // Giả lập hồ sơ người dùng ban đầu
    const initialUserProfile = {
      id: 'usr_test_123',
      fullName: 'NGUYỄN VĂN GỐC',
      mst: '0000000000',
      cccd: '000000000000',
      address: 'Hà Nội',
      phone: '0901000000',
    };

    // Dữ liệu bóc tách được từ chứng từ mới
    const extractedPersonalData = {
      fullName: 'NGUYỄN VĂN GỐC ĐÃ SỬA',
      mst: '8492019482',
      cccd: '079090001234',
      address: 'TP. Hồ Chí Minh',
      phone: '0909123456',
    };

    // Kịch bản: Người dùng CHỈ tick chọn 'mst' và 'cccd', KHÔNG tick chọn 'fullName', 'address', 'phone'
    const fieldsSelectedByUser: Array<'fullName' | 'mst' | 'cccd' | 'address' | 'phone'> = ['mst', 'cccd'];

    const updatedProfile = { ...initialUserProfile };
    fieldsSelectedByUser.forEach((field) => {
      if (extractedPersonalData[field]) {
        updatedProfile[field] = extractedPersonalData[field];
      }
    });

    assert(updatedProfile.mst === '8492019482', 'Trường MST được tick chọn -> Cập nhật thành công vào hồ sơ');
    assert(updatedProfile.cccd === '079090001234', 'Trường CCCD được tick chọn -> Cập nhật thành công vào hồ sơ');
    assert(updatedProfile.fullName === 'NGUYỄN VĂN GỐC', 'Trường họ tên KHÔNG được tick chọn -> Giữ nguyên giá trị cũ');
    assert(updatedProfile.address === 'Hà Nội', 'Trường địa chỉ KHÔNG được tick chọn -> Giữ nguyên giá trị cũ');

    // Kiểm tra tính phản ánh vào hàm xuất XML tờ khai 02/QTT-TNCN
    const mockExportData = {
      taxpayer: {
        fullName: updatedProfile.fullName,
        mst: updatedProfile.mst,
        cccd: updatedProfile.cccd,
        phone: updatedProfile.phone,
        email: 'user@test.vn',
        address: updatedProfile.address,
        taxDepartmentCode: '701',
        taxDepartmentName: 'Cục Thuế TP Hồ Chí Minh',
      },
      financial: {
        taxYear: 2024,
        grossIncome: 150000000,
        personalDeduction: 132000000,
        dependentDeduction: 0,
        insuranceDeduction: 0,
        charityDeduction: 0,
        voluntaryPensionDeduction: 0,
        totalDeductions: 132000000,
        taxableIncome: 18000000,
        taxLiability: 900000,
        taxDeducted: 10500000,
        taxRefund: 9600000,
        taxPayable: 0,
        isExemptUnder50k: false,
        appliedBracket: 1,
      },
      incomeSources: [
        {
          id: 'inc-1',
          payerName: taxpayerOcr!.issuer_name,
          payerMst: taxpayerOcr!.tax_code_issuer,
          totalTaxableIncome: 150000000,
          taxWithheld: 10500000,
          eCertificateCode: taxpayerOcr!.document_number,
        },
      ],
      dependents: [],
      findings: [],
    };

    // Kiểm tra hàm xuất XML chuẩn hóa
    const { build02QttXml } = await import('../../src/utils/xmlExporter.js').catch(async () => {
      // tsx / ts runner
      return await import('../../../src/utils/xmlExporter');
    });

    if (build02QttXml) {
      const xmlOutput = build02QttXml(mockExportData as any);
      assert(xmlOutput.includes('<mst>8492019482</mst>'), 'Tờ khai XML phản ánh chính xác MST đã đồng bộ');
      assert(xmlOutput.includes('<tenNNT>NGUYỄN VĂN GỐC</tenNNT>'), 'Tờ khai XML bảo toàn họ tên không bị ghi đè nhầm');
      assert(xmlOutput.includes('<maChungTuDienTu>0000128</maChungTuDienTu>'), 'Tờ khai XML chứa mã chứng từ bóc tách 0000128');
    }

    // --------------------------------------------------------------------------
    // Test 10: Phân tách phân vùng II và bóc tách đầy đủ cả 5 trường thông tin cá nhân
    // --------------------------------------------------------------------------
    console.log('\n🔹 Test 10: Phân tách vùng II và bóc tách đầy đủ 5 trường cá nhân (Họ tên, MST, CCCD, Địa chỉ, SĐT)');
    const standardForm02Text = `
      CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
      CHỨNG TỪ KHẤU TRỪ THUẾ THU NHẬP CÁ NHÂN ĐIỆN TỬ
      Ký hiệu: 1C24TTC - Số: CT2024/ABC89
      
      I. THÔNG TIN TỔ CHỨC TRẢ THU NHẬP
      Tên tổ chức: CÔNG TY CỔ PHẦN CÔNG NGHỆ ABC
      Mã số thuế: 0312345678
      Địa chỉ: 12 Lê Lợi, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh
      Điện thoại: 02838221122

      II. THÔNG TIN NGƯỜI NỘP THUẾ
      Họ và tên: NGUYỄN HOÀNG NAM
      Mã số thuế: 8492019482
      Số CCCD/CMND: 079090001234
      Địa chỉ: 123 Nguyễn Thị Minh Khai, Quận 1, TP. Hồ Chí Minh
      Điện thoại: 0909123456

      III. THÔNG TIN THUẾ THU NHẬP CÁ NHÂN KHẤU TRỪ
      Năm tính thuế: 2024
      Tổng thu nhập chịu thuế đã chi trả: 180.000.000 VNĐ
      Số thuế đã khấu trừ: 14.200.000 VNĐ
    `;

    const fullEmpOcr = extFromTextFn(standardForm02Text, 'Chung_Tu_ABC.pdf', DocumentType.WITHHOLDING_TAX);
    assert(fullEmpOcr !== null, 'Trích xuất văn bản chứng từ chuẩn thành công');
    assert(fullEmpOcr?.tax_code_issuer === '0312345678', 'MST đơn vị chi trả là 0312345678, không nhầm với MST cá nhân');
    assert(fullEmpOcr?.employee_name === 'NGUYỄN HOÀNG NAM', 'Họ tên NNT bóc tách chính xác: NGUYỄN HOÀNG NAM');
    assert(fullEmpOcr?.employee_tax_code === '8492019482', 'MST NNT bóc tách chính xác: 8492019482');
    assert(fullEmpOcr?.employee_cccd === '079090001234', 'CCCD NNT bóc tách chính xác: 079090001234');
    assert(fullEmpOcr?.employee_address?.includes('123 Nguyễn Thị Minh Khai'), 'Địa chỉ NNT bóc tách đúng từ vùng II');
    assert(fullEmpOcr?.employee_phone === '0909123456', 'SĐT NNT bóc tách đúng từ vùng II');
    assert(fullEmpOcr?.taxpayer_info?.mst === '8492019482', 'taxpayer_info.mst chứa mã số thuế cá nhân');
    assert(fullEmpOcr?.taxpayer_info?.cccd === '079090001234', 'taxpayer_info.cccd chứa CCCD cá nhân');

    // Kiểm tra DTO mapping qua documentService
    const { documentService } = await import('../../services/document.service');
    const mockDbEntity: any = {
      id: 'doc_test_123',
      user_id: 'usr_test_123',
      profile_id: 'prof_test_123',
      income_source_id: null,
      doc_type: 'withholding_cert_form02',
      file_name: 'test.pdf',
      file_url: '/storage/test.pdf',
      file_size_bytes: 1024,
      mime_type: 'application/pdf',
      ocr_status: 'completed',
      ocr_confidence: 0.95,
      verification_status: 'unverified',
      ocr_extracted_payload: fullEmpOcr,
      created_at: new Date().toISOString(),
    };

    const mappedDto = (documentService as any).mapToResponseDto(mockDbEntity);
    assert(mappedDto.extractedData.employee_tax_code === '8492019482', 'DTO giữ nguyên employee_tax_code');
    assert(mappedDto.extractedData.employee_cccd === '079090001234', 'DTO giữ nguyên employee_cccd');
    assert(mappedDto.extractedData.employee_address?.includes('123 Nguyễn Thị Minh Khai'), 'DTO giữ nguyên employee_address');
    assert(mappedDto.extractedData.employee_phone === '0909123456', 'DTO giữ nguyên employee_phone');
    assert(mappedDto.extractedData.taxpayer_info?.mst === '8492019482', 'DTO giữ nguyên taxpayer_info.mst');

    console.log('\n======================================================');
    console.log(`🎉 TẤT CẢ ${passedTests}/${totalTests} BÀI TEST OCR ĐÃ PASS 100%!`);
    console.log('======================================================\n');
  } finally {
    // Dọn dẹp thư mục tạm
    try {
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    } catch {}
  }
}

runOcrTestSuite().catch((err) => {
  console.error('❌ Lỗi kiểm thử OCR Pipeline:', err);
  process.exit(1);
});
