import { TaxCalculatorEngine } from '../../engines/tax-calculator.engine';

function assertEqual(actual: unknown, expected: unknown, message: string) {
  if (actual !== expected) {
    throw new Error(`[ASSERTION FAILED] ${message}: expected ${expected}, got ${actual}`);
  }
}

async function runProgressiveTaxTests() {
  console.log('\n======================================================');
  console.log('   KIỂM THỬ TOÁN HỌC BIỂU THUẾ LŨY TIẾN 7 BẬC');
  console.log('   (Theo Điều 22 Luật Thuế TNCN & Thông tư 111/2013)');
  console.log('======================================================\n');

  let passed = 0;
  let total = 0;

  function test(name: string, fn: () => void) {
    total++;
    try {
      fn();
      console.log(`  ✓ Test ${total}: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  ✗ Test ${total}: ${name}`);
      console.error(`    -> ${err.message}`);
    }
  }

  // 1. Kịch bản đề bài bắt buộc: TNTT = 80.000.000 VNĐ (Biểu tháng)
  test('Kịch bản bắt buộc: TNTT = 80.000.000 VNĐ theo biểu tháng', () => {
    const res = TaxCalculatorEngine.calculateMonthlyBrackets(80000000);

    assertEqual(res.details.length, 7, 'Phải có đủ 7 bậc');
    
    // Bậc 1: 0 - 5tr (5%)
    assertEqual(res.details[0].bracket, 1, 'Bậc 1');
    assertEqual(res.details[0].taxableAmountInBracket, 5000000, 'Bậc 1: 5.000.000 đ');
    assertEqual(res.details[0].rate, 5, 'Bậc 1: thuế suất 5%');
    assertEqual(res.details[0].taxAmount, 250000, 'Bậc 1: 250.000 đ');

    // Bậc 2: 5 - 10tr (10%)
    assertEqual(res.details[1].bracket, 2, 'Bậc 2');
    assertEqual(res.details[1].taxableAmountInBracket, 5000000, 'Bậc 2: 5.000.000 đ');
    assertEqual(res.details[1].rate, 10, 'Bậc 2: thuế suất 10%');
    assertEqual(res.details[1].taxAmount, 500000, 'Bậc 2: 500.000 đ');

    // Bậc 3: 10 - 18tr (15%)
    assertEqual(res.details[2].bracket, 3, 'Bậc 3');
    assertEqual(res.details[2].taxableAmountInBracket, 8000000, 'Bậc 3: 8.000.000 đ');
    assertEqual(res.details[2].rate, 15, 'Bậc 3: thuế suất 15%');
    assertEqual(res.details[2].taxAmount, 1200000, 'Bậc 3: 1.200.000 đ');

    // Bậc 4: 18 - 32tr (20%)
    assertEqual(res.details[3].bracket, 4, 'Bậc 4');
    assertEqual(res.details[3].taxableAmountInBracket, 14000000, 'Bậc 4: 14.000.000 đ');
    assertEqual(res.details[3].rate, 20, 'Bậc 4: thuế suất 20%');
    assertEqual(res.details[3].taxAmount, 2800000, 'Bậc 4: 2.800.000 đ');

    // Bậc 5: 32 - 52tr (25%)
    assertEqual(res.details[4].bracket, 5, 'Bậc 5');
    assertEqual(res.details[4].taxableAmountInBracket, 20000000, 'Bậc 5: 20.000.000 đ');
    assertEqual(res.details[4].rate, 25, 'Bậc 5: thuế suất 25%');
    assertEqual(res.details[4].taxAmount, 5000000, 'Bậc 5: 5.000.000 đ');

    // Bậc 6: 52 - 80tr (30%)
    assertEqual(res.details[5].bracket, 6, 'Bậc 6');
    assertEqual(res.details[5].taxableAmountInBracket, 28000000, 'Bậc 6: 28.000.000 đ');
    assertEqual(res.details[5].rate, 30, 'Bậc 6: thuế suất 30%');
    assertEqual(res.details[5].taxAmount, 8400000, 'Bậc 6: 8.400.000 đ');

    // Bậc 7: > 80tr (35%)
    assertEqual(res.details[6].bracket, 7, 'Bậc 7');
    assertEqual(res.details[6].taxableAmountInBracket, 0, 'Bậc 7: 0 đ');
    assertEqual(res.details[6].rate, 35, 'Bậc 7: thuế suất 35%');
    assertEqual(res.details[6].taxAmount, 0, 'Bậc 7: 0 đ');

    // Tổng thuế bắt buộc
    assertEqual(res.totalTax, 18150000, 'Tổng thuế phải bằng chính xác 18.150.000 VNĐ');
    assertEqual(res.highestBracket, 6, 'Bậc cao nhất là bậc 6');

    // Kiểm tra công thức rút gọn: 80tr * 30% - 5.85tr = 18.15tr
    const quickCalc = 80000000 * 0.3 - 5850000;
    assertEqual(res.totalTax, quickCalc, 'Khớp hoàn hảo với công thức tính nhanh bậc 6');
  });

  // 2. Kịch bản tương đương theo năm: TNTT = 960.000.000 VNĐ (80tr x 12)
  test('Kịch bản quyết toán năm: TNTT = 960.000.000 VNĐ (80tr x 12)', () => {
    const res = TaxCalculatorEngine.calculateYearlyBrackets(960000000);

    assertEqual(res.details.length, 7, 'Phải có đủ 7 bậc');
    assertEqual(res.details[0].taxAmount, 3000000, 'Bậc 1: 60tr x 5% = 3.000.000 đ');
    assertEqual(res.details[1].taxAmount, 6000000, 'Bậc 2: 60tr x 10% = 6.000.000 đ');
    assertEqual(res.details[2].taxAmount, 14400000, 'Bậc 3: 96tr x 15% = 14.400.000 đ');
    assertEqual(res.details[3].taxAmount, 33600000, 'Bậc 4: 168tr x 20% = 33.600.000 đ');
    assertEqual(res.details[4].taxAmount, 60000000, 'Bậc 5: 240tr x 25% = 60.000.000 đ');
    assertEqual(res.details[5].taxAmount, 100800000, 'Bậc 6: 336tr x 30% = 100.800.000 đ');
    assertEqual(res.details[6].taxAmount, 0, 'Bậc 7: 0 đ');

    assertEqual(res.totalTax, 217800000, 'Tổng thuế năm = 217.800.000 VNĐ (18.150.000 x 12)');
    assertEqual(res.highestBracket, 6, 'Bậc cao nhất là bậc 6');

    // Kiểm tra công thức tính nhanh năm: 960tr * 30% - 70.2tr = 217.8tr
    const quickCalcYearly = 960000000 * 0.3 - 70200000;
    assertEqual(res.totalTax, quickCalcYearly, 'Khớp hoàn hảo với công thức tính nhanh năm');
  });

  // 3. Kịch bản Bậc 7 (> 80 triệu/tháng): TNTT = 100.000.000 VNĐ
  test('Kịch bản Bậc 7: TNTT = 100.000.000 VNĐ (vượt 80 triệu)', () => {
    const res = TaxCalculatorEngine.calculateMonthlyBrackets(100000000);
    assertEqual(res.highestBracket, 7, 'Bậc cao nhất phải là bậc 7');
    assertEqual(res.details[6].taxableAmountInBracket, 20000000, 'Bậc 7: 20 triệu (100tr - 80tr)');
    assertEqual(res.details[6].taxAmount, 7000000, 'Bậc 7: 20tr x 35% = 7.000.000 đ');
    
    // 18.150.000 + 7.000.000 = 25.150.000 VNĐ
    assertEqual(res.totalTax, 25150000, 'Tổng thuế = 25.150.000 VNĐ');

    // Công thức tính nhanh Bậc 7: 100tr x 35% - 9.85tr = 35tr - 9.85tr = 25.15tr
    const quickCalc = 100000000 * 0.35 - 9850000;
    assertEqual(res.totalTax, quickCalc, 'Khớp với công thức tính nhanh bậc 7');
  });

  // 4. Kịch bản Biên Bậc 1 & Bậc 2
  test('Kịch bản Biên: Bậc 1 (5 triệu) và Bậc 2 (10 triệu)', () => {
    const b1 = TaxCalculatorEngine.calculateMonthlyBrackets(5000000);
    assertEqual(b1.totalTax, 250000, '5 triệu x 5% = 250.000 đ');
    assertEqual(b1.highestBracket, 1, 'Bậc cao nhất là 1');

    const b2 = TaxCalculatorEngine.calculateMonthlyBrackets(10000000);
    assertEqual(b2.totalTax, 750000, '10 triệu -> 250k + 500k = 750.000 đ');
    assertEqual(b2.highestBracket, 2, 'Bậc cao nhất là 2');
  });

  // 5. Kịch bản Edge-cases: 0, Âm, NaN, Vô cùng
  test('Edge-cases: TNTT = 0, Âm, NaN, Infinity', () => {
    const zeroRes = TaxCalculatorEngine.calculateMonthlyBrackets(0);
    assertEqual(zeroRes.totalTax, 0, 'TNTT = 0 -> Thuế = 0');
    assertEqual(zeroRes.highestBracket, 0, 'TNTT = 0 -> Highest bracket = 0');

    const negRes = TaxCalculatorEngine.calculateMonthlyBrackets(-50000000);
    assertEqual(negRes.totalTax, 0, 'TNTT âm -> Thuế = 0');
    assertEqual(negRes.highestBracket, 0, 'TNTT âm -> Highest bracket = 0');

    const nanRes = TaxCalculatorEngine.calculateMonthlyBrackets(NaN);
    assertEqual(nanRes.totalTax, 0, 'TNTT NaN -> Thuế = 0');
    assertEqual(nanRes.highestBracket, 0, 'TNTT NaN -> Highest bracket = 0');

    const infRes = TaxCalculatorEngine.calculateMonthlyBrackets(Infinity);
    assertEqual(infRes.totalTax, 0, 'TNTT Infinity -> Thuế = 0');
    assertEqual(infRes.highestBracket, 0, 'TNTT Infinity -> Highest bracket = 0');
  });

  // 6. Kiểm tra toàn vẹn TaxCalculatorEngine.calculate(...)
  test('Toàn vẹn hàm TaxCalculatorEngine.calculate với TNTT năm = 960.000.000 VNĐ', () => {
    // Gross = 960tr + 132tr (bản thân) = 1.092.000.000 VNĐ
    const breakdown = TaxCalculatorEngine.calculate({
      grossIncome: 1092000000,
      personalDeductionMonths: 12,
      dependentsTotalMonths: 0,
      insuranceDeduction: 0,
      taxDeducted: 200000000,
    });

    assertEqual(breakdown.taxableIncome, 960000000, 'TNTT = 960 triệu');
    assertEqual(breakdown.taxLiability, 217800000, 'Thuế TNCN cả năm = 217.800.000 VNĐ');
    assertEqual(breakdown.appliedBracket, 6, 'Bậc cao nhất = 6');
    assertEqual(breakdown.taxDeducted, 200000000, 'Đã tạm khấu trừ = 200 triệu');
    assertEqual(breakdown.taxPayable, 17800000, 'Nộp thêm = 217.8tr - 200tr = 17.800.000 VNĐ');
    assertEqual(breakdown.taxRefund, 0, 'Hoàn lại = 0');
  });

  // 7. Kiểm tra tính toán với cấu hình Biểu thuế Động (Dynamic Custom Brackets)
  test('Tính toán linh hoạt khi Admin cấu hình Biểu thuế Động mới', () => {
    const customBrackets = [
      { bracket: 1, min: 0, max: 10000000, rate: 5 },
      { bracket: 2, min: 10000000, max: 20000000, rate: 10 },
      { bracket: 3, min: 20000000, max: null, rate: 15 },
    ];

    // TNTT tháng = 25 triệu
    // Bậc 1: 10tr * 5% = 500k
    // Bậc 2: 10tr * 10% = 1.000k
    // Bậc 3: 5tr * 15% = 750k
    // Tổng = 2.250.000 VNĐ
    const monthlyRes = TaxCalculatorEngine.calculateMonthlyBrackets(25000000, customBrackets);
    assertEqual(monthlyRes.totalTax, 2250000, 'Thuế theo biểu động = 2.250.000 VNĐ');
    assertEqual(monthlyRes.highestBracket, 3, 'Bậc cao nhất = 3');
    assertEqual(monthlyRes.details[0].taxAmount, 500000, 'Bậc 1 = 500.000 đ');
    assertEqual(monthlyRes.details[1].taxAmount, 1000000, 'Bậc 2 = 1.000.000 đ');
    assertEqual(monthlyRes.details[2].taxAmount, 750000, 'Bậc 3 = 750.000 đ');

    // Tích hợp toàn diện qua TaxCalculatorEngine.calculate với config.taxBrackets
    // Giả sử TNTT năm = 300 triệu (25tr x 12). Min/max năm = 120tr, 240tr, >240tr
    // Bậc 1: 120tr * 5% = 6tr
    // Bậc 2: 120tr * 10% = 12tr
    // Bậc 3: 60tr * 15% = 9tr
    // Tổng = 27 triệu (= 2.25tr x 12)
    const breakdown = TaxCalculatorEngine.calculate({
      grossIncome: 432000000, // 300tr TNTT + 132tr bản thân
      personalDeductionMonths: 12,
      config: {
        taxBrackets: customBrackets,
      },
    });
    assertEqual(breakdown.taxLiability, 27000000, 'Thuế năm theo biểu động = 27.000.000 VNĐ');
    assertEqual(breakdown.appliedBracket, 3, 'Bậc cao nhất = 3');
  });

  console.log(`\n======================================================`);
  console.log(`   KẾT QUẢ: ${passed}/${total} test cases ĐẠT (PASS) 100%`);
  console.log(`======================================================\n`);

  if (passed < total) {
    process.exit(1);
  }
}

runProgressiveTaxTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
