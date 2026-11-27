import { authService } from '../../services/auth.service';
import { userRepository } from '../../repositories/user.repository';
import { pool } from '../../config/database';
import bcrypt from 'bcryptjs';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ [FAIL] ${message}`);
    throw new Error(`Test assertion failed: ${message}`);
  }
  console.log(`  ✅ [PASS] ${message}`);
}

async function runForgotResetPasswordTests() {
  console.log('======================================================');
  console.log('   KIỂM THỬ TÍNH NĂNG QUÊN & ĐẶT LẠI MẬT KHẨU (OTP)');
  console.log('   (Security Anti-Enumeration & Complete Lifecycle)');
  console.log('======================================================\n');

  const client = await pool.connect();
  const testEmail = `test.forgot.${Date.now()}@thutra.vn`;
  const initialPassword = 'InitialPassword@123';
  const newPassword = 'NewSecretPassword@456';
  let userId = '';

  try {
    // 0. Chuẩn bị tài khoản người dùng mẫu cho bài test
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(initialPassword, salt);
    const createdUser = await userRepository.create(
      {
        email: testEmail,
        passwordHash,
        fullName: 'Người Dùng Test Quên Mật Khẩu',
        phone: '0901234567',
      },
      client
    );
    userId = createdUser.id;
    assert(Boolean(userId), 'Tạo tài khoản kiểm thử thành công');

    // 1. Kiểm tra gửi OTP cho email KHÔNG tồn tại trong hệ thống (Anti-Enumeration)
    console.log('\n🔹 Test 1: Chống lộ thông tin email (OWASP Anti-Enumeration)');
    const fakeEmail = 'nonexistent.user.999@thutra.vn';
    const fakeResult = await authService.sendForgotPasswordOtp(fakeEmail, client);
    assert(
      fakeResult.message.includes('Nếu địa chỉ email tồn tại'),
      'Phản hồi thông báo chung bảo mật khi email không tồn tại'
    );

    const fakeOtpCheck = await client.query(
      `SELECT * FROM email_verifications WHERE email = $1 AND purpose = 'forgot_password'`,
      [fakeEmail]
    );
    assert(fakeOtpCheck.rows.length === 0, 'Không sinh bản ghi OTP trong DB cho email không tồn tại');

    // 2. Gửi OTP khôi phục mật khẩu cho email hợp lệ
    console.log('\n🔹 Test 2: Gửi mã OTP khôi phục mật khẩu hợp lệ');
    const validResult = await authService.sendForgotPasswordOtp(testEmail, client);
    assert(
      validResult.message.includes('Nếu địa chỉ email tồn tại'),
      'Gửi OTP thành công cho email người dùng thật'
    );

    const otpDbRes = await client.query(
      `SELECT * FROM email_verifications 
       WHERE email = $1 AND purpose = 'forgot_password' AND is_verified = FALSE 
       ORDER BY created_at DESC LIMIT 1`,
      [testEmail]
    );
    assert(otpDbRes.rows.length === 1, 'Bản ghi OTP đã được tạo trong CSDL');
    const realOtpCode = otpDbRes.rows[0].otp_code;
    assert(realOtpCode.length === 6 && /^\d{6}$/.test(realOtpCode), 'Mã OTP sinh ra gồm đúng 6 chữ số');

    // 3. Validation đầu vào: Mã OTP rỗng hoặc sai độ dài
    console.log('\n🔹 Test 3: Validation đầu vào khi đặt lại mật khẩu');
    let validationPassed = false;
    try {
      await authService.resetPassword(
        { email: testEmail, otpCode: '123', newPassword: 'newPassword123' },
        client
      );
    } catch (e: any) {
      validationPassed = e.message.includes('6 chữ số');
    }
    assert(validationPassed, 'Chặn đặt lại mật khẩu khi OTP không đúng 6 số');

    // 4. Validation: Mật khẩu mới quá ngắn (< 6 ký tự)
    let passwordLengthPassed = false;
    try {
      await authService.resetPassword(
        { email: testEmail, otpCode: realOtpCode, newPassword: '123' },
        client
      );
    } catch (e: any) {
      passwordLengthPassed = e.message.includes('tối thiểu 6 ký tự');
    }
    assert(passwordLengthPassed, 'Chặn mật khẩu mới dưới 6 ký tự');

    // 5. Đặt lại mật khẩu với OTP sai
    console.log('\n🔹 Test 4: Kiểm tra OTP sai');
    let wrongOtpPassed = false;
    try {
      await authService.resetPassword(
        { email: testEmail, otpCode: '999999', newPassword },
        client
      );
    } catch (e: any) {
      wrongOtpPassed = e.message.includes('không chính xác');
    }
    assert(wrongOtpPassed, 'Báo lỗi chính xác khi người dùng nhập sai mã OTP');

    // 6. Đặt lại mật khẩu thành công với OTP đúng
    console.log('\n🔹 Test 5: Đặt lại mật khẩu thành công');
    const resetResult = await authService.resetPassword(
      { email: testEmail, otpCode: realOtpCode, newPassword },
      client
    );
    assert(
      resetResult.message.includes('thành công'),
      'Đặt lại mật khẩu thành công với OTP hợp lệ'
    );

    // Kiểm tra trạng thái OTP trong CSDL đã chuyển is_verified = TRUE
    const verifiedOtpCheck = await client.query(
      `SELECT is_verified FROM email_verifications WHERE id = $1`,
      [otpDbRes.rows[0].id]
    );
    assert(verifiedOtpCheck.rows[0].is_verified === true, 'Mã OTP đã được đánh dấu đã sử dụng (is_verified = TRUE)');

    // 7. Đăng nhập ngay lập tức bằng mật khẩu mới
    console.log('\n🔹 Test 6: Đăng nhập bằng mật khẩu mới');
    const loginNewRes = await authService.login(
      { email: testEmail, password: newPassword },
      client
    );
    assert(Boolean(loginNewRes.accessToken), 'Đăng nhập thành công với mật khẩu mới, cấp phát Access Token');
    assert(loginNewRes.user.email === testEmail.toLowerCase(), 'Thông tin phiên đăng nhập chính xác');

    // Mật khẩu cũ không thể đăng nhập được nữa
    let oldPasswordBlocked = false;
    try {
      await authService.login({ email: testEmail, password: initialPassword }, client);
    } catch {
      oldPasswordBlocked = true;
    }
    assert(oldPasswordBlocked, 'Mật khẩu cũ đã bị vô hiệu hóa hoàn toàn');

    // 8. Chống sử dụng lại mã OTP (Replay Attack)
    console.log('\n🔹 Test 7: Chống tấn công Replay Attack bằng OTP cũ');
    let replayBlocked = false;
    try {
      await authService.resetPassword(
        { email: testEmail, otpCode: realOtpCode, newPassword: 'AnotherPassword@789' },
        client
      );
    } catch (e: any) {
      replayBlocked = e.message.includes('đã được sử dụng');
    }
    assert(replayBlocked, 'Ngăn chặn thành công việc dùng lại mã OTP đã qua sử dụng');

    console.log('\n======================================================');
    console.log('🎉 TẤT CẢ 7/7 CA KIỂM THỬ QUÊN MẬT KHẨU ĐÃ PASS 100%!');
    console.log('======================================================\n');
  } finally {
    // Dọn dẹp dữ liệu kiểm thử
    if (userId) {
      await client.query(`DELETE FROM users WHERE id = $1`, [userId]);
      await client.query(`DELETE FROM email_verifications WHERE email = $1`, [testEmail]);
    }
    client.release();
    await pool.end();
  }
}

runForgotResetPasswordTests().catch((err) => {
  console.error('❌ Kiểm thử thất bại:', err);
  process.exit(1);
});
