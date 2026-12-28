// ==============================================================================
// Tầng Dịch vụ Nghiệp vụ Tham số Hệ thống (Setting Service)
// Hệ thống: ThuTra TNCN - Giai đoạn 4.2
// ==============================================================================

import { PoolClient } from 'pg';
import { pool } from '../config/database';
import { settingRepository } from '../repositories/setting.repository';
import { 
  PublicSettingsResponseDto, 
  UpdateSettingsRequestDto, 
  UpdateSettingItemDto,
  DynamicTaxBracket
} from '../types/setting.types';
import { DEFAULT_DYNAMIC_TAX_BRACKETS } from '../engines/tax-calculator.engine';

const DEFAULT_2026_TAX_BRACKETS: DynamicTaxBracket[] = [
  { bracket: 1, min: 0, max: 10000000, rate: 5 },
  { bracket: 2, min: 10000000, max: 30000000, rate: 10 },
  { bracket: 3, min: 30000000, max: 60000000, rate: 20 },
  { bracket: 4, min: 60000000, max: 100000000, rate: 30 },
  { bracket: 5, min: 100000000, max: null, rate: 35 },
];
import type { UserContext } from '../types/auth.types';
import { 
  ForbiddenError, 
  ValidationError 
} from '../errors/app-error';

export class SettingService {
  private cachedSettings: PublicSettingsResponseDto | null = null;
  private cacheExpiresAt: number = 0;

  /**
   * Lấy cấu hình tham số thuế công khai và bảng kê 7 bậc lũy tiến (Public Route)
   */
  public async getPublicSettings(client: PoolClient): Promise<PublicSettingsResponseDto> {
    const settingsList = await settingRepository.getActiveSettings(client);
    const taxBrackets = await settingRepository.getActiveTaxBrackets(client);

    // Tạo Map để tra cứu nhanh theo setting_key
    const settingsMap = new Map<string, number>();
    for (const s of settingsList) {
      if (s.numeric_value !== null && s.numeric_value !== undefined) {
        settingsMap.set(s.setting_key, Number(s.numeric_value));
      }
    }

    // Nạp biểu thuế lũy tiến động từ system_settings
    let bracketsSetting = settingsList.find((s) => s.setting_key === 'progressive_tax_brackets');
    if (!bracketsSetting) {
      // Dự phòng query trực tiếp nếu bản ghi chưa nằm trong danh sách active thông thường
      try {
        bracketsSetting = (await settingRepository.getSettingByKey(client, 'progressive_tax_brackets')) || undefined;
      } catch (err: unknown) {
        console.warn('[SettingService] Lỗi khi truy vấn trực tiếp progressive_tax_brackets:', err);
      }
    }

    let dynamicTaxBrackets: DynamicTaxBracket[] =
      DEFAULT_2026_TAX_BRACKETS.length > 0 ? DEFAULT_2026_TAX_BRACKETS : DEFAULT_DYNAMIC_TAX_BRACKETS;
    if (bracketsSetting && bracketsSetting.json_value) {
      try {
        const rawJson = bracketsSetting.json_value;
        const parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
        if (Array.isArray(parsed) && parsed.length > 0) {
          dynamicTaxBrackets = parsed
            .map((item: any, idx: number) => ({
              bracket: Number(item.bracket ?? item.level ?? item.tier ?? item.bracketLevel ?? idx + 1),
              min: Number(item.min ?? item.minIncome ?? item.monthlyMin ?? item.monthly_min ?? 0),
              max:
                item.max !== null && item.max !== undefined && item.max !== ''
                  ? Number(item.max)
                  : item.maxIncome !== null && item.maxIncome !== undefined && item.maxIncome !== ''
                  ? Number(item.maxIncome)
                  : item.monthlyMax !== null && item.monthlyMax !== undefined && item.monthlyMax !== ''
                  ? Number(item.monthlyMax)
                  : null,
              rate: Number(item.rate ?? item.taxRate ?? item.tax_rate ?? 0),
            }))
            .sort((a, b) => a.bracket - b.bracket);
        }
      } catch (err: unknown) {
        console.warn('[SettingService] Lỗi parse json_value progressive_tax_brackets:', err);
      }
    } else if (taxBrackets.length > 0) {
      dynamicTaxBrackets = taxBrackets.map((tb) => ({
        bracket: tb.bracketLevel,
        min: tb.monthlyMin,
        max: tb.monthlyMax,
        rate: tb.taxRate,
      }));
    }

    let runningSub = 0;
    let runningRate = 0;
    const synchronizedTaxBrackets: TaxBracketDto[] = dynamicTaxBrackets.map((item, idx) => {
      const existing = taxBrackets.find((tb) => tb.bracketLevel === item.bracket);
      const computedSub =
        idx === 0 ? 0 : runningSub + Math.round((item.min * (item.rate - runningRate)) / 100);
      runningSub = computedSub;
      runningRate = item.rate;
      return {
        bracketLevel: item.bracket,
        monthlyMin: item.min,
        monthlyMax: item.max,
        yearlyMin: item.min * 12,
        yearlyMax: item.max !== null ? item.max * 12 : null,
        taxRate: item.rate,
        subtractionAmount: existing ? existing.subtractionAmount : computedSub,
        quickCalcFormula: existing
          ? existing.quickCalcFormula
          : computedSub > 0
          ? `TNTT x ${item.rate}% - ${computedSub.toLocaleString('vi-VN')}đ`
          : `TNTT x ${item.rate}%`,
        isActive: true,
      };
    });

    const holidayShiftSetting = settingsList.find((s) => s.setting_key === 'settlement_deadline_holiday_shift');
    let holidays: string[] = ['04-30', '05-01'];
    let yearOverrides: Record<string, string> = {};
    if (holidayShiftSetting?.json_value) {
      try {
        const parsedHolidayJson =
          typeof holidayShiftSetting.json_value === 'string'
            ? JSON.parse(holidayShiftSetting.json_value)
            : holidayShiftSetting.json_value;
        if (parsedHolidayJson && typeof parsedHolidayJson === 'object') {
          if (Array.isArray(parsedHolidayJson.holidays)) {
            holidays = parsedHolidayJson.holidays.filter((h: unknown): h is string => typeof h === 'string');
          }
          if (parsedHolidayJson.yearOverrides && typeof parsedHolidayJson.yearOverrides === 'object') {
            const cleanedOverrides: Record<string, string> = {};
            for (const [k, v] of Object.entries(parsedHolidayJson.yearOverrides)) {
              if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
                cleanedOverrides[k] = v;
              }
            }
            yearOverrides = cleanedOverrides;
          }
        }
      } catch {
      }
    }

