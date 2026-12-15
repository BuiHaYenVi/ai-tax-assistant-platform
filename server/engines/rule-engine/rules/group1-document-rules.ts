import { BaseRule } from '../rule.interface';
import { AuditContext, RuleExecutionResult, AuditSeverity, AuditStatus } from '../../../types/audit.types';

export class RuleR01PersonalDeduction implements BaseRule {
  public readonly code = 'R01';
  public readonly name = 'Áp dụng mức giảm trừ gia cảnh bản thân theo kỳ tính thuế';
  public readonly defaultSeverity = AuditSeverity.CRITICAL;
  public readonly category = 'DEDUCTIONS';

  public async execute(context: AuditContext): Promise<RuleExecutionResult> {
    const taxYear = context.profile?.taxYear;
    const isLegacy2025 = taxYear !== undefined && taxYear !== null && taxYear <= 2025;
    const monthlyDeduction = isLegacy2025
      ? 11000000
      : context.systemConfig?.personalMonthly ?? 15500000;
    const yearlyDeduction = monthlyDeduction * 12;

    const multiClaimSources = context.incomeSources.filter((s) => s.applyPersonalDeduction);
    if (multiClaimSources.length >= 2) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: this.defaultSeverity,
        status: AuditStatus.FAILED,
        message: `Phát hiện ${multiClaimSources.length} nguồn thu nhập cùng đăng ký giảm trừ gia cảnh bản thân (${monthlyDeduction.toLocaleString('vi-VN')} VNĐ/tháng).`,
        details: {
          taxYear: taxYear ?? 'hiện hành',
          personalMonthly: monthlyDeduction,
          personalYearly: yearlyDeduction,
          sourcesCount: multiClaimSources.length,
        },
        suggestedFix: 'Theo Điều 1 NQ 110/2025/UBTVQH15 và Điều 9 TT 111/2013/TT-BTC, mỗi cá nhân chỉ được tính giảm trừ bản thân tại 1 nơi duy nhất trong cùng kỳ tính thuế.',
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: AuditSeverity.INFO,
      status: AuditStatus.PASSED,
      message: isLegacy2025
        ? `Kỳ tính thuế ${taxYear} áp dụng đúng mức giảm trừ bản thân 11.000.000 VNĐ/tháng (132.000.000 VNĐ/năm).`
        : `Áp dụng đúng mức giảm trừ bản thân ${monthlyDeduction.toLocaleString('vi-VN')} VNĐ/tháng (${yearlyDeduction.toLocaleString('vi-VN')} VNĐ/năm) theo Điều 1 NQ 110/2025/UBTVQH15.`,
      details: {
        taxYear: taxYear ?? 'hiện hành',
        personalMonthly: monthlyDeduction,
        personalYearly: yearlyDeduction,
      },
    };
  }
}

export class RuleR02DependentDeduction implements BaseRule {
  public readonly code = 'R02';
  public readonly name = 'Áp dụng mức giảm trừ người phụ thuộc theo kỳ tính thuế';
  public readonly defaultSeverity = AuditSeverity.CRITICAL;
  public readonly category = 'DEPENDENTS';

  public async execute(context: AuditContext): Promise<RuleExecutionResult> {
    const taxYear = context.profile?.taxYear;
    const isLegacy2025 = taxYear !== undefined && taxYear !== null && taxYear <= 2025;
    const monthlyDeduction = isLegacy2025
      ? 4400000
      : context.systemConfig?.dependentMonthly ?? 6200000;
    const yearlyDeduction = monthlyDeduction * 12;

    const invalidMonths: Array<{ name: string; months: number }> = [];
    for (const dep of context.dependents) {
      const months = Number(dep.monthsApplied || 0);
      if (months < 1 || months > 12) {
        invalidMonths.push({ name: dep.fullName, months });
      }
    }

    if (invalidMonths.length > 0) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: this.defaultSeverity,
        status: AuditStatus.FAILED,
        message: `Phát hiện ${invalidMonths.length} người phụ thuộc có số tháng tính giảm trừ không hợp lệ (< 1 hoặc > 12 tháng/năm).`,
        details: { invalidMonths, dependentMonthly: monthlyDeduction },
        suggestedFix: 'Điều chỉnh số tháng giảm trừ của từng người phụ thuộc trong khoảng 1–12 tháng theo Điều 1 NQ 110/2025/UBTVQH15.',
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: AuditSeverity.INFO,
      status: AuditStatus.PASSED,
      message: isLegacy2025
        ? `Kỳ tính thuế ${taxYear} áp dụng mức giảm trừ người phụ thuộc 4.400.000 VNĐ/tháng (52.800.000 VNĐ/năm).`
        : `Áp dụng mức giảm trừ người phụ thuộc ${monthlyDeduction.toLocaleString('vi-VN')} VNĐ/tháng (${yearlyDeduction.toLocaleString('vi-VN')} VNĐ/năm) theo Điều 1 NQ 110/2025/UBTVQH15.`,
      details: {
        taxYear: taxYear ?? 'hiện hành',
        dependentMonthly: monthlyDeduction,
        dependentYearly: yearlyDeduction,
        dependentsCount: context.dependents.length,
      },
    };
  }
}

