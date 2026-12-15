INSERT INTO tax_rules (
    code, title, description, legal_reference, risk_level, risk_level_label,
    category, execution_frequency, condition_snippet, is_active, version, updated_by_name
) VALUES
(
    'R01',
    'Áp dụng mức giảm trừ gia cảnh bản thân theo kỳ tính thuế',
    'Áp dụng mức giảm trừ gia cảnh cho bản thân người nộp thuế là 15.500.000 VNĐ/tháng (186.000.000 VNĐ/năm) cho kỳ tính thuế từ 2026 theo Điều 1 Nghị quyết 110/2025/UBTVQH15; tự động giữ mức 11.000.000 VNĐ/tháng (132.000.000 VNĐ/năm) nếu kỳ tính thuế là 2025 trở về trước.',
    'Điều 1 Nghị quyết 110/2025/UBTVQH15',
    'suggestion',
    'Gợi ý tối ưu',
    'deductions',
    '100% hồ sơ',
    'taxYear >= 2026 ? personalDeductionMonthly === dynamicSetting(personal_deduction_monthly) : personalDeductionMonthly === 11000000',
    true,
    'v3.0',
    'Hệ thống Pháp chế 2026'
),
(
    'R02',
    'Áp dụng mức giảm trừ người phụ thuộc theo kỳ tính thuế',
    'Áp dụng mức giảm trừ cho mỗi người phụ thuộc hợp pháp là 6.200.000 VNĐ/tháng (74.400.000 VNĐ/năm) cho kỳ tính thuế từ 2026 theo Điều 1 Nghị quyết 110/2025/UBTVQH15; tự động giữ mức 4.400.000 VNĐ/tháng (52.800.000 VNĐ/năm) nếu kỳ tính thuế là 2025 trở về trước.',
    'Điều 1 Nghị quyết 110/2025/UBTVQH15',
    'suggestion',
    'Gợi ý tối ưu',
    'dependents',
    '48% hồ sơ có NPT',
    'taxYear >= 2026 ? dependentDeductionMonthly === dynamicSetting(dependent_deduction_monthly) : dependentDeductionMonthly === 4400000',
    true,
    'v3.0',
    'Hệ thống Pháp chế 2026'
),
(
    'R03',
    'Kiểm tra điều kiện, định danh & trùng lặp người phụ thuộc',
    'Kiểm tra tính hợp lệ của hồ sơ người phụ thuộc, định dạng CCCD/MST cá nhân NPT, giới hạn tối đa 12 tháng/năm và ngăn chặn kê khai trùng lặp cùng một người phụ thuộc trong năm tính thuế.',
    'Điểm c Khoản 1 Điều 9 Thông tư 111/2013/TT-BTC',
    'error',
    'Lỗi nghiêm trọng',
    'dependents',
    '100% hồ sơ có NPT',
    '!hasDuplicateDependent(cccd, mst, taxYear) && dependents.every(d => d.monthsApplied >= 1 && d.monthsApplied <= 12)',
    true,
    'v3.0',
    'Hệ thống Pháp chế 2026'
),
(
    'R04',
    'Kiểm tra tỷ lệ đóng bảo hiểm bắt buộc của NLĐ (10,5%)',
    'Xác nhận tỷ lệ trích đóng bảo hiểm bắt buộc của người lao động Việt Nam là 10,5% (8% BHXH, 1,5% BHYT, 1% BHTN) đồng bộ từ system_settings được trừ vào thu nhập chịu thuế.',
    'Luật BHXH 41/2024/QH15, Luật BHYT 51/2024/QH15, Luật Việc làm 2025',
    'suggestion',
    'Gợi ý tối ưu',
    'insurance',
    '95% hồ sơ có HĐLĐ',
    'socialInsuranceRate + healthInsuranceRate + unemploymentInsuranceRate === 10.5',
    true,
    'v3.0',
    'Hệ thống Pháp chế 2026'
),
(
    'R05',
    'Kiểm tra trần lương đóng BHXH, BHYT (20 lần mức lương cơ sở)',
    'Kiểm tra giới hạn trần tiền lương tháng làm căn cứ đóng BHXH, BHYT bằng 20 lần mức lương cơ sở: 46.800.000 VNĐ/tháng giai đoạn 01–06/2026 (lương cơ sở 2.340.000 đ theo NĐ 73/2024/NĐ-CP) và 50.600.000 VNĐ/tháng từ 01/07/2026 (lương cơ sở 2.530.000 đ theo NĐ 161/2026/NĐ-CP).',
    'Nghị định 73/2024/NĐ-CP & Nghị định 161/2026/NĐ-CP',
    'warning',
    'Cảnh báo xung đột',
    'insurance',
    '95% hồ sơ có HĐLĐ',
    'insuranceSalaryCapMonthly = maxInsuranceBaseMultiplier * baseSalary',
    true,
    'v3.0',
    'Hệ thống Pháp chế 2026'
),
(
    'R06',
    'Kiểm tra trần lương đóng BHTN (20 lần mức lương tối thiểu vùng)',
    'Kiểm tra giới hạn trần tiền lương tháng làm căn cứ đóng Bảo hiểm Thất nghiệp bằng 20 lần mức lương tối thiểu vùng do Chính phủ quy định theo Nghị định 293/2025/NĐ-CP.',
    'Nghị định 293/2025/NĐ-CP & Luật Việc làm 2025',
    'suggestion',
    'Gợi ý tối ưu',
    'insurance',
    '95% hồ sơ có HĐLĐ',
    'unemploymentInsuranceCapMonthly = maxInsuranceBaseMultiplier * regionalMinWageZone1',
    true,
    'v3.0',
    'Hệ thống Pháp chế 2026'
),
(
    'R07',
    'Áp dụng biểu thuế lũy tiến từng phần rút gọn 5 bậc (5%–35%)',
    'Chiết tính nghĩa vụ thuế TNCN từ tiền lương, tiền công theo biểu thuế lũy tiến từng phần rút gọn 5 bậc (5%–35%) đồng bộ trực tiếp từ bảng progressive_tax_brackets (áp dụng biểu 7 bậc cho kỳ 2025 trở về trước).',
    'Luật Thuế TNCN (sửa đổi) & bảng progressive_tax_brackets',
    'suggestion',
    'Gợi ý tối ưu',
    'incomes',
    '100% hồ sơ',
    'taxYear >= 2026 ? applyProgressiveBrackets(taxableIncome, progressiveTaxBrackets) : applyLegacy7Brackets(taxableIncome)',
    true,
    'v3.0',
    'Hệ thống Pháp chế 2026'
),
(
    'R08',
    'Kiểm tra ngưỡng khấu trừ thuế vãng lai 10% theo kỳ tính thuế',
    'Khấu trừ thuế TNCN 10% đối với thu nhập không ký HĐLĐ hoặc HĐLĐ dưới 3 tháng từ 5.000.000 VNĐ/lần trở lên theo NĐ 253/2026/NĐ-CP (áp dụng ngưỡng 2.000.000 VNĐ/lần cho giai đoạn trước 01/07/2026 hoặc kỳ 2025 theo TT 111/2013/TT-BTC).',
    'Nghị định 253/2026/NĐ-CP & Thông tư 111/2013/TT-BTC',
    'warning',
    'Cảnh báo xung đột',
    'incomes',
    '35% hồ sơ vãng lai',
    'grossIncome >= (taxYear >= 2026 ? dynamicSetting(withholding_threshold) : 2000000) && taxWithheld === 0',
    true,
    'v3.0',
    'Hệ thống Pháp chế 2026'
),
(
    'R09',
    'Kiểm tra điều kiện cam kết miễn khấu trừ (Mẫu 08/CK-TNCN)',
    'Đối chiếu tổng thu nhập chịu thuế ước tính năm với ngưỡng giảm trừ bản thân 186.000.000 VNĐ/năm từ 2026 (132.000.000 VNĐ/năm kỳ 2025) để xác định điều kiện lập bản cam kết Mẫu 08/CK-TNCN.',
    'Điểm i Khoản 1 Điều 25 TT 111/2013/TT-BTC & NQ 110/2025/UBTVQH15',
    'warning',
    'Cảnh báo xung đột',
    'deductions',
    '22% hồ sơ vãng lai',
    'incomeSources.length === 1 && estimatedYearlyIncome <= personalDeductionYearly',
    true,
    'v3.0',
    'Hệ thống Pháp chế 2026'
),
(
    'R10',
    'Miễn thuế phần tiền lương làm thêm giờ, làm việc ban đêm trả cao hơn',
    'Loại trừ khỏi thu nhập chịu thuế phần tiền lương trả cao hơn do làm việc ban đêm, làm thêm giờ so với tiền lương làm việc bình thường trong ngày theo quy định.',
    'Điểm i Khoản 1 Điều 3 Thông tư 111/2013/TT-BTC',
    'suggestion',
    'Gợi ý tối ưu',
    'incomes',
    '28% hồ sơ có tăng ca',
    'taxableIncome <= totalIncomeGross && exemptOvertimeNightDiff >= 0',
    true,
    'v3.0',
    'Hệ thống Pháp chế 2026'
),
(
    'R11',
    'Kiểm tra phụ cấp ăn giữa ca, trang phục, công tác phí miễn tính thuế',
    'Xác minh các khoản phụ cấp ăn giữa ca, trang phục, công tác phí đúng định mức được loại trừ không tính vào thu nhập chịu thuế TNCN.',
    'Điểm g Khoản 2 Điều 2 Thông tư 111/2013/TT-BTC',
    'suggestion',
    'Gợi ý tối ưu',
    'deductions',
    '65% hồ sơ có phụ cấp',
    'exemptAllowancesExcluded(mealAllowance, uniformAllowance, travelAllowance)',
    true,
    'v3.0',
    'Hệ thống Pháp chế 2026'
),
(
    'R12',
    'Kiểm tra giảm trừ đóng góp từ thiện, nhân đạo, khuyến học hợp lệ',
    'Thẩm tra chứng từ đóng góp vào quỹ từ thiện, nhân đạo, khuyến học được thành lập và công nhận hợp pháp để tính giảm trừ vào thu nhập chịu thuế.',
    'Khoản 3 Điều 9 Thông tư 111/2013/TT-BTC',
    'suggestion',
    'Gợi ý tối ưu',
    'deductions',
    '8% hồ sơ',
    'charityDeduction === 0 || hasVerifiedCharityReceipt(documents)',
    true,
    'v3.0',
    'Hệ thống Pháp chế 2026'
),
(
    'R13',
    'Kiểm tra điều kiện ủy quyền quyết toán thuế TNCN',
    'Kiểm tra điều kiện ủy quyền quyết toán thay tại một tổ chức chi trả duy nhất ký HĐLĐ từ 3 tháng trở lên; cá nhân có thu nhập từ 2 nơi trở lên phải tự quyết toán Mẫu 02/QTT-TNCN.',
    'Điểm d Khoản 6 Điều 8 Nghị định 126/2020/NĐ-CP',
    'error',
    'Lỗi nghiêm trọng',
    'authorization',
    '52% hồ sơ',
    '!(isAuthorizedFinalization && incomeSources.length >= 2)',
    true,
    'v3.0',
    'Hệ thống Pháp chế 2026'
),
(
    'R14',
    'Đối chiếu tổng thuế tạm khấu trừ với chứng từ điện tử e-Chungtu',
    'Đối chiếu tổng thuế TNCN đã tạm khấu trừ, tính hợp lệ chữ ký số và phát hiện chứng từ trùng lặp hoặc chưa đối soát theo Nghị định 123/2020/NĐ-CP và Thông tư 78/2021/TT-BTC.',
    'Nghị định 123/2020/NĐ-CP & Thông tư 78/2021/TT-BTC',
    'error',
    'Lỗi nghiêm trọng',
    'reconciliation',
    '100% hồ sơ',
    '!hasDuplicateDocs && Math.abs(sourcesWithheld - docsWithheld) < 1000 && taxDeducted <= grossIncome',
    true,
    'v3.0',
    'Hệ thống Pháp chế 2026'
),
(
    'R15',
    'Miễn nộp thêm thuế sau quyết toán khi phát sinh từ 50.000 VNĐ trở xuống',
    'Miễn nghĩa vụ nộp thêm thuế TNCN nếu số thuế phát sinh phải nộp thêm sau quyết toán hàng năm từ 50.000 VNĐ trở xuống (hoặc ngưỡng exemption_threshold cấu hình động).',
    'Điểm b Khoản 2 Điều 79 Luật QLT 38/2019/QH14 & NĐ 126/2020/NĐ-CP',
    'suggestion',
    'Gợi ý tối ưu',
    'incomes',
    '19% hồ sơ',
    'taxOwedAfterFinalization > 0 && taxOwedAfterFinalization <= dynamicSetting(exemption_threshold)',
    true,
    'v3.0',
    'Hệ thống Pháp chế 2026'
)
ON CONFLICT (code) DO UPDATE SET
    title = EXCLUDED.title,
    description = EXCLUDED.description,
    legal_reference = EXCLUDED.legal_reference,
    risk_level = EXCLUDED.risk_level,
    risk_level_label = EXCLUDED.risk_level_label,
    category = EXCLUDED.category,
    execution_frequency = EXCLUDED.execution_frequency,
    condition_snippet = EXCLUDED.condition_snippet,
    is_active = true,
    version = EXCLUDED.version,
    updated_by_name = EXCLUDED.updated_by_name,
    updated_at = CLOCK_TIMESTAMP();

