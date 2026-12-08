// ==============================================================================
// Dịch vụ OCR / Bóc tách Dữ liệu Thu nhập từ Payslip & Chứng từ Khấu trừ
// Hệ thống: ThuTra TNCN
// ==============================================================================

import { ValidationError } from '../errors/app-error';

export interface ParsedPayslipResult {
  payerName: string;
  payerMst: string;
  category: 'salary_contract' | 'freelance_10pct';
  grossIncome: number;
  taxWithheld: number;
  insuranceDeduction: number;
  workingMonths: number;
  taxYear: number;
  confidenceScore: number;
  matchedFields: string[];
}

function parseVietnameseMoney(raw: string): number {
  const digits = raw.replace(/[^\d]/g, '');
  return digits ? parseInt(digits, 10) : 0;
}

export class OcrParserService {
  /**
   * Trích xuất thông tin thu nhập có cấu trúc từ nội dung text email payslip / chứng từ
   */
  public parsePayslipText(rawText: string): ParsedPayslipResult {
    const text = (rawText || '').trim();
    if (text.length < 10) {
      throw new ValidationError('Nội dung payslip/chứng từ quá ngắn để bóc tách.');
    }

    const matchedFields: string[] = [];

    // 1. Tên đơn vị chi trả
    const companyMatch = text.match(/(?:công ty|đơn vị|tổ chức|company|payer)\s*[:\-]?\s*([^\n\r,;]{4,100})/i);
    const payerName = companyMatch ? companyMatch[1].trim() : 'Đơn vị chi trả (từ Payslip)';
    if (companyMatch) matchedFields.push('payerName');

    // 2. Mã số thuế (10 số hoặc 10-3 số)
    const mstMatch = text.match(/(?:mst|mã số thuế|tax\s*code)\s*[:\-]?\s*(\d{10}(?:-\d{3})?)/i) || text.match(/\b(\d{10})\b/);
    const payerMst = mstMatch ? mstMatch[1] : '';
    if (mstMatch) matchedFields.push('payerMst');

    // 3. Tổng thu nhập / Lương gộp
    const grossMatch = text.match(/(?:tổng thu nhập|thu nhập chịu thuế|lương gộp|gross|tổng lương|income)\s*[:\-]?\s*([\d.,]+)\s*(?:đ|vnđ|vnd)?/i);
    const grossIncome = grossMatch ? parseVietnameseMoney(grossMatch[1]) : 0;
    if (grossIncome > 0) matchedFields.push('grossIncome');

    // 4. Thuế TNCN đã khấu trừ
    const taxMatch = text.match(/(?:thuế tncn đã khấu trừ|thuế đã khấu trừ|khấu trừ thuế|thuế tncn|tax withheld|thuế)\s*[:-]?\s*([\d.,]+)\s*(?:đ|vnđ|vnd)?/i);
    const taxWithheld = taxMatch ? parseVietnameseMoney(taxMatch[1]) : 0;
    if (taxMatch) matchedFields.push('taxWithheld');

    // 5. Bảo hiểm bắt buộc (BHXH/BHYT/BHTN)
    const insMatch = text.match(/(?:bảo hiểm|bhxh|bhyt|bhtn|insurance)\s*[:\-]?\s*([\d.,]+)\s*(?:đ|vnđ|vnd)?/i);
    const insuranceDeduction = insMatch ? parseVietnameseMoney(insMatch[1]) : 0;
    if (insMatch) matchedFields.push('insuranceDeduction');

    // 6. Số tháng làm việc & Năm quyết toán
    const monthsMatch = text.match(/(\d{1,2})\s*(?:tháng|months?)/i);
    const workingMonths = monthsMatch ? Math.min(12, Math.max(1, parseInt(monthsMatch[1], 10))) : 12;
    if (monthsMatch) matchedFields.push('workingMonths');

    const yearMatch = text.match(/\b(202[0-9])\b/);
    const taxYear = yearMatch ? parseInt(yearMatch[1], 10) : new Date().getFullYear() - 1;

    // Phân loại tự động: nếu nhắc 10% hoặc vãng lai/freelance -> freelance_10pct
    const isFreelance = /(?:vãng lai|freelance|10%|thù lao|dịch vụ)/i.test(text);
    const category = isFreelance ? 'freelance_10pct' : 'salary_contract';

    const confidenceScore = Math.min(99, Math.round((matchedFields.length / 5) * 85 + 14));

    return {
      payerName,
      payerMst,
      category,
      grossIncome,
      taxWithheld,
      insuranceDeduction,
      workingMonths,
      taxYear,
      confidenceScore,
      matchedFields,
    };
  }
}

export const ocrParserService = new OcrParserService();
