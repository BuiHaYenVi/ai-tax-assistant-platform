// ==============================================================================
// Modal Đối chiếu & Tick chọn đồng bộ Thông tin Cá nhân từ Chứng từ vào Hồ sơ User
// Hệ thống: ThuTra TNCN - Luồng AI Bóc tách & Quyết toán Thuế
// ==============================================================================

import React, { useState, useEffect, useMemo } from 'react';
import {
  UserCheck,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import { WizardBaseModal } from './WizardModals';
import { useAuth } from '../../contexts/AuthContext';
import { documentApi } from '../../services/document.api';
import type { ExtractedOcrData, UserProfileDto } from '../../types/business.types';

export interface TaxpayerSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  documentId?: string;
  extractedData?: ExtractedOcrData | null;
  onSynced?: (updatedProfile: UserProfileDto) => void;
}

interface FieldDefinition {
  key: 'fullName' | 'mst' | 'cccd' | 'address' | 'phone';
  label: string;
  placeholder: string;
  help: string;
}

const SYNC_FIELDS: FieldDefinition[] = [
  {
    key: 'fullName',
    label: 'Họ và tên người nộp thuế',
    placeholder: 'Nhập họ và tên người nộp thuế',
    help: 'Họ tên ghi trên mục Người nộp thuế của chứng từ khấu trừ',
  },
  {
    key: 'mst',
    label: 'Mã số thuế cá nhân (MST)',
    placeholder: 'Nhập MST cá nhân (10 hoặc 13 số)',
    help: 'Mã số thuế cá nhân của người có thu nhập (chỉ tiêu [08])',
  },
  {
    key: 'cccd',
    label: 'Số CCCD / CMND / Định danh',
    placeholder: 'Nhập số CCCD/CMND (9-12 số)',
    help: 'Số định danh cá nhân ghi nhận trên chứng từ thuế',
  },
  {
    key: 'address',
    label: 'Địa chỉ cư trú / liên lạc',
    placeholder: 'Nhập địa chỉ thường trú hoặc liên lạc',
    help: 'Địa chỉ thường trú hoặc nơi ở hiện tại của người nộp thuế',
  },
  {
    key: 'phone',
    label: 'Số điện thoại liên hệ',
    placeholder: 'Nhập số điện thoại (10 số)',
    help: 'Số điện thoại cá nhân (nếu có trên thư xác nhận / hợp đồng)',
  },
];

