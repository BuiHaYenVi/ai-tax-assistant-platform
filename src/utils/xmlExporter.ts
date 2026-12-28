// ==============================================================================
// Tiện ích Xuất Tờ Khai Quyết Toán Thuế TNCN (Mẫu 02/QTT-TNCN) Chuẩn XML
// Hệ thống: ThuTra TNCN - Tương thích chuẩn định dạng XSD Tổng cục Thuế Việt Nam
// ==============================================================================

import type { TaxSettlementExportData } from '../types/export.types';
import { resolveTaxSettlement } from './taxSettlementUtils';

/**
 * Thoát các ký tự đặc biệt theo chuẩn XML để chống lỗi cú pháp XML và chèn mã độc
 */
export function escapeXml(value: any): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Định dạng số nguyên cho các chỉ tiêu tài chính XML
 */
export function formatXmlNumber(num: number | undefined | null): string {
  if (num === undefined || num === null || isNaN(num)) return '0';
  return String(Math.max(0, Math.round(num)));
}

/**
 * Làm sạch tên tổ chức chi trả thu nhập, loại bỏ các tiền tố nhãn OCR thừa
 * Ví dụ: "Tên tổ chức trả thu nhập: Công ty ABC" -> "Công ty ABC"
 */
export function cleanPayerName(name: string | undefined | null): string {
  if (!name || typeof name !== 'string') return 'Tổ chức chi trả';
  let cleaned = name.trim();

  // Loại bỏ các tiền tố đánh số hoặc mã chỉ tiêu biểu mẫu: [05], [04], [06], 1., 2., a., b., v.v.
  cleaned = cleaned.replace(/^(?:\[\d{1,2}\]|\(\d{1,2}\)|\d{1,2}\.|\b[a-dA-D]\.)\s*/, '');

  // Loại bỏ các tiền tố nhãn văn bản thường thấy trong OCR chứng từ thuế (yêu cầu đi kèm chi trả/trả để không cắt nhầm chữ Công ty)
  cleaned = cleaned.replace(
    /^(?:Tên\s+)?(?:tổ\s+chức|cơ\s+quan|đơn\s+vị)(?:[,\s]+cá\s+nhân)?\s+(?:chi\s+trả|trả)(?:\s+thu\s+nhập)?\s*[:\-\.]*\s*/i,
    ''
  );

  // Loại bỏ thêm các tiền tố ngắn dạng "Tên đơn vị:", "Đơn vị chi trả:", "Tổ chức chi trả:"
  cleaned = cleaned.replace(/^(?:Tên\s+)?(?:tổ\s+chức|đơn\s+vị)\s*(?:chi\s+trả)?\s*[:\-\.]+\s*/i, '');

  // Loại bỏ các ký tự dấu phân cách còn sót ở đầu chuỗi (: , - .)
  cleaned = cleaned.replace(/^[:\-\.,\s]+/, '').trim();

  return cleaned || 'Tổ chức chi trả';
}

/**
 * Chuẩn hóa mã số thuế tổ chức chi trả: trả về chuỗi rỗng khi chưa có thay vì "Chưa cung cấp"
 */
export function cleanTaxCode(mst: string | undefined | null): string {
  if (!mst || typeof mst !== 'string') return '';
  const trimmed = mst.trim();
  if (/^(?:Chưa cung cấp|Chưa có|Chưa xác định|N\/A|None|Null|NaN|0+)$/i.test(trimmed)) {
    return '';
  }
  return escapeXml(trimmed);
}

/**
 * Chuẩn hóa mã chứng từ khấu trừ thuế điện tử: trả về chuỗi rỗng khi chưa có thay vì "N/A"
 */
export function cleanCertificateCode(code: string | undefined | null): string {
  if (!code || typeof code !== 'string') return '';
  const trimmed = code.trim();
  if (/^(?:N\/A|None|Null|Chưa có|Chưa cấp|Không có)$/i.test(trimmed)) {
    return '';
  }
  return escapeXml(trimmed);
}

/**
 * Xây dựng nội dung file XML tờ khai 02/QTT-TNCN theo chuẩn định dạng của CQT
 */
