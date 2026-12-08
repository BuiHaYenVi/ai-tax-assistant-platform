import React, { useEffect, useState } from 'react';
import { Crown, RotateCcw, ShieldAlert, Ban, CheckCircle2, RefreshCw } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { capstoneApi, type AdminSubscriptionItemDto } from '../../services/capstone.api';

type PendingAction = {
  target: AdminSubscriptionItemDto;
  action: 'grant_pro' | 'revoke_pro' | 'restore_pro' | 'reset_quota';
  label: string;
};

export const AdminSubscriptionsTab: React.FC = () => {
  const { user } = useAuth();
  const [items, setItems] = useState<AdminSubscriptionItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await capstoneApi.adminListSubscriptions();
      if (res.success && Array.isArray(res.data)) {
        setItems(res.data);
      }
    } catch (err: any) {
      setError(err?.message || 'Không thể tải danh sách gói người dùng.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleConfirm = async () => {
    if (!pending || reason.trim().length < 3) return;
    setSubmitting(true);
    setError('');
    setSuccessMsg('');
    try {
      await capstoneApi.adminManageSubscription(pending.target.user_id, pending.action, reason.trim());
      setSuccessMsg(`Đã thực hiện "${pending.label}" cho ${pending.target.email} và ghi audit_logs.`);
      setPending(null);
      setReason('');
      await loadData();
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'Thao tác thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  const isPaidActivePro = (row: AdminSubscriptionItemDto) =>
    row.plan_type === 'pro_yearly' &&
    row.status === 'active' &&
    row.grant_source === 'payment_gateway' &&
    row.expires_at &&
    new Date(row.expires_at) > new Date();

  const canRestore = (row: AdminSubscriptionItemDto) =>
    row.status === 'revoked' && row.expires_at && new Date(row.expires_at) > new Date();

  return (
    <section className="bg-white border border-slate-200/90 rounded-2xl shadow-2xs overflow-hidden">
      <div className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Crown className="w-4 h-4 text-amber-600" />
            Quản trị Gói Pro & Lượt dùng Freemium (Super Admin)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Phân tách nguồn <code className="text-slate-700">admin_grant (0đ)</code> với{' '}
            <code className="text-slate-700">payment_gateway (99.000đ)</code>. Mọi thao tác bắt buộc nhập lý do và ghi vào{' '}
            <code className="text-slate-700">audit_logs</code>.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Làm mới
        </button>
      </div>

      {error && (
        <div className="mx-5 mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="mx-5 mt-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          {successMsg}
        </div>
      )}

      <div className="overflow-x-auto p-5">
        {loading ? (
          <div className="text-xs text-slate-500 py-6 text-center">Đang tải danh sách gói người dùng...</div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                <th className="py-2.5 pr-3">Tài khoản</th>
                <th className="py-2.5 px-3">Gói & Trạng thái</th>
                <th className="py-2.5 px-3">Nguồn cấp & Doanh thu</th>
                <th className="py-2.5 px-3">Lượt Free</th>
                <th className="py-2.5 px-3">Hạn Pro</th>
                <th className="py-2.5 pl-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((row) => {
                const isSelf = row.user_id === user?.id;
                return (
                  <tr key={row.user_id} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-3">
                      <div className="font-semibold text-slate-800">{row.full_name}</div>
                      <div className="text-[11px] text-slate-500">{row.email} ({row.role})</div>
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold ${
                          row.plan_type === 'pro_yearly' && row.status === 'active'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : row.status === 'revoked'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-slate-100 text-slate-700 border border-slate-200'
                        }`}
                      >
                        {row.plan_type === 'pro_yearly' ? `Pro (${row.status})` : 'Free'}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-medium text-slate-700">{row.grant_source}</div>
                      <div className="text-[11px] text-slate-500">
                        {Number(row.amount_vnd || 0).toLocaleString('vi-VN')} đ
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      {row.free_audits_used} / {row.free_audits_limit}
                    </td>
                    <td className="py-3 px-3 text-slate-600">
                      {row.expires_at ? new Date(row.expires_at).toLocaleDateString('vi-VN') : '—'}
                    </td>
                    <td className="py-3 pl-3 text-right space-x-1.5 whitespace-nowrap">
                      {isSelf ? (
                        <span className="text-[11px] italic text-slate-400">
                          (Tài khoản đang đăng nhập — khóa tự thao tác)
                        </span>
                      ) : (
                        <>
                          {!(row.plan_type === 'pro_yearly' && row.status === 'active') && !canRestore(row) && (
                            <button
                              type="button"
                              onClick={() => setPending({ target: row, action: 'grant_pro', label: 'Cấp gói Pro (admin_grant 0đ)' })}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium cursor-pointer"
                            >
                              Bật Pro
                            </button>
                          )}
                          {row.plan_type === 'pro_yearly' && row.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => setPending({ target: row, action: 'revoke_pro', label: 'Tạm thu hồi Pro (giữ nguyên hạn)' })}
                              className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-medium cursor-pointer inline-flex items-center gap-1"
                            >
                              <Ban className="w-3 h-3" />
                              Tắt Pro
                            </button>
                          )}
                          {canRestore(row) && (
                            <button
                              type="button"
                              onClick={() => setPending({ target: row, action: 'restore_pro', label: 'Khôi phục Pro đúng hạn cũ' })}
                              className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-medium cursor-pointer inline-flex items-center gap-1"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              Khôi phục Pro
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setPending({ target: row, action: 'reset_quota', label: 'Reset lượt dùng Free về 0' })}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium cursor-pointer inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Reset lượt
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Hộp thoại xác nhận bắt buộc nhập lý do */}
      {pending && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-xl border border-slate-200 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600" />
              Xác nhận: {pending.label}
            </h3>
            <p className="text-xs text-slate-600">
              Tài khoản tác động: <strong>{pending.target.email}</strong>
            </p>

            {pending.action === 'revoke_pro' && isPaidActivePro(pending.target) && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                <strong>Cảnh báo gói trả phí:</strong> Người dùng này đã thanh toán <strong>99.000đ</strong> qua cổng{' '}
                <code>payment_gateway</code> và vẫn còn hạn tới{' '}
                <strong>{new Date(pending.target.expires_at!).toLocaleDateString('vi-VN')}</strong>. Khi tắt, hệ thống chỉ chuyển
                trạng thái sang <code>revoked</code> và giữ nguyên ngày hết hạn để bạn có thể khôi phục lại nếu cần.
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Lý do thực hiện (bắt buộc, sẽ lưu vào audit_logs):
              </label>
              <textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ví dụ: Cấp gói Pro hỗ trợ kiểm thử đồ án / Thu hồi do hoàn tiền..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setPending(null);
                  setReason('');
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={submitting || reason.trim().length < 3}
                onClick={handleConfirm}
                className="px-3.5 py-1.5 rounded-lg bg-[#046a4e] hover:bg-[#03543e] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {submitting ? 'Đang xử lý...' : 'Xác nhận & Ghi Audit Log'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
