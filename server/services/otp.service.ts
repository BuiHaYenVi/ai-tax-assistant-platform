// ==============================================================================
// Dịch vụ Xác thực OTP qua Email (SMTP Nodemailer + Dev Fallback)
// Hệ thống: ThuTra TNCN
// ==============================================================================

import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { pool } from '../config/database';
import { env } from '../config/env.config';
import { AppError, ValidationError } from '../errors/app-error';

export type OtpPurpose = 'verify_email' | 'login_2fa';

export class OtpService {
  /**
   * Băm mã OTP bằng SHA-256 trước khi lưu xuống DB (tránh lộ OTP plaintext)
   */
  public static hashOtp(email: string, otp: string): string {
    return crypto
      .createHash('sha256')
      .update(`${email.trim().toLowerCase()}:${otp}`)
      .digest('hex');
  }

  /**
   * Sinh mã OTP 6 chữ số an toàn bằng CSPRNG (crypto.randomInt)
   */
  public static generateSixDigitOtp(): string {
    return String(crypto.randomInt(100000, 1000000));
  }

  /**
   * Gửi OTP qua Email (dùng SMTP thật nếu đã cấu hình, ngược lại chạy Fallback nội bộ)
   */
  public async sendOtp(email: string, purpose: OtpPurpose = 'verify_email') {
    const normalizedEmail = (email || '').trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      throw new ValidationError('Địa chỉ email nhận OTP không hợp lệ.');
    }

    const otp = OtpService.generateSixDigitOtp();
    const otpHash = OtpService.hashOtp(normalizedEmail, otp);

    await pool.query(
      `UPDATE email_otps SET is_used = true WHERE email = $1 AND purpose = $2 AND is_used = false`,
      [normalizedEmail, purpose]
    );

    await pool.query(
      `INSERT INTO email_otps (email, otp_hash, purpose, expires_at)
       VALUES ($1, $2, $3, CLOCK_TIMESTAMP() + INTERVAL '5 minutes')`,
      [normalizedEmail, otpHash, purpose]
    );

    const smtpHost = process.env.SMTP_HOST;
    const smtpUser = process.env.SMTP_USER;
    const smtpPass = process.env.SMTP_PASS;

    if (smtpHost && smtpUser && smtpPass) {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: parseInt(process.env.SMTP_PORT || '587', 10),
        secure: process.env.SMTP_SECURE === 'true',
        auth: { user: smtpUser, pass: smtpPass },
      });

      await transporter.sendMail({
        from: process.env.SMTP_FROM || `"ThuTra TNCN" <${smtpUser}>`,
        to: normalizedEmail,
        subject: '[ThuTra TNCN] Mã xác thực OTP của bạn (hết hạn sau 5 phút)',
        text: `Mã OTP xác thực của bạn là: ${otp}. Mã có hiệu lực trong 5 phút.`,
      });

      return {
        sent: true,
        deliveryMode: 'smtp',
        expiresInSeconds: 300,
      };
    }

    // Fallback nội bộ khi chưa cấu hình SMTP thật (phục vụ demo đồ án trên localhost)
    console.log(`[OTP Dev Fallback] Email: ${normalizedEmail} | Purpose: ${purpose} | OTP: ${otp}`);
    return {
      sent: true,
      deliveryMode: 'dev_fallback',
      expiresInSeconds: 300,
      devOtpPreview: env.NODE_ENV !== 'production' ? otp : undefined,
    };
  }

  /**
   * Kiểm tra và tiêu thụ mã OTP (tối đa 5 lần thử sai, TTL 5 phút)
   */
  public async verifyOtp(email: string, otp: string, purpose: OtpPurpose = 'verify_email') {
    const normalizedEmail = (email || '').trim().toLowerCase();
    const cleanOtp = (otp || '').trim();
    if (!normalizedEmail || !/^\d{6}$/.test(cleanOtp)) {
      throw new ValidationError('Email hoặc mã OTP (6 chữ số) không đúng định dạng.');
    }

    const res = await pool.query(
      `SELECT * FROM email_otps
       WHERE email = $1 AND purpose = $2 AND is_used = false
       ORDER BY created_at DESC
       LIMIT 1`,
      [normalizedEmail, purpose]
    );

    if (res.rows.length === 0) {
      throw new ValidationError('Không tìm thấy mã OTP đang hoạt động. Vui lòng gửi lại mã mới.');
    }

    const record = res.rows[0];
    if (new Date(record.expires_at) <= new Date()) {
      await pool.query(`UPDATE email_otps SET is_used = true WHERE id = $1`, [record.id]);
      throw new ValidationError('Mã OTP đã hết hạn (quá 5 phút). Vui lòng yêu cầu mã mới.');
    }

    if (record.attempts >= record.max_attempts) {
      await pool.query(`UPDATE email_otps SET is_used = true WHERE id = $1`, [record.id]);
      throw new AppError('Bạn đã nhập sai OTP quá 5 lần. Mã đã bị vô hiệu hóa.', 429, 'OTP_MAX_ATTEMPTS');
    }

    const expectedHash = OtpService.hashOtp(normalizedEmail, cleanOtp);
    if (expectedHash !== record.otp_hash) {
      await pool.query(`UPDATE email_otps SET attempts = attempts + 1 WHERE id = $1`, [record.id]);
      throw new ValidationError(
        `Mã OTP không chính xác (còn ${record.max_attempts - record.attempts - 1} lần thử).`
      );
    }

    await pool.query(`UPDATE email_otps SET is_used = true WHERE id = $1`, [record.id]);
    return { verified: true, email: normalizedEmail, purpose };
  }
}

export const otpService = new OtpService();
