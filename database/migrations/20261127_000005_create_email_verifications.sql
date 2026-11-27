-- ==============================================================================
-- BẢNG EMAIL_VERIFICATIONS (Lưu trữ và xác thực mã OTP qua Email)
-- Hệ thống: ThuTra TNCN
-- Migration: 20261127_000005_create_email_verifications.sql
-- ==============================================================================

CREATE TABLE IF NOT EXISTS email_verifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) NOT NULL,
    otp_code VARCHAR(10) NOT NULL,
    purpose VARCHAR(50) NOT NULL DEFAULT 'register',
    expires_at TIMESTAMPTZ NOT NULL,
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CLOCK_TIMESTAMP()
);

-- Bổ sung cột purpose nếu bảng đã tồn tại từ trước mà chưa có cột này
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'email_verifications' AND column_name = 'purpose'
    ) THEN
        ALTER TABLE email_verifications ADD COLUMN purpose VARCHAR(50) NOT NULL DEFAULT 'register';
    END IF;
END $$;

-- Chỉ mục tối ưu tìm kiếm theo email, purpose và thời gian tạo
CREATE INDEX IF NOT EXISTS idx_email_verifications_lookup 
    ON email_verifications(email, purpose, is_verified, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_verifications_expires_at 
    ON email_verifications(expires_at);

COMMENT ON TABLE email_verifications IS 'Bảng lưu trữ mã xác thực OTP gửi qua email phục vụ đăng ký và khôi phục mật khẩu';
COMMENT ON COLUMN email_verifications.purpose IS 'Mục đích gửi OTP: register (đăng ký) hoặc forgot_password (quên mật khẩu)';
