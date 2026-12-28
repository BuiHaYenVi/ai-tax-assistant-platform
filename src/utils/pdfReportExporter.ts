// ==============================================================================
// Tiện ích Xuất Báo Cáo Quyết Toán Thuế TNCN (Phiếu Giải Trình Số Liệu) PDF
// Hệ thống: ThuTra TNCN - Định dạng chuẩn A4 phục vụ Demo & Nộp kèm Hồ sơ
// ==============================================================================

import type { TaxSettlementExportData } from '../types/export.types';
import { jsPDF } from 'jspdf';
import { cleanPayerName } from './xmlExporter';
import { resolveTaxSettlement } from './taxSettlementUtils';

/**
 * Định dạng tiền tệ tiếng Việt (VNĐ)
 */
export function formatVndCurrency(amount: number | undefined | null): string {
  if (amount === undefined || amount === null || isNaN(amount)) return '0 đ';
  return new Intl.NumberFormat('vi-VN').format(Math.round(amount)) + ' đ';
}

/**
 * Sinh tên tệp PDF chuẩn hóa
 */
export function getSettlementPdfFileName(taxpayer: { mst?: string | null; cccd?: string | null }, taxYear: number): string {
  const id = taxpayer.mst?.trim() || taxpayer.cccd?.trim() || 'CA_NHAN';
  return `Phieu_Giai_Trinh_QTT_TNCN_${id}_${taxYear}.pdf`;
}

/**
 * Tạo tài liệu HTML in ấn chuẩn A4 cho Phiếu tổng hợp giải trình quyết toán thuế
 */
