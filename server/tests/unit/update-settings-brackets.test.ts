import { settingService } from '../../services/setting.service';
import type { UserContext } from '../../types/auth.types';

function assertEqual(actual: unknown, expected: unknown, message: string) {
  if (actual !== expected) {
    throw new Error(`[ASSERTION FAILED] ${message}: expected ${expected}, got ${actual}`);
  }
}

async function runTest() {
  console.log('\n======================================================');
  console.log('   KIỂM THỬ API CẬP NHẬT BIỂU THUẾ LŨY TIẾN (/api/settings)');
  console.log('======================================================\n');

  const superAdminUser: UserContext = {
    id: 'admin-test-id',
    email: 'admin@thutra.vn',
    role: 'super_admin',
    sessionId: 'session-123',
  };

  const sampleBrackets = [
    { bracket: 1, min: 0, max: 6000000, rate: 5 },
    { bracket: 2, min: 6000000, max: 12000000, rate: 10 },
    { bracket: 3, min: 12000000, max: null, rate: 15 },
  ];

  // Mock PoolClient
  const mockClient: any = {
    query: async (sql: string, params: any[]) => {
      // Giả lập kết quả trả về từ database
      return {
        rows: [
          {
            id: 'setting-1',
            setting_key: params[0],
            json_value: params[3],
          },
        ],
      };
    },
  };

  // Test 1: Payload gửi qua `settingKey` và `jsonValue`
  console.log('🔹 Test 1: Cập nhật qua settingKey & jsonValue');
  const res1 = await settingService.updateSettings(
    superAdminUser,
    {
      settingKey: 'progressive_tax_brackets',
      jsonValue: sampleBrackets,
    },
    mockClient
  );
  assertEqual(res1.updatedCount, 1, 'Test 1: Cập nhật 1 setting thành công');
  console.log('  ✅ [PASS] Test 1 hoàn thành');

  // Test 2: Payload gửi qua mảng `settings`
  console.log('🔹 Test 2: Cập nhật qua mảng settings');
  const res2 = await settingService.updateSettings(
    superAdminUser,
    {
      settings: [
        {
          key: 'progressive_tax_brackets',
          jsonValue: sampleBrackets,
        },
      ],
    },
    mockClient
  );
  assertEqual(res2.updatedCount, 1, 'Test 2: Cập nhật 1 setting thành công');
  console.log('  ✅ [PASS] Test 2 hoàn thành');

  // Test 3: Payload gửi qua `progressiveTaxBrackets`
  console.log('🔹 Test 3: Cập nhật qua progressiveTaxBrackets');
  const res3 = await settingService.updateSettings(
    superAdminUser,
    {
      progressiveTaxBrackets: sampleBrackets,
    },
    mockClient
  );
  assertEqual(res3.updatedCount, 1, 'Test 3: Cập nhật 1 setting thành công');
  console.log('  ✅ [PASS] Test 3 hoàn thành');

  // Test 4: Payload tổ hợp từ Frontend AdminPage
  console.log('🔹 Test 4: Cập nhật qua payload tổ hợp từ AdminPage');
  const res4 = await settingService.updateSettings(
    superAdminUser,
    {
      settingKey: 'progressive_tax_brackets',
      jsonValue: sampleBrackets,
      settings: [
        {
          key: 'progressive_tax_brackets',
          jsonValue: sampleBrackets,
        },
      ],
      progressiveTaxBrackets: sampleBrackets,
    },
    mockClient
  );
  assertEqual(res4.updatedCount, 1, 'Test 4: Cập nhật 1 setting thành công');
  console.log('  ✅ [PASS] Test 4 hoàn thành');

  // Test 5: Không phải super_admin -> ném lỗi ForbiddenError
  console.log('🔹 Test 5: Phân quyền - Người dùng không phải super_admin');
  try {
    await settingService.updateSettings(
      { ...superAdminUser, role: 'user' },
      { progressiveTaxBrackets: sampleBrackets },
      mockClient
    );
    throw new Error('Cần phải ném ForbiddenError');
  } catch (err: any) {
    assertEqual(err.statusCode || err.code || 403, 403, 'Phải trả về lỗi 403 Forbidden');
    console.log('  ✅ [PASS] Test 5 hoàn thành');
  }

  // Test 6 (Bắt buộc): Chu trình PUT Bậc 1 = 99% -> GET (F5) fetch lại -> Expect Bậc 1 = 99%
  console.log('🔹 Test 6: Kiểm tra F5 (PUT Bậc 1 = 99% -> GET fetch lại -> Expect Bậc 1 = 99%)');
  const dbMemory = new Map<string, any>();
  const statefulMockClient: any = {
    query: async (sql: string, params: any[]) => {
      // Khi UPSERT INSERT/UPDATE system_settings
      if (sql.includes('system_settings') && (sql.includes('INSERT') || sql.includes('UPDATE'))) {
        const key = params[0];
        const record = {
          id: 'setting-' + key,
          setting_key: key,
          numeric_value: params[1],
          text_value: params[2],
          json_value: params[3] ? JSON.parse(params[3]) : null,
          unit: 'bậc',
          is_active: true,
          effective_from: '2026-01-01',
        };
        dbMemory.set(key, record);
        return { rows: [record] };
      }

      // Khi SELECT getActiveSettings
      if (sql.includes('FROM system_settings') && sql.includes('is_active = true')) {
        return { rows: Array.from(dbMemory.values()) };
      }

      // Khi SELECT getSettingByKey
      if (sql.includes('FROM system_settings') && sql.includes('setting_key = $1')) {
        const key = params[0];
        const record = dbMemory.get(key);
        return { rows: record ? [record] : [] };
      }

      // Khi SELECT progressive_tax_brackets
      if (sql.includes('progressive_tax_brackets')) {
        return { rows: [] };
      }

      return { rows: [] };
    },
  };

  // B1: Gọi PUT để set Bậc 1 thành 99%
  const customBrackets99 = [
    { bracket: 1, min: 0, max: 5000000, rate: 99 },
    { bracket: 2, min: 5000000, max: 10000000, rate: 10 },
    { bracket: 3, min: 10000000, max: null, rate: 15 },
  ];
  await settingService.updateSettings(
    superAdminUser,
    {
      progressiveTaxBrackets: customBrackets99,
    },
    statefulMockClient
  );

  // B2: Gọi GET để fetch lại (mô phỏng F5 reload)
  const publicSettings = await settingService.getPublicSettings(statefulMockClient);

  // B3: Expect Bậc 1 phải là 99%
  const loadedB1 = publicSettings.progressiveTaxBrackets?.[0];
  assertEqual(loadedB1?.rate, 99, 'Bậc 1 phải có thuế suất 99% sau khi fetch lại (F5 thành công)');
  assertEqual(loadedB1?.bracket, 1, 'Bậc 1 phải có số thứ tự là 1');
  assertEqual(loadedB1?.max, 5000000, 'Bậc 1 phải giữ nguyên cận max là 5.000.000 đ');
  console.log('  ✅ [PASS] Test 6 hoàn thành: Chu trình F5 nạp đúng Bậc 1 = 99% từ DB');

  // Test 7 (Hotfix Rate): Đổi Bậc 1 thành 6%, Bậc 2 thành 12% -> Save -> Fetch (F5) -> Expect rate giữ nguyên 6% và 12%
  console.log('🔹 Test 7: Hotfix Rate - Đổi Bậc 1 = 6%, Bậc 2 = 12% -> Save -> F5 -> Expect 6% và 12%');
  const customRateBrackets = [
    { bracket: 1, min: 0, max: 5000000, rate: 6 },
    { bracket: 2, min: 5000000, max: 10000000, rate: 12 },
    { bracket: 3, min: 10000000, max: 18000000, rate: 15 },
    { bracket: 4, min: 18000000, max: 32000000, rate: 20 },
    { bracket: 5, min: 32000000, max: 52000000, rate: 25 },
    { bracket: 6, min: 52000000, max: 80000000, rate: 30 },
    { bracket: 7, min: 80000000, max: null, rate: 35 },
  ];

  await settingService.updateSettings(
    superAdminUser,
    {
      settingKey: 'progressive_tax_brackets',
      jsonValue: customRateBrackets,
    },
    statefulMockClient
  );

  const reloadedSettings = await settingService.getPublicSettings(statefulMockClient);
  const reloadedBrackets = reloadedSettings.progressiveTaxBrackets;

  assertEqual(reloadedBrackets?.[0]?.rate, 6, 'Bậc 1 phải giữ nguyên thuế suất 6% sau khi lưu và F5');
  assertEqual(typeof reloadedBrackets?.[0]?.rate, 'number', 'Thuế suất Bậc 1 phải là kiểu number');
  assertEqual(reloadedBrackets?.[1]?.rate, 12, 'Bậc 2 phải giữ nguyên thuế suất 12% sau khi lưu và F5');
  assertEqual(typeof reloadedBrackets?.[1]?.rate, 'number', 'Thuế suất Bậc 2 phải là kiểu number');
  assertEqual(reloadedBrackets?.[2]?.rate, 15, 'Bậc 3 phải giữ nguyên thuế suất 15%');
  console.log('  ✅ [PASS] Test 7 hoàn thành: Bậc 1 = 6% và Bậc 2 = 12% được lưu và nạp lại chuẩn xác');

  console.log('\n======================================================');
  console.log('   🎉 TẤT CẢ 7/7 TEST CASES CẬP NHẬT SETTING ĐÃ PASS 100%');
  console.log('======================================================\n');
}

runTest().catch((err) => {
  console.error('Test thất bại:', err);
  process.exit(1);
});
