-- ==============================================================================
-- HỆ THỐNG THUTRA TNCN - MIGRATION ĐỒNG BỘ ACIL (IDEA-031) & ĐỒ ÁN CHUYÊN NGÀNH
-- File: database/migrations/20261209_000003_freemium_otp_reminders.sql
-- Mô tả: Bổ sung bảng user_subscriptions (Freemium + Pro), payment_transactions
--        (VNPay/MoMo Sandbox), email_otps, deadline_reminders + RLS + Seed Pro
-- ==============================================================================

-- 1. Bảng user_subscriptions (Quản lý gói Freemium 3 lượt miễn phí & gói Pro 99.000đ/năm)
CREATE TABLE IF NOT EXISTS user_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    plan_type VARCHAR(30) NOT NULL DEFAULT 'free',          -- free | pro_yearly
    status VARCHAR(30) NOT NULL DEFAULT 'active',           -- active | expired | revoked
    grant_source VARCHAR(30) NOT NULL DEFAULT 'free_tier',  -- free_tier | payment_gateway | admin_grant
    amount_vnd NUMERIC(12, 0) NOT NULL DEFAULT 0,           -- 0 cho free_tier/admin_grant; 99000 cho payment_gateway
    free_audits_used INT NOT NULL DEFAULT 0,
    free_audits_limit INT NOT NULL DEFAULT 3,
    expires_at TIMESTAMPTZ,                                 -- Giữ nguyên khi revoked để hỗ trợ restore
    last_action_reason TEXT,
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CLOCK_TIMESTAMP(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CLOCK_TIMESTAMP()
);

-- 2. Bảng payment_transactions (Lịch sử giao dịch Sandbox VNPay / MoMo chuẩn HMAC-SHA256)
CREATE TABLE IF NOT EXISTS payment_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    txn_ref VARCHAR(64) NOT NULL UNIQUE,
    gateway VARCHAR(30) NOT NULL,                           -- vnpay_sandbox | momo_sandbox
    amount_vnd NUMERIC(12, 0) NOT NULL DEFAULT 99000,
    status VARCHAR(30) NOT NULL DEFAULT 'pending',          -- pending | paid | failed
    signature_hmac VARCHAR(128) NOT NULL,
    gateway_response JSONB DEFAULT '{}'::jsonb,
    paid_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CLOCK_TIMESTAMP(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CLOCK_TIMESTAMP()
);

-- 3. Bảng email_otps (Xác thực OTP qua Email - Lưu mã băm SHA-256)
CREATE TABLE IF NOT EXISTS email_otps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) NOT NULL,
    otp_hash VARCHAR(128) NOT NULL,
    purpose VARCHAR(50) NOT NULL DEFAULT 'verify_email',    -- verify_email | login_2fa
    attempts INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 5,
    is_used BOOLEAN NOT NULL DEFAULT false,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CLOCK_TIMESTAMP()
);

-- 4. Bảng deadline_reminders (Cảnh báo hạn quyết toán 31/3 & 30/4)
CREATE TABLE IF NOT EXISTS deadline_reminders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tax_year INT NOT NULL,
    filing_mode VARCHAR(30) NOT NULL DEFAULT 'self',        -- authorized (31/3) | self (30/4)
    milestone VARCHAR(20) NOT NULL,                         -- 7_days | 3_days | due_day | info
    title VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    due_date DATE NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CLOCK_TIMESTAMP(),
    UNIQUE (user_id, tax_year, filing_mode, milestone)
);

-- 5. Kích hoạt Row-Level Security (RLS)
ALTER TABLE user_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE deadline_reminders ENABLE ROW LEVEL SECURITY;

-- Chính sách RLS cho user_subscriptions
DO $$ BEGIN
    DROP POLICY IF EXISTS rls_user_subscriptions_super_admin ON user_subscriptions;
    CREATE POLICY rls_user_subscriptions_super_admin ON user_subscriptions
        FOR ALL TO PUBLIC
        USING (is_super_admin())
        WITH CHECK (is_super_admin());

    DROP POLICY IF EXISTS rls_user_subscriptions_user ON user_subscriptions;
    CREATE POLICY rls_user_subscriptions_user ON user_subscriptions
        FOR ALL TO PUBLIC
        USING (user_id = current_app_user_id())
        WITH CHECK (user_id = current_app_user_id());
END $$;

-- Chính sách RLS cho payment_transactions
DO $$ BEGIN
    DROP POLICY IF EXISTS rls_payment_transactions_super_admin ON payment_transactions;
    CREATE POLICY rls_payment_transactions_super_admin ON payment_transactions
        FOR ALL TO PUBLIC
        USING (is_super_admin())
        WITH CHECK (is_super_admin());

    DROP POLICY IF EXISTS rls_payment_transactions_user ON payment_transactions;
    CREATE POLICY rls_payment_transactions_user ON payment_transactions
        FOR ALL TO PUBLIC
        USING (user_id = current_app_user_id())
        WITH CHECK (user_id = current_app_user_id());
END $$;

-- Chính sách RLS cho deadline_reminders
DO $$ BEGIN
    DROP POLICY IF EXISTS rls_deadline_reminders_super_admin ON deadline_reminders;
    CREATE POLICY rls_deadline_reminders_super_admin ON deadline_reminders
        FOR ALL TO PUBLIC
        USING (is_super_admin())
        WITH CHECK (is_super_admin());

    DROP POLICY IF EXISTS rls_deadline_reminders_user ON deadline_reminders;
    CREATE POLICY rls_deadline_reminders_user ON deadline_reminders
        FOR ALL TO PUBLIC
        USING (user_id = current_app_user_id())
        WITH CHECK (user_id = current_app_user_id());
END $$;

-- 6. Chỉ mục tối ưu
CREATE INDEX IF NOT EXISTS idx_user_subscriptions_user ON user_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_user ON payment_transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_txn_ref ON payment_transactions(txn_ref);
CREATE INDEX IF NOT EXISTS idx_email_otps_email ON email_otps(email);
CREATE INDEX IF NOT EXISTS idx_deadline_reminders_user ON deadline_reminders(user_id);

-- 7. Seed gói Pro (admin_grant, 0đ) cho 3 tài khoản demo của nhóm để không bị gián đoạn khi trình bày
INSERT INTO user_subscriptions (user_id, plan_type, status, grant_source, amount_vnd, free_audits_used, free_audits_limit, expires_at, last_action_reason)
SELECT id, 'pro_yearly', 'active', 'admin_grant', 0, 0, 3, CLOCK_TIMESTAMP() + INTERVAL '365 days', 'Seed Pro cho tài khoản demo đồ án'
FROM users
WHERE id IN (
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000003'
)
ON CONFLICT (user_id) DO NOTHING;
