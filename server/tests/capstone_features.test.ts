// ==============================================================================
// Bộ Kiểm thử Tính năng Bổ sung Đồ án (Freemium, Payment HMAC, Admin Pro, OTP, OCR)
// Hệ thống: ThuTra TNCN
// ==============================================================================

import crypto from 'crypto';
import { pool, withUserContext } from '../config/database';
import { PaymentGatewayFactory } from '../services/payment/payment.strategy';
import { OcrParserService } from '../services/ocr-parser.service';
import { OtpService } from '../services/otp.service';
import { subscriptionService } from '../services/subscription.service';
import { TaxCalculatorEngine } from '../engines/tax-calculator.engine';
import type { UserContext } from '../types/auth.types';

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

async function runCapstoneTests() {
  console.log('============================================================');
  console.log('🧪 KIỂM THỬ CÁC TÍNH NĂNG ĐỒ ÁN & ĐỒNG BỘ ACIL IDEA-031');
  console.log('============================================================');

  // 1. Tax Calculator progressive brackets
  const taxCalc = TaxCalculatorEngine.calculate({
    grossIncome: 240_000_000,
    personalDeductionMonths: 12,
    dependentsTotalMonths: 12,
    insuranceDeduction: 18_000_000,
    charityDeduction: 0,
    taxDeducted: 5_000_000,
  });
  assert(taxCalc.taxableIncome > 0 && taxCalc.taxLiability > 0, '1.1 TaxCalculatorEngine tính biểu lũy tiến hợp lệ');

  // 2. Payment Strategy HMAC-SHA256
  const vnpay = PaymentGatewayFactory.getStrategy('vnpay_sandbox');
  const checkout = vnpay.createCheckout({
    txnRef: 'TXN_TEST_01',
    userId: 'user-1',
    amountVnd: 99000,
    orderInfo: 'Pro',
    returnUrl: 'http://localhost:5173',
  });
  assert(
    vnpay.verifySignature('TXN_TEST_01', 99000, 'user-1', checkout.signatureHmac),
    '2.1 VNPaySandboxStrategy xác thực đúng chữ ký HMAC-SHA256'
  );
  assert(
    !vnpay.verifySignature('TXN_TEST_01', 99000, 'user-1', checkout.signatureHmac.replace(/^./, '0')),
    '2.2 VNPaySandboxStrategy từ chối chữ ký bị giả mạo'
  );

  // 3. OCR Payslip Parser
  const ocr = new OcrParserService();
  const parsedSalary = ocr.parsePayslipText(
    'Công ty: Công ty TNHH Alpha Tech\nMST: 0312345678\nTổng thu nhập: 240.000.000 đ\nThuế TNCN đã khấu trừ: 14.500.000 đ\nBảo hiểm bắt buộc: 18.000.000 đ\nThời gian: 12 tháng năm 2024'
  );
  assert(
    parsedSalary.payerMst === '0312345678' &&
      parsedSalary.grossIncome === 240000000 &&
      parsedSalary.taxWithheld === 14500000 &&
      parsedSalary.category === 'salary_contract',
    '3.1 OcrParserService bóc tách chính xác HĐLĐ từ text payslip'
  );
  const parsedFreelance = ocr.parsePayslipText('Hợp đồng dịch vụ freelance 10%\nThu nhập: 20.000.000 đ\nThuế: 2.000.000 đ');
  assert(parsedFreelance.category === 'freelance_10pct', '3.2 OcrParserService nhận diện đúng thu nhập vãng lai 10%');

  // 4. OTP Service
  const otp = OtpService.generateSixDigitOtp();
  assert(/^\d{6}$/.test(otp), '4.1 OtpService sinh OTP 6 chữ số');
  assert(
    OtpService.hashOtp('Test@Example.com', otp) === OtpService.hashOtp('test@example.com', otp),
    '4.2 OtpService chuẩn hóa email trước khi băm SHA-256'
  );

  // 5. Database Integration: Freemium 4th run block, Idempotent Payment, Super Admin 4 Constraints
  const testUserId = crypto.randomUUID();
  const testEmail = `test_${Date.now()}@example.com`;
  const superAdmin: UserContext = {
    id: '00000000-0000-0000-0000-000000000001',
    role: 'super_admin',
    email: 'superadmin@thutra.vn',
  };
  const testUser: UserContext = {
    id: testUserId,
    role: 'user',
    email: testEmail,
  };

  try {
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, role, status, cccd, mst)
       VALUES ($1, $2, 'hash', 'Test User', 'user', 'active', '079099001122', '8001234567')`,
      [testUserId, testEmail]
    );

    // 5.1 Chặn cứng ở lượt thứ 4
    await withUserContext(testUser, async (client) => {
      await subscriptionService.checkAndConsumeAuditQuota(client, testUserId, 'user');
      await subscriptionService.checkAndConsumeAuditQuota(client, testUserId, 'user');
      await subscriptionService.checkAndConsumeAuditQuota(client, testUserId, 'user');

      let blocked4th = false;
      try {
        await subscriptionService.checkAndConsumeAuditQuota(client, testUserId, 'user');
      } catch (e: any) {
        blocked4th = e.statusCode === 402;
      }
      assert(blocked4th, '5.1 Tài khoản mới bị chặn cứng ở lượt thẩm tra thứ 4 (402 Payment Required)');
    });

    // 5.2 Thanh toán Sandbox tự động kích hoạt Pro + Idempotent
    const checkoutData = await withUserContext(testUser, async (client) => {
      return subscriptionService.createCheckout(client, testUserId, 'momo_sandbox', 'http://localhost:5173');
    });
    const confirm1 = await subscriptionService.confirmSandboxPayment(
      testUser,
      checkoutData.transaction.txn_ref,
      checkoutData.checkout.signatureHmac
    );
    const confirm2 = await subscriptionService.confirmSandboxPayment(
      testUser,
      checkoutData.transaction.txn_ref,
      checkoutData.checkout.signatureHmac
    );
    assert(
      !confirm1.alreadyProcessed &&
        confirm1.subscription.plan_type === 'pro_yearly' &&
        Number(confirm1.subscription.amount_vnd) === 99000 &&
        confirm1.subscription.grant_source === 'payment_gateway',
      '5.2 Thanh toán Sandbox kích hoạt gói Pro 99.000đ trong 1 transaction'
    );
    assert(confirm2.alreadyProcessed === true, '5.3 Xác nhận thanh toán lặp lại xử lý Idempotent');

    // 5.3 Super Admin 4 ràng buộc
    let selfBlocked = false;
    try {
      await subscriptionService.adminManageSubscription(superAdmin, superAdmin.id, 'revoke_pro', 'Test');
    } catch (e: any) {
      selfBlocked = e.statusCode === 403;
    }
    assert(selfBlocked, '5.4 Ràng buộc 1: Chặn super_admin tự thao tác trên chính tài khoản của mình');

    let emptyReasonBlocked = false;
    try {
      await subscriptionService.adminManageSubscription(superAdmin, testUserId, 'revoke_pro', '  ');
    } catch (e: any) {
      emptyReasonBlocked = e.statusCode === 400;
    }
    assert(emptyReasonBlocked, '5.5 Ràng buộc 4: Bắt buộc nhập lý do khi thao tác');

    const originalExpires = confirm1.subscription.expires_at;
    const revoked = await subscriptionService.adminManageSubscription(
      superAdmin,
      testUserId,
      'revoke_pro',
      'Kiểm tra thu hồi tạm thời'
    );
    assert(
      revoked.status === 'revoked' &&
        new Date(revoked.expires_at!).getTime() === new Date(originalExpires!).getTime(),
      '5.6 Ràng buộc 3: Tắt Pro chuyển sang revoked và giữ nguyên expires_at gốc'
    );

    const restored = await subscriptionService.adminManageSubscription(
      superAdmin,
      testUserId,
      'restore_pro',
      'Khôi phục lại đúng hạn cũ'
    );
    assert(
      restored.status === 'active' &&
        new Date(restored.expires_at!).getTime() === new Date(originalExpires!).getTime(),
      '5.7 Ràng buộc 3: Khôi phục Pro trả lại đúng trạng thái active và hạn cũ'
    );

    const granted = await subscriptionService.adminManageSubscription(
      superAdmin,
      testUserId,
      'grant_pro',
      'Cấp Pro kiểm thử nội bộ'
    );
    assert(
      granted.grant_source === 'admin_grant' && Number(granted.amount_vnd) === 0,
      '5.8 Ràng buộc 2: admin_grant tách biệt nguồn cấp với amount_vnd = 0đ'
    );

    const logRes = await pool.query(
      `SELECT action_type FROM audit_logs WHERE user_id = $1 AND action_type LIKE 'SUBSCRIPTION_%'`,
      [testUserId]
    );
    assert(logRes.rows.length === 3, '5.9 Ràng buộc 4: Toàn bộ thao tác được ghi vào audit_logs');
  } finally {
    await pool.query(`DELETE FROM users WHERE id = $1`, [testUserId]);
    await pool.end();
  }

  console.log('------------------------------------------------------------');
  console.log(`🎉 KẾT QUẢ: ${passedTests}/${totalTests} TEST CASES ĐẠT!`);
  console.log('------------------------------------------------------------');
}

runCapstoneTests().catch((err) => {
  console.error('❌ Test suite lỗi:', err);
  process.exit(1);
});