UPDATE system_settings
SET
    numeric_value = CASE WHEN numeric_value < 1000 THEN 15500000.00 ELSE numeric_value END,
    legal_basis = 'Điều 1 Nghị quyết 110/2025/UBTVQH15',
    updated_at = CLOCK_TIMESTAMP()
WHERE setting_key = 'personal_deduction_monthly';

UPDATE system_settings
SET
    numeric_value = CASE WHEN numeric_value < 1000 THEN 186000000.00 ELSE numeric_value END,
    legal_basis = 'Điều 1 Nghị quyết 110/2025/UBTVQH15',
    updated_at = CLOCK_TIMESTAMP()
WHERE setting_key = 'personal_deduction_yearly';

UPDATE system_settings
SET
    numeric_value = CASE WHEN numeric_value < 1000 THEN 6200000.00 ELSE numeric_value END,
    legal_basis = 'Điều 1 Nghị quyết 110/2025/UBTVQH15',
    updated_at = CLOCK_TIMESTAMP()
WHERE setting_key = 'dependent_deduction_monthly';

UPDATE system_settings
SET
    numeric_value = CASE WHEN numeric_value < 1000 THEN 74400000.00 ELSE numeric_value END,
    legal_basis = 'Điều 1 Nghị quyết 110/2025/UBTVQH15',
    updated_at = CLOCK_TIMESTAMP()
