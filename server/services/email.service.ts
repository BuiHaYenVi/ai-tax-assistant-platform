// ==============================================================================
// Dịch vụ Gửi Email & Xác thực OTP (Email & OTP Service)
// Hệ thống: ThuTra TNCN
// ==============================================================================

import nodemailer from 'nodemailer';
import { env } from '../config/env.config';

export interface SendEmailOtpResult {
  success: boolean;
  sentViaSmtp: boolean;
  messageId?: string;
  error?: string;
}

export class EmailService {
  private transporter: nodemailer.Transporter | null = null;

  constructor() {
    this.initTransporter();
  }

  public isSmtpConfigured(): boolean {
    return !!(
      env.SMTP.host &&
      env.SMTP.user &&
      env.SMTP.pass &&
      env.SMTP.pass !== 'your_gmail_app_password_here'
    );
  }

  public getTransporter(): nodemailer.Transporter | null {
    if (!this.transporter && this.isSmtpConfigured()) {
      this.initTransporter();
    }
    return this.transporter;
  }

  public initTransporter(): void {
    if (this.isSmtpConfigured()) {
      try {
        this.transporter = nodemailer.createTransport({
          host: env.SMTP.host,
          port: env.SMTP.port,
          secure: env.SMTP.secure,
          auth: {
            user: env.SMTP.user,
            pass: env.SMTP.pass,
          },
          tls: {
            rejectUnauthorized: false,
          },
          connectionTimeout: 8000,
          greetingTimeout: 8000,
          socketTimeout: 10000,
        });
      } catch (err) {
        console.warn('[EmailService]: Không thể khởi tạo SMTP Transporter:', err);
      }
    }
  }

  /**
   * Sinh mã OTP ngẫu nhiên gồm đúng 6 chữ số
   */
  public generateOtpCode(): string {
    return Math.floor(100000 + Math.random() * 900000).toString();
  }

  /**
   * Gửi mã OTP xác thực đăng ký tài khoản
   */
  public async sendRegisterOtp(toEmail: string, otpCode: string): Promise<SendEmailOtpResult> {
    // 1. Luôn in mã OTP ra Terminal Server trong môi trường phát triển / kiểm thử
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`[ThuTra OTP] 📬 Email: ${toEmail}`);
    console.log(`[ThuTra OTP] 🔑 MÃ XÁC THỰC OTP: >>> ${otpCode} <<<`);
    console.log(`[ThuTra OTP] ⏳ Hiệu lực: 5 phút kể từ thời điểm gửi.`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

    // 2. Gửi email thực tế qua SMTP nếu được cấu hình
    const transporter = this.getTransporter();
    if (transporter) {
      try {
        const htmlContent = `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
            <div style="background-color: #046a4e; padding: 24px; text-align: center;">
              <h1 style="color: #ffffff; margin: 0; font-size: 22px; font-weight: 700;">ThuTra TNCN</h1>
              <p style="color: #a7f3d0; margin: 4px 0 0; font-size: 13px;">Hệ Thống Hỗ Trợ Quyết Toán Thuế TNCN Độc Lập</p>
            </div>
            <div style="padding: 32px 24px; text-align: center;">
              <h2 style="color: #0f172a; font-size: 18px; margin-top: 0; font-weight: 600;">Xác thực tài khoản người nộp thuế</h2>
              <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 12px 0 24px;">
                Cảm ơn bạn đã lựa chọn sử dụng ThuTra TNCN. Dưới đây là mã xác thực OTP dùng để hoàn tất đăng ký tài khoản của bạn:
              </p>
              <div style="background-color: #f0fdf4; border: 2px dashed #059669; border-radius: 12px; padding: 18px; margin: 0 auto 24px; display: inline-block;">
                <span style="font-family: 'Courier New', monospace; font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #046a4e;">
                  ${otpCode}
                </span>
              </div>
              <p style="color: #64748b; font-size: 13px; margin: 0 0 16px;">
                Mã này có hiệu lực trong vòng <strong>5 phút</strong>. Vì lý do bảo mật, vui lòng không chia sẻ mã này cho bất kỳ ai.
              </p>
            </div>
            <div style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px; text-align: center;">
              <p style="color: #94a3b8; font-size: 12px; margin: 0;">
                Đây là email tự động từ hệ thống ThuTra TNCN. Vui lòng không trả lời thư này.
              </p>
            </div>
          </div>
        `;

        const info = await this.transporter.sendMail({
          from: env.SMTP.from,
          to: toEmail,
          subject: `[ThuTra TNCN] Mã xác thực OTP đăng ký tài khoản: ${otpCode}`,
          html: htmlContent,
        });

        console.log(`[EmailService]: ✅ Đã gửi thành công email OTP tới ${toEmail} | MessageID: ${info.messageId} | Response: ${info.response}`);
        return { success: true, sentViaSmtp: true, messageId: info.messageId };
      } catch (err: any) {
        const errMsg = err instanceof Error ? err.message : String(err);
        console.warn(`[EmailService]: Không thể gửi email qua SMTP (${errMsg}), sử dụng mã Dev OTP trên Terminal.`);
        return { success: true, sentViaSmtp: false, error: errMsg };
      }
    }

    return { success: true, sentViaSmtp: false, error: 'Chưa cấu hình SMTP máy chủ' };
  }

