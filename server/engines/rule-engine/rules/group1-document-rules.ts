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
    const legalCitation = isLegacy2025
      ? 'Nghị quyết 954/2020/UBTVQH14 & Điều 9 Thông tư 111/2013/TT-BTC'
      : 'Điều 1 Nghị quyết 110/2025/UBTVQH15 & Điều 9 Thông tư 111/2013/TT-BTC';

    const multiClaimSources = context.incomeSources.filter((s) => s.applyPersonalDeduction);
    const claimSourceLabels = multiClaimSources.map(
      (s) => `${s.payerName}${s.payerMst ? ` (MST: ${s.payerMst})` : ''}`
    );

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
          personalClaimSourcesCount: multiClaimSources.length,
          personalClaimSources: claimSourceLabels,
        },
        suggestedFix: `Theo ${legalCitation}, mỗi cá nhân chỉ được tính giảm trừ bản thân tại 1 nơi duy nhất trong cùng kỳ tính thuế. Vui lòng tắt bớt công tắc giảm trừ bản thân tại Bước 2.`,
      };
    }

    if (context.incomeSources.length >= 1 && multiClaimSources.length === 0) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: AuditSeverity.WARNING,
        status: AuditStatus.WARNING,
        message: `Chưa có nguồn thu nhập nào bật đăng ký giảm trừ bản thân; hệ thống tạm tính theo mức ${monthlyDeduction.toLocaleString('vi-VN')} VNĐ/tháng (${yearlyDeduction.toLocaleString('vi-VN')} VNĐ/năm) theo ${legalCitation}.`,
        details: {
          taxYear: taxYear ?? 'hiện hành',
          personalMonthly: monthlyDeduction,
          personalYearly: yearlyDeduction,
          personalClaimSourcesCount: 0,
        },
        suggestedFix: 'Kiểm tra và đánh dấu áp dụng giảm trừ bản thân tại 01 nguồn HĐLĐ chính ở Bước 2 nếu đã đăng ký tại đơn vị chi trả.',
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: AuditSeverity.INFO,
      status: AuditStatus.PASSED,
      message: isLegacy2025
        ? `Kỳ tính thuế ${taxYear} áp dụng đúng mức giảm trừ bản thân 11.000.000 VNĐ/tháng (132.000.000 VNĐ/năm) theo ${legalCitation}.`
        : `Áp dụng đúng mức giảm trừ bản thân ${monthlyDeduction.toLocaleString('vi-VN')} VNĐ/tháng (${yearlyDeduction.toLocaleString('vi-VN')} VNĐ/năm) theo ${legalCitation}.`,
      details: {
        taxYear: taxYear ?? 'hiện hành',
        personalMonthly: monthlyDeduction,
        personalYearly: yearlyDeduction,
        personalClaimSourcesCount: multiClaimSources.length,
        ...(claimSourceLabels.length > 0 ? { personalClaimSources: claimSourceLabels } : {}),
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
    const legalCitation = isLegacy2025
      ? 'Nghị quyết 954/2020/UBTVQH14 & Điều 9 Thông tư 111/2013/TT-BTC'
      : 'Điều 1 Nghị quyết 110/2025/UBTVQH15';

    const invalidMonths: Array<{ name: string; cccd: string; months: number }> = [];
    for (const dep of context.dependents) {
      const months = Number(dep.monthsApplied ?? 0);
      if (months < 1 || months > 12) {
        invalidMonths.push({ name: dep.fullName, cccd: dep.cccd, months });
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
        suggestedFix: `Điều chỉnh số tháng giảm trừ của từng người phụ thuộc trong khoảng 1–12 tháng tại Bước 1 theo ${legalCitation}.`,
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: AuditSeverity.INFO,
      status: AuditStatus.PASSED,
      message: isLegacy2025
        ? `Kỳ tính thuế ${taxYear} áp dụng đúng mức giảm trừ người phụ thuộc 4.400.000 VNĐ/tháng (52.800.000 VNĐ/năm) theo ${legalCitation}.`
        : `Áp dụng đúng mức giảm trừ người phụ thuộc ${monthlyDeduction.toLocaleString('vi-VN')} VNĐ/tháng (${yearlyDeduction.toLocaleString('vi-VN')} VNĐ/năm) theo ${legalCitation}.`,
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
    const cccdMap = new Map<string, string[]>();
    const mstMap = new Map<string, string[]>();
    const duplicateCccds: string[] = [];
    const duplicateMsts: string[] = [];
    const duplicateDependents: string[] = [];
    const invalidDeps: Array<{ name: string; cccd: string; reason: string }> = [];

    for (const dep of context.dependents) {
      const cleanCccd = (dep.cccd || '').trim().replace(/\s/g, '');
      const cleanMst = (dep.mst || '').trim().replace(/[-\s]/g, '');

      if (cleanCccd) {
        const list = cccdMap.get(cleanCccd) || [];
        list.push(dep.fullName);
        cccdMap.set(cleanCccd, list);
        if (list.length === 2) {
          duplicateCccds.push(cleanCccd);
          duplicateDependents.push(`${list[0]} & ${list[1]} (CCCD: ${cleanCccd})`);
        } else if (list.length > 2) {
          duplicateDependents.push(`${dep.fullName} (CCCD: ${cleanCccd})`);
        }
      }

      if (cleanMst) {
        const list = mstMap.get(cleanMst) || [];
        list.push(dep.fullName);
        mstMap.set(cleanMst, list);
        if (list.length === 2) {
          duplicateMsts.push(cleanMst);
          duplicateDependents.push(`${list[0]} & ${list[1]} (MST: ${cleanMst})`);
        } else if (list.length > 2) {
          duplicateDependents.push(`${dep.fullName} (MST: ${cleanMst})`);
        }
      }

      if (!/^[0-9]{9}([0-9]{3})?$/.test(cleanCccd)) {
        invalidDeps.push({
          name: dep.fullName,
          cccd: dep.cccd || 'Trống',
          reason: `Số CCCD/Định danh '${dep.cccd}' không đúng định dạng 12 số hoặc 9 số.`,
        });
      } else if (cleanMst && !/^[0-9]{10}([0-9]{3})?$/.test(cleanMst)) {
        invalidDeps.push({
          name: dep.fullName,
          cccd: cleanCccd,
          reason: `Mã số thuế NPT '${dep.mst}' không đúng định dạng chuẩn 10 hoặc 13 số.`,
        });
      } else if (!dep.hasMst && !cleanMst) {
        invalidDeps.push({
          name: dep.fullName,
          cccd: cleanCccd,
          reason: 'Chưa có Mã số thuế người phụ thuộc được cấp bởi Cơ quan Thuế.',
        });
      } else if (dep.isValidCqt === false) {
        invalidDeps.push({
          name: dep.fullName,
          cccd: cleanCccd,
          reason: 'Người phụ thuộc chưa được Cơ quan Thuế xác thực hợp lệ (is_valid_cqt = false).',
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
        details: { duplicateCccds, duplicateMsts, duplicateDependents },
        suggestedFix: 'Theo Điểm c Khoản 1 Điều 9 TT 111/2013/TT-BTC, mỗi người phụ thuộc chỉ được tính giảm trừ 1 lần vào 1 người nộp thuế trong năm. Vui lòng xóa bản ghi trùng tại Bước 1.',
      };
    }

    if (invalidDeps.length > 0) {
      return {
        ruleCode: this.code,
        ruleName: this.name,
        severity: AuditSeverity.WARNING,
        status: AuditStatus.WARNING,
        message: `Có ${invalidDeps.length} người phụ thuộc chưa hoàn thiện định danh, thiếu MST hoặc chưa được CQT xác thực theo Điểm c Khoản 1 Điều 9 TT 111/2013/TT-BTC.`,
        details: { invalidDeps },
        suggestedFix: 'Cập nhật đầy đủ số CCCD 12 số, MST cá nhân và trạng thái xác thực CQT của người phụ thuộc tại Bước 1 trước khi nộp hồ sơ quyết toán.',
      };
    }

    return {
      ruleCode: this.code,
      ruleName: this.name,
      severity: AuditSeverity.INFO,
      status: AuditStatus.PASSED,
      message: context.dependents.length > 0
        ? `Hồ sơ ${context.dependents.length} người phụ thuộc đầy đủ định danh, hợp lệ CQT và không trùng lặp giảm trừ.`
        : 'Hồ sơ người phụ thuộc không có xung đột hoặc trùng lặp giảm trừ.',
      details: { dependentsCount: context.dependents.length },
    };
  }
}
