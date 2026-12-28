// ==============================================================================
// Dịch vụ Bóc tách OCR AI Đa tầng (e-ChungTu / AI OCR Engine)
// Hệ thống: ThuTra TNCN - Nâng cấp Pipeline AI Bóc tách Chứng từ Thuế
// ==============================================================================

import path from 'path';
import fs from 'fs';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { env } from '../config/env.config';
import { DocumentType, ExtractedOcrData, ExtractedTaxpayerInfo } from '../types/document.types';

/**
 * Giao diện trừu tượng cho OCR Engine (Adapter Pattern)
 */
export interface IOcrEngine {
  extractData(
    filePath: string,
    originalFileName: string,
    mimeType: string,
    docType: DocumentType
  ): Promise<ExtractedOcrData>;
}

/**
 * Mock OCR Engine thông minh:
 * - Nhận diện mẫu chứng từ khấu trừ thuế TNCN điện tử theo chuẩn Nghị định 123/2020/NĐ-CP & Thông tư 78/2021/TT-BTC
 * - Bóc tách MST đơn vị chi trả, Tên doanh nghiệp, Số chứng từ, Tổng thu nhập, Số thuế đã khấu trừ
 * - Tự động tính toán điểm tin cậy `confidence_score` (0.00 -> 1.00)
 */
export class MockOcrEngine implements IOcrEngine {
  public async extractData(
    _filePath: string,
    originalFileName: string,
    _mimeType: string,
    _docType: DocumentType
  ): Promise<ExtractedOcrData> {
    return {
      tax_code_issuer: '',
      issuer_name: '',
      document_number: '',
      serial_number: undefined,
      gross_income: 0,
      tax_deducted: 0,
      insurance_deducted: undefined,
      tax_year: new Date().getFullYear(),
      confidence_score: 0,
      needs_manual_review: true,
      is_fallback: true,
      extraction_tier: 'fallback_mock',
      fallback_reason: `Không thể tự động bóc tách dữ liệu từ tệp "${originalFileName}". Vui lòng xem chứng từ gốc và tự nhập số liệu đối soát thủ công.`,
      validation_warnings: [
        'Chưa bóc tách được dữ liệu tự động từ chứng từ. Vui lòng kiểm tra tệp gốc và tự nhập thông tin.',
      ],
      raw_text: '',
    };
  }
}

export class GeminiOcrEngine implements IOcrEngine {
  constructor() {}