export function buildSettlementReportHtml(data: TaxSettlementExportData, includePrintButton: boolean = true): string {
  const { taxpayer, financial, incomeSources, dependents, findings } = data;
  const taxYear = financial.taxYear || new Date().getFullYear();
  const currentDate = new Date().toLocaleDateString('vi-VN');

  // Bảng 7 bậc thuế lũy tiến
  const bracketRows = (financial.bracketDetails || [])
    .map(
      (b) => `
      <tr>
        <td style="text-align: center;">Bậc ${b.bracket}</td>
        <td>${b.monthlyRange}</td>
        <td style="text-align: right;">${formatVndCurrency(b.taxableAmountInBracket)}</td>
        <td style="text-align: center; font-weight: bold;">${b.rate}%</td>
        <td style="text-align: right; font-weight: bold;">${formatVndCurrency(b.taxAmount)}</td>
      </tr>`
    )
    .join('');

  // Bảng nguồn thu nhập
  const incomeRows = incomeSources
    .map(
      (src, i) => `
      <tr>
        <td style="text-align: center;">${i + 1}</td>
        <td><strong>${cleanPayerName(src.payerName)}</strong><br/><small style="color: #64748b;">MST: ${src.payerMst || 'N/A'}</small></td>
        <td style="text-align: right;">${formatVndCurrency(src.totalTaxableIncome || src.totalIncomeGross)}</td>
        <td style="text-align: right;">${formatVndCurrency(src.insuranceDeduction || 0)}</td>
        <td style="text-align: right; font-weight: bold; color: #046a4e;">${formatVndCurrency(src.taxWithheld || 0)}</td>
      </tr>`
    )
    .join('');

  // Bảng người phụ thuộc
  const dependentRows =
    dependents.length > 0
      ? dependents
          .map(
            (dep, i) => `
      <tr>
        <td style="text-align: center;">${i + 1}</td>
        <td><strong>${dep.fullName}</strong></td>
        <td style="text-align: center;">${dep.cccd || dep.mst || 'N/A'}</td>
        <td style="text-align: center;">${dep.relationTitle || dep.relationType}</td>
        <td style="text-align: center;">${dep.startMonth || `${taxYear}-01`} - ${dep.endMonth || `${taxYear}-12`}</td>
        <td style="text-align: center; font-weight: bold;">${Math.min(12, Math.max(0, Math.round(Number(dep.monthsApplied ?? 0))))} tháng</td>
      </tr>`
          )
          .join('')
      : `<tr><td colspan="6" style="text-align: center; color: #94a3b8; padding: 12px;">Không đăng ký người phụ thuộc trong kỳ</td></tr>`;

  // Tóm tắt kết quả thẩm tra 15 rules
  const rulesSummary = (findings || [])
    .map((f) => {
      const isPass = f.status === 'PASSED';
      const color = isPass ? '#059669' : f.severity === 'CRITICAL' ? '#dc2626' : '#d97706';
      const badge = isPass ? 'ĐẠT' : f.severity === 'CRITICAL' ? 'RỦI RO CAO' : 'LƯU Ý';
      return `
      <div style="border-left: 3px solid ${color}; padding: 6px 10px; margin-bottom: 6px; background: #f8fafc;">
        <span style="font-weight: bold; color: ${color}; font-size: 11px;">[${badge}] ${f.ruleCode}: ${f.ruleName}</span>
        <div style="font-size: 11px; color: #334155; margin-top: 2px;">${f.message}</div>
      </div>`;
    })
    .join('');

  const obligation = resolveTaxSettlement({
    taxLiability: financial.taxLiability,
    taxDeducted: financial.taxDeducted,
    isExemptUnder50k: financial.isExemptUnder50k,
  });

  const isRefund = obligation.status === 'refund';
  const exemptionLawText =
    taxYear <= 2025 ? 'Nghị định 126/2020/NĐ-CP' : 'Luật Quản lý thuế hiện hành';
  const verdictText = isRefund
    ? `ĐƯỢC HOÀN LẠI: ${formatVndCurrency(obligation.taxRefund)}`
    : obligation.status === 'exempt'
      ? `PHẢI NỘP THÊM: 0 đ (Được miễn nộp số thuế phát sinh ${formatVndCurrency(obligation.exemptTaxAmount)} theo ${exemptionLawText})`
      : obligation.status === 'payable'
        ? `PHẢI NỘP THÊM: ${formatVndCurrency(obligation.taxPayable)}`
        : 'ĐÃ HOÀN TẤT (Số thuế phát sinh bằng 0 đ)';

  const printButtonHtml = includePrintButton ? `
  <!-- Nút In / Lưu PDF khi xem trên trình duyệt -->
  <div class="no-print" style="margin-bottom: 15px; padding: 10px; background: #e0f2fe; border: 1px solid #7dd3fc; border-radius: 6px; display: flex; justify-content: space-between; align-items: center;">
    <span style="color: #0369a1; font-size: 12px;"><strong>Xem trước bản in A4:</strong> Bạn có thể in trực tiếp hoặc bấm &quot;Lưu dưới dạng PDF&quot; (Save as PDF).</span>
    <button onclick="window.print()" style="background: #046a4e; color: white; border: none; padding: 6px 16px; border-radius: 6px; font-weight: bold; cursor: pointer;">
      🖨️ In / Tải PDF ngay
    </button>
  </div>` : '';

  const fullName = taxpayer.fullName?.trim() || '';
  const mst = taxpayer.mst?.trim() || '';
  const cccd = taxpayer.cccd?.trim() || '';
  const phone = taxpayer.phone?.trim() || '';
  const email = taxpayer.email?.trim() || '';
  const address = taxpayer.address?.trim() || '';
  const taxDepartmentName = taxpayer.taxDepartmentName?.trim() || '';
  const contactText = [phone, email].filter(Boolean).join(' / ');

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Phiếu Tổng Hợp Giải Trình Quyết Toán Thuế TNCN${fullName ? ` - ${fullName}` : ''}</title>
  <style>
    @page {
      size: A4;
      margin: 12mm 15mm 15mm 15mm;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: 'Segoe UI', Tahoma, Arial, sans-serif;
      font-size: 11.5px;
      line-height: 1.45;
      color: #0f172a;
      background: #ffffff;
      padding: 20px;
    }
    .header-box {
      text-align: center;
      margin-bottom: 16px;
      padding-bottom: 10px;
      border-bottom: 2px solid #046a4e;
    }
    .national-title {
      font-weight: bold;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .motto {
      font-size: 11px;
      font-style: italic;
      margin-bottom: 8px;
    }
    .main-title {
      font-size: 15px;
      font-weight: 800;
      color: #046a4e;
      text-transform: uppercase;
      margin-top: 6px;
    }
    .sub-title {
      font-size: 11px;
      color: #475569;
    }
    .section-title {
      font-size: 12px;
      font-weight: bold;
      color: #0f172a;
      text-transform: uppercase;
      margin: 14px 0 6px 0;
      border-left: 3px solid #046a4e;
      padding-left: 6px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 10px;
      font-size: 11px;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 6px 8px;
      vertical-align: middle;
    }
    th {
      background-color: #f1f5f9;
      color: #1e293b;
      font-weight: bold;
      text-align: center;
    }
    .info-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 6px 20px;
      background: #f8fafc;
      padding: 10px 14px;
      border-radius: 6px;
      border: 1px solid #e2e8f0;
      margin-bottom: 12px;
    }
    .info-item {
      display: flex;
      justify-content: space-between;
    }
    .info-label {
      color: #64748b;
    }
    .info-value {
      font-weight: 600;
      color: #0f172a;
    }
    .verdict-box {
      background: ${isRefund ? '#ecfdf5' : '#fefce8'};
      border: 2px solid ${isRefund ? '#10b981' : '#eab308'};
      padding: 12px 16px;
      border-radius: 8px;
      margin: 14px 0;
      text-align: center;
    }
    .verdict-title {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      font-weight: bold;
      color: #475569;
    }
    .verdict-amount {
      font-size: 16px;
      font-weight: 900;
      color: ${isRefund ? '#046a4e' : '#b45309'};
      margin-top: 2px;
    }
    .stamp-box {
      display: flex;
      justify-content: space-between;
      margin-top: 25px;
      padding-top: 10px;
    }
    .signature-area {
      text-align: center;
      width: 220px;
    }
    .system-stamp {
      border: 2px dashed #046a4e;
      padding: 8px 12px;
      border-radius: 8px;
      color: #046a4e;
      font-size: 10px;
      font-weight: bold;
      text-align: center;
      display: inline-block;
      background: #f0fdf4;
    }
    @media print {
      body {
        padding: 0;
      }
      .no-print {
        display: none !important;
      }
    }
  </style>
</head>
<body>
  ${printButtonHtml}

  <div class="header-box">
    <div class="national-title">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
    <div class="motto">Độc lập - Tự do - Hạnh phúc</div>
    <div class="main-title">PHIẾU TỔNG HỢP GIẢI TRÌNH QUYẾT TOÁN THUẾ TNCN</div>
    <div class="sub-title">Kỳ tính thuế năm ${taxYear} (Kèm theo Tờ khai mẫu 02/QTT-TNCN theo TT 80/2021/TT-BTC)</div>
  </div>

  <!-- Phần 1: Thông tin người nộp thuế -->
  <div class="section-title">1. Thông tin người nộp thuế</div>
  <div class="info-grid">
    <div class="info-item">
      <span class="info-label">Họ và tên:</span>
      <span class="info-value">${fullName}</span>
    </div>
    <div class="info-item">
      <span class="info-label">Mã số thuế:</span>
      <span class="info-value">${mst}</span>
    </div>
    <div class="info-item">
      <span class="info-label">Số CCCD/Định danh:</span>
      <span class="info-value">${cccd}</span>
    </div>
    <div class="info-item">
      <span class="info-label">Cơ quan thuế quản lý:</span>
      <span class="info-value">${taxDepartmentName}</span>
    </div>
    <div class="info-item">
      <span class="info-label">Điện thoại / Email:</span>
      <span class="info-value">${contactText}</span>
    </div>
    <div class="info-item">
      <span class="info-label">Địa chỉ cư trú:</span>
      <span class="info-value">${address}</span>
    </div>
  </div>

  <!-- Phần 2: Nguồn thu nhập & Chứng từ khấu trừ -->
  <div class="section-title">2. Danh sách nguồn thu nhập &amp; Chứng từ khấu trừ đã đối soát</div>
  <table>
    <thead>
      <tr>
        <th style="width: 5%;">STT</th>
        <th style="width: 35%;">Tổ chức chi trả thu nhập</th>
        <th style="width: 20%;">Thu nhập chịu thuế (VNĐ)</th>
        <th style="width: 20%;">BH bắt buộc (VNĐ)</th>
        <th style="width: 20%;">Thuế đã khấu trừ (VNĐ)</th>
      </tr>
    </thead>
    <tbody>
      ${incomeRows}
    </tbody>
    <tfoot>
      <tr style="background: #f8fafc; font-weight: bold;">
        <td colspan="2" style="text-align: right;">TỔNG CỘNG:</td>
        <td style="text-align: right;">${formatVndCurrency(financial.grossIncome)}</td>
        <td style="text-align: right;">${formatVndCurrency(financial.insuranceDeduction)}</td>
        <td style="text-align: right; color: #046a4e;">${formatVndCurrency(financial.taxDeducted)}</td>
      </tr>
    </tfoot>
  </table>

  <!-- Phần 3: Người phụ thuộc & Các khoản giảm trừ -->
  <div class="section-title">3. Người phụ thuộc &amp; Các khoản giảm trừ hợp pháp</div>
  <table>
    <thead>
      <tr>
        <th style="width: 5%;">STT</th>
        <th style="width: 30%;">Họ và tên NPT</th>
        <th style="width: 20%;">CCCD / MST NPT</th>
        <th style="width: 15%;">Quan hệ</th>
        <th style="width: 20%;">Thời gian tính giảm trừ</th>
        <th style="width: 10%;">Số tháng</th>
      </tr>
    </thead>
    <tbody>
      ${dependentRows}
    </tbody>
  </table>

  <div class="info-grid" style="margin-top: 6px;">
    <div class="info-item">
      <span class="info-label">Giảm trừ cho bản thân (12 tháng):</span>
      <span class="info-value">${formatVndCurrency(financial.personalDeduction)}</span>
    </div>
    <div class="info-item">
      <span class="info-label">Giảm trừ người phụ thuộc:</span>
      <span class="info-value">${formatVndCurrency(financial.dependentDeduction)}</span>
    </div>
    <div class="info-item">
      <span class="info-label">Các khoản bảo hiểm bắt buộc:</span>
      <span class="info-value">${formatVndCurrency(financial.insuranceDeduction)}</span>
    </div>
    <div class="info-item">
      <span class="info-label">Tổng các khoản giảm trừ (Chỉ tiêu [26]):</span>
      <span class="info-value" style="color: #046a4e;">${formatVndCurrency(financial.totalDeductions)}</span>
    </div>
  </div>

  <!-- Phần 4: Phân tích tính thuế 7 bậc lũy tiến -->
  <div class="section-title">4. Chi tiết tính thuế theo Biểu thuế lũy tiến từng phần 7 Bậc</div>
  <table>
    <thead>
      <tr>
        <th style="width: 10%;">Bậc thuế</th>
        <th style="width: 35%;">Khung thu nhập tính thuế</th>
        <th style="width: 20%;">Thu nhập tính thuế (VNĐ)</th>
        <th style="width: 15%;">Thuế suất</th>
        <th style="width: 20%;">Tiền thuế phát sinh (VNĐ)</th>
      </tr>
    </thead>
    <tbody>
      ${bracketRows}
    </tbody>
    <tfoot>
      <tr style="background: #f8fafc; font-weight: bold;">
        <td colspan="2" style="text-align: right;">TỔNG THUẾ TNCN PHÁT SINH ([32]):</td>
        <td style="text-align: right;">${formatVndCurrency(financial.taxableIncome)}</td>
        <td style="text-align: center;">-</td>
        <td style="text-align: right; color: #046a4e;">${formatVndCurrency(financial.taxLiability)}</td>
      </tr>
    </tfoot>
  </table>

  <!-- Kết luận nghĩa vụ thuế -->
  <div class="verdict-box">
    <div class="verdict-title">KẾT LUẬN NGHĨA VỤ QUYẾT TOÁN THUẾ NĂM ${taxYear}</div>
    <div class="verdict-amount">${verdictText}</div>
  </div>

  <!-- Phần 5: Kết quả thẩm tra 15 quy tắc -->
  <div class="section-title">5. Kết quả thẩm tra tự động qua 15 Quy tắc Kiểm toán Thuế (Rule Engine)</div>
  <div style="margin-bottom: 10px;">
    ${rulesSummary || '<div style="color: #059669; font-weight: bold;">✓ Hồ sơ đã được thẩm tra tự động qua Bộ quy tắc ThuTra TNCN.</div>'}
  </div>

  <!-- Chữ ký & Xác thực -->
  <div class="stamp-box">
    <div class="signature-area">
      <div class="system-stamp">
        HỆ THỐNG THUTRA TNCN<br/>
        ✓ ĐÃ THẨM TRA TOÀN VẸN<br/>
        Audit ID: ${data.auditRunId || 'THUTRA-SYSTEM'}
      </div>
      <div style="font-size: 10px; color: #64748b; margin-top: 4px;">Chứng thực đối soát tự động</div>
    </div>

    <div class="signature-area">
      <div style="font-size: 11px; color: #475569;">Ngày ${currentDate}</div>
      <div style="font-weight: bold; margin-top: 2px;">NGƯỜI NỘP THUẾ</div>
      <div style="font-size: 10px; color: #94a3b8; margin-top: 45px;">(Ký điện tử &amp; ghi rõ họ tên)</div>
      <div style="font-weight: bold; color: #046a4e; margin-top: 4px;">${fullName}</div>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Mở cửa sổ in / tải PDF bản giải trình quyết toán thuế chuẩn A4
 */
export function printSettlementReport(data: TaxSettlementExportData): void {
  const htmlContent = buildSettlementReportHtml(data);
  const printWindow = window.open('', '_blank', 'width=900,height=800');
  if (printWindow) {
    printWindow.document.open();
    printWindow.document.write(htmlContent);
    printWindow.document.close();
  } else {
    // Fallback nếu trình duyệt chặn popup
    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
  }
}

/**
 * Tạo file tải về trực tiếp Phiếu Giải trình Quyết toán dạng PDF/HTML chuẩn
 */
export function downloadSettlementReportHtml(data: TaxSettlementExportData, fileName: string): void {
  const htmlContent = buildSettlementReportHtml(data);
  const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', fileName.replace(/\.pdf$/i, '.html'));
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Khởi tạo phần tử Canvas chuẩn A4 (1240 x 1754 px @ 150 DPI) với nền trắng
 */
function createA4Canvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = 1240;
  canvas.height = 1754;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ Canvas 2D Context để xuất PDF');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 1240, 1754);
  return { canvas, ctx };
}

/**
 * Vẽ hộp bo góc với màu RGB/Hex thuần túy (không dính oklch)
 */
function drawRoundedBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  fillColor?: string,
  strokeColor?: string,
  lineWidth: number = 1
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
  if (fillColor) {
    ctx.fillStyle = fillColor;
    ctx.fill();
  }
  if (strokeColor) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Vẽ đoạn văn bản với tùy chọn font, màu sắc và căn lề an toàn cho tiếng Việt Unicode
 */
function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  options?: {
    font?: string;
    color?: string;
    align?: CanvasTextAlign;
    maxWidth?: number;
  }
): void {
  ctx.save();
  ctx.font = options?.font || '13px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = options?.color || '#0f172a';
  ctx.textAlign = options?.align || 'left';
  ctx.textBaseline = 'middle';
  if (options?.maxWidth) {
    ctx.fillText(text, x, y, options.maxWidth);
  } else {
    ctx.fillText(text, x, y);
  }
  ctx.restore();
}

