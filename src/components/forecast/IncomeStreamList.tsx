import React, { useState } from 'react';
import { 
  FileText, 
  Upload, 
  CheckCircle, 
  AlertTriangle, 
  Plus, 
  ChevronDown,
  Layers
} from 'lucide-react';
import type { IncomeSourceDto } from '../../types/business.types';

interface IncomeStreamListProps {
  incomeSources?: IncomeSourceDto[];
  onAddIncomeClick?: () => void;
  onUploadRequiredClick?: (item: IncomeSourceDto) => void;
  onViewXmlClick?: (item: IncomeSourceDto) => void;
}

const getBadgeColors = (index: number) => {
  const palette = [
    'bg-blue-50 text-blue-700 border-blue-200',
    'bg-purple-50 text-purple-700 border-purple-200',
    'bg-amber-50 text-amber-700 border-amber-200',
    'bg-emerald-50 text-emerald-700 border-emerald-200',
    'bg-rose-50 text-rose-700 border-rose-200',
  ];
  return palette[index % palette.length];
};

const getShortCode = (name: string): string => {
  if (!name) return 'SRC';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 3).toUpperCase();
  return (parts[0][0] + parts[1][0] + (parts[2]?.[0] || '')).toUpperCase();
};

export const IncomeStreamList: React.FC<IncomeStreamListProps> = ({
  incomeSources = [],
  onAddIncomeClick,
  onUploadRequiredClick,
  onViewXmlClick
}) => {
  const [filterSource, setFilterSource] = useState<'all' | 'action_needed'>('all');

  const unverifiedCount = incomeSources.filter((s) => !s.isECertificateVerified).length;

  const filteredItems = incomeSources.filter((item) => {
    if (filterSource === 'all') return true;
    if (filterSource === 'action_needed') return !item.isECertificateVerified;
    return true;
  });

  return (
    <div className="space-y-3">
      {/* 1. Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-extrabold text-slate-900 text-sm tracking-tight">
            Nguồn thu nhập & Chứng từ
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Quản lý và đối soát các dòng thu nhập từ CSDL ({incomeSources.length} nguồn)
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Filter Dropdown */}
          <div className="relative">
            <select
              value={filterSource}
              onChange={(e) => setFilterSource(e.target.value as any)}
              className="appearance-none bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium pl-3 pr-8 py-2 rounded-xl shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#046a4e]/20 cursor-pointer"
            >
              <option value="all">Tất cả nguồn ({incomeSources.length})</option>
              <option value="action_needed">Cần đối soát chứng từ ({unverifiedCount})</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          {/* Add Income Button */}
          <button
            onClick={onAddIncomeClick}
            className="bg-[#046a4e] hover:bg-[#03543e] active:scale-[0.99] text-white text-xs font-semibold px-3.5 py-2 rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-200" />
            <span>Thêm nguồn thu nhập</span>
          </button>
        </div>
      </div>

      {/* 2. List of Income Cards */}
      {filteredItems.length > 0 ? (
        <div className="space-y-3">
          {filteredItems.map((item, index) => {
            const shortCode = getShortCode(item.payerName);
            const badgeColor = getBadgeColors(index);
            const isWarning = !item.isECertificateVerified;
            const contractType = item.contractTitle || (
              item.category === 'salary_contract'
                ? 'Hợp đồng lao động (> 3 tháng)'
                : item.category === 'freelance_10pct'
                ? 'Vãng lai (khấu trừ 10% tại nguồn)'
                : 'Thu nhập tiền lương, tiền công'
            );

            return (
              <div
                key={item.id}
                className={`rounded-2xl p-4 transition-all shadow-xs relative bg-white ${
                  isWarning
                    ? 'border-2 border-amber-300 ring-1 ring-amber-100'
                    : 'border border-slate-200/90 hover:border-slate-300'
                }`}
              >
                {/* Optional warning top badge */}
                {isWarning && (
                  <div className="absolute -top-2.5 right-6 bg-amber-400 text-amber-950 font-bold text-[9px] px-2 py-0.5 rounded-full uppercase tracking-wider shadow-2xs flex items-center gap-1">
                    <span>!</span>
                    <span>Chưa có chứng từ e-Chungtu</span>
                  </div>
                )}

                {/* Top Row: Logo + Company Info + Status Badge */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="flex items-start gap-3">
                    {/* Short code square */}
                    <div
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center font-bold text-xs shrink-0 ${badgeColor}`}
                    >
                      {shortCode}
                    </div>

                    <div className="space-y-0.5">
                      <h3 className="font-bold text-slate-900 text-xs">
                        {item.payerName}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                        <span className="font-medium text-slate-600">{contractType}</span>
                        <span>•</span>
                        <span className="font-mono">{item.payerMst ? `MST: ${item.payerMst}` : 'Chưa có MST'}</span>
                      </div>
                    </div>
                  </div>

                  {/* Status Badge */}
                  <div>
                    {item.isECertificateVerified ? (
                      <span className="bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-semibold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1">
                        <CheckCircle className="w-3 h-3 text-emerald-700" />
                        <span>Đã có chứng từ điện tử (e-Chungtu)</span>
                      </span>
                    ) : (
                      <span className="bg-amber-50 text-amber-800 border border-amber-300 text-[10px] font-semibold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 text-amber-600" />
                        <span>Chưa đối soát chứng từ</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Bottom Row: 3 Stats Columns & Action Button */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3">
                  <div className="grid grid-cols-3 gap-2 sm:gap-6 flex-1 text-left">
                    {/* Stat 1 */}
                    <div>
                      <span className="text-[10px] text-slate-400 block font-normal">
                        Tổng thu nhập
                      </span>
                      <span className="font-extrabold text-slate-900 text-xs font-mono">
                        {new Intl.NumberFormat('vi-VN').format(Math.round(item.totalIncomeGross))} đ
                      </span>
                    </div>

                    {/* Stat 2 */}
                    <div>
                      <span className="text-[10px] text-slate-400 block font-normal">
                        Thuế đã khấu trừ
                      </span>
                      <span className="font-bold text-slate-800 text-xs font-mono">
                        {new Intl.NumberFormat('vi-VN').format(Math.round(item.taxWithheld))} đ
                      </span>
                    </div>

                    {/* Stat 3 */}
                    <div>
                      <span className="text-[10px] text-slate-400 block font-normal">
                        Bảo hiểm bắt buộc
                      </span>
                      <span className="font-bold text-slate-700 text-xs font-mono">
                        {new Intl.NumberFormat('vi-VN').format(Math.round(item.insuranceDeduction))} đ
                      </span>
                    </div>
                  </div>

                  {/* Right Action */}
                  <div className="shrink-0 flex items-center justify-end">
                    {item.isECertificateVerified ? (
                      <button
                        onClick={() => onViewXmlClick && onViewXmlClick(item)}
                        className="text-xs text-slate-600 hover:text-[#046a4e] font-medium flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <FileText className="w-3.5 h-3.5 text-slate-400" />
                        <span>Xem chứng từ XML</span>
                      </button>
                    ) : (
                      <button
                        onClick={() => onUploadRequiredClick && onUploadRequiredClick(item)}
                        className="bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold text-xs px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                      >
                        <Upload className="w-3.5 h-3.5 text-amber-800" />
                        <span>Tải lên chứng từ</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white border border-slate-200/90 rounded-2xl p-8 text-center shadow-xs">
          <div className="flex flex-col items-center justify-center gap-2 max-w-sm mx-auto">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-[#046a4e] flex items-center justify-center border border-emerald-200">
              <Layers className="w-6 h-6" />
            </div>
            <h3 className="font-bold text-sm text-slate-900 mt-1">
              Chưa có nguồn thu nhập nào trong kỳ
            </h3>
            <p className="text-xs text-slate-400">
              Hãy thêm các nguồn thu nhập chịu thuế hoặc tải chứng từ khấu trừ e-Chungtu để hệ thống dự báo số thuế được hoàn.
            </p>
            <button
              onClick={onAddIncomeClick}
              className="mt-2 bg-[#046a4e] hover:bg-[#03543e] text-white text-xs font-semibold px-4 py-2 rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Thêm nguồn thu nhập đầu tiên</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