WHERE setting_key = 'dependent_deduction_yearly';

UPDATE system_settings
SET
    numeric_value = CASE WHEN numeric_value < 1000 THEN 2530000.00 ELSE numeric_value END,
    legal_basis = 'Nghị định 73/2024/NĐ-CP & Nghị định 161/2026/NĐ-CP',
    updated_at = CLOCK_TIMESTAMP()
WHERE setting_key = 'base_salary';

UPDATE system_settings
SET
    numeric_value = CASE WHEN numeric_value < 1000 THEN 5000000.00 ELSE numeric_value END,
    legal_basis = 'Nghị định 253/2026/NĐ-CP & Thông tư 111/2013/TT-BTC',
    updated_at = CLOCK_TIMESTAMP()
WHERE setting_key = 'withholding_threshold';

UPDATE system_settings
SET
    numeric_value = CASE WHEN numeric_value < 1000 THEN 50000.00 ELSE numeric_value END,
    legal_basis = 'Điểm b Khoản 2 Điều 79 Luật QLT 38/2019/QH14 & NĐ 126/2020/NĐ-CP',
    updated_at = CLOCK_TIMESTAMP()
WHERE setting_key = 'exemption_threshold';

UPDATE system_settings
SET
    legal_basis = 'Luật BHXH 41/2024/QH15',
    updated_at = CLOCK_TIMESTAMP()