/**
 * Vẽ đường kẻ ngang
 */
function drawLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string = '#cbd5e1',
  lineWidth: number = 1
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
  ctx.restore();
}

/**
 * Sinh danh sách các Canvas khổ A4 biểu diễn toàn bộ Phiếu giải trình số liệu quyết toán thuế
 * Không phụ thuộc html2canvas, không quét CSS DOM, hoàn toàn miễn nhiễm với lỗi oklch
 */
export function renderSettlementReportToCanvases(data: TaxSettlementExportData): HTMLCanvasElement[] {
  const { taxpayer, financial, incomeSources, dependents, findings } = data;
  const taxYear = financial.taxYear || new Date().getFullYear();
  const currentDate = new Date().toLocaleDateString('vi-VN');
  const canvases: HTMLCanvasElement[] = [];

  // ==========================================
  // TRANG 1: Thông tin NNT, Nguồn thu nhập, NPT
  // ==========================================
  const page1 = createA4Canvas();
  const ctx1 = page1.ctx;

  // Header Quốc hiệu & Tiêu ngữ
  drawText(ctx1, 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 620, 65, {
    font: 'bold 18px "Segoe UI", Arial, sans-serif',
    color: '#0f172a',
    align: 'center',
  });
  drawText(ctx1, 'Độc lập - Tự do - Hạnh phúc', 620, 92, {
    font: 'bold 15px "Segoe UI", Arial, sans-serif',
    color: '#0f172a',
    align: 'center',
  });
  drawLine(ctx1, 510, 106, 730, 106, '#64748b', 1.5);

  // Tiêu đề Báo cáo
  drawText(ctx1, 'PHIẾU TỔNG HỢP GIẢI TRÌNH QUYẾT TOÁN THUẾ TNCN', 620, 150, {
    font: 'bold 24px "Segoe UI", Arial, sans-serif',
    color: '#046a4e',
    align: 'center',
  });
  drawText(
    ctx1,
    `Kỳ tính thuế năm ${taxYear} (Kèm theo Tờ khai mẫu 02/QTT-TNCN theo TT 80/2021/TT-BTC)`,
    620,
    182,
    {
      font: 'italic 13px "Segoe UI", Arial, sans-serif',
      color: '#475569',
      align: 'center',
    }
  );
  drawText(
    ctx1,
    `Thời điểm xuất: ${currentDate} | Audit ID: ${data.auditRunId || 'THUTRA-SYSTEM'}`,
    620,
    205,
    {
      font: 'italic 12px "Segoe UI", Arial, sans-serif',
      color: '#64748b',
      align: 'center',
    }
  );

  // 1. Thông tin Người nộp thuế
  let curY = 230;
  drawRoundedBox(ctx1, 60, curY, 1120, 125, 8, '#f8fafc', '#cbd5e1', 1);
  drawText(ctx1, '1. THÔNG TIN NGƯỜI NỘP THUẾ (NNT)', 80, curY + 22, {
    font: 'bold 14px "Segoe UI", Arial, sans-serif',
    color: '#046a4e',
  });
  drawLine(ctx1, 80, curY + 36, 1160, curY + 36, '#e2e8f0', 1);

  drawText(ctx1, `Họ và tên: ${taxpayer.fullName?.trim() || ''}`, 80, curY + 58, {
    font: 'bold 13px "Segoe UI", Arial, sans-serif',
    color: '#0f172a',
  });
  drawText(ctx1, `Mã số thuế: ${taxpayer.mst?.trim() || ''}`, 640, curY + 58, {
    font: 'bold 13px "Segoe UI", Arial, sans-serif',
    color: '#0f172a',
  });

  drawText(ctx1, `Số CCCD/CMND: ${taxpayer.cccd?.trim() || ''}`, 80, curY + 84, {
    font: '13px "Segoe UI", Arial, sans-serif',
    color: '#334155',
  });
  const canvasContact = [taxpayer.phone?.trim(), taxpayer.email?.trim()].filter(Boolean).join(' - ');
  drawText(ctx1, `Số ĐT / Email: ${canvasContact}`, 640, curY + 84, {
    font: '13px "Segoe UI", Arial, sans-serif',
    color: '#334155',
  });

  drawText(
    ctx1,
    `Cơ quan thuế quyết toán: ${taxpayer.taxDepartmentName?.trim() || ''}`,
    80,
    curY + 108,
    {
      font: '13px "Segoe UI", Arial, sans-serif',
      color: '#334155',
    }
  );

  // 2. Bảng kê thu nhập và số thuế đã khấu trừ tại nguồn
  curY = 380;
  drawText(ctx1, '2. BẢNG KÊ THU NHẬP VÀ SỐ THUẾ ĐÃ KHẤU TRỪ TẠI NGUỒN', 60, curY, {
    font: 'bold 14px "Segoe UI", Arial, sans-serif',
    color: '#046a4e',
  });

  curY += 15;
  // Header Table
  drawRoundedBox(ctx1, 60, curY, 1120, 36, 4, '#f1f5f9', '#cbd5e1', 1);
  drawText(ctx1, 'STT', 85, curY + 18, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'center' });
  drawText(ctx1, 'Tổ chức chi trả thu nhập & MST', 130, curY + 18, { font: 'bold 12px "Segoe UI", Arial, sans-serif' });
  drawText(ctx1, 'Tổng thu nhập (VNĐ)', 720, curY + 18, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'right' });
  drawText(ctx1, 'Bảo hiểm (VNĐ)', 920, curY + 18, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'right' });
  drawText(ctx1, 'Thuế đã khấu trừ [36]', 1160, curY + 18, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'right', color: '#046a4e' });

  curY += 36;
  if (incomeSources.length === 0) {
    drawRoundedBox(ctx1, 60, curY, 1120, 36, 0, '#ffffff', '#e2e8f0', 1);
    drawText(ctx1, 'Không có dữ liệu nguồn thu nhập', 620, curY + 18, { font: 'italic 12px "Segoe UI", Arial, sans-serif', color: '#94a3b8', align: 'center' });
    curY += 36;
  } else {
    incomeSources.forEach((src, idx) => {
      drawRoundedBox(ctx1, 60, curY, 1120, 44, 0, idx % 2 === 0 ? '#ffffff' : '#f8fafc', '#e2e8f0', 1);
      drawText(ctx1, String(idx + 1), 85, curY + 22, { font: '12px "Segoe UI", Arial, sans-serif', align: 'center' });
      drawText(ctx1, cleanPayerName(src.payerName), 130, curY + 14, { font: 'bold 12px "Segoe UI", Arial, sans-serif', maxWidth: 450 });
      drawText(ctx1, `MST: ${src.payerMst || 'N/A'}`, 130, curY + 30, { font: '11px "Segoe UI", Arial, sans-serif', color: '#64748b' });
      drawText(ctx1, formatVndCurrency(src.totalTaxableIncome || src.totalIncomeGross), 720, curY + 22, { font: '12px "Segoe UI", Arial, sans-serif', align: 'right' });
      drawText(ctx1, formatVndCurrency(src.insuranceDeduction || 0), 920, curY + 22, { font: '12px "Segoe UI", Arial, sans-serif', align: 'right' });
      drawText(ctx1, formatVndCurrency(src.taxWithheld || 0), 1160, curY + 22, { font: 'bold 12px "Segoe UI", Arial, sans-serif', color: '#046a4e', align: 'right' });
      curY += 44;
    });
  }

  // Row Tổng cộng Thu nhập
  drawRoundedBox(ctx1, 60, curY, 1120, 38, 0, '#f1f5f9', '#cbd5e1', 1);
  drawText(ctx1, 'TỔNG CỘNG THU NHẬP:', 130, curY + 19, { font: 'bold 12px "Segoe UI", Arial, sans-serif', color: '#0f172a' });
  drawText(ctx1, formatVndCurrency(financial.grossIncome), 720, curY + 19, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'right', color: '#0f172a' });
  drawText(ctx1, formatVndCurrency(financial.insuranceDeduction), 920, curY + 19, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'right', color: '#0f172a' });
  drawText(ctx1, formatVndCurrency(financial.taxDeducted), 1160, curY + 19, { font: 'bold 13px "Segoe UI", Arial, sans-serif', align: 'right', color: '#046a4e' });
  curY += 55;

  // 3. Danh sách người phụ thuộc đăng ký giảm trừ
  drawText(ctx1, '3. DANH SÁCH NGƯỜI PHỤ THUỘC ĐĂNG KÝ GIẢM TRỪ GIA CẢNH', 60, curY, {
    font: 'bold 14px "Segoe UI", Arial, sans-serif',
    color: '#046a4e',
  });

  curY += 15;
  drawRoundedBox(ctx1, 60, curY, 1120, 36, 4, '#f1f5f9', '#cbd5e1', 1);
  drawText(ctx1, 'STT', 85, curY + 18, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'center' });
  drawText(ctx1, 'Họ và tên người phụ thuộc', 130, curY + 18, { font: 'bold 12px "Segoe UI", Arial, sans-serif' });
  drawText(ctx1, 'CCCD / MST', 550, curY + 18, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'center' });
  drawText(ctx1, 'Mối quan hệ', 760, curY + 18, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'center' });
  drawText(ctx1, 'Thời gian áp dụng', 970, curY + 18, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'center' });
  drawText(ctx1, 'Số tháng', 1130, curY + 18, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'center' });

  curY += 36;
  if (dependents.length === 0) {
    drawRoundedBox(ctx1, 60, curY, 1120, 36, 0, '#ffffff', '#e2e8f0', 1);
    drawText(ctx1, 'Không đăng ký người phụ thuộc trong kỳ quyết toán', 620, curY + 18, { font: 'italic 12px "Segoe UI", Arial, sans-serif', color: '#94a3b8', align: 'center' });
    curY += 36;
  } else {
    dependents.forEach((dep, idx) => {
      drawRoundedBox(ctx1, 60, curY, 1120, 38, 0, idx % 2 === 0 ? '#ffffff' : '#f8fafc', '#e2e8f0', 1);
      drawText(ctx1, String(idx + 1), 85, curY + 19, { font: '12px "Segoe UI", Arial, sans-serif', align: 'center' });
      drawText(ctx1, dep.fullName, 130, curY + 19, { font: 'bold 12px "Segoe UI", Arial, sans-serif' });
      drawText(ctx1, dep.cccd || dep.mst || 'N/A', 550, curY + 19, { font: '12px "Segoe UI", Arial, sans-serif', align: 'center' });
      drawText(ctx1, dep.relationTitle || dep.relationType, 760, curY + 19, { font: '12px "Segoe UI", Arial, sans-serif', align: 'center' });
      drawText(ctx1, `${dep.startMonth || `${taxYear}-01`} - ${dep.endMonth || `${taxYear}-12`}`, 970, curY + 19, { font: '12px "Segoe UI", Arial, sans-serif', align: 'center' });
      drawText(ctx1, `${Math.min(12, Math.max(0, Math.round(Number(dep.monthsApplied ?? 0))))} tháng`, 1130, curY + 19, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'center' });
      curY += 38;
    });
  }

  // Footer Trang 1
  drawText(ctx1, 'Trang 1/2 - Hệ thống Kiểm toán & Thẩm tra Quyết toán Thuế ThuTra TNCN', 620, 1715, {
    font: '11px "Segoe UI", Arial, sans-serif',
    color: '#94a3b8',
    align: 'center',
  });
  canvases.push(page1.canvas);

  // ==========================================
  // TRANG 2: Biểu thuế 7 bậc, Kết luận & Thẩm tra
  // ==========================================
  const page2 = createA4Canvas();
  const ctx2 = page2.ctx;

  // Header Trang 2
  drawText(ctx2, `PHIẾU TỔNG HỢP GIẢI TRÌNH QUYẾT TOÁN THUẾ TNCN - NĂM ${taxYear} (Trang 2)`, 620, 50, {
    font: 'bold 13px "Segoe UI", Arial, sans-serif',
    color: '#046a4e',
    align: 'center',
  });
  drawLine(ctx2, 60, 68, 1180, 68, '#cbd5e1', 1);

  const bracketTotalCount = financial.bracketDetails?.length || (taxYear <= 2025 ? 7 : 5);
  curY = 95;
  drawText(ctx2, `4. TỔNG HỢP NGHĨA VỤ THUẾ & BIỂU THUẾ LŨY TIẾN TỪNG PHẦN ${bracketTotalCount} BẬC`, 60, curY, {
    font: 'bold 14px "Segoe UI", Arial, sans-serif',
    color: '#046a4e',
  });

  curY += 15;
  drawRoundedBox(ctx2, 60, curY, 1120, 75, 6, '#f8fafc', '#cbd5e1', 1);
  drawText(ctx2, `[22] Tổng thu nhập chịu thuế: ${formatVndCurrency(financial.grossIncome)}`, 80, curY + 22, { font: '12px "Segoe UI", Arial, sans-serif' });
  drawText(ctx2, `[27] Giảm trừ bản thân (12 tháng): ${formatVndCurrency(financial.personalDeduction)}`, 440, curY + 22, { font: '12px "Segoe UI", Arial, sans-serif' });
  drawText(ctx2, `[28] Giảm trừ người phụ thuộc: ${formatVndCurrency(financial.dependentDeduction)}`, 820, curY + 22, { font: '12px "Segoe UI", Arial, sans-serif' });

  drawText(ctx2, `[30] Giảm trừ bảo hiểm bắt buộc: ${formatVndCurrency(financial.insuranceDeduction)}`, 80, curY + 52, { font: '12px "Segoe UI", Arial, sans-serif' });
  drawText(ctx2, `[31] THU NHẬP TÍNH THUẾ (TNTT): ${formatVndCurrency(financial.taxableIncome)}`, 440, curY + 52, { font: 'bold 13px "Segoe UI", Arial, sans-serif', color: '#046a4e' });

  // Bảng 7 Bậc thuế
  curY += 88;
  drawRoundedBox(ctx2, 60, curY, 1120, 32, 4, '#f1f5f9', '#cbd5e1', 1);
  drawText(ctx2, 'Bậc', 100, curY + 16, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'center' });
  drawText(ctx2, 'Thu nhập tính thuế/tháng', 200, curY + 16, { font: 'bold 12px "Segoe UI", Arial, sans-serif' });
  drawText(ctx2, 'TNTT trong bậc/năm (VNĐ)', 620, curY + 16, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'right' });
  drawText(ctx2, 'Thuế suất', 800, curY + 16, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'center' });
  drawText(ctx2, 'Thuế phát sinh (VNĐ)', 1160, curY + 16, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'right' });

  curY += 32;
  (financial.bracketDetails || []).forEach((b) => {
    drawRoundedBox(ctx2, 60, curY, 1120, 26, 0, b.bracket % 2 === 0 ? '#f8fafc' : '#ffffff', '#e2e8f0', 1);
    drawText(ctx2, `Bậc ${b.bracket}`, 100, curY + 13, { font: '12px "Segoe UI", Arial, sans-serif', align: 'center' });
    drawText(ctx2, b.monthlyRange, 200, curY + 13, { font: '12px "Segoe UI", Arial, sans-serif' });
    drawText(ctx2, formatVndCurrency(b.taxableAmountInBracket), 620, curY + 13, { font: '12px "Segoe UI", Arial, sans-serif', align: 'right' });
    drawText(ctx2, `${b.rate}%`, 800, curY + 13, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'center' });
    drawText(ctx2, formatVndCurrency(b.taxAmount), 1160, curY + 13, { font: 'bold 12px "Segoe UI", Arial, sans-serif', align: 'right' });
    curY += 26;
  });

  // Hàng tổng thuế phát sinh [32]
  drawRoundedBox(ctx2, 60, curY, 1120, 34, 0, '#f1f5f9', '#cbd5e1', 1);
  drawText(ctx2, 'TỔNG THUẾ TNCN PHÁT SINH TRONG NĂM ([32]):', 200, curY + 17, { font: 'bold 12px "Segoe UI", Arial, sans-serif', color: '#0f172a' });
  drawText(ctx2, formatVndCurrency(financial.taxLiability), 1160, curY + 17, { font: 'bold 13px "Segoe UI", Arial, sans-serif', color: '#046a4e', align: 'right' });
  curY += 50;

  // 5. Khung Kết luận Nghĩa vụ Quyết toán Thuế
  const obligation = resolveTaxSettlement({
    taxLiability: financial.taxLiability,
    taxDeducted: financial.taxDeducted,
    isExemptUnder50k: financial.isExemptUnder50k,
  });
  const isRefund = obligation.status === 'refund';
  if (isRefund) {
    drawRoundedBox(ctx2, 60, curY, 1120, 95, 8, '#f0fdf4', '#16a34a', 2);
    drawText(ctx2, `KẾT LUẬN NGHĨA VỤ THUẾ NĂM ${taxYear}: ĐƯỢC HOÀN LẠI`, 620, curY + 24, {
      font: 'bold 15px "Segoe UI", Arial, sans-serif',
      color: '#15803d',
      align: 'center',
    });
    drawText(ctx2, formatVndCurrency(obligation.taxRefund), 620, curY + 54, {
      font: 'bold 24px "Segoe UI", Arial, sans-serif',
      color: '#046a4e',
      align: 'center',
    });
    drawText(ctx2, '(Chỉ tiêu [44] trên Tờ khai 02/QTT-TNCN - Đủ điều kiện nhận hoàn thuế trực tiếp vào tài khoản ngân hàng)', 620, curY + 80, {
      font: 'italic 12px "Segoe UI", Arial, sans-serif',
      color: '#166534',
      align: 'center',
    });
  } else if (obligation.status === 'exempt') {
    drawRoundedBox(ctx2, 60, curY, 1120, 95, 8, '#eff6ff', '#2563eb', 2);
    drawText(ctx2, `KẾT LUẬN NGHĨA VỤ THUẾ NĂM ${taxYear}: ĐƯỢC MIỄN NỘP THÊM`, 620, curY + 24, {
      font: 'bold 15px "Segoe UI", Arial, sans-serif',
      color: '#1d4ed8',
      align: 'center',
    });
    drawText(ctx2, `0 đ (Miễn nộp số thuế ${formatVndCurrency(obligation.exemptTaxAmount)} theo ${taxYear <= 2025 ? 'Nghị định 126/2020/NĐ-CP' : 'Luật Quản lý thuế hiện hành'})`, 620, curY + 54, {
      font: 'bold 20px "Segoe UI", Arial, sans-serif',
      color: '#1e40af',
      align: 'center',
    });
    drawText(
      ctx2,
      `(Số thuế phát sinh từ 1 đ đến ${formatVndCurrency(financial.exemptionThreshold ?? 50000)} được miễn nộp thêm và được miễn nộp hồ sơ quyết toán)`,
      620,
      curY + 80,
      {
      font: 'italic 12px "Segoe UI", Arial, sans-serif',
      color: '#1e3a8a',
      align: 'center',
    });
  } else if (obligation.status === 'payable') {
    drawRoundedBox(ctx2, 60, curY, 1120, 95, 8, '#fef2f2', '#dc2626', 2);
    drawText(ctx2, `KẾT LUẬN NGHĨA VỤ THUẾ NĂM ${taxYear}: PHẢI NỘP THÊM`, 620, curY + 24, {
      font: 'bold 15px "Segoe UI", Arial, sans-serif',
      color: '#b91c1c',
      align: 'center',
    });
    drawText(ctx2, formatVndCurrency(obligation.taxPayable), 620, curY + 54, {
      font: 'bold 24px "Segoe UI", Arial, sans-serif',
      color: '#dc2626',
      align: 'center',
    });
    drawText(ctx2, '(Chỉ tiêu [47] trên Tờ khai 02/QTT-TNCN - Nộp tiền vào Ngân sách Nhà nước trước ngày 30/04)', 620, curY + 80, {
      font: 'italic 12px "Segoe UI", Arial, sans-serif',
      color: '#991b1b',
      align: 'center',
    });
  } else {
    drawRoundedBox(ctx2, 60, curY, 1120, 75, 8, '#f8fafc', '#64748b', 1.5);
    drawText(ctx2, `KẾT LUẬN NGHĨA VỤ THUẾ: ĐÃ HOÀN TẤT`, 620, curY + 25, {
      font: 'bold 15px "Segoe UI", Arial, sans-serif',
      color: '#334155',
      align: 'center',
    });
    drawText(ctx2, '0 đ (Số thuế phát sinh đúng bằng số thuế đã tạm khấu trừ)', 620, curY + 52, {
      font: 'bold 18px "Segoe UI", Arial, sans-serif',
      color: '#475569',
      align: 'center',
    });
  }
  curY += 115;

  drawText(ctx2, '5. KẾT QUẢ THẨM TRA 15 QUY TẮC KIỂM TOÁN THUẾ (RULE ENGINE)', 60, curY, {
    font: 'bold 14px "Segoe UI", Arial, sans-serif',
    color: '#046a4e',
  });

  curY += 15;
  const findingItems = findings || [];
  let activeCtx = ctx2;
  let extraPage: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null = null;
  if (findingItems.length === 0) {
    drawRoundedBox(activeCtx, 60, curY, 1120, 36, 4, '#f0fdf4', '#86efac', 1);
    drawText(activeCtx, '✓ Hồ sơ đã được thẩm tra tự động qua Bộ quy tắc ThuTra TNCN (Không phát hiện trùng lặp hay sai lệch số liệu).', 80, curY + 18, {
      font: 'bold 12px "Segoe UI", Arial, sans-serif',
      color: '#16a34a',
    });
    curY += 45;
  } else {
    findingItems.forEach((f) => {
      if (curY + 42 > 1640 && !extraPage) {
        extraPage = createA4Canvas();
        activeCtx = extraPage.ctx;
        drawText(activeCtx, `PHIẾU TỔNG HỢP GIẢI TRÌNH QUYẾT TOÁN THUẾ TNCN - NĂM ${taxYear} (Trang 3)`, 620, 50, {
          font: 'bold 13px "Segoe UI", Arial, sans-serif',
          color: '#046a4e',
          align: 'center',
        });
        drawLine(activeCtx, 60, 68, 1180, 68, '#cbd5e1', 1);
        curY = 95;
      }
      const isPass = f.status === 'PASSED';
      const boxColor = isPass ? '#f0fdf4' : f.severity === 'CRITICAL' ? '#fef2f2' : '#fffbeb';
      const strokeColor = isPass ? '#86efac' : f.severity === 'CRITICAL' ? '#fca5a5' : '#fde68a';
      const textColor = isPass ? '#166534' : f.severity === 'CRITICAL' ? '#991b1b' : '#92400e';
      const tagText = isPass ? '[ĐẠT]' : f.severity === 'CRITICAL' ? '[RỦI RO CAO]' : '[LƯU Ý]';

      drawRoundedBox(activeCtx, 60, curY, 1120, 38, 4, boxColor, strokeColor, 1);
      drawText(activeCtx, `${tagText} ${f.ruleCode}: ${f.ruleName}`, 80, curY + 13, {
        font: 'bold 11.5px "Segoe UI", Arial, sans-serif',
        color: textColor,
      });
      drawText(activeCtx, f.message, 80, curY + 28, {
        font: '10.5px "Segoe UI", Arial, sans-serif',
        color: '#334155',
        maxWidth: 1080,
      });
      curY += 42;
    });
  }

  let stampCtx = activeCtx;
  if (curY + 180 > 1680) {
    if (!extraPage) {
      extraPage = createA4Canvas();
      stampCtx = extraPage.ctx;
      drawText(stampCtx, `PHIẾU TỔNG HỢP GIẢI TRÌNH QUYẾT TOÁN THUẾ TNCN - NĂM ${taxYear} (Trang 3)`, 620, 50, {
        font: 'bold 13px "Segoe UI", Arial, sans-serif',
        color: '#046a4e',
        align: 'center',
      });
      drawLine(stampCtx, 60, 68, 1180, 68, '#cbd5e1', 1);
      curY = 110;
    }
  }
  const stampY = Math.max(curY + 30, 1420);
  drawRoundedBox(stampCtx, 100, stampY, 320, 110, 8, '#f0fdf4', '#046a4e', 2);
  drawText(stampCtx, 'HỆ THỐNG THUTRA TNCN', 260, stampY + 28, {
    font: 'bold 14px "Segoe UI", Arial, sans-serif',
    color: '#046a4e',
    align: 'center',
  });
  drawText(stampCtx, '✓ ĐÃ THẨM TRA TOÀN VẸN', 260, stampY + 54, {
    font: 'bold 13px "Segoe UI", Arial, sans-serif',
    color: '#046a4e',
    align: 'center',
  });
  drawText(stampCtx, `Audit: ${data.auditRunId || 'THUTRA-SYSTEM'}`, 260, stampY + 80, {
    font: '11px "Segoe UI", Arial, sans-serif',
    color: '#065f46',
    align: 'center',
  });
  drawText(stampCtx, 'Chứng thực đối soát tự động', 260, stampY + 122, {
    font: 'italic 11px "Segoe UI", Arial, sans-serif',
    color: '#64748b',
    align: 'center',
  });

  drawText(stampCtx, `Ngày ${currentDate}`, 980, stampY + 15, {
    font: 'italic 12px "Segoe UI", Arial, sans-serif',
    color: '#475569',
    align: 'center',
  });
  drawText(stampCtx, 'NGƯỜI NỘP THUẾ', 980, stampY + 38, {
    font: 'bold 14px "Segoe UI", Arial, sans-serif',
    color: '#0f172a',
    align: 'center',
  });
  drawText(stampCtx, '(Ký điện tử & ghi rõ họ tên)', 980, stampY + 95, {
    font: 'italic 11px "Segoe UI", Arial, sans-serif',
    color: '#94a3b8',
    align: 'center',
  });
  drawText(stampCtx, taxpayer.fullName?.trim() || '', 980, stampY + 120, {
    font: 'bold 15px "Segoe UI", Arial, sans-serif',
    color: '#046a4e',
    align: 'center',
  });

  const totalPages = extraPage ? 3 : 2;
  drawText(ctx2, `Trang 2/${totalPages} - Hệ thống Kiểm toán & Thẩm tra Quyết toán Thuế ThuTra TNCN`, 620, 1715, {
    font: '11px "Segoe UI", Arial, sans-serif',
    color: '#94a3b8',
    align: 'center',
  });
  canvases.push(page2.canvas);
  if (extraPage) {
    drawText(extraPage.ctx, `Trang 3/3 - Hệ thống Kiểm toán & Thẩm tra Quyết toán Thuế ThuTra TNCN`, 620, 1715, {
      font: '11px "Segoe UI", Arial, sans-serif',
      color: '#94a3b8',
      align: 'center',
    });
    canvases.push(extraPage.canvas);
  }

  return canvases;
}

