import { BaseRule } from './rule.interface';
import {
  AuditContext,
  RuleExecutionResult,
  AuditSeverity,
  AuditStatus,
} from '../../types/audit.types';

import {
  RuleR01PersonalDeduction,
  RuleR02DependentDeduction,
  RuleR03DependentConditionsAndDuplicates,
} from './rules/group1-document-rules';

import {
  RuleR04MandatoryInsuranceRate,
  RuleR05SocialHealthInsuranceCap,
  RuleR06UnemploymentInsuranceCap,
  RuleR07ProgressiveTaxBrackets,
} from './rules/group2-income-rules';

import {
  RuleR08WithholdingThreshold,
  RuleR09CommitmentForm08,
  RuleR10OvertimeNightPayExemption,
  RuleR11TaxFreeAllowances,
} from './rules/group3-dependent-rules';

import {
  RuleR12CharityDeduction,
  RuleR13AuthorizationEligibility,
  RuleR14ElectronicCertificateReconciliation,
  RuleR15SmallTaxExemption,
} from './rules/group4-finalization-rules';

export class RuleEngine {
  private rules: BaseRule[] = [];

  constructor() {
    this.registerDefaultRules();
  }

  private registerDefaultRules(): void {
    this.rules = [
      new RuleR01PersonalDeduction(),
      new RuleR02DependentDeduction(),
      new RuleR03DependentConditionsAndDuplicates(),
      new RuleR04MandatoryInsuranceRate(),
      new RuleR05SocialHealthInsuranceCap(),
      new RuleR06UnemploymentInsuranceCap(),
      new RuleR07ProgressiveTaxBrackets(),
      new RuleR08WithholdingThreshold(),
      new RuleR09CommitmentForm08(),
      new RuleR10OvertimeNightPayExemption(),
      new RuleR11TaxFreeAllowances(),
      new RuleR12CharityDeduction(),
      new RuleR13AuthorizationEligibility(),
      new RuleR14ElectronicCertificateReconciliation(),
      new RuleR15SmallTaxExemption(),
    ];
  }

  public async executeAll(context: AuditContext): Promise<RuleExecutionResult[]> {
    const results: RuleExecutionResult[] = [];
    const hasActiveFilter = Array.isArray(context.activeRuleCodes) && context.activeRuleCodes.length > 0;
    const activeSet = hasActiveFilter ? new Set(context.activeRuleCodes) : null;

    for (const rule of this.rules) {
      if (activeSet && !activeSet.has(rule.code)) {
        results.push({
          ruleCode: rule.code,
          ruleName: rule.name,
          severity: AuditSeverity.INFO,
          status: AuditStatus.PASSED,
          message: `Quy tắc ${rule.code} hiện đang tạm tắt trong cấu hình quản trị.`,
          details: { ruleActive: false },
        });
        continue;
      }
      try {
        const res = await rule.execute(context);
        results.push(res);
      } catch (err: any) {
        results.push({
          ruleCode: rule.code,
          ruleName: rule.name,
          severity: rule.defaultSeverity,
          status: AuditStatus.FAILED,
          message: `Lỗi bất thường khi thực thi thẩm tra quy tắc: ${err.message}`,
        });
      }
    }

    return results;
  }

  public evaluateOverallStatus(findings: RuleExecutionResult[]): AuditStatus {
    const hasCriticalFailed = findings.some(
      (f) => f.severity === AuditSeverity.CRITICAL && f.status === AuditStatus.FAILED
    );
    if (hasCriticalFailed) {
      return AuditStatus.FAILED;
    }

    const hasWarnings = findings.some(
      (f) =>
        f.status === AuditStatus.WARNING ||
        (f.severity !== AuditSeverity.CRITICAL && f.status === AuditStatus.FAILED)
    );
    if (hasWarnings) {
      return AuditStatus.WARNING;
    }

    return AuditStatus.PASSED;
  }

  public getCounts(findings: RuleExecutionResult[]) {
    return {
      total: findings.length,
      passed: findings.filter((f) => f.status === AuditStatus.PASSED).length,
      warning: findings.filter((f) => f.status === AuditStatus.WARNING).length,
      failed: findings.filter((f) => f.status === AuditStatus.FAILED).length,
    };
  }
}

export const ruleEngine = new RuleEngine();
