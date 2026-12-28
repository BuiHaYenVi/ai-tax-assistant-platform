import { BaseRule } from '../rule.interface';
import { AuditContext, RuleExecutionResult, AuditSeverity, AuditStatus } from '../../../types/audit.types';
import { DocumentType } from '../../../types/document.types';
import { TaxCalculatorEngine } from '../../tax-calculator.engine';

function safeParseOcrPayload(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw as Record<string, any>;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) || {};
    } catch {
      return {};
    }
  }
  return {};
}

function parseOcrNumeric(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }
  if (typeof raw !== 'string') {
    return 0;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return 0;
  }
  const cleaned = trimmed.replace(/[^\d.,-]/g, '');
  if (!cleaned) {
    return 0;
  }
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) {
    const num = Number(cleaned.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(num) ? num : 0;
  }
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    const num = Number(cleaned.replace(/,/g, ''));
    return Number.isFinite(num) ? num : 0;
  }
  if (/^-?\d+\.\d{1,2}$/.test(cleaned)) {
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : 0;
  }
  if (/^-?\d+,\d{1,2}$/.test(cleaned)) {
    const num = Number(cleaned.replace(',', '.'));
    return Number.isFinite(num) ? num : 0;
  }
  const fallback = Number(cleaned.replace(/[.,]/g, ''));
  return Number.isFinite(fallback) ? fallback : 0;
}

export class RuleR12CharityDeduction implements BaseRule {
  public readonly code = 'R12';
  public readonly name = 'Kiểm tra giảm trừ đóng góp từ thiện, nhân đạo, khuyến học hợp lệ';
  public readonly defaultSeverity = AuditSeverity.WARNING;
  public readonly category = 'DEDUCTIONS';

  public async execute(context: AuditContext): Promise<RuleExecutionResult> {
    const charityAmount = context.calculation?.charityDeduction || 0;
    const hasCharityDoc = context.documents.some(
      (doc) => doc.doc_type === DocumentType.CHARITY_RECEIPT
    );

    if (charityAmount > 0 && !hasCharityDoc) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: this.defaultSeverity,
        status: AuditStatus.WARNING,
        message: `Kê khai giảm trừ đóng góp từ thiện, nhân đạo (${charityAmount.toLocaleString('vi-VN')} VNĐ) nhưng chưa tải lên biên lai/chứng từ hợp pháp.`,
        details: { charityAmount, hasCharityDoc },
        suggestedFix: 'Bổ sung chứng từ thu của tổ chức từ thiện, nhân đạo, khuyến học được thành lập hợp pháp theo Khoản 3 Điều 9 TT 111/2013/TT-BTC.',
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: AuditSeverity.INFO,
      status: AuditStatus.PASSED,
      message: 'Khoản giảm trừ đóng góp từ thiện, nhân đạo, khuyến học đáp ứng quy định Khoản 3 Điều 9 TT 111/2013/TT-BTC.',
      details: { charityAmount },
    };
  }
}

export class RuleR13AuthorizationEligibility implements BaseRule {
  public readonly code = 'R13';
  public readonly name = 'Kiểm tra điều kiện ủy quyền quyết toán thuế TNCN';
  public readonly defaultSeverity = AuditSeverity.CRITICAL;
  public readonly category = 'FINALIZATION_POLICY';

  public async execute(context: AuditContext): Promise<RuleExecutionResult> {
    const isMultiSource = context.incomeSources.length >= 2;
    const isAuthorized = context.profile?.isAuthorizedFinalization;

    if (isMultiSource && isAuthorized) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: this.defaultSeverity,
        status: AuditStatus.FAILED,
        message: 'Vi phạm điều kiện ủy quyền: Cá nhân có thu nhập từ 2 nơi trở lên không được ủy quyền quyết toán thay.',
        details: {
          incomeSourcesCount: context.incomeSources.length,
          incomeSourceNames: context.incomeSources.map(
            (s) => `${s.payerName}${s.payerMst ? ` (${s.payerMst})` : ''}`
          ),
          isAuthorizedFinalization: isAuthorized,
        },
        suggestedFix: 'Theo Điểm d Khoản 6 Điều 8 NĐ 126/2020/NĐ-CP, cá nhân có từ 2 nguồn thu nhập trở lên phải trực tiếp quyết toán với Cơ quan Thuế theo Mẫu 02/QTT-TNCN (tắt tùy chọn ủy quyền tại Bước 1).',
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: this.defaultSeverity,
      status: AuditStatus.PASSED,
      message: 'Hình thức quyết toán (ủy quyền hoặc trực tiếp kê khai) phù hợp Điểm d Khoản 6 Điều 8 NĐ 126/2020/NĐ-CP.',
    };
  }
}

export class RuleR14ElectronicCertificateReconciliation implements BaseRule {
  public readonly code = 'R14';
  public readonly name = 'Đối chiếu tổng thuế tạm khấu trừ với chứng từ điện tử e-Chungtu';
  public readonly defaultSeverity = AuditSeverity.CRITICAL;
  public readonly category = 'RECONCILIATION';

