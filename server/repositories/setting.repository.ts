// ==============================================================================
// Tầng Truy cập Dữ liệu Tham số Hệ thống (Setting Repository / DAO)
// Hệ thống: ThuTra TNCN - Giai đoạn 4.2
// ==============================================================================

import { PoolClient } from 'pg';
import { 
  SystemSettingDbEntity, 
  TaxBracketDto 
} from '../types/setting.types';

export class SettingRepository {
  /**
   * Truy vấn toàn bộ các tham số hệ thống đang kích hoạt
   */
  public async getActiveSettings(client: PoolClient): Promise<SystemSettingDbEntity[]> {
    if (!client || typeof client.query !== 'function') return [];
    const query = `
      SELECT 
        id,
        setting_key,
        category,
        description,
        legal_basis,
        numeric_value,
        text_value,
        json_value,
        unit,
        is_active,
        effective_from,
        effective_to,
        updated_by,
        created_at,
        updated_at
      FROM system_settings
      WHERE is_active = true
      ORDER BY category ASC, setting_key ASC;
    `;
    const res = await client.query<SystemSettingDbEntity>(query);
    return res.rows;
  }

  /**
   * Truy vấn danh mục biểu thuế lũy tiến 7 bậc đang kích hoạt
   */
  public async getActiveTaxBrackets(client: PoolClient): Promise<TaxBracketDto[]> {
    if (!client || typeof client.query !== 'function') return [];
    const query = `
      SELECT 
        bracket_level AS "bracketLevel",
        monthly_min::numeric AS "monthlyMin",
        monthly_max::numeric AS "monthlyMax",
        yearly_min::numeric AS "yearlyMin",
        yearly_max::numeric AS "yearlyMax",
        tax_rate::numeric AS "taxRate",
        subtraction_amount::numeric AS "subtractionAmount",
        quick_calc_formula AS "quickCalcFormula",
        is_active AS "isActive"
      FROM progressive_tax_brackets
      WHERE is_active = true
      ORDER BY bracket_level ASC;
    `;
    const res = await client.query<TaxBracketDto>(query);
    return res.rows.map((row) => ({
      ...row,
      monthlyMin: Number(row.monthlyMin),
      monthlyMax: row.monthlyMax !== null ? Number(row.monthlyMax) : null,
      yearlyMin: Number(row.yearlyMin),
      yearlyMax: row.yearlyMax !== null ? Number(row.yearlyMax) : null,
      taxRate: Number(row.taxRate),
      subtractionAmount: Number(row.subtractionAmount),
    }));
  }

  /**
   * Truy vấn danh sách toàn bộ cài đặt (bao gồm cả trạng thái vô hiệu hóa)
   */
  public async getAllSettings(client: PoolClient): Promise<SystemSettingDbEntity[]> {
    const query = `
      SELECT *
      FROM system_settings
      ORDER BY category ASC, setting_key ASC;
    `;
    const res = await client.query<SystemSettingDbEntity>(query);
    return res.rows;
  }

  /**
   * Truy vấn một tham số hệ thống theo setting_key
   */
  public async getSettingByKey(client: PoolClient, key: string): Promise<SystemSettingDbEntity | null> {
    if (!client || typeof client.query !== 'function') return null;
    const query = `
      SELECT 
        id,
        setting_key,
        category,
        description,
        legal_basis,
        numeric_value,
        text_value,
        json_value,
        unit,
        is_active,
        effective_from,
        effective_to,
        updated_by,
        created_at,
        updated_at
      FROM system_settings
      WHERE setting_key = $1
      LIMIT 1;
    `;
    const res = await client.query<SystemSettingDbEntity>(query, [key]);
    return res.rows[0] || null;
  }