  /**
   * Gửi mã OTP khôi phục mật khẩu tài khoản
   */
  public async sendPasswordResetOtp(toEmail: string, otpCode: string): Promise<SendEmailOtpResult> {
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`[ThuTra OTP] 📬 Khôi phục mật khẩu Email: ${toEmail}`);
    console.log(`[ThuTra OTP] 🔑 MÃ XÁC THỰC OTP: >>> ${otpCode} <<<`);
    console.log(`[ThuTra OTP] ⏳ Hiệu lực: 5 phút kể từ thời điểm gửi.`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

    const transporter = this.getTransporter();
    if (transporter) {
      try {
        const htmlContent = `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
            <div style="background-color: #046a4e; padding: 24px; text-align: center;">
              <h1 style="color: #ffffff; margin: 0; font-size: 22px; font-weight: 700;">ThuTra TNCN</h1>
              <p style="color: #a7f3d0; margin: 4px 0 0; font-size: 13px;">Hệ Thống Hỗ Trợ Quyết Toán Thuế TNCN Độc Lập</p>
            </div>
            <div style="padding: 32px 24px; text-align: center;">
              <h2 style="color: #0f172a; font-size: 18px; margin-top: 0; font-weight: 600;">Khôi phục mật khẩu tài khoản</h2>
              <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 12px 0 24px;">
                Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn tại ThuTra TNCN. Dưới đây là mã xác thực OTP của bạn:
              </p>
              <div style="background-color: #f0fdf4; border: 2px dashed #059669; border-radius: 12px; padding: 18px; margin: 0 auto 24px; display: inline-block;">
                <span style="font-family: 'Courier New', monospace; font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #046a4e;">
                  ${otpCode}
                </span>
              </div>
              <p style="color: #64748b; font-size: 13px; margin: 0 0 16px;">
                Mã này có hiệu lực trong vòng <strong>5 phút</strong>. Nếu bạn không gửi yêu cầu này, vui lòng bỏ qua thư hoặc liên hệ quản trị viên để bảo vệ tài khoản.
              </p>
            </div>
            <div style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px; text-align: center;">
              <p style="color: #94a3b8; font-size: 12px; margin: 0;">
                Đây là email tự động từ hệ thống ThuTra TNCN. Vui lòng không trả lời thư này.
              </p>
            </div>
          </div>
        `;

        const info = await transporter.sendMail({
          from: env.SMTP.from,
          to: toEmail,
          subject: `[ThuTra TNCN] Mã xác thực OTP khôi phục mật khẩu: ${otpCode}`,
          html: htmlContent,
        });

        console.log(`[EmailService]: ✅ Đã gửi thành công email OTP khôi phục mật khẩu tới ${toEmail} | MessageID: ${info.messageId}`);
        return { success: true, sentViaSmtp: true, messageId: info.messageId };
      } catch (err: any) {
        const errMsg = err instanceof Error ? err.message : String(err);
        console.warn(`[EmailService]: Không thể gửi email qua SMTP (${errMsg}), sử dụng mã Dev OTP trên Terminal.`);
        return { success: true, sentViaSmtp: false, error: errMsg };
      }
    }

    return { success: true, sentViaSmtp: false, error: 'Chưa cấu hình SMTP máy chủ' };
  }

