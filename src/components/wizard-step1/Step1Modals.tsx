import React, { useState, useEffect } from 'react';
import { X } from 'lucide-react';
import { adminApi } from '../../services/admin.api';
import { useTaxFiling } from '../../contexts/TaxFilingContext';
import { resolveDependentUnitRate } from '../../utils/taxSettlementUtils';
import type { Dependent } from '../../data/mockWizardStep1';

interface DependentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (dependent: Partial<Dependent>) => void;
  initialData?: Dependent | null;
}

const mapRelationToType = (relationText?: string): 'mother' | 'father' | 'child_under_18' | 'child_over_18_student' | 'disabled_relative' | 'spouse' | 'other' => {
  if (!relationText) return 'child_under_18';
  const lower = relationText.toLowerCase();
  if (['mother', 'father', 'child_under_18', 'child_over_18_student', 'spouse', 'disabled_relative', 'other'].includes(lower)) {
    return lower as any;
  }
  if (lower.includes('mẹ') || lower.includes('me')) return 'mother';
  if (lower.includes('cha') || lower.includes('bố') || lower.includes('ba')) return 'father';
  if (lower.includes('đh') || lower.includes('dh') || (lower.includes('con') && (lower.includes('18') || lower.includes('đang học')) && !lower.includes('dưới'))) {
    return 'child_over_18_student';
  }
  if (lower.includes('con')) return 'child_under_18';
  if (lower.includes('vợ') || lower.includes('chồng')) return 'spouse';
  if (lower.includes('tàn tật') || lower.includes('khuyết tật')) return 'disabled_relative';
  return 'other';
};

