// ==============================================================================
// Bộ Kiểm thử Tích hợp (Integration Tests) Kiến trúc Zero-Hardcode
// Phân hệ: Cấu hình Tham số Thuế Động & Sự liên kết với TaxCalculatorEngine & Rule Engine
// Hệ thống: ThuTra TNCN
// ==============================================================================

import { auditController } from '../../controllers/audit.controller';
import { settingRepository } from '../../repositories/setting.repository';
import { RuleR07AbnormalTaxRate } from '../../engines/rule-engine/rules/group2-income-rules';
import { 
  AuditContext, 
  AuditStatus, 
  TaxCalculationBreakdown 
} from '../../types/audit.types';
import type { SystemSettingDbEntity } from '../../types/setting.types';
import type { Request, Response } from 'express';

// Supertest-compatible mock request dispatcher
function request() {
  return {
    post: (url: string) => ({
      send: async (body: any): Promise<{ status: number; body: { success: boolean; data: TaxCalculationBreakdown; message: string } }> => {
        if (url.includes('/api/audit/calculate')) {
          const req = { body } as Request;
          let statusCode = 200;
          let responseBody: any = null;

          const res = {
            status(code: number) {
              statusCode = code;
              return this;
            },
            json(data: any) {
              responseBody = data;
              return this;
            },
          } as unknown as Response;

          await auditController.calculate(req, res, (err) => {
            throw err;
          });

          return { status: statusCode, body: responseBody };
        }
        throw new Error(`Endpoint ${url} chưa được định tuyến trong mock dispatcher`);
      },
    }),
  };
}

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

function createSetting(key: string, value: number, category = 'deduction'): SystemSettingDbEntity {
  return {
    id: `mock-${key}`,
    setting_key: key,
    category,
    description: `Mock setting for ${key}`,
    legal_basis: 'Quy định pháp luật hiện hành',
    numeric_value: value,
    text_value: null,
    json_value: null,
    unit: 'VNĐ',
    is_active: true,
    effective_from: new Date('2026-01-01'),
    effective_to: null,
    updated_by: '00000000-0000-0000-0000-000000000001',
    created_at: new Date('2026-01-01'),
    updated_at: new Date('2026-01-01'),
  };
}