  public async execute(context: AuditContext): Promise<RuleExecutionResult> {
    const docNumbers = new Map<string, number>();
    const duplicates: string[] = [];

    for (const doc of context.documents) {
      const payload = safeParseOcrPayload(doc.ocr_extracted_payload);
      const num = payload.document_number?.trim().toUpperCase();
      if (num) {
        const count = (docNumbers.get(num) || 0) + 1;
        docNumbers.set(num, count);
        if (count === 2) {
          duplicates.push(payload.document_number.trim());
        }
      }
    }

    if (duplicates.length > 0) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: AuditSeverity.CRITICAL,
        status: AuditStatus.FAILED,
        message: `Phát hiện ${duplicates.length} số chứng từ khấu trừ điện tử bị trùng lặp: [${duplicates.join(', ')}].`,
        details: { duplicateNumbers: duplicates },
        suggestedFix: 'Xóa bỏ chứng từ trùng lặp theo quy chuẩn NĐ 123/2020/NĐ-CP và TT 78/2021/TT-BTC.',
      };
    }

    const unverifiedDocs = context.documents.filter((doc) => doc.verification_status === 'unverified');
    if (unverifiedDocs.length > 0) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: AuditSeverity.WARNING,
        status: AuditStatus.WARNING,
        message: `Còn ${unverifiedDocs.length} chứng từ khấu trừ chưa được đối soát xác nhận chính thức.`,
        details: { unverifiedCount: unverifiedDocs.length, docNames: unverifiedDocs.map((d) => d.file_name) },
        suggestedFix: 'Nhấn "Đối soát & Xác nhận" cho toàn bộ chứng từ trước khi xuất tờ khai 02/QTT-TNCN.',
      };
    }

    const sourcesCount = context.incomeSources.length;
    const docsCount = context.documents.length;
    if (sourcesCount >= 1 && docsCount < sourcesCount) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: AuditSeverity.WARNING,
        status: AuditStatus.WARNING,
        message: `Hồ sơ có ${sourcesCount} nguồn thu nhưng mới tải lên ${docsCount} chứng từ khấu trừ điện tử.`,
        details: { sourcesCount, docsCount, missingCount: sourcesCount - docsCount },
        suggestedFix: 'Bổ sung đủ chứng từ khấu trừ TNCN điện tử theo NĐ 123/2020/NĐ-CP & TT 78/2021/TT-BTC.',
      };
    }

    const totalWithheldSources = context.incomeSources.reduce((s, x) => s + Number(x.taxWithheld || 0), 0);
    const totalWithheldDocs = context.documents.reduce((s, d) => {
      const payload = safeParseOcrPayload(d.ocr_extracted_payload);
      return s + parseOcrNumeric(payload.tax_deducted);
    }, 0);
    const diff = Math.abs(totalWithheldSources - totalWithheldDocs);

    if (docsCount > 0 && sourcesCount > 0 && diff > 1000) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: AuditSeverity.WARNING,
        status: AuditStatus.WARNING,
        message: `Chênh lệch ${TaxCalculatorEngine.roundCurrency(diff).toLocaleString('vi-VN')} VNĐ giữa tổng thuế đã khấu trừ kê khai và chứng từ điện tử.`,
        details: { totalWithheldSources, totalWithheldDocs, difference: diff },
        suggestedFix: 'Đối chiếu lại tổng thuế tạm khấu trừ giữa nguồn thu nhập và chứng từ khấu trừ điện tử.',
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: AuditSeverity.INFO,
      status: AuditStatus.PASSED,
      message: 'Tổng thuế tạm khấu trừ khớp hoàn toàn với chứng từ khấu trừ TNCN điện tử theo NĐ 123/2020/NĐ-CP và TT 78/2021/TT-BTC.',
    };
  }
}

export class RuleR15SmallTaxExemption implements BaseRule {
  public readonly code = 'R15';
  public readonly name = 'Miễn nộp thêm thuế sau quyết toán khi phát sinh từ 50.000 VNĐ trở xuống';
  public readonly defaultSeverity = AuditSeverity.INFO;
  public readonly category = 'FINALIZATION_POLICY';

  public async execute(context: AuditContext): Promise<RuleExecutionResult> {
    const exemptionThreshold = context.systemConfig?.exemptionThreshold ?? 50000;
    const liability = context.calculation?.taxLiability || 0;
    const deducted = context.calculation?.taxDeducted || 0;
    const rawPayable = Math.max(0, liability - deducted);

    if (context.calculation?.isExemptUnder50k || (rawPayable > 0 && rawPayable <= exemptionThreshold)) {
      return {
        ruleCode: this.code,
        ruleName: `Miễn nộp thêm thuế sau quyết toán khi phát sinh từ ${exemptionThreshold.toLocaleString('vi-VN')} VNĐ trở xuống`,
        severity: this.defaultSeverity,
        status: AuditStatus.PASSED,
        message: `Số thuế phát sinh phải nộp thêm (${rawPayable.toLocaleString('vi-VN')} VNĐ) nhỏ hơn hoặc bằng ${exemptionThreshold.toLocaleString('vi-VN')} VNĐ nên được miễn nộp theo Điểm b Khoản 2 Điều 79 Luật QLT 38/2019/QH14 và NĐ 126/2020/NĐ-CP.`,
        details: {
          taxLiability: liability,
          taxDeducted: deducted,
          rawPayable,
          exemptionThreshold,
          taxPayableFinal: 0,
          isExemptUnder50k: true,
        },
      };
    }

    return {
      ruleCode: this.code,
      ruleName: `Miễn nộp thêm thuế sau quyết toán khi phát sinh từ ${exemptionThreshold.toLocaleString('vi-VN')} VNĐ trở xuống`,
      severity: this.defaultSeverity,
      status: AuditStatus.PASSED,
      message: `Áp dụng chuẩn ngưỡng miễn nộp thêm thuế quyết toán <= ${exemptionThreshold.toLocaleString('vi-VN')} VNĐ theo Luật QLT 38/2019/QH14 và NĐ 126/2020/NĐ-CP.`,
      details: {
        taxLiability: liability,
        taxDeducted: deducted,
        exemptionThreshold,
        taxPayable: context.calculation?.taxPayable || 0,
        isExemptUnder50k: false,
      },
    };
  }
}