export const TaxpayerSyncModal: React.FC<TaxpayerSyncModalProps> = ({
  isOpen,
  onClose,
  documentId,
  extractedData,
  onSynced,
}) => {
  const { user, refreshProfile, refreshUser, updateUserProfile } = useAuth();
  const [selectedFields, setSelectedFields] = useState<Record<string, boolean>>({});
  const [editedValues, setEditedValues] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Trích xuất giá trị từ OCR payload
  const extractedTaxpayer = useMemo(() => {
    const info = extractedData?.taxpayer_info;
    let mst = info?.mst || extractedData?.employee_tax_code || '';
    let cccd = info?.cccd || extractedData?.employee_cccd || '';
    const fallbackCode = extractedData?.employee_tax_code_or_cccd || '';
    if (!mst && !cccd && fallbackCode) {
      if (/^[0-9]{10}(?:-[0-9]{3})?$/.test(fallbackCode)) {
        mst = fallbackCode;
      } else if (/^[0-9]{9,12}$/.test(fallbackCode)) {
        cccd = fallbackCode;
      }
    }

    return {
      fullName: info?.fullName || extractedData?.employee_name || '',
      mst,
      cccd,
      address: info?.address || extractedData?.employee_address || '',
      phone: info?.phone || extractedData?.employee_phone || '',
    };
  }, [extractedData]);

  const getUserValue = (key: 'fullName' | 'mst' | 'cccd' | 'address' | 'phone'): string => {
    if (!user) return '';
    if (key === 'mst') return (user.mst || (user as any).taxCode || '').trim();
    if (key === 'cccd') return (user.cccd || (user as any).idNumber || '').trim();
    if (key === 'phone') return (user.phone || '').trim();
    if (key === 'address') return (user.address || '').trim();
    if (key === 'fullName') return (user.fullName || '').trim();
    return ((user as any)[key] || '').trim();
  };

  // Khởi tạo state khi modal mở
  useEffect(() => {
    if (!isOpen) {
      setErrorMessage(null);
      setSuccessMessage(null);
      return;
    }

    const initialValues: Record<string, string> = {
      fullName: extractedTaxpayer.fullName,
      mst: extractedTaxpayer.mst,
      cccd: extractedTaxpayer.cccd,
      address: extractedTaxpayer.address,
      phone: extractedTaxpayer.phone,
    };
    setEditedValues(initialValues);

    // Mặc định tick chọn các trường có dữ liệu bóc tách được và khác với giá trị hiện tại
    const initialSelection: Record<string, boolean> = {};
    SYNC_FIELDS.forEach((f) => {
      const extVal = (initialValues[f.key] || '').trim();
      const curVal = getUserValue(f.key);
      if (extVal && extVal !== curVal) {
        initialSelection[f.key] = true;
      } else {
        initialSelection[f.key] = false;
      }
    });
    setSelectedFields(initialSelection);
  }, [isOpen, extractedTaxpayer, user]);

  const toggleSelectField = (key: string) => {
    setSelectedFields((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const handleValueChange = (key: string, val: string) => {
    setEditedValues((prev) => ({
      ...prev,
      [key]: val,
    }));
    // Tự động tick chọn khi người dùng nhập dữ liệu vào ô
    if (val.trim()) {
      setSelectedFields((prev) => ({
        ...prev,
        [key]: true,
      }));
    }
  };

  const selectAll = () => {
    const next: Record<string, boolean> = {};
    SYNC_FIELDS.forEach((f) => {
      const val = (editedValues[f.key] || '').trim();
      if (val) {
        next[f.key] = true;
      }
    });
    setSelectedFields(next);
  };

  const deselectAll = () => {
    setSelectedFields({});
  };

  const selectedCount = Object.values(selectedFields).filter(Boolean).length;

  const handleSaveAndSync = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);

    const fieldsToSync: Array<'fullName' | 'mst' | 'cccd' | 'address' | 'phone'> = [];
    const taxpayerData: Record<string, string> = {};

    SYNC_FIELDS.forEach((f) => {
      if (selectedFields[f.key]) {
        const val = (editedValues[f.key] || '').trim();
        if (val) {
          fieldsToSync.push(f.key);
          taxpayerData[f.key] = val;
        }
      }
    });

    if (fieldsToSync.length === 0) {
      setErrorMessage('Vui lòng tick chọn ít nhất một trường thông tin cá nhân có dữ liệu cần đồng bộ.');
      return;
    }

    // Kiểm tra định dạng phía Client trước khi gửi
    if (fieldsToSync.includes('fullName') && taxpayerData.fullName.length < 2) {
      setErrorMessage('Họ và tên người nộp thuế phải có tối thiểu 2 ký tự.');
      return;
    }
    if (fieldsToSync.includes('mst') && !/^[0-9]{10}(?:-[0-9]{3})?$/.test(taxpayerData.mst)) {
      setErrorMessage('Mã số thuế cá nhân phải gồm 10 hoặc 13 chữ số hợp lệ.');
      return;
    }
    if (fieldsToSync.includes('cccd') && !/^[0-9]{9,12}$/.test(taxpayerData.cccd)) {
      setErrorMessage('Số CCCD/CMND cá nhân phải gồm từ 9 đến 12 chữ số hợp lệ.');
      return;
    }
    if (fieldsToSync.includes('phone') && !/^0[0-9]{9}$/.test(taxpayerData.phone)) {
      setErrorMessage('Số điện thoại phải gồm đúng 10 chữ số bắt đầu bằng số 0.');
      return;
    }

    setIsSubmitting(true);
    try {
      let updatedUser: UserProfileDto | null = null;

      // Ưu tiên gọi API backend đồng bộ chuyên biệt gắn với chứng từ nếu có documentId
      if (documentId) {
        const res = await documentApi.syncTaxpayerProfile(documentId, {
          fieldsToSync,
          taxpayerData,
        });
        if (res.success && res.data?.userProfile) {
          updatedUser = res.data.userProfile;
        }
      } else {
        // Fallback gọi updateUserProfile trực tiếp
        await updateUserProfile(taxpayerData);
      }

      // Làm mới lại Profile người dùng trong Context
      if (refreshProfile) await refreshProfile();
      if (refreshUser) await refreshUser();

      setSuccessMessage(`Đã cập nhật thành công ${fieldsToSync.length} trường thông tin vào hồ sơ cá nhân của bạn!`);

      if (onSynced && updatedUser) {
        onSynced(updatedUser);
      }

      setTimeout(() => {
        onClose();
      }, 900);
    } catch (err: any) {
      console.error('Lỗi khi đồng bộ thông tin cá nhân:', err);
      setErrorMessage(err.message || 'Không thể đồng bộ thông tin cá nhân. Vui lòng thử lại.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <WizardBaseModal
      isOpen={isOpen}
      onClose={onClose}
      title="Đối chiếu & Cập nhật Thông tin Người Nộp Thuế từ Chứng Từ"
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4 text-xs">
        {/* Banner hướng dẫn */}
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-start gap-3">
          <Sparkles className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="font-bold text-emerald-950 text-sm">
              AI đã bóc tách thông tin cá nhân người nộp thuế
            </h4>
            <p className="text-emerald-800 text-[11px] leading-relaxed">
              Vui lòng đối chiếu từng trường thông tin giữa <strong>Hồ sơ hiện tại</strong> và <strong>Dữ liệu bóc tách được từ chứng từ</strong>. 
              Chỉ các trường bạn <strong>tick chọn</strong> mới được cập nhật vào hồ sơ người dùng để áp dụng cho việc tính thuế và xuất giấy tờ (XML / PDF).
            </p>
          </div>
        </div>

        {/* Thông báo lỗi / thành công */}
        {errorMessage && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}
        {successMessage && (
          <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-800 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span className="font-semibold">{successMessage}</span>
          </div>
        )}

        {/* Thanh công cụ chọn nhanh */}
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-700">
              Đã chọn: <span className="text-emerald-700 font-bold">{selectedCount}/{SYNC_FIELDS.length}</span> trường
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={selectAll}
              className="text-[11px] text-emerald-700 hover:text-emerald-800 font-semibold cursor-pointer underline"
            >
              Chọn tất cả có dữ liệu
            </button>
            <span className="text-slate-300">•</span>
            <button
              type="button"
              onClick={deselectAll}
              className="text-[11px] text-slate-500 hover:text-slate-700 font-medium cursor-pointer underline"
            >
              Bỏ chọn tất cả
            </button>
          </div>
        </div>

        {/* Bảng so sánh 3 cột: Checkbox + Tên trường, Hồ sơ hiện tại, Dữ liệu bóc tách / Hiệu chỉnh */}
        <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="bg-slate-50 px-3 py-2 border-b border-slate-200 grid grid-cols-12 gap-2 font-bold text-slate-700 text-[11px] uppercase tracking-wide">
            <div className="col-span-4 flex items-center gap-1.5">
              <span>Trường thông tin</span>
            </div>
            <div className="col-span-4">Hồ sơ cá nhân hiện tại</div>
            <div className="col-span-4">Dữ liệu từ chứng từ (Có thể sửa)</div>
          </div>

          <div className="divide-y divide-slate-100 bg-white">
            {SYNC_FIELDS.map((field) => {
              const currentVal = getUserValue(field.key);
              const extVal = (editedValues[field.key] || '').trim();
              const isChecked = Boolean(selectedFields[field.key]);
              const hasExtVal = Boolean(extVal);
              const isDiff = hasExtVal && extVal !== currentVal;
              const isMatch = hasExtVal && extVal === currentVal;

              return (
                <div
                  key={field.key}
                  className={`grid grid-cols-12 gap-2 p-3 items-center transition-colors ${
                    isChecked ? 'bg-emerald-50/40' : 'hover:bg-slate-50/60'
                  }`}
                >
                  {/* Cột 1: Checkbox & Tên trường */}
                  <div className="col-span-4 flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      id={`sync-field-${field.key}`}
                      checked={isChecked}
                      onChange={() => toggleSelectField(field.key)}
                      className="mt-0.5 w-4 h-4 rounded text-emerald-700 focus:ring-emerald-500 border-slate-300 cursor-pointer"
                    />
                    <label
                      htmlFor={`sync-field-${field.key}`}
                      className="cursor-pointer select-none text-slate-900 font-medium"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>{field.label}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 font-normal leading-tight mt-0.5">
                        {field.help}
                      </div>
                    </label>
                  </div>

                  {/* Cột 2: Giá trị hồ sơ hiện tại */}
                  <div className="col-span-4">
                    <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-[11px] font-mono text-slate-700 truncate">
                      {currentVal || (
                        <span className="text-slate-400 italic font-sans">Chưa có thông tin</span>
                      )}
                    </div>
                  </div>

                  {/* Cột 3: Giá trị bóc tách / chỉnh sửa */}
                  <div className="col-span-4 space-y-1">
                    <div className="relative">
                      <input
                        type="text"
                        value={editedValues[field.key] || ''}
                        onChange={(e) => handleValueChange(field.key, e.target.value)}
                        placeholder={field.placeholder}
                        className={`w-full px-2.5 py-1.5 text-[11px] font-mono rounded-lg border transition-all ${
                          isChecked
                            ? 'border-emerald-500 ring-1 ring-emerald-500 bg-white font-bold text-emerald-950'
                            : 'border-slate-200 bg-slate-50/50 text-slate-800'
                        }`}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[10px]">
                      {isDiff ? (
                        <span className="text-amber-700 font-semibold flex items-center gap-1">
                          <AlertCircle className="w-2.5 h-2.5" /> Khác biệt so với hồ sơ
                        </span>
                      ) : isMatch ? (
                        <span className="text-emerald-700 font-semibold flex items-center gap-1">
                          <CheckCircle2 className="w-2.5 h-2.5" /> Khớp 100% hồ sơ
                        </span>
                      ) : (
                        <span className="text-slate-400 italic">
                          {!hasExtVal ? 'Không tìm thấy trên chứng từ' : 'Sẵn sàng cập nhật'}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Cam kết an toàn & Ghi chú */}
        <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 text-slate-500 text-[11px] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>
            Hệ thống chỉ ghi đè đúng các trường bạn đã tích chọn. Các trường bỏ tích sẽ được bảo toàn nguyên vẹn trong hồ sơ cá nhân.
          </span>
        </div>

        {/* Nút thao tác */}
        <div className="flex justify-between items-center pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl hover:bg-slate-50 font-medium cursor-pointer transition-colors"
          >
            Bỏ qua / Đóng
          </button>

          <button
            type="button"
            onClick={handleSaveAndSync}
            disabled={isSubmitting || selectedCount === 0}
            className="px-5 py-2 bg-[#046a4e] text-white font-semibold rounded-xl hover:bg-[#03543e] cursor-pointer transition-all shadow-2xs flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSubmitting ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Đang đồng bộ hồ sơ...</span>
              </>
            ) : (
              <>
                <UserCheck className="w-4 h-4 text-emerald-100" />
                <span>Cập nhật {selectedCount > 0 ? `${selectedCount} trường vào hồ sơ` : 'hồ sơ cá nhân'}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </WizardBaseModal>
  );
};