    const deadlineMonth = Math.min(12, Math.max(1, Math.round(settingsMap.get('settlement_deadline_month') ?? 4)));
    const deadlineDay = Math.min(31, Math.max(1, Math.round(settingsMap.get('settlement_deadline_day') ?? 30)));
    const shiftOnHoliday =
      Number(holidayShiftSetting?.numeric_value ?? settingsMap.get('settlement_deadline_holiday_shift') ?? 0) === 1;
    const latePaymentDailyRate = Number(settingsMap.get('late_payment_daily_rate') ?? 0.03);

    return {
      personalDeductionMonthly: settingsMap.get('personal_deduction_monthly') ?? 15500000,
      personalDeductionYearly: settingsMap.get('personal_deduction_yearly') ?? 186000000,
      dependentDeductionMonthly: settingsMap.get('dependent_deduction_monthly') ?? 6200000,
      dependentDeductionYearly: settingsMap.get('dependent_deduction_yearly') ?? 74400000,
      baseSalary: settingsMap.get('base_salary') ?? 2530000,
      regionalMinWageZone1: settingsMap.get('regional_min_wage_zone1') ?? 5310000,
      maxInsuranceBaseMultiplier: settingsMap.get('max_insurance_base_multiplier') ?? 20,
      insuranceRates: {
        social: settingsMap.get('social_insurance_rate') ?? 8.0,
        health: settingsMap.get('health_insurance_rate') ?? 1.5,
        unemployment: settingsMap.get('unemployment_insurance_rate') ?? 1.0,
      },
      withholdingFlatRate: settingsMap.get('withholding_flat_rate') ?? 10.0,
      withholdingThreshold: settingsMap.get('withholding_threshold') ?? 5000000,
      exemptionThreshold: Math.round(
        settingsMap.get('exemption_threshold') ??
          settingsMap.get('tax_exemption_threshold') ??
          50000
      ),
      maxVoluntaryPensionYearly: settingsMap.get('max_voluntary_pension_yearly') ?? 12000000,
      taxBrackets: synchronizedTaxBrackets,
      progressiveTaxBrackets: dynamicTaxBrackets,
      settlementDeadlineConfig: {
        month: deadlineMonth,
        day: deadlineDay,
        shiftOnHoliday,
        holidays,
        yearOverrides,
        latePaymentDailyRate,
      },
    };
  }

  /**
   * Lấy cấu hình tham số thuế hiện hành (tự động mở/đóng client từ pool nếu không truyền client)
   * Có cache bộ nhớ ngắn hạn và timeout 2000ms để không bao giờ làm treo luồng chat
   */
  public async getCurrentTaxSettings(externalClient?: PoolClient): Promise<PublicSettingsResponseDto> {
    if (externalClient) {
      return this.getPublicSettings(externalClient);
    }

    if (this.cachedSettings && Date.now() < this.cacheExpiresAt) {
      return this.cachedSettings;
    }

    let client: PoolClient | null = null;
    try {
      const fetchPromise = (async () => {
        client = await pool.connect();
        return await this.getPublicSettings(client);
      })();

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('CSDL phản hồi cấu hình thuế quá chậm (2000ms timeout)')), 2000)
      );

      const result = await Promise.race([fetchPromise, timeoutPromise]);
      this.cachedSettings = result;
      this.cacheExpiresAt = Date.now() + 60000; // Cache 60 giây
      return result;
    } catch (err: unknown) {
      console.warn('[SettingService] Lỗi kết nối CSDL lấy settings, sử dụng cấu hình mặc định:', err);
      return {
        personalDeductionMonthly: 15500000,
        personalDeductionYearly: 186000000,
        dependentDeductionMonthly: 6200000,
        dependentDeductionYearly: 74400000,
        baseSalary: 2530000,
        regionalMinWageZone1: 5310000,
        maxInsuranceBaseMultiplier: 20,
        insuranceRates: { social: 8.0, health: 1.5, unemployment: 1.0 },
        withholdingFlatRate: 10.0,
        withholdingThreshold: 5000000,
        exemptionThreshold: 50000,
        maxVoluntaryPensionYearly: 12000000,
        taxBrackets: DEFAULT_2026_TAX_BRACKETS.map((item) => ({
          bracketLevel: item.bracket,
          monthlyMin: item.min,
          monthlyMax: item.max,
          yearlyMin: item.min * 12,
          yearlyMax: item.max !== null ? item.max * 12 : null,
          taxRate: item.rate,
          subtractionAmount: 0,
          quickCalcFormula: `TNTT x ${item.rate}%`,
          isActive: true,
        })),
        progressiveTaxBrackets: DEFAULT_2026_TAX_BRACKETS,
      };
    } finally {
      if (client) client.release();
    }
  }

  /**
   * Cập nhật tham số hệ thống (Yêu cầu quyền super_admin)
   */
  public async updateSettings(
    user: UserContext,
    dto: UpdateSettingsRequestDto | UpdateSettingItemDto[],
    client: PoolClient
  ): Promise<{ updatedCount: number; message: string }> {
    if (user.role !== 'super_admin') {
      throw new ForbiddenError(
        'Chỉ Quản trị viên tối cao (super_admin) mới có quyền cập nhật tham số hệ thống.',
        'INSUFFICIENT_PERMISSIONS'
      );
    }

    const itemsToUpdate: UpdateSettingItemDto[] = [];

    // Trường hợp 1: Client gửi trực tiếp mảng các settings [ { key, value }, ... ]
    if (Array.isArray(dto)) {
      itemsToUpdate.push(...dto);
    } else {
      // Trường hợp 2: Client gửi object có trường settings: [ ... ]
      if (dto.settings && Array.isArray(dto.settings) && dto.settings.length > 0) {
        itemsToUpdate.push(...dto.settings);
      }

      // Trường hợp 3: Client gửi progressiveTaxBrackets: [ ... ]
      if (dto.progressiveTaxBrackets && Array.isArray(dto.progressiveTaxBrackets)) {
        itemsToUpdate.push({
          key: 'progressive_tax_brackets',
          jsonValue: dto.progressiveTaxBrackets,
        });
      }

      // Trường hợp 4: Client gửi settingKey hoặc key đơn lẻ
      const singleKey = dto.settingKey || dto.key;
      if (singleKey) {
        const rawValue = dto.jsonValue ?? dto.value ?? dto.settingValue;
        const isNumeric = typeof dto.numericValue === 'number' || (typeof rawValue === 'number');
        const isString = typeof dto.textValue === 'string' || (typeof rawValue === 'string');
        const isJson = rawValue !== undefined && typeof rawValue === 'object';

        itemsToUpdate.push({
          key: singleKey,
          numericValue: isNumeric ? (dto.numericValue ?? Number(rawValue)) : undefined,
          textValue: isString ? (dto.textValue ?? String(rawValue)) : undefined,
          jsonValue: isJson ? rawValue : dto.jsonValue,
          isActive: dto.isActive,
        });
      }
    }

    if (itemsToUpdate.length === 0) {
      throw new ValidationError('Dữ liệu cập nhật tham số không hợp lệ. Cần cung cấp settingKey hoặc danh sách settings.');
    }

    // Deduplicate theo key để tối ưu số lần truy vấn CSDL
    const uniqueItemsMap = new Map<string, UpdateSettingItemDto>();
    for (const item of itemsToUpdate) {
      const rawKey = item.key || (item as any).settingKey;
      const itemKey = rawKey === 'tax_exemption_threshold' ? 'exemption_threshold' : rawKey;
      if (itemKey) {
        uniqueItemsMap.set(itemKey, { ...item, key: itemKey });
      }
    }

    let updatedCount = 0;
    for (const [itemKey, item] of uniqueItemsMap.entries()) {

      const rawVal = item.jsonValue ?? (item as any).value ?? (item as any).settingValue;
      const isNum = typeof item.numericValue === 'number' || typeof rawVal === 'number';
      const isStr = typeof item.textValue === 'string' || typeof rawVal === 'string';
      const isObject = rawVal !== undefined && typeof rawVal === 'object';

      const numVal = isNum ? (item.numericValue ?? Number(rawVal)) : undefined;
      const strVal = isStr ? (item.textValue ?? String(rawVal)) : undefined;
      let jsonVal = isObject ? rawVal : item.jsonValue;

      if (itemKey === 'progressive_tax_brackets' && jsonVal !== undefined && jsonVal !== null) {
        const parsedArr = typeof jsonVal === 'string' ? JSON.parse(jsonVal) : jsonVal;
        if (!Array.isArray(parsedArr) || parsedArr.length === 0) {
          throw new ValidationError('Biểu thuế lũy tiến phải là mảng gồm ít nhất 1 bậc thuế hợp lệ.');
        }
        const normalized = parsedArr
          .map((b: any, idx: number) => {
            const bracket = Number(b.bracket ?? b.level ?? b.tier ?? b.bracketLevel ?? idx + 1);
            const min = Number(b.min ?? b.minIncome ?? b.monthlyMin ?? b.monthly_min ?? 0);
            const rawMax =
              b.max !== undefined ? b.max : b.maxIncome !== undefined ? b.maxIncome : b.monthlyMax;
            const max = rawMax !== null && rawMax !== undefined && rawMax !== '' ? Number(rawMax) : null;
            const rate = Number(b.rate ?? b.taxRate ?? b.tax_rate ?? 0);
            if (
              !Number.isInteger(bracket) ||
              bracket < 1 ||
              Number.isNaN(min) ||
              min < 0 ||
              (max !== null && (Number.isNaN(max) || max <= min)) ||
              Number.isNaN(rate) ||
              rate < 0 ||
              rate > 100
            ) {
              throw new ValidationError(`Dữ liệu bậc thuế số ${idx + 1} không hợp lệ.`);
            }
            return { bracket, min, max, rate };
          })
          .sort((a, b) => a.bracket - b.bracket);
        jsonVal = normalized;
      }

      const dataToSave = {
        numericValue: numVal,
        textValue: strVal,
        jsonValue: jsonVal,
        isActive: item.isActive,
      };

      const res = await settingRepository.updateSettingByKey(client, user.id, itemKey, dataToSave);
      if (res) {
        updatedCount++;
        if (itemKey === 'progressive_tax_brackets' && Array.isArray(jsonVal)) {
          await settingRepository.syncProgressiveTaxBracketsTable(client, jsonVal);
        }
      }
    }

    this.cachedSettings = null;
    this.cacheExpiresAt = 0;

    return {
      updatedCount,
      message: `Cập nhật thành công ${updatedCount} tham số hệ thống.`,
    };
  }
}

export const settingService = new SettingService();
