// ==============================================================================
// Định nghĩa Kiểu Dữ liệu Xuất Hồ sơ & Báo cáo Quyết toán Thuế
// Hệ thống: ThuTra TNCN - Mẫu 02/QTT-TNCN (XML) & Phiếu Giải trình (PDF)
// ==============================================================================

import type { 
  IncomeSourceDto, 
  DependentDto, 
  TaxDocumentDto, 
  TaxBracketDetail, 
  RuleExecutionResult 
} from './business.types';

export interface TaxpayerExportInfo {
  fullName: string;
  mst: string;
  cccd: string;
  phone?: string;
  email?: string;
  address?: string;
  taxDepartmentCode?: string;
  taxDepartmentName?: string;
}

export interface SettlementFinancialSummary {
  taxYear: number;
  grossIncome: number;
  personalDeduction: number;
  dependentDeduction: number;
  insuranceDeduction: number;
  charityDeduction: number;
  voluntaryPensionDeduction: number;
  totalDeductions: number;
  taxableIncome: number;
  taxLiability: number;
  taxDeducted: number;
  taxRefund: number;
  taxPayable: number;
  isExemptUnder50k: boolean;
  exemptionThreshold?: number;
  appliedBracket: number;
  bracketDetails: TaxBracketDetail[];
}

export interface TaxSettlementExportData {
  taxpayer: TaxpayerExportInfo;
  financial: SettlementFinancialSummary;
  incomeSources: IncomeSourceDto[];
  dependents: DependentDto[];
  documents?: TaxDocumentDto[];
  findings?: RuleExecutionResult[];
  auditRunId?: string | null;
  exportTimestamp?: string;
}
