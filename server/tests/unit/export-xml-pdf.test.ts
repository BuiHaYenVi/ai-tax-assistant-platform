// ==============================================================================
// Kiểm thử Đơn vị: Xuất Tờ Khai XML 02/QTT-TNCN & Báo Cáo Giải Trình Quyết Toán
// Hệ thống: ThuTra TNCN - Đảm bảo tính toàn vẹn số liệu và cú pháp XML/HTML
// ==============================================================================

import { 
  escapeXml, 
  formatXmlNumber, 
  build02QttXml, 
  get02QttXmlFileName,
  validateXmlSyntax,
  cleanPayerName,
  cleanTaxCode,
  cleanCertificateCode
} from '../../../src/utils/xmlExporter';
import { 
  buildSettlementReportHtml, 
  getSettlementPdfFileName, 
  formatVndCurrency,
  downloadSettlementPdfFile,
  renderSettlementReportToCanvases
} from '../../../src/utils/pdfReportExporter';
import {
  resolveTaxSettlement,
  resolveProfileObligation
} from '../../../src/utils/taxSettlementUtils';
import type { TaxSettlementExportData } from '../../../src/types/export.types';
import { AuditSeverity, AuditStatus } from '../../../src/types/business.types';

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

async function runExportTestSuite() {
  console.log('\n======================================================');
  console.log('🧪 KIỂM THỬ XUẤT TỜ KHAI XML 02/QTT-TNCN & BÁO CÁO PDF');
  console.log('======================================================\n');

  // --------------------------------------------------------------------------
  // Test 1: Escape ký tự đặc biệt XML & Chuẩn hóa số
  // --------------------------------------------------------------------------
  console.log('🔹 Test 1: Tiện ích escapeXml và formatXmlNumber');
  assert(escapeXml('Công ty TNHH <A&B>') === 'Công ty TNHH &lt;A&amp;B&gt;', 'Escape dấu <, >, &');
  assert(escapeXml('Họ "Tên" & \'CCCD\'') === 'Họ &quot;Tên&quot; &amp; &apos;CCCD&apos;', 'Escape dấu nháy đơn và kép');
  assert(escapeXml(null) === '', 'null trả về chuỗi rỗng');
  assert(escapeXml(undefined) === '', 'undefined trả về chuỗi rỗng');

  assert(formatXmlNumber(15000000) === '15000000', 'Định dạng số nguyên dương');
  assert(formatXmlNumber(12500000.7) === '12500001', 'Làm tròn số thực');
  assert(formatXmlNumber(-500000) === '0', 'Số âm đưa về 0');
  assert(formatXmlNumber(NaN) === '0', 'NaN đưa về 0');
  assert(formatXmlNumber(undefined) === '0', 'undefined đưa về 0');

  // --------------------------------------------------------------------------
  // Dữ liệu mẫu giả lập hồ sơ quyết toán hoàn thuế
  // --------------------------------------------------------------------------
  const mockExportData: TaxSettlementExportData = {
    taxpayer: {
      fullName: 'Trần Văn Hoàng & Associates',
      mst: '0316849201',
      cccd: '079090001234',
      phone: '0909123456',
      email: 'hoang.tran@example.com',
      address: 'Quận 1, TP. Hồ Chí Minh',
      taxDepartmentCode: '701',
      taxDepartmentName: 'Cục Thuế TP Hồ Chí Minh',
    },
    financial: {
      taxYear: 2024,
      grossIncome: 420000000,
      personalDeduction: 132000000,
      dependentDeduction: 52800000,
      insuranceDeduction: 44100000,
      charityDeduction: 0,
      voluntaryPensionDeduction: 0,
      totalDeductions: 228900000,
      taxableIncome: 191100000,
      taxLiability: 20665000,
      taxDeducted: 35000000,
      taxRefund: 14335000,
      taxPayable: 0,
      isExemptUnder50k: false,
      appliedBracket: 4,
      bracketDetails: [
        {
          bracket: 1,
          monthlyRange: 'Đến 5 triệu VNĐ (năm: 60 triệu)',
          yearlyRange: 'Đến 60.000.000 VNĐ',
          taxableAmountInBracket: 60000000,
          rate: 5,
          taxAmount: 3000000,
          quickCalcFormula: '5% TNTT',
        },
        {
          bracket: 2,
          monthlyRange: 'Trên 5 đến 10 triệu VNĐ (năm: 60 - 120 triệu)',
          yearlyRange: 'Trên 60 đến 120.000.000 VNĐ',
          taxableAmountInBracket: 60000000,
          rate: 10,
          taxAmount: 6000000,
          quickCalcFormula: '10% TNTT - 3tr',
        },
        {
          bracket: 3,
          monthlyRange: 'Trên 10 đến 18 triệu VNĐ (năm: 120 - 216 triệu)',
          yearlyRange: 'Trên 120 đến 216.000.000 VNĐ',
          taxableAmountInBracket: 71100000,
          rate: 15,
          taxAmount: 10665000,
          quickCalcFormula: '15% TNTT - 9tr',
        },
      ],
    },
    incomeSources: [
      {
        id: 'inc-1',
        profileId: 'prof-1',
        userId: 'usr-1',
        category: 'salary_contract',
        payerName: 'Công ty Cổ phần Công nghệ FPT',
        payerMst: '0101248141',
        isActiveInDecember: true,
        workingMonthsCount: 12,
        totalIncomeGross: 420000000,
        totalTaxableIncome: 420000000,
        taxWithheld: 35000000,
        withholdingRate: 0,
        insuranceDeduction: 44100000,
        applyPersonalDeduction: true,
        personalDeductionMonths: 12,
        isECertificateVerified: true,
        eCertificateCode: '1C24TTC-00192',
        createdAt: '2024-01-01',
        updatedAt: '2024-01-01',
      },
    ],
    dependents: [
      {
        id: 'dep-1',
        profileId: 'prof-1',
        userId: 'usr-1',
        fullName: 'Trần Bảo Anh <Con nhỏ>',
        relationType: 'child_under_18',
        relationTitle: 'Con ruột dưới 18 tuổi',
        cccd: '079224009999',
        startMonth: '2024-01',
        endMonth: '2024-12',
        monthsApplied: 12,
        createdAt: '2024-01-01',
        updatedAt: '2024-01-01',
      },
    ],
    findings: [
      {
        ruleCode: 'R01',
        ruleName: 'Phát hiện trùng lặp chứng từ',
        severity: AuditSeverity.INFO,
        status: AuditStatus.PASSED,
        message: 'Không phát hiện trùng lặp chứng từ khấu trừ.',
      },
      {
        ruleCode: 'R06',
        ruleName: 'Trần mức đóng bảo hiểm bắt buộc',
        severity: AuditSeverity.INFO,
        status: AuditStatus.PASSED,
        message: 'Các khoản đóng bảo hiểm hợp lệ theo trần quy định.',
      },
    ],
    auditRunId: 'AUDIT-RUN-2024-TEST-99',
  };

  // --------------------------------------------------------------------------
  // Test 2: Sinh file XML Tờ khai 02/QTT-TNCN
  // --------------------------------------------------------------------------
  console.log('\n🔹 Test 2: Sinh XML tờ khai 02/QTT-TNCN chuẩn XSD');
  const xmlOutput = build02QttXml(mockExportData);

  assert(xmlOutput.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), 'Có khai báo XML version và UTF-8');
  assert(xmlOutput.includes('<maTKhai>02_QTT_TNCN</maTKhai>'), 'Chứa mã tờ khai 02_QTT_TNCN');
  assert(xmlOutput.includes('<namKKhai>2024</namKKhai>'), 'Chứa năm kê khai 2024');
  assert(xmlOutput.includes('<mst>0316849201</mst>'), 'Chứa MST người nộp thuế');
  assert(xmlOutput.includes('Trần Văn Hoàng &amp; Associates'), 'Đã escape tên người nộp thuế trong XML');
  assert(xmlOutput.includes('<ct22>420000000</ct22>'), 'Chỉ tiêu [22] tổng thu nhập 420.000.000 đ');
  assert(xmlOutput.includes('<ct26>228900000</ct26>'), 'Chỉ tiêu [26] tổng giảm trừ 228.900.000 đ');
  assert(xmlOutput.includes('<ct27>132000000</ct27>'), 'Chỉ tiêu [27] giảm trừ bản thân 132.000.000 đ');
  assert(xmlOutput.includes('<ct28>52800000</ct28>'), 'Chỉ tiêu [28] giảm trừ NPT 52.800.000 đ');
  assert(xmlOutput.includes('<ct31>191100000</ct31>'), 'Chỉ tiêu [31] thu nhập tính thuế 191.100.000 đ');
  assert(xmlOutput.includes('<ct32>20665000</ct32>'), 'Chỉ tiêu [32] thuế TNCN phát sinh 20.665.000 đ');
  assert(xmlOutput.includes('<ct36>35000000</ct36>'), 'Chỉ tiêu [36] thuế đã khấu trừ 35.000.000 đ');
  assert(xmlOutput.includes('<ct44>14335000</ct44>'), 'Chỉ tiêu [44] số thuế đề nghị hoàn 14.335.000 đ');
  assert(xmlOutput.includes('<ct47>0</ct47>'), 'Chỉ tiêu [47] số thuế nộp thêm bằng 0 đ');
  assert(xmlOutput.includes('<soLuongNPT>1</soLuongNPT>'), 'Bảng kê 02-1/BK có 1 người phụ thuộc');
  assert(xmlOutput.includes('Trần Bảo Anh &lt;Con nhỏ&gt;'), 'Escape tên NPT an toàn');
  assert(xmlOutput.includes('<mstToChucChiTra>0101248141</mstToChucChiTra>'), 'Bảng kê nguồn thu có MST FPT');
  assert(xmlOutput.includes('<xacThucAuditId>AUDIT-RUN-2024-TEST-99</xacThucAuditId>'), 'Có mã chứng thực kiểm toán Audit Run ID');
  assert(xmlOutput.includes('<kyKKhaiDenThang>12/2024</kyKKhaiDenThang>'), 'Thẻ kyKKhaiDenThang được đóng mở đồng nhất không bị lệch');

  const xmlValidation = validateXmlSyntax(xmlOutput);
  assert(xmlValidation.valid === true, `XML tờ khai 02/QTT-TNCN chuẩn cú pháp 100%, không lệch thẻ (${xmlValidation.error || 'Hợp lệ'})`);

  const brokenXml = '<root><kyKKhaiDenThang>12/2024</kyKKhaiDenNgay></root>';
  const brokenCheck = validateXmlSyntax(brokenXml);
  assert(brokenCheck.valid === false && (brokenCheck.error?.includes('Lệch thẻ') || false), 'Bộ thẩm định phát hiện chính xác trường hợp lệch thẻ mở/đóng');

  const xmlFileName = get02QttXmlFileName(mockExportData.taxpayer, 2024);
  assert(xmlFileName === 'ToKhai_02_QTT_TNCN_0316849201_2024.xml', 'Tên file XML đúng quy cách');

  // --------------------------------------------------------------------------
  // Test 2B: Làm sạch nhãn OCR & Chuẩn hóa MST/Chứng từ & Đồng bộ ct30/ct36
  // --------------------------------------------------------------------------
  console.log('\n🔹 Test 2B: Chuẩn hóa nhãn OCR, MST, Mã chứng từ & Đồng bộ ct30/ct36');

  // Kiểm tra tiện ích cleanPayerName
  assert(
    cleanPayerName('Tên tổ chức trả thu nhập: Công ty Cổ phần ABC') === 'Công ty Cổ phần ABC',
    'Loại bỏ tiền tố "Tên tổ chức trả thu nhập:"'
  );
  assert(
    cleanPayerName('[05] Tên tổ chức, cá nhân trả thu nhập: Tập đoàn Vingroup') === 'Tập đoàn Vingroup',
    'Loại bỏ tiền tố "[05] Tên tổ chức, cá nhân trả thu nhập:"'
  );
  assert(
    cleanPayerName('Tổ chức chi trả: Ngân hàng TMCP Ngoại thương') === 'Ngân hàng TMCP Ngoại thương',
    'Loại bỏ tiền tố "Tổ chức chi trả:"'
  );
  assert(
    cleanPayerName('Công ty Cổ phần Công nghệ FPT') === 'Công ty Cổ phần Công nghệ FPT',
    'Bảo toàn tên công ty hợp lệ bắt đầu bằng "Công ty"'
  );

  // Kiểm tra tiện ích cleanTaxCode & cleanCertificateCode
  assert(cleanTaxCode('Chưa cung cấp') === '', 'MST "Chưa cung cấp" được chuẩn hóa về chuỗi rỗng');
  assert(cleanTaxCode('N/A') === '', 'MST "N/A" được chuẩn hóa về chuỗi rỗng');
  assert(cleanTaxCode('0101248141') === '0101248141', 'MST hợp lệ được giữ nguyên');
  assert(cleanCertificateCode('N/A') === '', 'Mã chứng từ "N/A" được chuẩn hóa về chuỗi rỗng');
  assert(cleanCertificateCode('1C24TTC-00192') === '1C24TTC-00192', 'Mã chứng từ hợp lệ được giữ nguyên');

  // Kiểm tra kịch bản dữ liệu thực tế có nhãn OCR thừa, MST chưa cung cấp và mã chứng từ N/A
  const rawOcrExportData: TaxSettlementExportData = {
    ...mockExportData,
    incomeSources: [
      {
        id: 'inc-ocr-1',
        profileId: 'prof-1',
        userId: 'usr-1',
        category: 'salary_contract',
        payerName: 'Tên tổ chức trả thu nhập: Công ty Cổ phần Viễn thông Đông Á',
        payerMst: 'Chưa cung cấp',
        isActiveInDecember: true,
        workingMonthsCount: 12,
        totalIncomeGross: 120000000,
        totalTaxableIncome: 120000000,
        taxWithheld: 10000000,
        withholdingRate: 0,
        insuranceDeduction: 12600000,
        applyPersonalDeduction: true,
        personalDeductionMonths: 12,
        isECertificateVerified: false,
        eCertificateCode: 'N/A',
        createdAt: '2024-01-01',
        updatedAt: '2024-01-01',
      },
      {
        id: 'inc-ocr-2',
        profileId: 'prof-1',
        userId: 'usr-1',
        category: 'freelance_10percent',
        payerName: '[05] Tên tổ chức, cá nhân trả thu nhập: Viện Nghiên Cứu Công Nghệ Mới',
        payerMst: '0312987654',
        isActiveInDecember: false,
        workingMonthsCount: 6,
        totalIncomeGross: 80000000,
        totalTaxableIncome: 80000000,
        taxWithheld: 8000000,
        withholdingRate: 10,
        insuranceDeduction: 0,
        applyPersonalDeduction: false,
        personalDeductionMonths: 0,
        isECertificateVerified: true,
        eCertificateCode: '2C24TTC-88991',
        createdAt: '2024-01-01',
        updatedAt: '2024-01-01',
      },
    ],
    financial: {
      ...mockExportData.financial,
      grossIncome: 200000000,
      insuranceDeduction: 12600000,
      taxDeducted: 18000000, // 10tr + 8tr
    },
  };

  const rawXml = build02QttXml(rawOcrExportData);
  assert(rawXml.includes('<tenToChucChiTra>Công ty Cổ phần Viễn thông Đông Á</tenToChucChiTra>'), 'Đã loại bỏ tiền tố OCR "Tên tổ chức trả thu nhập:"');
  assert(rawXml.includes('<tenToChucChiTra>Viện Nghiên Cứu Công Nghệ Mới</tenToChucChiTra>'), 'Đã loại bỏ tiền tố OCR "[05] Tên tổ chức, cá nhân trả thu nhập:"');
  assert(rawXml.includes('<mstToChucChiTra></mstToChucChiTra>'), 'MST Chưa cung cấp trở thành thẻ rỗng');
  assert(rawXml.includes('<maChungTuDienTu></maChungTuDienTu>'), 'Mã chứng từ N/A trở thành thẻ rỗng');
  assert(!rawXml.includes('Chưa cung cấp'), 'Không còn xuất hiện chuỗi "Chưa cung cấp" trong XML');
  assert(!rawXml.includes('<maChungTuDienTu>N/A</maChungTuDienTu>'), 'Không còn xuất hiện mã chứng từ "N/A" trong XML');

  // Kiểm tra đồng bộ logic giữa bảng kê và chỉ tiêu chính ct36 & ct30
  // Tổng thuế khấu trừ: 10.000.000 + 8.000.000 = 18.000.000 đ
  assert(rawXml.includes('<ct36>18000000</ct36>'), 'Chỉ tiêu [36] khớp 100% với tổng số thuế khấu trừ từ bảng kê nguồn thu (18tr)');
  assert(rawXml.includes('<ct30>12600000</ct30>'), 'Chỉ tiêu [30] khớp 100% với tổng bảo hiểm bắt buộc (12.6tr)');

  const rawXmlValidation = validateXmlSyntax(rawXml);
  assert(rawXmlValidation.valid === true, 'XML sau khi làm sạch tiền tố và chuẩn hóa thẻ rỗng đạt chuẩn cú pháp 100%');

  // --------------------------------------------------------------------------
  // Test 3: Sinh HTML/PDF Báo cáo Giải trình Quyết toán thuế
  // --------------------------------------------------------------------------
  console.log('\n🔹 Test 3: Sinh Báo cáo Phiếu giải trình quyết toán thuế PDF/HTML');
  const htmlReport = buildSettlementReportHtml(mockExportData);

  assert(htmlReport.includes('PHIẾU TỔNG HỢP GIẢI TRÌNH QUYẾT TOÁN THUẾ TNCN'), 'Chứa tiêu đề chính của Báo cáo');
  assert(htmlReport.includes('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM'), 'Chứa Quốc hiệu Tiêu ngữ chuẩn văn bản hành chính');
  assert(htmlReport.includes('Kỳ tính thuế năm 2024'), 'Chứa thông tin kỳ tính thuế 2024');
  assert(htmlReport.includes('0316849201'), 'Chứa MST người nộp thuế');
  assert(htmlReport.includes('Công ty Cổ phần Công nghệ FPT'), 'Chứa tên công ty chi trả thu nhập');
  assert(htmlReport.includes('ĐƯỢC HOÀN LẠI: 14.335.000 đ'), 'Kết luận số tiền được hoàn chính xác: 14.335.000 đ');
  assert(htmlReport.includes('Bậc 1'), 'Có chi tiết Bậc 1');
  assert(htmlReport.includes('Bậc 2'), 'Có chi tiết Bậc 2');
  assert(htmlReport.includes('Bậc 3'), 'Có chi tiết Bậc 3');
  assert(htmlReport.includes('AUDIT-RUN-2024-TEST-99'), 'Có con dấu xác thực điện tử Audit ID');
  assert(htmlReport.includes('R01: Phát hiện trùng lặp chứng từ'), 'Chứa danh sách quy tắc thẩm tra');

  const pdfFileName = getSettlementPdfFileName(mockExportData.taxpayer, 2024);
  assert(pdfFileName === 'Phieu_Giai_Trinh_QTT_TNCN_0316849201_2024.pdf', 'Tên file PDF đúng quy cách với MST');

  const pdfFileNameCccd = getSettlementPdfFileName({ cccd: '079200001234' }, 2024);
  assert(pdfFileNameCccd === 'Phieu_Giai_Trinh_QTT_TNCN_079200001234_2024.pdf', 'Tên file PDF dự phòng theo CCCD khi không có MST');

  const pdfFileNameFallback = getSettlementPdfFileName({}, 2024);
  assert(pdfFileNameFallback === 'Phieu_Giai_Trinh_QTT_TNCN_CA_NHAN_2024.pdf', 'Tên file PDF fallback CA_NHAN khi rỗng định danh');

  const htmlReportWithoutPrintButton = buildSettlementReportHtml(mockExportData, false);
  assert(!htmlReportWithoutPrintButton.includes('Xem trước bản in A4:'), 'Bản HTML xuất trực tiếp không chứa thanh công cụ in trình duyệt');

  assert(typeof downloadSettlementPdfFile === 'function', 'Hàm downloadSettlementPdfFile được định nghĩa hợp lệ');
  assert(typeof renderSettlementReportToCanvases === 'function', 'Hàm renderSettlementReportToCanvases được định nghĩa hợp lệ');

  // --------------------------------------------------------------------------
  // Test 4: Định dạng tiền tệ
  // --------------------------------------------------------------------------
  console.log('\n🔹 Test 4: Định dạng tiền tệ tiếng Việt');
  assert(formatVndCurrency(14335000).includes('14.335.000'), 'Format 14.335.000 đ đúng phân cách hàng nghìn');
  assert(formatVndCurrency(0) === '0 đ', 'Format 0 đ');
  assert(formatVndCurrency(null) === '0 đ', 'Format null -> 0 đ');

  // --------------------------------------------------------------------------
  // Test 5: Không chèn dữ liệu mẫu cứng khi thông tin cá nhân NNT trống
  // --------------------------------------------------------------------------
  console.log('\n🔹 Test 5: Xuất XML & PDF khi hồ sơ NNT thiếu trường (không fallback dữ liệu mẫu)');
  const emptyTaxpayerData: TaxSettlementExportData = {
    ...mockExportData,
    taxpayer: {
      fullName: '',
      mst: '',
      cccd: '',
      phone: '',
      email: '',
      address: '',
      taxDepartmentCode: '',
      taxDepartmentName: '',
    },
  };

  const emptyXml = build02QttXml(emptyTaxpayerData);
  const emptyXmlValidation = validateXmlSyntax(emptyXml);
  assert(emptyXmlValidation.valid === true, 'XML với thông tin NNT trống vẫn hợp lệ cú pháp');
  assert(emptyXml.includes('<mst></mst>'), 'Thẻ <mst> để trống khi user chưa có MST');
  assert(emptyXml.includes('<tenNNT></tenNNT>'), 'Thẻ <tenNNT> để trống khi user chưa có họ tên');
  assert(emptyXml.includes('<soCCCD></soCCCD>'), 'Thẻ <soCCCD> để trống khi user chưa có CCCD');
  assert(emptyXml.includes('<dchiNNT></dchiNNT>'), 'Thẻ <dchiNNT> để trống khi user chưa có địa chỉ');
  assert(emptyXml.includes('<dthoaiNNT></dthoaiNNT>'), 'Thẻ <dthoaiNNT> để trống khi user chưa có SĐT');
  assert(!emptyXml.includes('0000000000'), 'Không chèn MST mẫu 0000000000 vào XML');
  assert(!emptyXml.includes('8492019482'), 'Không chèn MST mẫu 8492019482 vào XML');
  assert(!emptyXml.includes('Nguyễn Hoàng Nam'), 'Không chèn họ tên mẫu vào XML');
  assert(!emptyXml.includes('Người nộp thuế'), 'Không chèn fallback "Người nộp thuế" vào XML');
  assert(!emptyXml.includes('Cục Thuế TP Hồ Chí Minh'), 'Không chèn fallback tên CQT mẫu vào XML');

  const emptyHtml = buildSettlementReportHtml(emptyTaxpayerData, false);
  assert(!emptyHtml.includes('Chưa cấp'), 'Báo cáo HTML không tự chèn chuỗi fallback "Chưa cấp"');
  assert(!emptyHtml.includes('8492019482'), 'Báo cáo HTML không tự chèn MST mẫu 8492019482');
  assert(!emptyHtml.includes('079090001234'), 'Báo cáo HTML không tự chèn CCCD mẫu');
  assert(!emptyHtml.includes('0909123456'), 'Báo cáo HTML không tự chèn SĐT mẫu');
  assert(!emptyHtml.includes('Nguyễn Hoàng Nam'), 'Báo cáo HTML không tự chèn họ tên mẫu');
  assert(!emptyHtml.includes('TP. Hồ Chí Minh'), 'Báo cáo HTML không tự chèn địa chỉ/CQT mẫu');

  const emptyXmlFileName = get02QttXmlFileName(emptyTaxpayerData.taxpayer, 2024);
  assert(emptyXmlFileName === 'ToKhai_02_QTT_TNCN_CA_NHAN_2024.xml', 'Tên file XML dự phòng CA_NHAN an toàn khi thiếu MST/CCCD');

  // --------------------------------------------------------------------------
  // Test 6: Quy ước dấu & Kết luận nghĩa vụ thuế (Phải nộp thêm vs Được hoàn lại)
  // --------------------------------------------------------------------------
  console.log('\n🔹 Test 6: Quy ước dấu & Kết luận nghĩa vụ thuế (taxPayable vs taxRefund)');

  // 6A. Thuế 7 bậc > Thuế đã khấu trừ (Case thực tế: 1.156.218.880 > 51.560.000)
  const payableCase = resolveTaxSettlement({
    taxLiability: 1156218880,
    taxDeducted: 51560000,
    isExemptUnder50k: false,
  });
  assert(payableCase.status === 'payable', '6A. Trạng thái phải là payable khi thuế 7 bậc > đã khấu trừ');
  assert(payableCase.taxPayable === 1104658880, '6A. Số thuế phải nộp thêm dương 1.104.658.880 đ');
  assert(payableCase.taxRefund === 0, '6A. Số thuế được hoàn lại phải bằng 0');

  // Kiểm tra hàm resolveProfileObligation khi đọc từ financialSummary của DB (taxBalance > 0 là nộp thêm)
  const dbPayableCase = resolveProfileObligation(null, {
    taxPayable: 1156218880,
    taxWithheldTotal: 51560000,
    isExemptUnder50k: false,
  });
  assert(dbPayableCase.status === 'payable', '6A-DB. Không đảo nhầm taxBalance dương thành hoàn thuế');
  assert(dbPayableCase.taxPayable === 1104658880 && dbPayableCase.taxRefund === 0, '6A-DB. taxPayable = 1.104.658.880 và taxRefund = 0');

  // Kiểm tra xuất PDF & XML cho trường hợp phải nộp thêm (kể cả khi caller truyền nhầm taxRefund > 0)
  const payableExportData: TaxSettlementExportData = {
    ...mockExportData,
    incomeSources: [
      {
        ...mockExportData.incomeSources[0],
        totalIncomeGross: 3600000000,
        totalTaxableIncome: 3600000000,
        taxWithheld: 51560000,
      },
    ],
    financial: {
      ...mockExportData.financial,
      grossIncome: 3600000000,
      taxableIncome: 3420000000,
      taxLiability: 1156218880,
      taxDeducted: 51560000,
      taxRefund: 1104658880, // Giả lập caller truyền sai dấu
      taxPayable: 1104658880,
      isExemptUnder50k: false,
    },
  };

  const payableHtml = buildSettlementReportHtml(payableExportData, false);
  assert(payableHtml.includes('PHẢI NỘP THÊM: 1.104.658.880 đ'), '6A-PDF. Báo cáo PDF kết luận PHẢI NỘP THÊM: 1.104.658.880 đ');
  assert(!payableHtml.includes('ĐƯỢC HOÀN LẠI'), '6A-PDF. Không được kết luận nhầm thành ĐƯỢC HOÀN LẠI');
  assert(!payableHtml.includes('-1.104.658.880'), '6A-PDF. Không hiển thị số âm -1.104.658.880');

  const payableXml = build02QttXml(payableExportData);
  assert(payableXml.includes('<ct44>0</ct44>'), '6A-XML. Chỉ tiêu [44] hoàn thuế bằng 0');
  assert(payableXml.includes('<ct47>1104658880</ct47>'), '6A-XML. Chỉ tiêu [47] nộp thêm bằng 1104658880');

  // 6B. Thuế đã khấu trừ > Thuế 7 bậc (Được hoàn lại)
  const refundCase = resolveTaxSettlement({
    taxLiability: 20665000,
    taxDeducted: 35000000,
    isExemptUnder50k: false,
  });
  assert(refundCase.status === 'refund', '6B. Trạng thái phải là refund khi đã khấu trừ > thuế 7 bậc');
  assert(refundCase.taxRefund === 14335000, '6B. Số được hoàn lại dương 14.335.000 đ');
  assert(refundCase.taxPayable === 0, '6B. Số thuế phải nộp thêm bằng 0');

  // 6C. Hai bên bằng nhau (Cân bằng nghĩa vụ thuế)
  const balancedCase = resolveTaxSettlement({
    taxLiability: 50000000,
    taxDeducted: 50000000,
    isExemptUnder50k: false,
  });
  assert(balancedCase.status === 'balanced', '6C. Trạng thái balanced khi hai bên bằng nhau');
  assert(balancedCase.taxRefund === 0 && balancedCase.taxPayable === 0, '6C. Cả taxRefund và taxPayable đều bằng 0');

  const balancedHtml = buildSettlementReportHtml({
    ...mockExportData,
    financial: {
      ...mockExportData.financial,
      taxLiability: 50000000,
      taxDeducted: 50000000,
      taxRefund: 0,
      taxPayable: 0,
    },
  }, false);
  assert(balancedHtml.includes('ĐÃ HOÀN TẤT (Số thuế phát sinh bằng 0 đ)'), '6C-PDF. Báo cáo PDF kết luận ĐÃ HOÀN TẤT khi cân bằng');

  console.log('\n======================================================');
  console.log(`🎉 TẤT CẢ ${passedTests}/${totalTests} BÀI TEST XUẤT XML & BÁO CÁO PDF ĐÃ PASS 100%!`);
  console.log('======================================================\n');
}

runExportTestSuite().catch((err) => {
  console.error('❌ Lỗi kiểm thử xuất XML & PDF:', err);
  process.exit(1);
});
