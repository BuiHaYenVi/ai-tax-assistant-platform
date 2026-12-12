CREATE TABLE IF NOT EXISTS user_notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type VARCHAR(60) NOT NULL DEFAULT 'deadline_alert',
    severity VARCHAR(20) NOT NULL DEFAULT 'UPCOMING',
    title VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    dedupe_key VARCHAR(255) NOT NULL UNIQUE,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CLOCK_TIMESTAMP()
);

CREATE INDEX IF NOT EXISTS idx_user_notifications_user_read_created
    ON user_notifications (user_id, is_read, created_at DESC);

ALTER TABLE user_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_notifications_isolation_policy ON user_notifications;
CREATE POLICY user_notifications_isolation_policy ON user_notifications
    FOR ALL
    USING (user_id = current_app_user_id() OR is_super_admin())
    WITH CHECK (user_id = current_app_user_id() OR is_super_admin());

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
    effective_from
)
VALUES
(
    'settlement_deadline_month',
    'threshold',
    'Tháng hết hạn nộp hồ sơ tự quyết toán thuế TNCN của năm kế tiếp (tax_year + 1)',
    'Điểm b Khoản 2 Điều 44 Luật Quản lý thuế 38/2019/QH14',
    4,
    NULL,
    NULL,
    'tháng',
    true,
    '2020-07-01'
),
(
    'settlement_deadline_day',
    'threshold',
    'Ngày hết hạn nộp hồ sơ tự quyết toán thuế TNCN của năm kế tiếp (mặc định ngày 30/04)',
    'Điểm b Khoản 2 Điều 44 Luật Quản lý thuế 38/2019/QH14',
    30,
    NULL,
    NULL,
    'ngày',
    true,
    '2020-07-01'
),
(
    'settlement_deadline_holiday_shift',
    'threshold',
    'Cấu hình tự động chuyển hạn nộp sang ngày làm việc kế tiếp khi trùng ngày lễ/cuối tuần và ghi đè theo năm',
    'Khoản 5 Điều 86 Thông tư 80/2021/TT-BTC',
    0,
    '30/04',
    '{"holidays":["04-30","05-01"],"yearOverrides":{}}'::jsonb,
    'boolean',
    true,
    '2022-01-01'
),
(
    'late_payment_daily_rate',
    'rate',
    'Tỷ lệ tính tiền chậm nộp thuế theo ngày (%) trên số tiền thuế chậm nộp',
    'Khoản 2 Điều 59 Luật Quản lý thuế 38/2019/QH14',
    0.03,
    NULL,
    NULL,
    '%/ngày',
    true,
    '2020-07-01'
)
ON CONFLICT (setting_key) DO NOTHING;