  /**
   * Helper: Chuẩn hóa chuỗi số tiền tệ Việt Nam thành dạng số nguyên (VNĐ)
   */
  private parseCurrencyString(val: string | number | undefined | null): number {
    if (val === undefined || val === null) return 0;
    if (typeof val === 'number') return isNaN(val) ? 0 : Math.round(val);

    const str = String(val).trim();
    if (!str) return 0;

    // Loại bỏ các chữ cái, ký hiệu tiền tệ
    const cleaned = str.replace(/[^\d,\.]/g, '').trim();
    if (!cleaned) return 0;

    // Định dạng phổ biến: 180.000.000 hoặc 180,000,000
    if (cleaned.includes('.') && !cleaned.includes(',')) {
      const parts = cleaned.split('.');
      if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
        return parseInt(cleaned.replace(/\./g, ''), 10) || 0;
      }
      return Math.round(parseFloat(cleaned)) || 0;
    } else if (cleaned.includes(',') && !cleaned.includes('.')) {
      const parts = cleaned.split(',');
      if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
        return parseInt(cleaned.replace(/,/g, ''), 10) || 0;
      }
      return Math.round(parseFloat(cleaned)) || 0;
    } else if (cleaned.includes('.') && cleaned.includes(',')) {
      const lastDot = cleaned.lastIndexOf('.');
      const lastComma = cleaned.lastIndexOf(',');
      if (lastDot < lastComma) {
        return Math.round(parseFloat(cleaned.replace(/\./g, '').replace(',', '.'))) || 0;
      } else {
        return Math.round(parseFloat(cleaned.replace(/,/g, ''))) || 0;
      }
    }

    return parseInt(cleaned, 10) || 0;
  }

  /**
   * Tầng 1: Trích xuất nhanh từ lớp văn bản PDF có sẵn (Digital PDF Parsing)
   */
  public sanitizeTaxCode(raw: string | undefined | null): string {
    if (!raw) return '';
    const cleaned = String(raw).replace(/[^0-9-]/g, '').trim();
    return /^[0-9]{10}(?:-[0-9]{3})?$/.test(cleaned) ? cleaned : '';
  }

  public sanitizeIssuerName(raw: string | undefined | null): string {
    if (!raw) return '';
    let value = String(raw).replace(/\s+/g, ' ').trim();
    value = value
      .replace(/^[\[\(]?\d{1,2}[\]\)]?\s*/g, '')
      .replace(/^([\/\\:\-•,;.]+\s*)+/g, '')
      .trim();

    const labelPrefixPattern = /^(?:(?:tên\s+)?(?:tổ chức|đơn vị|doanh nghiệp|cơ quan|bên)\s*(?:trả thu nhập|chi trả thu nhập|chi trả|trả lương|khấu trừ)?\s*[:\.\-\/]+|(?:tên tổ chức trả thu nhập|tổ chức trả thu nhập|tổ chức chi trả thu nhập|đơn vị chi trả thu nhập|đơn vị chi trả|tên tổ chức|tên đơn vị)\s*[:\.\-\/]*)\s*/i;

    let prev = '';
    while (value && value !== prev) {
      prev = value;
      value = value.replace(labelPrefixPattern, '').replace(/^[:\-\/\.•,;\s]+/, '').trim();
    }

    if (!value || /[:：]$/.test(value)) {
      return '';
    }

    const lower = value.toLowerCase();
    const junkPhrases = [
      'để đối chiếu',
      'không bị nhầm',
      'nhầm với nnt',
      'chứng từ để đối chiếu',
      'thông tin người nộp thuế',
      'chứng từ khấu trừ thuế',
      'mẫu số',
      'ký hiệu',
    ];
    const hasOrgKeyword = /(?:công ty|tập đoàn|tổng công ty|ngân hàng|chi nhánh|trung tâm|bệnh viện|trường|viện|ubnd|hợp tác xã|tnhh|cổ phần)/i.test(value);
    if (!hasOrgKeyword && junkPhrases.some((p) => lower.includes(p))) {
      return '';
    }

    const alphaChars = value.replace(/[^a-zA-ZÀ-ỹ]/g, '');
    if (alphaChars.length < 4) {
      return '';
    }

    return value;
  }

  private extractFromXmlText(xmlText: string, originalFileName: string, docType: DocumentType): ExtractedOcrData | null {
    if (!xmlText || !xmlText.includes('<')) return null;
    const readTag = (tags: string[]): string => {
      for (const tag of tags) {
        const m = xmlText.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
        if (m && m[1]) {
          const val = m[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim();
          if (val) return val;
        }
      }
      return '';
    };

    const issuerName = this.sanitizeIssuerName(readTag(['tenTCTTN', 'tenToChucTraThuNhap', 'tenDonViChiTra', 'tenNNT', 'IssuerName']));
    const taxCodeIssuer = this.sanitizeTaxCode(readTag(['mstTCTTN', 'mstToChucTraThuNhap', 'mstDonVi', 'MST', 'TaxCode']));
    const documentNumber = readTag(['soChungTu', 'SoCT', 'DocumentNumber', 'soHoaDon']);
    const serialNumber = readTag(['kyHieu', 'mauSo', 'KyHieu', 'Serial']);
    const grossIncome = this.parseCurrencyString(readTag(['tongThuNhapChiuThue', 'thuNhapChiuThue', 'GrossIncome', 'tongTNCT']));
    const taxDeducted = this.parseCurrencyString(readTag(['soThueDaKhauTru', 'thueDaKhauTru', 'TaxDeducted', 'tienThue']));
    const insuranceDeducted = this.parseCurrencyString(readTag(['tienBaoHiem', 'baoHiemBatBuoc', 'InsuranceDeducted']));
    const yearRaw = readTag(['nam', 'kyTinhThue', 'TaxYear']);
    const yearMatch = yearRaw.match(/\b(202[0-9])\b/) || originalFileName.match(/\b(202[0-9])\b/);
    const taxYear = yearMatch ? parseInt(yearMatch[1], 10) : new Date().getFullYear();

    if (grossIncome > 0 || (issuerName && taxCodeIssuer)) {
      const rawXmlData: ExtractedOcrData = {
        tax_code_issuer: taxCodeIssuer,
        issuer_name: issuerName,
        document_number: documentNumber || `XML/${taxYear}/${Math.floor(1000 + Math.random() * 9000)}`,
        serial_number: serialNumber || undefined,
        gross_income: grossIncome,
        tax_deducted: taxDeducted,
        insurance_deducted: insuranceDeducted,
        employee_name: readTag(['tenCaNhan', 'hoTenNNT', 'tenNguoiNopThue']) || undefined,
        employee_tax_code: this.sanitizeTaxCode(readTag(['mstCaNhan', 'mstNNT'])) || undefined,
        employee_cccd: readTag(['soCCCD', 'cccd', 'cmnd']) || undefined,
        employee_address: readTag(['diaChiNNT', 'diaChiCaNhan']) || undefined,
        tax_year: taxYear,
        confidence_score: 0.99,
        needs_manual_review: false,
        raw_text: xmlText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500),
        extraction_tier: 'pdf_text',
        is_fallback: false,
      };
      return this.validateExtractedDocument(rawXmlData);
    }

    const plainText = xmlText.replace(/<[^>]+>/g, '\n').replace(/\s+\n/g, '\n').trim();
    return this.extractFromText(plainText, originalFileName, docType);
  }

  private extractFromText(text: string, originalFileName: string, docType: DocumentType): ExtractedOcrData | null {
    if (!text || text.trim().length < 40) return null;

    const normalized = text.replace(/\r/g, '\n');

    const mstMatch = normalized.match(/(?:mã số thuế|mst|tax code|mã st)\s*[:\.]?\s*([0-9]{10}(?:-[0-9]{3})?)/i)
      || normalized.match(/\b([0-9]{10}(?:-[0-9]{3})?)\b/);
    const taxCodeIssuer = this.sanitizeTaxCode(mstMatch ? mstMatch[1] : '');

    const orgLabelMatch = normalized.match(/(?:tên tổ chức trả thu nhập|tổ chức trả thu nhập|tổ chức chi trả(?:\s*thu nhập)?|đơn vị chi trả(?:\s*thu nhập)?|tên tổ chức)\s*[:\.]\s*([^\n\r]+)/i);
    let issuerName = this.sanitizeIssuerName(orgLabelMatch ? orgLabelMatch[1] : '');
    if (!issuerName) {
      const companyLineMatch = normalized.match(/((?:công ty\s+(?:cổ phần|tnhh|trách nhiệm hữu hạn|tư nhân|dịch vụ)|tập đoàn|tổng công ty|ngân hàng)[^\n\r]{2,})/i);
      issuerName = this.sanitizeIssuerName(companyLineMatch ? companyLineMatch[1] : '');
    }

    // 3. Trích xuất Số chứng từ & Ký hiệu (Chống bắt nhầm nhãn Mẫu số)
    const docNumMatch = normalized.match(/(?:số chứng từ|ký hiệu số|doc number|no)\s*[:\.]?\s*([A-Za-z0-9\/\-_]+)/i)
      || normalized.match(/(?<!mẫu\s*)\bsố\s*[:\.]?\s*([A-Za-z0-9\/\-_]+)/i);
    const serialMatch = normalized.match(/(?:ký hiệu|kí hiệu|seri|mẫu số)\s*[:\.]?\s*([A-Za-z0-9\/\-_]+)/i);
    const documentNumber = docNumMatch ? docNumMatch[1].trim() : '';
    const serialNumber = serialMatch ? serialMatch[1].trim() : '';

    // 4. Trích xuất Thu nhập chịu thuế
    const incomeMatch = normalized.match(/(?:tổng thu nhập(?:\s*chịu thuế)?(?:\s*đã chi trả)?|thu nhập chịu thuế|tổng thu nhập)\s*[:\.]?\s*([\d\.,\s]+)/i);
    const grossIncome = incomeMatch ? this.parseCurrencyString(incomeMatch[1]) : 0;

    // 5. Trích xuất Thuế đã khấu trừ
    const taxMatch = normalized.match(/(?:số thuế(?:\s*tncn|\s*thu nhập cá nhân)?(?:\s*đã)?\s*khấu trừ|tiền thuế đã khấu trừ|thuế đã khấu trừ)\s*[:\.]?\s*([\d\.,\s]+)/i);
    const taxDeducted = taxMatch ? this.parseCurrencyString(taxMatch[1]) : 0;

    // 6. Trích xuất Bảo hiểm bắt buộc đã nộp
    const insuranceMatch = normalized.match(/(?:bảo hiểm(?:\s*bắt buộc)?(?:\s*trích nộp)?|bhxh|các khoản đóng bảo hiểm)\s*[:\.]?\s*([\d\.,\s]+)/i);
    const insuranceDeducted = insuranceMatch ? this.parseCurrencyString(insuranceMatch[1]) : 0;

    // 7. Năm tính thuế
    const yearMatch = normalized.match(/(?:năm tính thuế|kỳ tính thuế|năm)\s*[:\.]?\s*(\d{4})/i)
      || originalFileName.match(/\b(202[0-9])\b/);
    const taxYear = yearMatch ? parseInt(yearMatch[1], 10) : new Date().getFullYear();

    // 8. Thông tin cá nhân người nộp thuế (Tách biệt rõ ràng với thông tin đơn vị chi trả, không match nhầm tiêu đề mục)
    const empSectionIndex = normalized.search(/(?:II\.\s*thông tin người nộp thuế|thông tin người nộp thuế|thông tin cá nhân|họ và tên(?:\s*người nộp thuế|\s*cá nhân)?|họ tên(?:\s*người nộp thuế|\s*nnt)?)/i);
    const hasEmpSection = empSectionIndex !== -1;
    const empSectionText = hasEmpSection ? normalized.slice(empSectionIndex) : '';
    const incomeSectionIndex = hasEmpSection ? empSectionText.search(/(?:III\.\s*thông tin thuế|khoản thu nhập|tổng thu nhập|khoản chi trả)/i) : -1;
    const scopedEmpText = (incomeSectionIndex !== -1 && incomeSectionIndex > 10) ? empSectionText.slice(0, incomeSectionIndex) : empSectionText;

    let employeeName = '';
    let employeeTaxCode = '';
    let employeeCccd = '';
    let employeeAddress = '';
    let employeePhone = '';

    if (hasEmpSection) {
      const empNameMatch = scopedEmpText.match(/(?:họ và tên(?:\s*người nộp thuế|\s*cá nhân)?|họ tên(?:\s*người nộp thuế|\s*nnt)?|tên người nộp thuế|người có thu nhập|họ và tên|họ tên)\s*[:\.]?\s*([^\n\r]+)/i);
      employeeName = empNameMatch ? empNameMatch[1].trim().replace(/^[:\-\s]+/, '') : '';
      employeeName = employeeName.replace(/^\[\d{1,2}\]\s*/, '').trim();

      const empMstMatch = scopedEmpText.match(/(?:mã số thuế cá nhân|mst cá nhân|mã số thuế nnt|mst nnt|mã số thuế người nộp thuế)\s*[:\.]?\s*([0-9]{10}(?:-[0-9]{3})?)/i)
        || scopedEmpText.match(/\[(?:08|8)\]\s*(?:mã số thuế)?\s*[:\.]?\s*([0-9]{10}(?:-[0-9]{3})?)/i)
        || scopedEmpText.match(/(?:mã số thuế|mst)\s*[:\.]?\s*([0-9]{10}(?:-[0-9]{3})?)/i);
      employeeTaxCode = empMstMatch ? empMstMatch[1].trim() : '';

      const cccdMatch = scopedEmpText.match(/(?:số cccd\/cmnd|số cccd|số cmnd|cccd|cmnd|căn cước công dân|hộ chiếu|số định danh)\s*[:\.]?\s*([0-9]{9,12}|[A-Za-z][0-9]{7,8})/i)
        || scopedEmpText.match(/\[(?:10)\]\s*(?:số cccd|số cmnd|số định danh)?\s*[:\.]?\s*([0-9]{9,12}|[A-Za-z][0-9]{7,8})/i);
      employeeCccd = cccdMatch ? cccdMatch[1].trim() : '';

      const addrMatch = scopedEmpText.match(/(?:địa chỉ liên lạc|địa chỉ thường trú|nơi cư trú|địa chỉ người nộp thuế)\s*[:\.]?\s*([^\n\r]+)/i)
        || scopedEmpText.match(/\[(?:11)\]\s*(?:địa chỉ)?\s*[:\.]?\s*([^\n\r]+)/i)
        || scopedEmpText.match(/(?:địa chỉ)\s*[:\.]?\s*([^\n\r]+)/i);
      employeeAddress = addrMatch ? addrMatch[1].trim().replace(/^[:\-\s]+/, '') : '';
      employeeAddress = employeeAddress.replace(/^\[\d{1,2}\]\s*/, '').trim();

      const phoneMatch = scopedEmpText.match(/(?:điện thoại cá nhân|sđt cá nhân|số điện thoại nnt|sđt nnt)\s*[:\.]?\s*(0[3|5|7|8|9][0-9]{8})/i)
        || scopedEmpText.match(/(?:điện thoại|sđt|số điện thoại)\s*[:\.]?\s*(0[3|5|7|8|9][0-9]{8})/i)
        || scopedEmpText.match(/\[(?:12)\]\s*(?:điện thoại)?\s*[:\.]?\s*(0[3|5|7|8|9][0-9]{8})/i);
      employeePhone = phoneMatch ? phoneMatch[1].trim() : '';

      // Tránh trùng MST đơn vị chi trả
      if (employeeTaxCode === taxCodeIssuer) {
        employeeTaxCode = '';
      }
      if (!employeeTaxCode && taxCodeIssuer) {
        const allMsts = Array.from(scopedEmpText.matchAll(/\b([0-9]{10}(?:-[0-9]{3})?)\b/g)).map(m => m[1]);
        const otherMst = allMsts.find(m => m !== taxCodeIssuer);
        if (otherMst) {
          employeeTaxCode = otherMst;
        }
      }
    } else {
      // Khi không có phân vùng người nộp thuế riêng biệt, chỉ bóc tách khi có nhãn chỉ định rõ ràng
      const empNameMatch = normalized.match(/(?:họ và tên(?:\s*người nộp thuế|\s*cá nhân)|họ tên(?:\s*người nộp thuế|\s*nnt)|tên người nộp thuế|người có thu nhập)\s*[:\.]?\s*([^\n\r]+)/i);
      employeeName = empNameMatch ? empNameMatch[1].trim().replace(/^[:\-\s]+/, '') : '';
      employeeName = employeeName.replace(/^\[\d{1,2}\]\s*/, '').trim();

      const empMstMatch = normalized.match(/(?:mã số thuế cá nhân|mst cá nhân|mã số thuế nnt|mst nnt|mã số thuế người nộp thuế)\s*[:\.]?\s*([0-9]{10}(?:-[0-9]{3})?)/i);
      employeeTaxCode = empMstMatch ? empMstMatch[1].trim() : '';
      if (employeeTaxCode === taxCodeIssuer) {
        employeeTaxCode = '';
      }

      const cccdMatch = normalized.match(/(?:số cccd\/cmnd|số cccd|số cmnd|cccd|cmnd|căn cước công dân|hộ chiếu|số định danh)\s*[:\.]?\s*([0-9]{9,12}|[A-Za-z][0-9]{7,8})/i);
      employeeCccd = cccdMatch ? cccdMatch[1].trim() : '';

      const addrMatch = normalized.match(/(?:địa chỉ liên lạc|địa chỉ thường trú|nơi cư trú|địa chỉ người nộp thuế)\s*[:\.]?\s*([^\n\r]+)/i);
      employeeAddress = addrMatch ? addrMatch[1].trim().replace(/^[:\-\s]+/, '') : '';
      employeeAddress = employeeAddress.replace(/^\[\d{1,2}\]\s*/, '').trim();

      const phoneMatch = normalized.match(/(?:điện thoại cá nhân|sđt cá nhân|số điện thoại nnt|sđt nnt)\s*[:\.]?\s*(0[3|5|7|8|9][0-9]{8})/i);
      employeePhone = phoneMatch ? phoneMatch[1].trim() : '';
    }

    // Điều kiện chấp thuận Tầng 1: Có tổng thu nhập > 0 VÀ (có MST hoặc tên đơn vị)
    if (grossIncome <= 0 || (!taxCodeIssuer && !issuerName)) {
      return null;
    }

    const taxpayerInfo: ExtractedTaxpayerInfo = {
      fullName: employeeName || undefined,
      mst: employeeTaxCode || undefined,
      cccd: employeeCccd || undefined,
      address: employeeAddress || undefined,
      phone: employeePhone || undefined,
    };

    const rawTier1: ExtractedOcrData = {
      tax_code_issuer: taxCodeIssuer,
      issuer_name: issuerName,
      document_number: documentNumber,
      serial_number: serialNumber || undefined,
      gross_income: grossIncome,
      tax_deducted: taxDeducted,
      insurance_deducted: insuranceDeducted,
      employee_name: employeeName || undefined,
      employee_tax_code: employeeTaxCode || undefined,
      employee_cccd: employeeCccd || undefined,
      employee_address: employeeAddress || undefined,
      employee_phone: employeePhone || undefined,
      employee_tax_code_or_cccd: employeeTaxCode || employeeCccd || undefined,
      taxpayer_info: taxpayerInfo,
      tax_year: taxYear,
      confidence_score: 0.96,
      needs_manual_review: false,
      raw_text: text.slice(0, 500),
      extraction_tier: 'pdf_text',
      is_fallback: false,
    };

    return this.validateExtractedDocument(rawTier1);
  }

  public validateExtractedDocument(data: ExtractedOcrData): ExtractedOcrData {
    const warnings: string[] = [...(data.validation_warnings || [])];
    const lowConfidenceFields: string[] = [...(data.low_confidence_fields || [])];
    const fieldConfidences: Record<string, number> = { ...(data.field_confidences || {}) };
    const sanitizedIssuerName = this.sanitizeIssuerName(data.issuer_name);
    const sanitizedTaxCode = this.sanitizeTaxCode(data.tax_code_issuer);

    // 1. Kiểm tra tổng thu nhập
    if (data.gross_income <= 0) {
      warnings.push('Tổng thu nhập chịu thuế bằng 0 hoặc chưa được nhận diện chính xác.');
      if (!lowConfidenceFields.includes('gross_income')) lowConfidenceFields.push('gross_income');
      fieldConfidences.gross_income = 0.4;
    } else {
      fieldConfidences.gross_income = fieldConfidences.gross_income || (data.confidence_score >= 0.9 ? 0.95 : 0.85);
    }

    // 2. Kiểm tra thuế đã khấu trừ
    if (data.tax_deducted > data.gross_income) {
      warnings.push('Bất thường: Số thuế đã khấu trừ lớn hơn tổng thu nhập chịu thuế.');
      if (!lowConfidenceFields.includes('tax_deducted')) lowConfidenceFields.push('tax_deducted');
      fieldConfidences.tax_deducted = 0.3;
    } else if (data.gross_income > 0 && data.tax_deducted > data.gross_income * 0.35) {
      warnings.push('Cảnh báo: Tỷ lệ thuế khấu trừ vượt quá 35% (mức thuế suất lũy tiến kịch trần quy định).');
      if (!lowConfidenceFields.includes('tax_deducted')) lowConfidenceFields.push('tax_deducted');
      fieldConfidences.tax_deducted = 0.7;
    } else {
      fieldConfidences.tax_deducted = fieldConfidences.tax_deducted || (data.confidence_score >= 0.9 ? 0.95 : 0.85);
    }

    const mst = sanitizedTaxCode;
    const isValidMst = /^[0-9]{10}(?:-[0-9]{3})?$/.test(mst);
    if (!mst || !isValidMst) {
      warnings.push('Mã số thuế tổ chức chi trả chưa đúng định dạng chuẩn (cần 10 hoặc 13 chữ số).');
      if (!lowConfidenceFields.includes('tax_code_issuer')) lowConfidenceFields.push('tax_code_issuer');
      fieldConfidences.tax_code_issuer = 0.5;
    } else {
      fieldConfidences.tax_code_issuer = 0.98;
    }

    if (!sanitizedIssuerName || sanitizedIssuerName.length < 4) {
      warnings.push('Tên tổ chức chi trả thu nhập bị thiếu hoặc không hợp lệ.');
      if (!lowConfidenceFields.includes('issuer_name')) lowConfidenceFields.push('issuer_name');
      fieldConfidences.issuer_name = 0.5;
    } else {
      fieldConfidences.issuer_name = 0.95;
    }

    if (!data.document_number || data.document_number.length < 3) {
      warnings.push('Chưa nhận diện được số chứng từ khấu trừ thuế.');
      if (!lowConfidenceFields.includes('document_number')) lowConfidenceFields.push('document_number');
      fieldConfidences.document_number = 0.6;
    } else {
      fieldConfidences.document_number = 0.92;
    }

    const insurance = Number(data.insurance_deducted || 0);
    const taxableIncome = Math.max(0, data.gross_income - insurance);

    const hasWarnings = warnings.length > 0;
    const finalNeedsReview = data.needs_manual_review || hasWarnings || data.confidence_score < 0.85;

    return {
      ...data,
      issuer_name: sanitizedIssuerName,
      tax_code_issuer: sanitizedTaxCode,
      taxable_income: data.taxable_income !== undefined ? data.taxable_income : taxableIncome,
      validation_warnings: warnings,
      low_confidence_fields: lowConfidenceFields,
      field_confidences: fieldConfidences,
      needs_manual_review: finalNeedsReview,
    };
  }

  /**
   * Tối ưu hóa kích thước hình ảnh trước khi gửi sang AI Vision (chỉ nén bản sao gửi AI, file gốc vẫn nguyên vẹn)
   * Giảm độ phân giải ảnh siêu lớn (ví dụ 6.8MB từ máy ảnh 4K/48MP) xuống mức chuẩn cho OCR văn bản (~1600-1800px)
   */
  private async optimizeImageForOcr(
    buffer: Buffer,
    mimeType: string,
    fileName: string
  ): Promise<{ optimizedBuffer: Buffer; optimizedMimeType: string; isOptimized: boolean; durationMs: number }> {
    const isImage = mimeType.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(fileName);
    // Nếu không phải ảnh hoặc file nhỏ dưới 1.2MB thì không cần resize
    if (!isImage || buffer.length <= 1.2 * 1024 * 1024) {
      return {
        optimizedBuffer: buffer,
        optimizedMimeType: mimeType || 'image/jpeg',
        isOptimized: false,
        durationMs: 0,
      };
    }

    const start = Date.now();
    try {
      const sharp = (await import('sharp')).default;
      const initialSizeKb = (buffer.length / 1024).toFixed(1);

      const optimizedBuffer = await sharp(buffer)
        .rotate() // Tự động xoay ảnh theo EXIF orientation
        .resize({
          width: 1800,
          height: 1800,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .jpeg({ quality: 82, progressive: true })
        .toBuffer();

      const durationMs = Date.now() - start;
      const finalSizeKb = (optimizedBuffer.length / 1024).toFixed(1);
      console.log(`[OCR Timing - Image Optimization] 🖼️ Nén ảnh thành công: ${initialSizeKb} KB -> ${finalSizeKb} KB trong ${durationMs}ms (Giảm ${Math.round((1 - optimizedBuffer.length / buffer.length) * 100)}%)`);

      return {
        optimizedBuffer,
        optimizedMimeType: 'image/jpeg',
        isOptimized: true,
        durationMs,
      };
    } catch (err) {
      console.warn('[OCR Timing - Image Optimization] ⚠️ Không thể nén ảnh, tiếp tục sử dụng ảnh gốc:', err);
      return {
        optimizedBuffer: buffer,
        optimizedMimeType: mimeType || 'image/jpeg',
        isOptimized: false,
        durationMs: Date.now() - start,
      };
    }
  }

  /**
   * Tầng 2: Bóc tách hình ảnh / PDF scan qua Gemini AI Vision Model
   * Giới hạn ngân sách thời gian tổng thể (Vision Budget: 25s) và ưu tiên 2 model nhanh nhất
   */
  private async extractWithGemini(
    fileBuffer: Buffer,
    mimeType: string,
    originalFileName: string,
    docType: DocumentType
  ): Promise<ExtractedOcrData> {
    const apiKey = env.OCR.apiKey || env.GEMINI.apiKey;
    if (!apiKey) {
      throw new Error('Chưa cấu hình khóa API Gemini cho phân hệ OCR.');
    }

    // 1. Tối ưu ảnh nếu dung lượng lớn trước khi gửi sang Google Cloud API
    const optResult = await this.optimizeImageForOcr(fileBuffer, mimeType, originalFileName);
    const effectiveBuffer = optResult.optimizedBuffer;
    const effectiveMimeType = optResult.optimizedMimeType || (originalFileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');

    const genAI = new GoogleGenerativeAI(apiKey);
    const configuredModel = env.OCR.model;
    // Giới hạn chỉ dùng 2 model nhanh, ổn định nhất (loại bỏ các model chậm/quota hẹp như 3.8/3.5)
    const rawModels = [
      ...(configuredModel && !['gemini-2.5-flash', 'gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-flash-latest', 'gemini-flash-lite-latest'].includes(configuredModel) ? [configuredModel] : []),
      'gemini-flash-latest',
      'gemini-flash-lite-latest',
    ];
    const modelsToTry = Array.from(new Set(rawModels));

    const promptYear = new Date().getFullYear();
    const prompt = `
Bạn là chuyên gia kiểm toán và bóc tách chứng từ thuế Thu nhập cá nhân (TNCN) tại Việt Nam theo đúng chuẩn Nghị định 123/2020/NĐ-CP và Thông tư 78/2021/TT-BTC.
Hãy đọc kỹ tệp tài liệu đính kèm (chứng từ khấu trừ thuế TNCN hoặc tài liệu liên quan) và trích xuất thông tin thành duy nhất một đối tượng JSON hợp lệ (không kèm markdown \`\`\`json hay ghi chú thừa):

{
  "tax_code_issuer": "Mã số thuế của tổ chức/doanh nghiệp chi trả thu nhập (10 hoặc 13 chữ số, để null nếu không có)",
  "issuer_name": "Tên đầy đủ của tổ chức/doanh nghiệp chi trả thu nhập (loại bỏ tiền tố nhãn, để null nếu không có)",
  "document_number": "Số chứng từ khấu trừ (KHÔNG nhầm với Mẫu số, để null nếu không có)",
  "serial_number": "Ký hiệu mẫu / Ký hiệu seri chứng từ (để null nếu không có)",
  "employee_name": "Họ và tên của người nộp thuế / người có thu nhập (để null nếu không có)",
  "employee_tax_code": "Mã số thuế cá nhân của người nộp thuế (10 chữ số, để null nếu không có)",
  "employee_cccd": "Số CCCD hoặc CMND của người nộp thuế (9-12 chữ số, để null nếu không có)",
  "employee_address": "Địa chỉ cư trú hoặc nơi liên lạc của người nộp thuế (để null nếu không có)",
  "employee_phone": "Số điện thoại của người nộp thuế (để null nếu không có)",
  "tax_year": ${promptYear},
  "gross_income": 0,
  "tax_deducted": 0,
  "insurance_deducted": 0,
  "confidence_score": 0.95,
  "needs_manual_review": false
}

Quy tắc bắt buộc:
1. Phân biệt rõ thông tin tổ chức chi trả (tax_code_issuer, issuer_name) và thông tin cá nhân người nộp thuế (employee_*). Tuyệt đối không lấy nhầm dữ liệu tổ chức chi trả gán vào người nộp thuế.
2. Với các trường thông tin cá nhân người nộp thuế (employee_*), chỉ trích xuất khi chứng từ có ghi rõ ràng. Nếu không có hoặc không thể đọc được, bắt buộc trả về null (không được tự bịa dữ liệu).
3. gross_income, tax_deducted, insurance_deducted BẮT BUỘC là số nguyên (Number VNĐ), không chứa ký tự dấu chấm, phẩy hay chữ "VNĐ".
4. tax_year là số nguyên 4 chữ số.
5. confidence_score là số thực từ 0.00 đến 1.00.
6. needs_manual_review là true nếu hình ảnh mờ, số liệu không rõ ràng hoặc có dấu hiệu tẩy xóa.
`;

    // 2. Mã hóa inline data Base64
    const base64Start = Date.now();
    const filePart = {
      inlineData: {
        data: effectiveBuffer.toString('base64'),
        mimeType: effectiveMimeType,
      },
    };
    const base64Duration = Date.now() - base64Start;
    console.log(`[OCR Timing - Base64 Encoding] 📦 Mã hóa Base64 ${(effectiveBuffer.length / 1024).toFixed(1)} KB trong ${base64Duration}ms`);

    // 3. Ngân sách thời gian tổng thể cho Tầng 2 Vision (Tối đa 25 giây)
    const TOTAL_VISION_BUDGET_MS = 25000;
    const visionStartTime = Date.now();
    let lastError: any = null;

    for (const modelName of modelsToTry) {
      const elapsedTotal = Date.now() - visionStartTime;
      const remainingBudget = TOTAL_VISION_BUDGET_MS - elapsedTotal;

      // Nếu ngân sách còn dưới 3 giây, ngắt ngay để chuyển sang Fallback an toàn
      if (remainingBudget < 3000) {
        console.warn(`[OCR Timing - Tier 2 Budget] ⏱️ Hết ngân sách thời gian Vision (${elapsedTotal}ms / ${TOTAL_VISION_BUDGET_MS}ms). Ngắt thử model ${modelName} để kích hoạt fallback an toàn.`);
        break;
      }

      // Mỗi model tối đa 15s hoặc phần còn lại của ngân sách
      const modelTimeoutMs = Math.min(15000, remainingBudget);

      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
          },
        });

        let timer: NodeJS.Timeout | null = null;
        const generatePromise = model.generateContent([prompt, filePart]);
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`AI Vision timeout sau ${modelTimeoutMs / 1000}s trên model ${modelName}.`)), modelTimeoutMs);
        });

        const modelCallStart = Date.now();
        console.log(`[OCR Timing - Model Call] 📡 Gửi request tới model ${modelName} (Ngân sách: ${modelTimeoutMs}ms, Payload: ${(effectiveBuffer.length / 1024).toFixed(1)} KB)`);

        let result: any;
        try {
          result = await Promise.race([generatePromise, timeoutPromise]);
        } finally {
          if (timer) clearTimeout(timer);
        }

        const modelCallDuration = Date.now() - modelCallStart;
        console.log(`[OCR Timing - Model Call] ⚡ Model ${modelName} phản hồi trong ${modelCallDuration}ms`);

        const responseText = result.response.text();
        const cleanedText = responseText.trim().replace(/^```json/i, '').replace(/```$/i, '').trim();
        const parsed = JSON.parse(cleanedText);

        const grossIncome = this.parseCurrencyString(parsed.gross_income);
        const taxDeducted = this.parseCurrencyString(parsed.tax_deducted);
        const insuranceDeducted = this.parseCurrencyString(parsed.insurance_deducted);
        const taxYear = parsed.tax_year ? Number(parsed.tax_year) : new Date().getFullYear();
        const parsedConfidence = Number(parsed.confidence_score);
        const confidenceScore = Number.isFinite(parsedConfidence) && parsedConfidence > 0
          ? Math.min(1.0, Math.max(0.1, parsedConfidence))
          : 0;

        const employeeName = parsed.employee_name && String(parsed.employee_name).trim().toLowerCase() !== 'null' ? String(parsed.employee_name).trim() : undefined;
        const employeeTaxCode = parsed.employee_tax_code && String(parsed.employee_tax_code).trim().toLowerCase() !== 'null' ? String(parsed.employee_tax_code).trim() : undefined;
        const employeeCccd = parsed.employee_cccd && String(parsed.employee_cccd).trim().toLowerCase() !== 'null' ? String(parsed.employee_cccd).trim() : undefined;
        const employeeAddress = parsed.employee_address && String(parsed.employee_address).trim().toLowerCase() !== 'null' ? String(parsed.employee_address).trim() : undefined;
        const employeePhone = parsed.employee_phone && String(parsed.employee_phone).trim().toLowerCase() !== 'null' ? String(parsed.employee_phone).trim() : undefined;

        const taxpayerInfo: ExtractedTaxpayerInfo = {
          fullName: employeeName,
          mst: employeeTaxCode,
          cccd: employeeCccd,
          address: employeeAddress,
          phone: employeePhone,
        };

        const rawResult: ExtractedOcrData = {
          tax_code_issuer: this.sanitizeTaxCode(parsed.tax_code_issuer),
          issuer_name: this.sanitizeIssuerName(parsed.issuer_name),
          document_number: String(parsed.document_number || '').trim(),
          serial_number: parsed.serial_number ? String(parsed.serial_number).trim() : undefined,
          gross_income: grossIncome,
          tax_deducted: taxDeducted,
          insurance_deducted: insuranceDeducted,
          employee_name: employeeName,
          employee_tax_code: employeeTaxCode,
          employee_cccd: employeeCccd,
          employee_address: employeeAddress,
          employee_phone: employeePhone,
          employee_tax_code_or_cccd: employeeTaxCode || employeeCccd || (parsed.employee_tax_code_or_cccd ? String(parsed.employee_tax_code_or_cccd).trim() : undefined),
          taxpayer_info: taxpayerInfo,
          tax_year: taxYear,
          confidence_score: confidenceScore,
          needs_manual_review: Boolean(parsed.needs_manual_review || confidenceScore < 0.85),
          raw_text: responseText.slice(0, 500),
          extraction_tier: 'ai_vision',
          is_fallback: false,
        };

        const totalTier2Duration = Date.now() - visionStartTime;
        console.log(`[OCR Timing - Tier 2 Total] ✅ AI Vision hoàn tất thành công trong ${totalTier2Duration}ms (Model: ${modelName}): Đơn vị "${rawResult.issuer_name}", MST ${rawResult.tax_code_issuer}, Thu nhập ${rawResult.gross_income} VNĐ`);
        return this.validateExtractedDocument(rawResult);
      } catch (err: any) {
        lastError = err;
        const rawErrMsg = String(err?.message || '');
        const safeErrMsg = rawErrMsg.replace(/(AQ\.[A-Za-z0-9\-_]{6})[A-Za-z0-9\-_]+/g, '$1***');
        console.warn(`[OCR Timing - Model Error] ⚠️ Thử model ${modelName} thất bại: ${safeErrMsg}. Đang kiểm tra chuyển tiếp...`);
        continue;
      }
    }

    throw lastError || new Error('Không thể bóc tách qua AI Vision trong ngân sách thời gian cho phép.');
  }

  /**
   * Phương thức chính điều phối luồng OCR 3 tầng
   */
  public async extractData(
    filePath: string,
    originalFileName: string,
    mimeType: string,
    docType: DocumentType
  ): Promise<ExtractedOcrData> {
    const ocrStartTime = Date.now();
    const fileBuffer = fs.readFileSync(filePath);
    const isXml = mimeType.includes('xml') || originalFileName.toLowerCase().endsWith('.xml');
    const isPdf = mimeType === 'application/pdf' || originalFileName.toLowerCase().endsWith('.pdf');
    const fileSizeKb = (fileBuffer.length / 1024).toFixed(1);

    console.log(`[OCR Timing - Pipeline Start] 🚀 Khởi động bóc tách tài liệu "${originalFileName}" (${fileSizeKb} KB, Định dạng: ${mimeType || 'unknown'})`);

    if (isXml) {
      const xmlText = fileBuffer.toString('utf-8');
      const xmlResult = this.extractFromXmlText(xmlText, originalFileName, docType);
      if (xmlResult) {
        return xmlResult;
      }
    }

    // TẦNG 1: Nếu là tệp PDF, đọc lớp văn bản kỹ thuật số (Text Layer)
    if (isPdf) {
      const tier1Start = Date.now();
      try {
        let pdfText = '';
        try {
          const { PDFParse } = await import('pdf-parse');
          const parser = new PDFParse(new Uint8Array(fileBuffer));
          await parser.load();
          const parsed = await parser.getText();
          pdfText = parsed?.text || '';
        } catch {
          pdfText = fileBuffer.toString('utf-8');
        }

        const tier1Result = this.extractFromText(pdfText, originalFileName, docType);
        const tier1Duration = Date.now() - tier1Start;

        if (tier1Result && tier1Result.gross_income > 0) {
          console.log(`[OCR Timing - Tier 1 Success] ⚡ Bóc tách thành công qua PDF Text Layer trong ${tier1Duration}ms: Đơn vị "${tier1Result.issuer_name}", MST ${tier1Result.tax_code_issuer}`);
          return tier1Result;
        } else {
          console.log(`[OCR Timing - Tier 1 Miss] ℹ️ PDF không có text layer hợp lệ (${tier1Duration}ms). Chuyển sang Tầng 2 AI Vision.`);
        }
      } catch (tier1Err) {
        console.warn(`[OCR Timing - Tier 1 Error] ⚠️ Lỗi đọc Text Layer (${Date.now() - tier1Start}ms), chuyển tiếp sang Tầng 2 AI Vision.`);
      }
    }

    // TẦNG 2: Bóc tách bằng Gemini AI Vision
    const tier2Start = Date.now();
    try {
      const tier2Result = await this.extractWithGemini(fileBuffer, mimeType, originalFileName, docType);
      const totalOcrDuration = Date.now() - ocrStartTime;
      console.log(`[OCR Timing - Pipeline Complete] ✨ Hoàn thành bóc tách Tầng 2 Vision tổng cộng ${totalOcrDuration}ms.`);
      return tier2Result;
    } catch (tier2Err: any) {
      const tier2Duration = Date.now() - tier2Start;
      const rawMsg = String(tier2Err?.message || '');
      const safeMsg = rawMsg.replace(/(AQ\.[A-Za-z0-9\-_]{6})[A-Za-z0-9\-_]+/g, '$1***');
      console.warn(`[OCR Timing - Tier 2 Failed] ⚠️ AI Vision không khả dụng sau ${tier2Duration}ms (${safeMsg}). Chuyển sang nhập liệu đối soát thủ công.`);

      const fallbackResult: ExtractedOcrData = {
        tax_code_issuer: '',
        issuer_name: '',
        document_number: '',
        serial_number: undefined,
        gross_income: 0,
        tax_deducted: 0,
        insurance_deducted: undefined,
        tax_year: new Date().getFullYear(),
        confidence_score: 0,
        needs_manual_review: true,
        is_fallback: true,
        fallback_reason: `AI OCR không thể bóc tách tự động (${tier2Duration}ms). Vui lòng xem tệp gốc và tự nhập số liệu đối soát thủ công.`,
        extraction_tier: 'fallback_mock',
        validation_warnings: [
          'AI OCR chưa bóc tách được dữ liệu tự động từ chứng từ này. Vui lòng xem tệp gốc và nhập thủ công thông tin đơn vị chi trả, MST và số tiền.',
        ],
        raw_text: '',
      };

      return this.validateExtractedDocument(fallbackResult);
    }
  }
}

export class OcrService {
  private engine: IOcrEngine;

  constructor(engine?: IOcrEngine) {
    this.engine = engine || new GeminiOcrEngine();
  }

  /**
   * Thay đổi OCR Engine khi cần
   */
  public setEngine(engine: IOcrEngine): void {
    this.engine = engine;
  }

  /**
   * Lấy Engine hiện tại
   */
  public getEngine(): IOcrEngine {
    return this.engine;
  }

  /**
   * Bóc tách dữ liệu từ tài liệu thuế
   */
  public async extract(
    filePath: string,
    originalFileName: string,
    mimeType: string,
    docType: DocumentType = DocumentType.WITHHOLDING_TAX
  ): Promise<ExtractedOcrData> {
    return this.engine.extractData(filePath, originalFileName, mimeType, docType);
  }
}

export const ocrService = new OcrService();