export class RuleR03DependentConditionsAndDuplicates implements BaseRule {
  public readonly code = 'R03';
  public readonly name = 'Kiểm tra điều kiện, định danh & trùng lặp người phụ thuộc';
  public readonly defaultSeverity = AuditSeverity.CRITICAL;
  public readonly category = 'DEPENDENTS';

  public async execute(context: AuditContext): Promise<RuleExecutionResult> {
    const cccdMap = new Map<string, number>();
    const mstMap = new Map<string, number>();
    const duplicateCccds: string[] = [];
    const duplicateMsts: string[] = [];
    const invalidDeps: Array<{ name: string; reason: string }> = [];

    for (const dep of context.dependents) {
      const cleanCccd = (dep.cccd || '').trim().replace(/\s/g, '');
      const cleanMst = (dep.mst || '').trim().replace(/[-\s]/g, '');

      if (cleanCccd) {
        const count = (cccdMap.get(cleanCccd) || 0) + 1;
        cccdMap.set(cleanCccd, count);
        if (count === 2) duplicateCccds.push(cleanCccd);
      }

      if (cleanMst) {
        const count = (mstMap.get(cleanMst) || 0) + 1;
        mstMap.set(cleanMst, count);
        if (count === 2) duplicateMsts.push(cleanMst);
      }

      if (!/^[0-9]{9}([0-9]{3})?$/.test(cleanCccd)) {
        invalidDeps.push({
          name: dep.fullName,
          reason: `Số CCCD/Định danh '${dep.cccd}' không đúng định dạng 12 số hoặc 9 số.`,
        });
      } else if (cleanMst && !/^[0-9]{10}([0-9]{3})?$/.test(cleanMst)) {
        invalidDeps.push({
          name: dep.fullName,
          reason: `Mã số thuế NPT '${dep.mst}' không đúng định dạng chuẩn 10 hoặc 13 số.`,
        });
      } else if (!dep.hasMst && !cleanMst) {
        invalidDeps.push({
          name: dep.fullName,
          reason: 'Chưa có Mã số thuế người phụ thuộc được cấp bởi Cơ quan Thuế.',
        });
      }
    }

    if (duplicateCccds.length > 0 || duplicateMsts.length > 0) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: AuditSeverity.CRITICAL,
        status: AuditStatus.FAILED,
        message: `Phát hiện ${duplicateCccds.length + duplicateMsts.length} CCCD/MST người phụ thuộc bị kê khai trùng lặp trong cùng kỳ tính thuế.`,
        details: { duplicateCccds, duplicateMsts },
        suggestedFix: 'Theo Điểm c Khoản 1 Điều 9 TT 111/2013/TT-BTC, mỗi người phụ thuộc chỉ được tính giảm trừ 1 lần vào 1 người nộp thuế trong năm. Vui lòng xóa bản ghi trùng.',
      };
    }

    if (invalidDeps.length > 0) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: AuditSeverity.WARNING,
        status: AuditStatus.WARNING,
        message: `Có ${invalidDeps.length} người phụ thuộc chưa hoàn thiện định danh hoặc thiếu MST NPT theo Điểm c Khoản 1 Điều 9 TT 111/2013/TT-BTC.`,
        details: { invalidDeps },
        suggestedFix: 'Cập nhật đầy đủ số CCCD 12 số và MST cá nhân của người phụ thuộc trước khi nộp hồ sơ quyết toán.',
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: AuditSeverity.INFO,
      status: AuditStatus.PASSED,
      message: 'Hồ sơ người phụ thuộc đầy đủ thông tin định danh và không trùng lặp giảm trừ.',
    };
  }
}