export const DependentModal: React.FC<DependentModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialData
}) => {
  const { activeProfile, selectedTaxYear } = useTaxFiling();
  const effectiveTaxYear = Number(activeProfile?.taxYear || selectedTaxYear || new Date().getFullYear());
  const [fullName, setFullName] = useState('');
  const [relation, setRelation] = useState('Con dưới 18 tuổi');
  const [cccd, setCccd] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [mst, setMst] = useState('');
  const [startMonth, setStartMonth] = useState(`${effectiveTaxYear}-01`);
  const [endMonth, setEndMonth] = useState(`${effectiveTaxYear}-12`);
  const [monthsApplied, setMonthsApplied] = useState(12);
  const [commitmentChecked, setCommitmentChecked] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [publicDependentMonthly, setPublicDependentMonthly] = useState<number>(6200000);

  useEffect(() => {
    let isMounted = true;
    adminApi.getPublicSettings()
      .then((res) => {
        if (isMounted && res.success && res.data?.dependentDeductionMonthly) {
          setPublicDependentMonthly(Number(res.data.dependentDeductionMonthly));
        }
      })
      .catch((err) => {
        console.warn('[DependentModal] Không thể tải cấu hình mức giảm trừ người phụ thuộc:', err);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const dependentMonthlyRate = resolveDependentUnitRate(effectiveTaxYear, publicDependentMonthly);

  useEffect(() => {
    setFormError(null);
    if (initialData) {
      setFullName(initialData.fullName || '');
      setRelation(initialData.relation || 'Con dưới 18 tuổi');
      setCccd(initialData.cccd && /^\d{12}$/.test(initialData.cccd) ? initialData.cccd : '');
      setBirthDate(initialData.birthDate && initialData.birthDate !== 'Chưa cung cấp' ? initialData.birthDate : '');
      setMst(initialData.mst || '');
      const initStart = initialData.startMonth && /^\d{4}-\d{2}$/.test(initialData.startMonth)
        ? `${effectiveTaxYear}-${initialData.startMonth.slice(5, 7)}`
        : `${effectiveTaxYear}-01`;
      const initEnd = initialData.endMonth && /^\d{4}-\d{2}$/.test(initialData.endMonth)
        ? `${effectiveTaxYear}-${initialData.endMonth.slice(5, 7)}`
        : `${effectiveTaxYear}-12`;
      const sNum = Math.min(12, Math.max(1, Number(initStart.slice(5, 7)) || 1));
      const eNum = Math.min(12, Math.max(sNum, Number(initEnd.slice(5, 7)) || 12));
      setStartMonth(`${effectiveTaxYear}-${String(sNum).padStart(2, '0')}`);
      setEndMonth(`${effectiveTaxYear}-${String(eNum).padStart(2, '0')}`);
      setMonthsApplied(Math.min(12, Math.max(1, Number(initialData.monthsApplied || eNum - sNum + 1))));
      setCommitmentChecked(initialData.commitmentChecked ?? true);
    } else {
      setFullName('');
      setRelation('Con dưới 18 tuổi');
      setCccd('');
      setBirthDate('');
      setMst('');
      setStartMonth(`${effectiveTaxYear}-01`);
      setEndMonth(`${effectiveTaxYear}-12`);
      setMonthsApplied(12);
      setCommitmentChecked(true);
    }
  }, [initialData, isOpen, effectiveTaxYear]);

  if (!isOpen) return null;

  const parseMonthNum = (ym: string, fallback: number): number => {
    const m = Number(ym.slice(5, 7));
    return Number.isInteger(m) && m >= 1 && m <= 12 ? m : fallback;
  };

  const handleStartMonthChange = (newStart: string) => {
    const sNum = parseMonthNum(newStart, 1);
    const eNum = Math.max(sNum, parseMonthNum(endMonth, 12));
    setStartMonth(`${effectiveTaxYear}-${String(sNum).padStart(2, '0')}`);
    setEndMonth(`${effectiveTaxYear}-${String(eNum).padStart(2, '0')}`);
    setMonthsApplied(eNum - sNum + 1);
  };

  const handleEndMonthChange = (newEnd: string) => {
    const eNum = parseMonthNum(newEnd, 12);
    const sNum = Math.min(eNum, parseMonthNum(startMonth, 1));
    setStartMonth(`${effectiveTaxYear}-${String(sNum).padStart(2, '0')}`);
    setEndMonth(`${effectiveTaxYear}-${String(eNum).padStart(2, '0')}`);
    setMonthsApplied(eNum - sNum + 1);
  };

  const handleMonthsCountChange = (nextCount: number) => {
    const clamped = Math.min(12, Math.max(1, nextCount));
    let sNum = parseMonthNum(startMonth, 1);
    let eNum = sNum + clamped - 1;
    if (eNum > 12) {
      eNum = 12;
      sNum = Math.max(1, eNum - clamped + 1);
    }
    setStartMonth(`${effectiveTaxYear}-${String(sNum).padStart(2, '0')}`);
    setEndMonth(`${effectiveTaxYear}-${String(eNum).padStart(2, '0')}`);
    setMonthsApplied(clamped);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!fullName.trim()) {
      setFormError('Vui lòng nhập họ và tên người phụ thuộc.');
      return;
    }

    const cleanDigits = cccd.replace(/\D/g, '');
    if (cleanDigits.length !== 12) {
      setFormError('Vui lòng nhập đúng 12 chữ số CCCD / Mã định danh cá nhân của người phụ thuộc.');
      return;
    }

    const cleanMst = mst.replace(/\D/g, '');
    if (mst.trim() && cleanMst.length !== 10 && cleanMst.length !== 13) {
      setFormError('Mã số thuế người phụ thuộc (nếu có) phải gồm 10 hoặc 13 chữ số.');
      return;
    }

    const relationType = mapRelationToType(relation);
    const totalDeduction = monthsApplied * dependentMonthlyRate;

    onSave({
      id: initialData?.id || `dep-${Date.now()}`,
      title: initialData?.title || `Người phụ thuộc: ${relation.split(' ')[0]}`,
      fullName: fullName.trim(),
      relation,
      relationType,
      cccd: cleanDigits,
      birthDate: birthDate.trim(),
      mst: cleanMst,
      hasMst: Boolean(cleanMst),
      isValidCqt: true,
      startMonth,
      endMonth,
      monthsApplied,
      monthlyDeduction: dependentMonthlyRate,
      totalDeduction,
      commitmentChecked
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs transition-opacity animate-in fade-in duration-150">
      <div 
        className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="font-extrabold text-slate-900 text-sm">
            {initialData ? 'Chỉnh sửa Người phụ thuộc' : 'Thêm Người phụ thuộc mới'}
          </h3>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {formError && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Họ và tên */}
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">
                Họ và tên người phụ thuộc *
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="VD: Trần Thị Mai hoặc Nguyễn Hoàng Minh"
                className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#046a4e]/20 focus:border-[#046a4e] outline-none font-bold text-slate-800"
              />
            </div>

            {/* Mối quan hệ */}
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">
                Quan hệ với người nộp thuế *
              </label>
              <select
                value={relation}
                onChange={(e) => setRelation(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#046a4e]/20 focus:border-[#046a4e] outline-none text-slate-800"
              >
                <option value="Mẹ đẻ (ngoài độ tuổi lao động)">Mẹ đẻ (ngoài độ tuổi lao động)</option>
                <option value="Cha đẻ (ngoài độ tuổi lao động)">Cha đẻ (ngoài độ tuổi lao động)</option>
                <option value="Con dưới 18 tuổi">Con dưới 18 tuổi</option>
                <option value="Con trên 18 tuổi đang học ĐH">Con trên 18 tuổi đang học ĐH</option>
                <option value="Người tàn tật không nơi nương tựa">Người tàn tật không nơi nương tựa</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Số CCCD / Mã định danh (12 số) *
              </label>
              <input
                type="text"
                required
                maxLength={12}
                value={cccd}
                onChange={(e) => setCccd(e.target.value.replace(/\D/g, '').slice(0, 12))}
                placeholder="Nhập đủ 12 chữ số CCCD / ĐDCN"
                className="w-full px-3 py-2 border border-slate-200 rounded-xl font-mono text-slate-800 outline-none focus:ring-2 focus:ring-[#046a4e]/20 focus:border-[#046a4e]"
              />
              <span className="text-[10px] text-slate-400 mt-0.5 block">
                Bắt buộc đủ 12 chữ số chuẩn Đề án 06
              </span>
            </div>

            {/* Ngày tháng năm sinh */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Ngày sinh (DD/MM/YYYY)
              </label>
              <input
                type="text"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                placeholder="12/05/1958"
                className="w-full px-3 py-2 border border-slate-200 rounded-xl font-mono text-slate-800 outline-none"
              />
            </div>

            {/* MST NPT */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Mã số thuế NPT (nếu có)
              </label>
              <input
                type="text"
                value={mst}
                onChange={(e) => setMst(e.target.value)}
                placeholder="8091234567"
                className="w-full px-3 py-2 border border-slate-200 rounded-xl font-mono text-slate-800 outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Từ tháng (Năm {effectiveTaxYear})
              </label>
              <select
                value={startMonth}
                onChange={(e) => handleStartMonthChange(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-slate-800 outline-none focus:ring-2 focus:ring-[#046a4e]/20 focus:border-[#046a4e]"
              >
                {Array.from({ length: 12 }, (_, idx) => {
                  const m = String(idx + 1).padStart(2, '0');
                  const val = `${effectiveTaxYear}-${m}`;
                  return (
                    <option key={val} value={val}>
                      Tháng {m}/{effectiveTaxYear}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Đến tháng (Năm {effectiveTaxYear})
              </label>
              <select
                value={endMonth}
                onChange={(e) => handleEndMonthChange(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-slate-800 outline-none focus:ring-2 focus:ring-[#046a4e]/20 focus:border-[#046a4e]"
              >
                {Array.from({ length: 12 }, (_, idx) => {
                  const mNum = idx + 1;
                  const m = String(mNum).padStart(2, '0');
                  const val = `${effectiveTaxYear}-${m}`;
                  return (
                    <option key={val} value={val} disabled={mNum < parseMonthNum(startMonth, 1)}>
                      Tháng {m}/{effectiveTaxYear}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Số tháng áp dụng trong năm
              </label>
              <input
                type="number"
                min={1}
                max={12}
                value={monthsApplied}
                onChange={(e) => {
                  const val = Math.round(Number(e.target.value));
                  handleMonthsCountChange(Number.isNaN(val) ? 1 : val);
                }}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl font-bold text-slate-800 outline-none"
              />
            </div>
          </div>

          {/* Mức giảm trừ tự tính */}
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-center justify-between">
            <div>
              <span className="text-slate-600 font-medium block">Mức giảm trừ gia cảnh tính toán:</span>
              <span className="text-[10px] text-emerald-700 font-mono">
                ({new Intl.NumberFormat('vi-VN').format(dependentMonthlyRate)} đ/tháng × {monthsApplied} tháng)
              </span>
            </div>
            <span className="text-base font-extrabold text-[#046a4e]">
              {new Intl.NumberFormat('vi-VN').format(monthsApplied * dependentMonthlyRate)} VNĐ
            </span>
          </div>

          {/* Cam kết */}
          <label className="flex items-start gap-2 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={commitmentChecked}
              onChange={(e) => setCommitmentChecked(e.target.checked)}
              className="mt-0.5 rounded text-[#046a4e] focus:ring-[#046a4e]"
            />
            <span className="text-[11px] text-slate-600 leading-relaxed">
              {effectiveTaxYear >= 2026
                ? 'Cam kết người phụ thuộc không có thu nhập hoặc thu nhập bình quân tháng trong năm không vượt quá 3.000.000 VNĐ theo Điều 3 Thông tư 87/2026/TT-BTC.'
                : 'Cam kết người phụ thuộc không có thu nhập hoặc thu nhập bình quân tháng trong năm dưới 1.000.000 VNĐ theo Điều 9 Thông tư 111/2013/TT-BTC.'}
            </span>
          </label>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl hover:bg-slate-50 font-medium cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-[#046a4e] hover:bg-[#03543e] text-white font-bold rounded-xl cursor-pointer shadow-xs"
            >
              Lưu thông tin
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