/**
 * Xuất trực tiếp tệp PDF thật (.pdf) chuẩn A4 sử dụng jsPDF kết hợp Canvas 2D thuần
 * - Giữ nguyên 100% tiếng Việt có dấu
 * - Bố cục 2 trang A4 chuẩn văn bản quyết toán thuế
 * - Hoàn toàn không phụ thuộc html2canvas, không quét DOM, loại bỏ triệt để lỗi oklch
 */
export async function downloadSettlementPdfFile(
  data: TaxSettlementExportData,
  fileName?: string
): Promise<void> {
  const targetFileName = fileName || getSettlementPdfFileName(data.taxpayer, data.financial.taxYear);

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  try {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const canvases = renderSettlementReportToCanvases(data);

    canvases.forEach((canvas, index) => {
      if (index > 0) {
        doc.addPage();
      }
      const imgData = canvas.toDataURL('image/jpeg', 0.95);
      doc.addImage(imgData, 'JPEG', 0, 0, 210, 297);
    });

    doc.save(targetFileName);
  } catch (error: unknown) {
    console.warn('Lỗi khi xuất PDF trực tiếp bằng Canvas jsPDF:', error);
    // Fallback dự phòng: tải file HTML bản lưu nếu trình duyệt từ chối tạo blob canvas
    try {
      downloadSettlementReportHtml(data, targetFileName);
    } catch {
      // bỏ qua fallback error
    }
    throw new Error(
      error instanceof Error ? error.message : 'Lỗi không xác định khi tạo tệp PDF quyết toán'
    );
  }
}
