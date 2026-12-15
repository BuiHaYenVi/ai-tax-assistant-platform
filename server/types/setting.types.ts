// ==============================================================================
// Định nghĩa Kiểu dữ liệu Tham số Hệ thống & Biểu thuế (Setting Types)
// Hệ thống: ThuTra TNCN - Giai đoạn 4.2
// ==============================================================================

export interface DynamicTaxBracket {
  bracket: number;
  min: number;
  max: number | null;
  rate: number;
}

export interface TaxBracketDto {
  bracketLevel: number;
  monthlyMin: number;
  monthlyMax: number | null;
  yearlyMin: number;
  yearlyMax: number | null;
  taxRate: number;
  subtractionAmount: number;
  quickCalcFormula: string;
  isActive: boolean;
}

export interface SettlementDeadlineConfigDto {
  month: number;
  day: number;
  shiftOnHoliday: boolean;
  holidays: string[];
  yearOverrides: Record<string, string>;
  latePaymentDailyRate: number;
}

export interface PublicSettingsResponseDto {
  personalDeductionMonthly: number;
  personalDeductionYearly: number;
  dependentDeductionMonthly: number;
  dependentDeductionYearly: number;
  baseSalary: number;
  regionalMinWageZone1: number;
  maxInsuranceBaseMultiplier: number;
  insuranceRates: {
    social: number;
    health: number;
    unemployment: number;
  };
  withholdingFlatRate: number;
  withholdingThreshold: number;
  exemptionThreshold: number;
  maxVoluntaryPensionYearly: number;
  taxBrackets: TaxBracketDto[];
  progressiveTaxBrackets?: DynamicTaxBracket[];
  settlementDeadlineConfig?: SettlementDeadlineConfigDto;
}

export interface SystemSettingDbEntity {
  id: string;
  setting_key: string;
  category: string;
  description: string;
  legal_basis: string;
  numeric_value: number | string | null;
  text_value: string | null;
  json_value: any | null;
  unit: string;
  is_active: boolean;
  effective_from: string;
  effective_to: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface SystemSettingDto {
  id: string;
  settingKey: string;
  category: string;
  description: string;
  legalBasis: string;
  numericValue: number | null;
  textValue: string | null;
  unit: string;
  isActive: boolean;
  effectiveFrom: string;
  effectiveTo?: string | null;
  updatedAt: string;
}

export interface UpdateSettingItemDto {
  key: string;
  numericValue?: number;
  textValue?: string;
  jsonValue?: any;
  value?: any;
  settingValue?: any;
  isActive?: boolean;
}

export interface UpdateSettingsRequestDto {
  settings?: UpdateSettingItemDto[];
  settingKey?: string;
  key?: string;
  numericValue?: number;
  textValue?: string;
  jsonValue?: any;
  value?: any;
  settingValue?: any;
  isActive?: boolean;
  progressiveTaxBrackets?: DynamicTaxBracket[];
}