  public async sendDeadlineReminderEmail(params: {
    toEmail: string;
    fullName: string;
    taxYear: number;
    milestone: 'T-7' | 'T-1' | 'OVERDUE';
    deadlineDisplay: string;
    taxPayable: number;
    estimatedLateFee: number;
    daysRemaining: number;
  }): Promise<SendEmailOtpResult> {
    const transporter = this.getTransporter();
    const formattedPayable = new Intl.NumberFormat('vi-VN').format(Math.round(params.taxPayable));
    const formattedLateFee = new Intl.NumberFormat('vi-VN').format(Math.round(params.estimatedLateFee));

    let subjectPrefix = '[ThuTra TNCN] Nhắc hạn quyết toán thuế TNCN';
    let headline = `Sắp đến hạn nộp hồ sơ quyết toán thuế năm ${params.taxYear}`;
    let statusColor = '#d97706';
    let urgencyText = `Còn ${Math.max(1, params.daysRemaining)} ngày đến hạn chót (${params.deadlineDisplay}).`;

    if (params.milestone === 'T-1') {
      subjectPrefix = `[ThuTra TNCN] KHẨN: Còn 1 ngày đến hạn quyết toán năm ${params.taxYear}`;
      headline = `Ngày mai là hạn chót nộp quyết toán thuế TNCN năm ${params.taxYear}`;
      statusColor = '#e11d48';
      urgencyText = `Hạn chót là 23:59 ngày ${params.deadlineDisplay}. Vui lòng hoàn tất tờ khai và nộp thuế đúng hạn.`;
    } else if (params.milestone === 'OVERDUE') {
      subjectPrefix = `[ThuTra TNCN] CẢNH BÁO QUÁ HẠN quyết toán thuế năm ${params.taxYear}`;
      headline = `Hồ sơ quyết toán thuế năm ${params.taxYear} đã quá hạn`;
      statusColor = '#be123c';
      urgencyText = `Đã quá hạn so với mốc ${params.deadlineDisplay}. Tiền chậm nộp ước tính hiện tại: ${formattedLateFee} VNĐ.`;
    }

    if (!transporter) {
      console.warn(`[EmailService]: Bỏ qua gửi email nhắc hạn (${params.milestone}) tới ${params.toEmail} do chưa cấu hình SMTP.`);
      return { success: false, sentViaSmtp: false, error: 'Chưa cấu hình SMTP máy chủ' };
    }

    try {
      const htmlContent = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
          <div style="background-color: #046a4e; padding: 24px; text-align: center;">
            <h1 style="color: #ffffff; margin: 0; font-size: 22px; font-weight: 700;">ThuTra TNCN</h1>
            <p style="color: #a7f3d0; margin: 4px 0 0; font-size: 13px;">Hệ Thống Nhắc Hạn Quyết Toán Thuế TNCN Tự Động</p>
          </div>
          <div style="padding: 28px 24px;">
            <div style="display: inline-block; padding: 4px 10px; border-radius: 999px; background-color: ${statusColor}; color: #ffffff; font-size: 11px; font-weight: 700; margin-bottom: 12px;">
              MỐC ${params.milestone}
            </div>
            <h2 style="color: #0f172a; font-size: 18px; margin: 0 0 10px; font-weight: 700;">${headline}</h2>
            <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 16px;">
              Kính gửi <strong>${params.fullName}</strong>, ${urgencyText}
            </p>
            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin-bottom: 16px;">
              <p style="margin: 0 0 8px; font-size: 13px; color: #334155;"><strong>Kỳ tính thuế:</strong> Năm ${params.taxYear}</p>
              <p style="margin: 0 0 8px; font-size: 13px; color: #334155;"><strong>Hạn nộp:</strong> 23:59 ngày ${params.deadlineDisplay}</p>
              <p style="margin: 0; font-size: 13px; color: #0f172a;"><strong>Số thuế dự kiến phải nộp thêm:</strong> ${formattedPayable} VNĐ</p>
              ${params.milestone === 'OVERDUE' ? `<p style="margin: 8px 0 0; font-size: 13px; color: #be123c;"><strong>Ước tính tiền chậm nộp (0.03%/ngày):</strong> ${formattedLateFee} VNĐ</p>` : ''}
            </div>
            <p style="color: #64748b; font-size: 12px; line-height: 1.5; margin: 0;">
              Vui lòng đăng nhập hệ thống ThuTra TNCN để rà soát 15 quy tắc thẩm tra và kết xuất tờ khai 02/QTT-TNCN.
            </p>
          </div>
        </div>
      `;

      const info = await transporter.sendMail({
        from: env.SMTP.from,
        to: params.toEmail,
        subject: subjectPrefix,
        html: htmlContent,
      });

      return { success: true, sentViaSmtp: true, messageId: info.messageId };
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.warn(`[EmailService]: Lỗi gửi email nhắc hạn tới ${params.toEmail}: ${errMsg}`);
      return { success: false, sentViaSmtp: false, error: errMsg };
    }
  }
}

export const emailService = new EmailService();

