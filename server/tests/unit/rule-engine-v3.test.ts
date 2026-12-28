import { TaxCalculatorEngine } from '../../engines/tax-calculator.engine';
import {
  RuleR04MandatoryInsuranceRate,
  RuleR05SocialHealthInsuranceCap,
  RuleR06UnemploymentInsuranceCap,
} from '../../engines/rule-engine/rules/group2-income-rules';
import { RuleR08WithholdingThreshold } from '../../engines/rule-engine/rules/group3-dependent-rules';
import {
  RuleR14ElectronicCertificateReconciliation,
  RuleR15SmallTaxExemption,
} from '../../engines/rule-engine/rules/group4-finalization-rules';
import { ruleEngine } from '../../engines/rule-engine';
import { AuditContext, AuditStatus } from '../../types/audit.types';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`[ASSERTION FAILED] ${message}`);
  }
}

function buildBaseContext(overrides: Partial<AuditContext> = {}): AuditContext {
  const taxYear = overrides.profile?.taxYear ?? 2026;
  const config = TaxCalculatorEngine.resolveConfigForTaxYear(
    {
      personalMonthly: 15500000,
      dependentMonthly: 6200000,
      baseSalary: 2530000,
      regionalMinWageZone1: 5310000,
      maxInsuranceBaseMultiplier: 20,
      socialInsuranceRate: 8.0,
      healthInsuranceRate: 1.5,
      unemploymentInsuranceRate: 1.0,
      totalInsuranceRate: 10.5,
      withholdingThreshold: 5000000,
      withholdingFlatRate: 10.0,
      exemptionThreshold: 50000,
    },
    taxYear
  );
  const calculation =
    overrides.calculation ||
    TaxCalculatorEngine.calculate({
      grossIncome: 600000000,
      personalDeductionMonths: 12,
      dependentsTotalMonths: 0,
      insuranceDeduction: 40000000,
      charityDeduction: 0,
      voluntaryPensionDeduction: 0,
      taxDeducted: 30000000,
      monthsWorked: 12,
      config,
    });

  return {
    userId: 'user-test-1',
    profile: {
      id: 'profile-test-1',
      userId: 'user-test-1',
      fullName: 'Nguyen Van Test',
      userMst: '8012345678',
      taxYear,
      periodTitle: `Quyết toán thuế TNCN năm ${taxYear}`,
      taxDepartmentCode: '105',
      taxDepartmentName: 'Chi cục Thuế TP.HCM',
      isTaxResident: true,
      stayDaysInYear: 365,
      isAuthorizedFinalization: false,
      ...(overrides.profile || {}),
    },
    incomeSources: overrides.incomeSources || [
      {
        id: 'inc-1',
        payerName: 'Cong ty Co phan ABC',
        payerMst: '0312345678',
        incomeType: 'salary_contract',
        category: 'salary_contract',
        monthsWorked: 12,
        totalIncomeGross: 600000000,
        totalTaxableIncome: 600000000,
        taxWithheld: 30000000,
        withholdingRate: 10,
        insuranceDeduction: 40000000,
        applyPersonalDeduction: true,
        eCertificateCode: 'EC-001',
        isECertificateVerified: true,
      },
    ],
    documents: overrides.documents || [
      {
        id: 'doc-1',
        user_id: 'user-test-1',
        profile_id: 'profile-test-1',
        doc_type: 'withholding_certificate' as any,
        file_name: 'chung-tu-01.pdf',
        file_path: 'storage/uploads/documents/chung-tu-01.pdf',
        mime_type: 'application/pdf',
        file_size: 1024,
        ocr_status: 'completed' as any,
        ocr_extracted_payload: {
          document_number: 'EC-001',
          tax_deducted: '30.000.000',
          payer_mst: '0312345678',
        },
        verification_status: 'verified' as any,
        uploaded_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ],
    dependents: overrides.dependents || [],
    calculation,
    systemConfig: {
      personalMonthly: config.personalMonthly,
      dependentMonthly: config.dependentMonthly,
      maxPensionYearly: 12000000,
      exemptionThreshold: 50000,
      withholdingThreshold: config.withholdingThreshold,
      withholdingFlatRate: 10.0,
      baseSalary: config.baseSalary,
      regionalMinWageZone1: config.regionalMinWageZone1,
      maxInsuranceBaseMultiplier: 20,
      socialInsuranceRate: 8.0,
      healthInsuranceRate: 1.5,
      unemploymentInsuranceRate: 1.0,
      taxBrackets: config.taxBrackets,
    },
    ...(overrides.systemConfig ? { systemConfig: overrides.systemConfig } : {}),
  };
}

async function runTests() {
  console.log('\n=== UNIT TEST: RULE ENGINE V3 & CALCULATOR (OFFLINE) ===\n');
  let passed = 0;
  let total = 0;

  async function runCase(name: string, fn: () => Promise<void> | void) {
    total++;
    await fn();
    console.log(`  ✓ ${name}`);
    passed++;
  }

  await runCase('resolveConfigForTaxYear tách chuẩn mốc 2025 vs 2026', () => {
    const cfg2025 = TaxCalculatorEngine.resolveConfigForTaxYear({ regionalMinWageZone1: 5310000 }, 2025);
    assert(cfg2025.regionalMinWageZone1 === 4960000, '2025 regionalMinWageZone1 phải bằng 4.960.000');
    assert(cfg2025.baseSalary === 2340000, '2025 baseSalary phải bằng 2.340.000');
    assert(cfg2025.personalMonthly === 11000000, '2025 personalMonthly phải bằng 11.000.000');

    const cfg2026 = TaxCalculatorEngine.resolveConfigForTaxYear({ regionalMinWageZone1: 4960000 }, 2026);
    assert(cfg2026.regionalMinWageZone1 === 5310000, '2026 regionalMinWageZone1 phải bằng 5.310.000');
  });

  await runCase('TaxCalculatorEngine tách riêng trần BHXH/BHYT và BHTN theo monthsWorked', () => {
    const cfg2026 = TaxCalculatorEngine.resolveConfigForTaxYear({}, 2026);
    const calc12 = TaxCalculatorEngine.calculate({
      grossIncome: 2000000000,
      insuranceDeduction: 120000000,
      monthsWorked: 12,
      config: cfg2026,
    });
    assert(calc12.insuranceDeduction === 70428000, `Trần 12 tháng 2026 phải bằng 70.428.000, thực tế ${calc12.insuranceDeduction}`);

    const calc6 = TaxCalculatorEngine.calculate({
      grossIncome: 1000000000,
      insuranceDeduction: 60000000,
      monthsWorked: 6,
      config: cfg2026,
    });
    assert(calc6.insuranceDeduction === 35214000, `Trần 6 tháng 2026 phải bằng 35.214.000, thực tế ${calc6.insuranceDeduction}`);
  });

  await runCase('Rule R04 định dạng dấu phẩy Việt Nam và điền đủ details', async () => {
    const rule = new RuleR04MandatoryInsuranceRate();
    const ctx = buildBaseContext({
      incomeSources: [
        {
          id: 'inc-1',
          payerName: 'Cong ty A',
          payerMst: '0312345678',
          incomeType: 'salary_contract',
          category: 'salary_contract',
          monthsWorked: 12,
          totalIncomeGross: 100000000,
          totalTaxableIncome: 100000000,
          taxWithheld: 0,
          withholdingRate: 0,
          insuranceDeduction: 15000000,
          applyPersonalDeduction: true,
          eCertificateCode: null,
          isECertificateVerified: false,
        },
      ],
      calculation: TaxCalculatorEngine.calculate({
        grossIncome: 100000000,
        insuranceDeduction: 15000000,
        monthsWorked: 12,
        config: TaxCalculatorEngine.resolveConfigForTaxYear({}, 2026),
      }),
    });
    const res = await rule.execute(ctx);
    assert(res.status === AuditStatus.WARNING, 'R04 phải cảnh báo khi bảo hiểm vượt 10,5%');
    assert(res.message.includes('10,5%'), 'R04 phải hiển thị 10,5%');
    assert(res.details?.grossIncome === 100000000, 'R04 details thiếu grossIncome');
    assert(res.details?.maxInsuranceAllowed === 10500000, 'R04 details sai maxInsuranceAllowed');
    assert(res.details?.excessAmount === 4500000, 'R04 details sai excessAmount');
    assert(res.details?.declaredInsurance === 15000000, 'R04 details thiếu declaredInsurance');
  });

  await runCase('Rule R05 tách BHTN 1% và tính trần BHXH/BHYT theo monthsWorked', async () => {
    const rule = new RuleR05SocialHealthInsuranceCap();
    const ctx = buildBaseContext({
      incomeSources: [
        {
          id: 'inc-1',
          payerName: 'Cong ty A',
          payerMst: '0312345678',
          incomeType: 'salary_contract',
          category: 'salary_contract',
          monthsWorked: 6,
          totalIncomeGross: 600000000,
          totalTaxableIncome: 600000000,
          taxWithheld: 0,
          withholdingRate: 0,
          insuranceDeduction: 50000000,
          applyPersonalDeduction: true,
          eCertificateCode: null,
          isECertificateVerified: false,
        },
      ],
      calculation: TaxCalculatorEngine.calculate({
        grossIncome: 600000000,
        insuranceDeduction: 50000000,
        monthsWorked: 6,
        config: TaxCalculatorEngine.resolveConfigForTaxYear({}, 2026),
      }),
    });
    const res = await rule.execute(ctx);
    assert(res.status === AuditStatus.WARNING, 'R05 phải cảnh báo khi vượt trần 6 tháng');
    assert(res.details?.monthsWorked === 6, 'R05 phải ghi nhận monthsWorked = 6');
    assert(res.details?.cappedInsurance === 28842000, `R05 cappedInsurance 6 tháng phải bằng 28.842.000, thực tế ${res.details?.cappedInsurance}`);
    assert(Number(res.details?.excessAmount) > 0, 'R05 phải trả excessAmount > 0');
  });

  await runCase('Rule R06 kiểm tra trần BHTN 20 lần lương tối thiểu vùng I', async () => {
    const rule = new RuleR06UnemploymentInsuranceCap();
    const ctx2025 = buildBaseContext({
      profile: {
        id: 'p-2025',
        userId: 'u-1',
        taxYear: 2025,
        periodTitle: '2025',
        taxDepartmentCode: '105',
        taxDepartmentName: 'CQT',
        isTaxResident: true,
        stayDaysInYear: 365,
        isAuthorizedFinalization: false,
      },
      incomeSources: [
        {
          id: 'inc-2025',
          payerName: 'Cong ty B',
          payerMst: '0312345679',
          incomeType: 'salary_contract',
          category: 'salary_contract',
          monthsWorked: 12,
          totalIncomeGross: 1800000000,
          totalTaxableIncome: 1800000000,
          taxWithheld: 0,
          withholdingRate: 0,
          insuranceDeduction: 80000000,
          applyPersonalDeduction: true,
          eCertificateCode: null,
          isECertificateVerified: false,
        },
      ],
    });
    const res2025 = await rule.execute(ctx2025);
    assert(res2025.status === AuditStatus.FAILED, 'R06 phải báo FAILED khi vượt trần bảo hiểm 2025');
    assert(res2025.details?.bhtnCapMonthly === 99200000, 'R06 2025 bhtnCapMonthly phải là 99.200.000');

    const ctx2026Pass = buildBaseContext({
      incomeSources: [
        {
          id: 'inc-2026',
          payerName: 'Cong ty C',
          payerMst: '0312345670',
          incomeType: 'salary_contract',
          category: 'salary_contract',
          monthsWorked: 12,
          totalIncomeGross: 1200000000,
          totalTaxableIncome: 1200000000,
          taxWithheld: 0,
          withholdingRate: 0,
          insuranceDeduction: 68000000,
          applyPersonalDeduction: true,
          eCertificateCode: null,
          isECertificateVerified: false,
        },
      ],
    });
    const res2026 = await rule.execute(ctx2026Pass);
    assert(res2026.status === AuditStatus.PASSED, 'R06 phải PASSED khi trong trần 2026');
    assert(res2026.details?.bhtnCapMonthly === 106200000, 'R06 2026 bhtnCapMonthly phải là 106.200.000');
  });

  await runCase('Rule R08 bỏ qua salary_contract và kiểm tra vãng lai kèm expectedWithholdingTax', async () => {
    const rule = new RuleR08WithholdingThreshold();
    const ctxSalary = buildBaseContext({
      incomeSources: [
        {
          id: 'inc-sal',
          payerName: 'Cong ty D',
          payerMst: '0311111111',
          incomeType: 'salary_contract',
          category: 'salary_contract',
          monthsWorked: 12,
          totalIncomeGross: 20000000,
          totalTaxableIncome: 20000000,
          taxWithheld: 0,
          withholdingRate: 0,
          insuranceDeduction: 0,
          applyPersonalDeduction: true,
          eCertificateCode: null,
          isECertificateVerified: false,
        },
      ],
    });
    const resSalary = await rule.execute(ctxSalary);
    assert(resSalary.status === AuditStatus.PASSED, 'R08 phải bỏ qua salary_contract');

    const ctxCasual = buildBaseContext({
      incomeSources: [
        {
          id: 'inc-cas',
          payerName: 'Khach hang X',
          payerMst: '0322222222',
          incomeType: 'freelance_10pct',
          category: 'freelance_10pct',
          monthsWorked: 1,
          totalIncomeGross: 8000000,
          totalTaxableIncome: 8000000,
          taxWithheld: 0,
          withholdingRate: 0,
          insuranceDeduction: 0,
          applyPersonalDeduction: false,
          eCertificateCode: null,
          isECertificateVerified: false,
        },
      ],
    });
    const resCasual = await rule.execute(ctxCasual);
    assert(resCasual.status === AuditStatus.WARNING, 'R08 phải cảnh báo vãng lai 8tr chưa khấu trừ');
    assert(resCasual.details?.expectedWithholdingTax === 800000, 'R08 phải trả expectedWithholdingTax = 800.000');
  });

  await runCase('Rule R14 đọc đúng số tiền có dấu chấm phân cách hàng nghìn từ OCR', async () => {
    const rule = new RuleR14ElectronicCertificateReconciliation();
    const ctx = buildBaseContext({
      incomeSources: [
        {
          id: 'inc-1',
          payerName: 'Cong ty E',
          payerMst: '0333333333',
          incomeType: 'salary_contract',
          category: 'salary_contract',
          monthsWorked: 12,
          totalIncomeGross: 300000000,
          totalTaxableIncome: 300000000,
          taxWithheld: 10000000,
          withholdingRate: 10,
          insuranceDeduction: 0,
          applyPersonalDeduction: true,
          eCertificateCode: 'EC-10M',
          isECertificateVerified: true,
        },
      ],
      documents: [
        {
          id: 'doc-10m',
          user_id: 'u-1',
          profile_id: 'profile-test-1',
          doc_type: 'withholding_certificate' as any,
          file_name: 'ct-10m.pdf',
          file_path: 'storage/uploads/documents/ct-10m.pdf',
          mime_type: 'application/pdf',
          file_size: 512,
          ocr_status: 'completed' as any,
          ocr_extracted_payload: {
            document_number: 'EC-10M',
            tax_deducted: '10.000.000',
          },
          verification_status: 'verified' as any,
          uploaded_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
    });
    const res = await rule.execute(ctx);
    assert(res.status === AuditStatus.PASSED, `R14 phải PASSED với chuỗi 10.000.000, nhận ${res.status}: ${res.message}`);
  });

  await runCase('Rule R15 trả đầy đủ taxLiability và taxDeducted trong details', async () => {
    const rule = new RuleR15SmallTaxExemption();
    const ctx = buildBaseContext({
      calculation: {
        ...buildBaseContext().calculation,
        taxLiability: 10030000,
        taxDeducted: 10000000,
        taxPayable: 0,
        taxRefund: 0,
        isExemptUnder50k: true,
      },
    });
    const res = await rule.execute(ctx);
    assert(res.details?.taxLiability === 10030000, 'R15 details thiếu taxLiability');
    assert(res.details?.taxDeducted === 10000000, 'R15 details thiếu taxDeducted');
  });

  await runCase('ruleEngine.executeAll trả đủ 15 quy tắc R01-R15', async () => {
    const findings = await ruleEngine.executeAll(buildBaseContext());
    assert(findings.length === 15, `Phải có đúng 15 findings, thực tế ${findings.length}`);
  });

  console.log(`\nKết quả: ${passed}/${total} test cases ĐẠT.\n`);
}

runTests().catch((err) => {
  console.error('Unit test rule-engine-v3 thất bại:', err);
  process.exit(1);
});