WHERE setting_key = 'social_insurance_rate';

UPDATE system_settings
SET
    legal_basis = 'Luật BHYT 51/2024/QH15',
    updated_at = CLOCK_TIMESTAMP()
WHERE setting_key = 'health_insurance_rate';

UPDATE system_settings
SET
    legal_basis = 'Luật Việc làm 2025',
    updated_at = CLOCK_TIMESTAMP()
WHERE setting_key = 'unemployment_insurance_rate';

UPDATE system_settings
SET
    legal_basis = 'Nghị định 293/2025/NĐ-CP & Luật Việc làm 2025',
    updated_at = CLOCK_TIMESTAMP()
WHERE setting_key = 'regional_min_wage_zone1';

UPDATE progressive_tax_brackets
SET
    monthly_min = 0.00,
    monthly_max = 10000000.00,
    yearly_min = 0.00,
    yearly_max = 120000000.00,
    tax_rate = 5.00,
    subtraction_amount = 0.00,
    quick_calc_formula = 'TNTT x 5%',
    is_active = true
WHERE bracket_level = 1;

UPDATE progressive_tax_brackets
SET
    monthly_min = 10000000.00,
    monthly_max = 30000000.00,
    yearly_min = 120000000.00,
    yearly_max = 360000000.00,
    tax_rate = 10.00,
    subtraction_amount = 500000.00,
    quick_calc_formula = 'TNTT x 10% - 500.000đ',
    is_active = true
WHERE bracket_level = 2;

UPDATE progressive_tax_brackets
SET
    monthly_min = 30000000.00,
    monthly_max = 60000000.00,
    yearly_min = 360000000.00,
    yearly_max = 720000000.00,
    tax_rate = 20.00,
    subtraction_amount = 3500000.00,
    quick_calc_formula = 'TNTT x 20% - 3.500.000đ',
    is_active = true
WHERE bracket_level = 3;

UPDATE progressive_tax_brackets
SET
    monthly_min = 60000000.00,
    monthly_max = 100000000.00,
    yearly_min = 720000000.00,
    yearly_max = 1200000000.00,
    tax_rate = 30.00,
    subtraction_amount = 9500000.00,
    quick_calc_formula = 'TNTT x 30% - 9.500.000đ',
    is_active = true
WHERE bracket_level = 4;

UPDATE progressive_tax_brackets
SET
    monthly_min = 100000000.00,
    monthly_max = NULL,
    yearly_min = 1200000000.00,
    yearly_max = NULL,
    tax_rate = 35.00,
    subtraction_amount = 14500000.00,
    quick_calc_formula = 'TNTT x 35% - 14.500.000đ',
    is_active = true
WHERE bracket_level = 5;

UPDATE progressive_tax_brackets
SET is_active = false
WHERE bracket_level IN (6, 7);