export async function runDynamicTaxConfigIntegrationTests() {
  console.log('==============================================================================');
  console.log('🧪 BẮT ĐẦU KIỂM THỬ TÍCH HỢP: KIẾN TRÚC ZERO-HARDCODE THAM SỐ THUẾ ĐỘNG');
  console.log('==============================================================================\n');

  const originalGetActiveSettings = settingRepository.getActiveSettings;

  try {
    // --------------------------------------------------------------------------
    // KỊCH BẢN 1: GIẢM TRỪ BẢN THÂN & NGƯỜI PHỤ THUỘC ĐỘNG
    // --------------------------------------------------------------------------
    console.log('🔹 Kịch bản 1: Giảm trừ bản thân (15tr) & Người phụ thuộc động (6tr)');
    
    // Setup: Admin cấu hình mức mới trong system_settings
    settingRepository.getActiveSettings = async () => [
      createSetting('personal_deduction_monthly', 15000000),
      createSetting('personal_deduction_yearly', 180000000),
      createSetting('dependent_deduction_monthly', 6000000),
      createSetting('dependent_deduction_yearly', 72000000),
    ];

    // Action: User gọi API /api/audit/calculate với 2 người phụ thuộc
    const res1 = await request().post('/api/audit/calculate').send({
      grossIncome: 400000000,
      dependentsCount: 2,
      monthsInYear: 12,
    });

    // Expect
    assert(res1.status === 200, '1.1 Gọi API POST /api/audit/calculate thành công (HTTP 200)');
    assert(res1.body.success === true, '1.2 Phản hồi API có success: true');
    assert(
      res1.body.data.personalDeduction === 180000000,
      '1.3 Giảm trừ bản thân nạp động 180.000.000 VNĐ (15tr x 12 tháng)'
    );
    assert(
      res1.body.data.dependentDeduction === 144000000,
      '1.4 Giảm trừ 2 NPT nạp động 144.000.000 VNĐ (6tr x 2 người x 12 tháng)'
    );
    assert(
      res1.body.data.totalDeductions === 324000000,
      '1.5 Tổng các khoản giảm trừ chính xác: 324.000.000 VNĐ'
    );
    assert(
      res1.body.data.taxableIncome === 76000000,
      '1.6 Thu nhập tính thuế chuẩn xác: 400tr - 324tr = 76.000.000 VNĐ'
    );
    console.log('');

    // --------------------------------------------------------------------------
    // KỊCH BẢN 2: TRẦN BẢO HIỂM XÃ HỘI ĐỘNG
    // --------------------------------------------------------------------------
    console.log('🔹 Kịch bản 2: Trần bảo hiểm xã hội động (Lương cơ sở 3tr, Trần 20 lần = 60tr/tháng)');

    // Setup: Lương cơ sở = 3.000.000, Hệ số = 20, Tỷ lệ = 10.5% (Trần = 60tr/tháng -> 6.3tr/tháng -> 75.6tr/năm)
    settingRepository.getActiveSettings = async () => [
      createSetting('base_salary', 3000000, 'insurance'),
      createSetting('max_insurance_base_multiplier', 20, 'insurance'),
      createSetting('social_insurance_rate', 8.0, 'insurance'),
      createSetting('health_insurance_rate', 1.5, 'insurance'),
      createSetting('unemployment_insurance_rate', 1.0, 'insurance'),
    ];

    // Action: User khai báo mức lương 80tr/tháng (960tr/năm) và bảo hiểm 100.800.000đ (vượt trần 75.6tr)
    const res2 = await request().post('/api/audit/calculate').send({
      grossIncome: 960000000,
      insuranceAmount: 100800000,
      monthsInYear: 12,
    });

    // Expect
    assert(res2.status === 200, '2.1 Gọi API POST /api/audit/calculate thành công (HTTP 200)');
    assert(
      res2.body.data.insuranceDeduction === 75600000,
      '2.2 Bảo hiểm được tự động áp trần tối đa 75.600.000 VNĐ (60tr x 10.5% x 12 tháng) thay vì lấy 100.8tr vượt trần'
    );
    console.log('');

    // --------------------------------------------------------------------------
    // KỊCH BẢN 3: NGƯỠNG KHẤU TRỪ VÃNG LAI (RULE R07)
    // --------------------------------------------------------------------------
    console.log('🔹 Kịch bản 3: Ngưỡng khấu trừ thu nhập vãng lai động (Rule R07)');

    const mockIncomeSource = {
      id: 'src-1',
      profileId: 'profile-test',
      payerName: 'Công ty Đối tác ABC',
      payerMst: '0312345678',
      incomeType: 'casual' as const,
      totalIncomeGross: 2500000,
      taxWithheld: 0,
      insuranceDeduction: 0,
      hasContract: false,
      contractPeriodMonths: 0,
    };

    // Setup 3A: Admin nâng ngưỡng khấu trừ lên 3.000.000 VNĐ
    const context3A = {
      systemConfig: {
        withholdingThreshold: 3000000,
      },
      incomeSources: [mockIncomeSource],
      documents: [],
      dependents: [],
      profile: {} as any,
      calculation: {} as any,
    } as unknown as AuditContext;

    const ruleR07 = new RuleR07AbnormalTaxRate();
    const result3A = await ruleR07.execute(context3A);

    // Expect 3A: 2.500.000 < 3.000.000 -> Không vi phạm (PASS)
    assert(
      result3A.status === AuditStatus.PASSED,
      '3A.1 Thu nhập vãng lai 2.5tr dưới ngưỡng động 3.0tr -> Rule R07 ĐẠT (AuditStatus.PASSED)'
    );

    // Setup 3B: Admin hạ ngưỡng khấu trừ về 2.000.000 VNĐ
    const context3B = {
      systemConfig: {
        withholdingThreshold: 2000000,
      },
      incomeSources: [mockIncomeSource],
      documents: [],
      dependents: [],
      profile: {} as any,
      calculation: {} as any,
    } as unknown as AuditContext;

    const result3B = await ruleR07.execute(context3B);

    // Expect 3B: 2.500.000 >= 2.000.000 mà chưa khấu trừ -> Kích hoạt cảnh báo WARNING
    assert(
      result3B.status === AuditStatus.WARNING,
      '3B.1 Thu nhập vãng lai 2.5tr vượt ngưỡng động 2.0tr chưa khấu trừ -> Rule R07 CẢNH BÁO (AuditStatus.WARNING)'
    );
    assert(
      result3B.message.includes('10%'),
      '3B.2 Thông điệp vi phạm cảnh báo chính xác quy định khấu trừ thuế 10% tại nguồn theo Thông tư 111'
    );
    console.log('');

    // --------------------------------------------------------------------------
    // KỊCH BẢN 4: CỜ MIỄN NỘP THÊM THEO NGHỊ ĐỊNH 126
    // --------------------------------------------------------------------------
    console.log('🔹 Kịch bản 4: Cờ miễn nộp thêm thuế phát sinh động theo Nghị định 126/2020');

    // Setup: Admin cấu hình ngưỡng miễn thuế phát sinh = 100.000 VNĐ
    settingRepository.getActiveSettings = async () => [
      createSetting('personal_deduction_monthly', 11000000),
      createSetting('exemption_threshold', 100000, 'threshold'),
    ];

    // Action: Thiết lập thu nhập sao cho thuế phát sinh sau khi trừ thuế đã khấu trừ là 80.000 VNĐ
    // TNTT = 133.600.000 - 132.000.000 = 1.600.000 VNĐ x 5% = 80.000 VNĐ.
    const res4 = await request().post('/api/audit/calculate').send({
      grossIncome: 133600000,
      taxWithheld: 0,
      monthsInYear: 12,
    });

    // Expect
    assert(res4.status === 200, '4.1 Gọi API POST /api/audit/calculate thành công (HTTP 200)');
    assert(
      res4.body.data.taxLiability === 80000,
      '4.2 Thuế TNCN phát sinh chuẩn xác 80.000 VNĐ (1.6tr x 5%)'
    );
    assert(
      res4.body.data.isExemptUnder50k === true,
      '4.3 Cờ miễn nộp thêm thuế phát sinh kích hoạt chuẩn: isExemptUnder50k = true'
    );
    assert(
      res4.body.data.taxPayable === 0,
      '4.4 Giá trị taxPayable trả về được miễn nộp chuẩn xác bằng 0 VNĐ theo Nghị định 126/2020'
    );
    console.log('');

    // --------------------------------------------------------------------------
    // KỊCH BẢN 5: ĐỒNG BỘ TỨC THÌ (INSTANT SYNC) BIỂU THUẾ ĐỘNG TỪ ADMIN SANG USER
    // --------------------------------------------------------------------------
    console.log('🔹 Kịch bản 5: Đồng bộ tức thì Biểu thuế 7 bậc động từ Admin sang User (Bậc 1: 5% -> 7%)');

    // Bước 1: Giả lập Admin vừa bấm Lưu cập nhật Bậc 1 thành rate = 7% trong CSDL
    const updatedBrackets7Percent = [
      { bracket: 1, min: 0, max: 5000000, rate: 7 },
      { bracket: 2, min: 5000000, max: 10000000, rate: 10 },
      { bracket: 3, min: 10000000, max: 18000000, rate: 15 },
      { bracket: 4, min: 18000000, max: 32000000, rate: 20 },
      { bracket: 5, min: 32000000, max: 52000000, rate: 25 },
      { bracket: 6, min: 52000000, max: 80000000, rate: 30 },
      { bracket: 7, min: 80000000, max: null, rate: 35 },
    ];

    settingRepository.getActiveSettings = async () => [
      createSetting('personal_deduction_monthly', 11000000),
      {
        id: 'mock-progressive-tax-brackets',
        setting_key: 'progressive_tax_brackets',
        category: 'tax_brackets',
        description: 'Biểu thuế lũy tiến từng phần động',
        legal_basis: 'Điều 22 Luật Thuế TNCN & TT 111/2013',
        numeric_value: null,
        text_value: null,
        json_value: updatedBrackets7Percent,
        unit: 'bậc',
        is_active: true,
        effective_from: new Date('2026-01-01'),
        effective_to: null,
        updated_by: '00000000-0000-0000-0000-000000000001',
        created_at: new Date('2026-01-01'),
        updated_at: new Date('2026-01-01'),
      },
    ];

    // Bước 2: User gọi ngay lập tức API tính toán thuế POST /api/audit/calculate
    // Thu nhập gộp: 152.000.000 VNĐ. Giảm trừ bản thân (12 tháng x 11tr = 132tr) -> TNTT = 20.000.000 VNĐ.
    // Nếu dùng biểu cũ 5%: Thuế = 20.000.000 x 5% = 1.000.000 VNĐ.
    // Với biểu mới vừa lưu (7%): Thuế = 20.000.000 x 7% = 1.400.000 VNĐ!
    const res5 = await request().post('/api/audit/calculate').send({
      grossIncome: 152000000,
      monthsInYear: 12,
      dependentsCount: 0,
      insuranceAmount: 0,
      charityAmount: 0,
      taxWithheld: 0,
    });

    // Bước 3: Expect kết quả tính toán thuế phản ánh chính xác 7%
    assert(res5.status === 200, '5.1 User gọi API POST /api/audit/calculate thành công (HTTP 200)');
    assert(
      res5.body.data.taxableIncome === 20000000,
      '5.2 Thu nhập tính thuế chuẩn xác: 152tr - 132tr = 20.000.000 VNĐ'
    );
    assert(
      res5.body.data.taxLiability === 1400000,
      '5.3 Thuế TNCN phát sinh ăn ngay theo biểu thuế mới 7%: 20.000.000 x 7% = 1.400.000 VNĐ (thay vì 1.000.000 VNĐ của mức cũ 5%)'
    );
    const bracket1Detail = res5.body.data.bracketDetails?.[0];
    assert(
      bracket1Detail?.rate === 7,
      '5.4 Chi tiết Bậc 1 trả về cho User phản ánh đúng thuế suất mới rate = 7%'
    );
    assert(
      bracket1Detail?.taxAmount === 1400000,
      '5.5 Chi tiết tiền thuế Bậc 1 tính chính xác 1.400.000 VNĐ'
    );
    console.log('');

    // --------------------------------------------------------------------------
    // TỔNG KẾT BÁO CÁO INTEGRATION TEST
    // --------------------------------------------------------------------------
    console.log('==============================================================================');
    console.log(`🎉 KẾT QUẢ: ${passedTests}/${totalTests} BÀI TEST TÍCH HỢP THÀNH CÔNG (100% PASS)`);
    console.log('   Kiến trúc Zero-Hardcode phân hệ Cấu hình Tham số Thuế Động đã được xác thực toàn diện!');
    console.log('==============================================================================\n');

  } finally {
    settingRepository.getActiveSettings = originalGetActiveSettings;
  }
}

// Chạy tự động khi được gọi bằng tsx/node
runDynamicTaxConfigIntegrationTests().catch((err) => {
  console.error('\n❌ KIỂM THỬ THẤT BẠI:', err);
  process.exit(1);
});