  /**
   * Cập nhật hoặc thêm mới tham số hệ thống theo setting_key (Upsert PostgreSQL an toàn)
   * Sử dụng ON CONFLICT (setting_key) DO UPDATE
   */
  public async updateSettingByKey(
    client: PoolClient,
    userId: string,
    key: string,
    data: {
      numericValue?: number;
      textValue?: string;
      jsonValue?: any;
      isActive?: boolean;
    }
  ): Promise<SystemSettingDbEntity | null> {
    const isValidUuid = (id?: string) =>
      typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

    let safeUserId: string | null = null;
    if (isValidUuid(userId)) {
      try {
        const userCheck = await client.query('SELECT id FROM users WHERE id = $1 LIMIT 1', [userId]);
        if (userCheck.rows && userCheck.rows.length > 0) {
          safeUserId = userId;
        }
      } catch {
        safeUserId = null;
      }
    }

    const jsonStr = data.jsonValue !== undefined && data.jsonValue !== null
      ? (typeof data.jsonValue === 'string' ? data.jsonValue : JSON.stringify(data.jsonValue))
      : null;

    const upsertQuery = `
      INSERT INTO system_settings (
        setting_key,
        category,
        description,
        legal_basis,
        numeric_value,
        text_value,
        json_value,
        unit,
        is_active,
        effective_from,
        updated_by,
        created_at,
        updated_at
      )
      VALUES (
        $1,
        'tax_brackets',
        'Biểu thuế lũy tiến từng phần',
        'Điều 22 Luật Thuế TNCN & TT 111/2013',
        $2,
        $3,
        $4::jsonb,
        'bậc',
        COALESCE($5, true),
        CURRENT_DATE,
        $6,
        CLOCK_TIMESTAMP(),
        CLOCK_TIMESTAMP()
      )
      ON CONFLICT (setting_key) DO UPDATE
      SET 
        numeric_value = COALESCE(EXCLUDED.numeric_value, system_settings.numeric_value),
        text_value = COALESCE(EXCLUDED.text_value, system_settings.text_value),
        json_value = CASE 
          WHEN EXCLUDED.json_value IS NOT NULL THEN EXCLUDED.json_value 
          ELSE system_settings.json_value 
        END,
        is_active = COALESCE(EXCLUDED.is_active, system_settings.is_active, true),
        updated_by = EXCLUDED.updated_by,
        updated_at = CLOCK_TIMESTAMP()
      RETURNING *;
    `;

    try {
      const res = await client.query<SystemSettingDbEntity>(upsertQuery, [
        key,
        data.numericValue !== undefined ? data.numericValue : null,
        data.textValue !== undefined ? data.textValue : null,
        jsonStr,
        data.isActive !== undefined ? data.isActive : null,
        safeUserId,
      ]);

      const upsertResult = res.rows[0] || null;
      console.log('3. DB_RETURNING:', upsertResult);
      return upsertResult;
    } catch (error: any) {
      // Cơ chế tự động khắc phục nếu gặp lỗi vi phạm khóa ngoại trên updated_by (mã 23503)
      if (error && (error.code === '23503' || error.message?.includes('violates foreign key constraint'))) {
        console.warn('⚠️ Phát hiện lỗi Foreign Key trên updated_by. Tự động fallback updated_by = null để bảo toàn lưu dữ liệu.');
        const retryRes = await client.query<SystemSettingDbEntity>(upsertQuery, [
          key,
          data.numericValue !== undefined ? data.numericValue : null,
          data.textValue !== undefined ? data.textValue : null,
          jsonStr,
          data.isActive !== undefined ? data.isActive : null,
          null,
        ]);
        const retryResult = retryRes.rows[0] || null;
        console.log('3. DB_RETURNING (Retry with null updated_by):', retryResult);
        return retryResult;
      }

      console.error('🔥 SQL_FATAL_ERROR:', error);
      throw new Error('Lỗi Database: ' + error.message);
    }
  }

  public async syncProgressiveTaxBracketsTable(
    client: PoolClient,
    brackets: any[]
  ): Promise<void> {
    if (!client || typeof client.query !== 'function' || !Array.isArray(brackets) || brackets.length === 0) {
      return;
    }

    const sorted = [...brackets]
      .map((b: any, idx: number) => ({
        bracketLevel: Number(b.bracket ?? b.level ?? b.tier ?? b.bracketLevel ?? idx + 1),
        min: Number(b.min ?? b.minIncome ?? b.monthlyMin ?? b.monthly_min ?? 0),
        max:
          b.max !== null && b.max !== undefined && b.max !== ''
            ? Number(b.max)
            : b.maxIncome !== null && b.maxIncome !== undefined && b.maxIncome !== ''
            ? Number(b.maxIncome)
            : b.monthlyMax !== null && b.monthlyMax !== undefined && b.monthlyMax !== ''
            ? Number(b.monthlyMax)
            : null,
        rate: Number(b.rate ?? b.taxRate ?? b.tax_rate ?? 0),
        providedSub:
          b.quickDeduction !== undefined && b.quickDeduction !== null && b.quickDeduction !== ''
            ? Number(b.quickDeduction)
            : b.subtractionAmount !== undefined && b.subtractionAmount !== null && b.subtractionAmount !== ''
            ? Number(b.subtractionAmount)
            : null,
      }))
      .sort((a, b) => a.bracketLevel - b.bracketLevel);

    const activeLevels: number[] = [];
    let prevSub = 0;
    let prevRate = 0;

    for (let idx = 0; idx < sorted.length; idx++) {
      const item = sorted[idx];
      const subtractionAmount =
        idx === 0 ? 0 : prevSub + Math.round((item.min * (item.rate - prevRate)) / 100);
      prevSub = subtractionAmount;
      prevRate = item.rate;

      const yearlyMin = item.min * 12;
      const yearlyMax = item.max !== null ? item.max * 12 : null;
      const quickCalcFormula =
        subtractionAmount > 0
          ? `TNTT x ${item.rate}% - ${subtractionAmount.toLocaleString('vi-VN')}đ`
          : `TNTT x ${item.rate}%`;

      if (item.bracketLevel >= 1 && item.bracketLevel <= 7) {
        activeLevels.push(item.bracketLevel);
        await client.query(
          `INSERT INTO progressive_tax_brackets (
             bracket_level, monthly_min, monthly_max, yearly_min, yearly_max, tax_rate, subtraction_amount, quick_calc_formula, is_active
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)
           ON CONFLICT (bracket_level)
           DO UPDATE SET
             monthly_min = EXCLUDED.monthly_min,
             monthly_max = EXCLUDED.monthly_max,
             yearly_min = EXCLUDED.yearly_min,
             yearly_max = EXCLUDED.yearly_max,
             tax_rate = EXCLUDED.tax_rate,
             subtraction_amount = EXCLUDED.subtraction_amount,
             quick_calc_formula = EXCLUDED.quick_calc_formula,
             is_active = true`,
          [
            item.bracketLevel,
            item.min,
            item.max,
            yearlyMin,
            yearlyMax,
            item.rate,
            subtractionAmount,
            quickCalcFormula.slice(0, 100),
          ]
        );
      }
    }

    if (activeLevels.length > 0) {
      await client.query(
        `UPDATE progressive_tax_brackets
         SET is_active = false
         WHERE NOT (bracket_level = ANY($1::smallint[]))`,
        [activeLevels]
      );
    }
  }
}

export const settingRepository = new SettingRepository();