export function build02QttXml(data: TaxSettlementExportData): string {
  const { taxpayer, financial, incomeSources, dependents } = data;
  const taxYear = financial.taxYear || new Date().getFullYear();
  const currentDate = new Date();
  const formattedDate = `${String(currentDate.getDate()).padStart(2, '0')}/${String(
    currentDate.getMonth() + 1
  ).padStart(2, '0')}/${currentDate.getFullYear()}`;

  const mst = taxpayer.mst?.trim() || '';
  const cccd = taxpayer.cccd?.trim() || '';
  const fullName = taxpayer.fullName?.trim() || '';
  const taxOfficeName = taxpayer.taxDepartmentName?.trim() || '';
  const taxOfficeCode = taxpayer.taxDepartmentCode?.trim() || '';

  // 1. Đồng bộ số liệu giữa Bảng kê Nguồn thu nhập và Chỉ tiêu chính
  const totalWithheldFromSources = incomeSources.reduce(
    (acc, src) => acc + (Number(src.taxWithheld) || 0),
    0
  );
  const totalInsuranceFromSources = incomeSources.reduce(
    (acc, src) => acc + (Number(src.insuranceDeduction) || 0),
    0
  );

  // ct36 (Tổng số thuế đã khấu trừ):
  // Nếu có danh sách nguồn thu và tổng thuế khấu trừ > 0 -> lấy theo tổng bảng kê để đảm bảo khớp 100%
  // Nếu financial.taxDeducted có số liệu nhưng các mục nguồn thu bị 0 -> sẽ dùng financial.taxDeducted
  const effectiveTaxDeducted =
    incomeSources.length > 0 && totalWithheldFromSources > 0
      ? totalWithheldFromSources
      : (financial.taxDeducted || 0);

  // ct30 (Tổng giảm trừ bảo hiểm bắt buộc):
  // financial.insuranceDeduction có thể đã được Rule Engine áp trần (ví dụ trần 75.600.000 VNĐ theo Luật BHXH)
  // Nếu financial.insuranceDeduction > 0 thì ưu tiên số liệu chính thức; nếu = 0 thì lấy từ tổng bảng kê
  const effectiveInsuranceDeduction =
    financial.insuranceDeduction !== undefined &&
    financial.insuranceDeduction !== null &&
    financial.insuranceDeduction > 0
      ? financial.insuranceDeduction
      : totalInsuranceFromSources;

  // Chỉ tiêu tài chính cốt lõi
  const ct22 = formatXmlNumber(financial.grossIncome);
  const ct23 = ct22; // Thu nhập phát sinh tại Việt Nam
  const ct24 = '0';  // Thu nhập phát sinh ngoài Việt Nam
  const ct25 = '0';  // Thu nhập được miễn thuế theo Hiệp định
  const ct26 = formatXmlNumber(financial.totalDeductions);
  const ct27 = formatXmlNumber(financial.personalDeduction);
  const ct28 = formatXmlNumber(financial.dependentDeduction);
  const ct29 = formatXmlNumber(financial.charityDeduction);
  const ct30 = formatXmlNumber(effectiveInsuranceDeduction);
  const ct30b = formatXmlNumber(financial.voluntaryPensionDeduction);
  const threshold = Number(financial.exemptionThreshold ?? 50000);
  const isDeductedOverridden =
    Math.round(effectiveTaxDeducted) !== Math.round(Number(financial.taxDeducted || 0));
  const rawDiff = Math.max(0, Number(financial.taxLiability || 0) - effectiveTaxDeducted);
  const computedIsExempt = isDeductedOverridden
    ? rawDiff > 0 && rawDiff <= threshold
    : Boolean(financial.isExemptUnder50k);

  const obligation = resolveTaxSettlement({
    taxLiability: financial.taxLiability,
    taxDeducted: effectiveTaxDeducted,
    isExemptUnder50k: computedIsExempt,
  });

  const ct31 = formatXmlNumber(financial.taxableIncome);
  const ct32 = formatXmlNumber(financial.taxLiability);
  const ct36 = formatXmlNumber(effectiveTaxDeducted);
  const ct44 = formatXmlNumber(obligation.taxRefund);
  const ct47 = formatXmlNumber(obligation.taxPayable);

  // Sinh danh sách Bảng kê nguồn thu nhập / tổ chức chi trả
  const incomeItemsXml = incomeSources
    .map((src, index) => {
      const gross = formatXmlNumber(src.totalTaxableIncome || src.totalIncomeGross);

      // Nếu chỉ có 1 nguồn thu mà taxWithheld đang rỗng/0 trong khi ct36 có số liệu, đồng bộ hóa để bảng kê khớp với ct36
      let withheldNum = Number(src.taxWithheld) || 0;
      if (withheldNum === 0 && incomeSources.length === 1 && effectiveTaxDeducted > 0) {
        withheldNum = effectiveTaxDeducted;
      }
      const withheld = formatXmlNumber(withheldNum);

      let insuranceNum = Number(src.insuranceDeduction) || 0;
      if (insuranceNum === 0 && incomeSources.length === 1 && effectiveInsuranceDeduction > 0) {
        insuranceNum = effectiveInsuranceDeduction;
      }
      const insurance = formatXmlNumber(insuranceNum);

      const payerName = cleanPayerName(src.payerName);
      const payerMst = cleanTaxCode(src.payerMst);
      const certCode = cleanCertificateCode(src.eCertificateCode);

      return `        <ChiTietNguonThu>
          <stt>${index + 1}</stt>
          <tenToChucChiTra>${escapeXml(payerName)}</tenToChucChiTra>
          <mstToChucChiTra>${payerMst}</mstToChucChiTra>
          <tongThuNhapChiTra>${gross}</tongThuNhapChiTra>
          <soThueDaKhauTru>${withheld}</soThueDaKhauTru>
          <soBaoHiemBatBuoc>${insurance}</soBaoHiemBatBuoc>
          <maChungTuDienTu>${certCode}</maChungTuDienTu>
        </ChiTietNguonThu>`;
    })
    .join('\n');

  // Sinh danh sách Bảng kê Người phụ thuộc (Mẫu 02-1/BK-TNCN)
  const dependentItemsXml = dependents
    .map((dep, index) => {
      const depMst = dep.mst ? escapeXml(dep.mst) : '';
      const depCccd = dep.cccd ? escapeXml(dep.cccd) : '';
      const rawMonths = Number(dep.monthsApplied ?? 0);
      const months = Number.isNaN(rawMonths) ? 0 : Math.min(12, Math.max(0, Math.round(rawMonths)));
      return `        <ChiTietNPT>
          <stt>${index + 1}</stt>
          <hoVaTenNPT>${escapeXml(dep.fullName)}</hoVaTenNPT>
          <mstNPT>${depMst}</mstNPT>
          <soCCCDNPT>${depCccd}</soCCCDNPT>
          <quanHeNPT>${escapeXml(dep.relationTitle || dep.relationType)}</quanHeNPT>
          <tuThang>${escapeXml(dep.startMonth || `${taxYear}-01`)}</tuThang>
          <denThang>${escapeXml(dep.endMonth || `${taxYear}-12`)}</denThang>
          <soThangGiamTru>${months}</soThangGiamTru>
        </ChiTietNPT>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<HSoKhai xmlns="http://kekhaithue.gdt.gov.vn/TKhai" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <TTinChung>
    <TTinTKhaiThue>
      <maTKhai>02_QTT_TNCN</maTKhai>
      <tenTKhai>Tờ khai quyết toán thuế thu nhập cá nhân</tenTKhai>
      <moTaBMau>(Ban hành kèm theo Thông tư số 80/2021/TT-BTC ngày 29 tháng 9 năm 2021 của Bộ Tài chính)</moTaBMau>
      <pbanTKhaiXML>2.2.0</pbanTKhaiXML>
      <loaiTKhai>Chính thức</loaiTKhai>
      <kyKKhaiThue>
        <kieuKy>N</kieuKy>
        <kyKKhaiTuNgay>01/01/${taxYear}</kyKKhaiTuNgay>
        <kyKKhaiDenNgay>31/12/${taxYear}</kyKKhaiDenNgay>
        <kyKKhaiTuThang>01/${taxYear}</kyKKhaiTuThang>
        <kyKKhaiDenThang>12/${taxYear}</kyKKhaiDenThang>
        <namKKhai>${taxYear}</namKKhai>
      </kyKKhaiThue>
      <ngayLapTKhai>${formattedDate}</ngayLapTKhai>
      <cqtThue>
        <maCQT>${escapeXml(taxOfficeCode)}</maCQT>
        <tenCQT>${escapeXml(taxOfficeName)}</tenCQT>
      </cqtThue>
    </TTinTKhaiThue>
    <NNT>
      <mst>${escapeXml(mst)}</mst>
      <tenNNT>${escapeXml(fullName)}</tenNNT>
      <dchiNNT>${escapeXml(taxpayer.address || '')}</dchiNNT>
      <dthoaiNNT>${escapeXml(taxpayer.phone || '')}</dthoaiNNT>
      <emailNNT>${escapeXml(taxpayer.email || '')}</emailNNT>
      <soCCCD>${escapeXml(cccd)}</soCCCD>
      <coCuTru>1</coCuTru>
    </NNT>
  </TTinChung>
  <CTieuTKhaiChinh>
    <ct22>${ct22}</ct22>
    <ct23>${ct23}</ct23>
    <ct24>${ct24}</ct24>
    <ct25>${ct25}</ct25>
    <ct26>${ct26}</ct26>
    <ct27>${ct27}</ct27>
    <ct28>${ct28}</ct28>
    <ct29>${ct29}</ct29>
    <ct30>${ct30}</ct30>
    <ct30b>${ct30b}</ct30b>
    <ct31>${ct31}</ct31>
    <ct32>${ct32}</ct32>
    <ct36>${ct36}</ct36>
    <ct44>${ct44}</ct44>
    <ct47>${ct47}</ct47>
    <mienNopThemDuoi50k>${obligation.isExemptUnder50k ? '1' : '0'}</mienNopThemDuoi50k>
  </CTieuTKhaiChinh>
  <BangKe02_1BK>
    <soLuongNPT>${dependents.length}</soLuongNPT>
${dependentItemsXml}
  </BangKe02_1BK>
  <BangKeNguonThuNhap>
    <soLuongNguonThu>${incomeSources.length}</soLuongNguonThu>
${incomeItemsXml}
  </BangKeNguonThuNhap>
  <ChuKyDienTu>
    <nguoiKy>${escapeXml(fullName)}</nguoiKy>
    <thoiDiemKy>${new Date().toISOString()}</thoiDiemKy>
    <xacThucAuditId>${escapeXml(data.auditRunId || 'THUTRA-SYSTEM-VERIFIED')}</xacThucAuditId>
  </ChuKyDienTu>
</HSoKhai>`;
}

/**
 * Kích hoạt tải tệp XML về máy tính người dùng
 */
export function downloadXmlFile(xmlContent: string, fileName: string): void {
  const blob = new Blob([xmlContent], { type: 'application/xml;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Tạo tên tệp XML chuẩn hóa cho tờ khai
 */
export function get02QttXmlFileName(taxpayer: { mst?: string | null; cccd?: string | null }, taxYear: number): string {
  const identifier = taxpayer.mst?.trim() || taxpayer.cccd?.trim() || 'CA_NHAN';
  return `ToKhai_02_QTT_TNCN_${identifier}_${taxYear}.xml`;
}

/**
 * Kiểm tra tính toàn vẹn cú pháp XML: đối soát từng cặp thẻ mở/đóng và phát hiện lỗi lệch thẻ
 */
export function validateXmlSyntax(xml: string): { valid: boolean; error?: string } {
  if (!xml || typeof xml !== 'string') {
    return { valid: false, error: 'Dữ liệu XML rỗng hoặc không hợp lệ' };
  }

  // Loại bỏ khai báo <?xml ... ?> và comment <!-- ... -->
  const stripped = xml
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  const tagRegex = /<\/?([a-zA-Z0-9_:-]+)(?:\s+[^>]*?)?(\/?)>/g;
  const stack: { tag: string; index: number }[] = [];
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(stripped)) !== null) {
    const fullTag = match[0];
    const tagName = match[1];
    const isSelfClosing = match[2] === '/' || fullTag.endsWith('/>');
    const isClosing = fullTag.startsWith('</');

    if (isSelfClosing) continue;

    if (isClosing) {
      if (stack.length === 0) {
        return {
          valid: false,
          error: `Thẻ đóng </${tagName}> không có thẻ mở tương ứng`,
        };
      }
      const last = stack.pop()!;
      if (last.tag !== tagName) {
        return {
          valid: false,
          error: `Lệch thẻ đóng/mở XML: Thẻ mở <${last.tag}> nhưng thẻ đóng lại là </${tagName}>`,
        };
      }
    } else {
      stack.push({ tag: tagName, index: match.index });
    }
  }

  if (stack.length > 0) {
    return {
      valid: false,
      error: `Còn ${stack.length} thẻ XML chưa đóng: ${stack.map((s) => `<${s.tag}>`).join(', ')}`,
    };
  }

  return { valid: true };
}
