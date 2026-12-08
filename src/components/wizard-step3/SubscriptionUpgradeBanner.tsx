import React, { useEffect, useState } from 'react';
import { Crown, ShieldCheck, CreditCard, CheckCircle2 } from 'lucide-react';
import { capstoneApi, type UserSubscriptionDto } from '../../services/capstone.api';

export const SubscriptionUpgradeBanner: React.FC = () => {
  const [sub, setSub] = useState<UserSubscriptionDto | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [gateway, setGateway] = useState<'vnpay_sandbox' | 'momo_sandbox'>('vnpay_sandbox');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  const loadSub = async () => {
    try {
      const res = await capstoneApi.getMySubscription();
      if (res.success && res.data?.subscription) {
        setSub(res.data.subscription);
      }
    } catch {
      // ignore if unauthenticated
    }
  };

  useEffect(() => {
    loadSub();
  }, []);

  const handleSandboxPay = async () => {
    setLoading(true);
    setMessage('');
    try {
      const checkoutRes = await capstoneApi.createCheckout(gateway, window.location.href);
      const { transaction, checkout } = checkoutRes.data;
      const confirmRes = await capstoneApi.confirmSandboxPayment(transaction.txn_ref, checkout.signatureHmac);
      if (confirmRes.success) {
        setMessage(confirmRes.message || 'Nâng cấp gói Pro thành công!');
        await loadSub();
        setTimeout(() => setIsModalOpen(false), 1200);
      }
    } catch (err: any) {
      setMessage(err?.response?.data?.message || err?.message || 'Thanh toán Sandbox thất bại.');
    } finally {
      setLoading(false);
    }
  };

  if (!sub) return null;

  const isProActive =
    sub.plan_type === 'pro_yearly' &&
    sub.status === 'active' &&
    (!sub.expires_at || new Date(sub.expires_at) > new Date());

  return (
    <>
      <div
        className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          isProActive
            ? 'bg-emerald-50/70 border-emerald-200'
            : sub.free_audits_used >= sub.free_audits_limit
            ? 'bg-rose-50 border-rose-200'
            : 'bg-amber-50/70 border-amber-200'
        }`}
      >
        <div className="flex items-start gap-2.5 text-xs">
          <Crown className={`w-4 h-4 mt-0.5 shrink-0 ${isProActive ? 'text-emerald-700' : 'text-amber-600'}`} />
          <div>
            <div className="font-bold text-slate-900">
              {isProActive
                ? `Gói ThuTra Pro đang hoạt động (${sub.grant_source === 'admin_grant' ? 'Tài khoản cấp quyền' : 'Thanh toán 99.000đ/năm'})`
                : `Gói Freemium: Đã dùng ${sub.free_audits_used}/${sub.free_audits_limit} lượt thẩm tra miễn phí`}
            </div>
            <div className="text-[11px] text-slate-600 mt-0.5">
              {isProActive
                ? `Không giới hạn lượt chạy thẩm tra R01–R15.${sub.expires_at ? ` Hạn dùng: ${new Date(sub.expires_at).toLocaleDateString('vi-VN')}.` : ''}`
                : sub.free_audits_used >= sub.free_audits_limit
                ? 'Bạn đã hết lượt miễn phí. Vui lòng nâng cấp gói Pro (99.000đ/năm) để tiếp tục chạy thẩm tra.'
                : 'Nâng cấp Pro 99.000đ/năm qua VNPay / MoMo Sandbox để thẩm tra không giới hạn.'}
            </div>
          </div>
        </div>

        {!isProActive && (
          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-[#046a4e] hover:bg-[#03543e] text-white text-xs font-bold shrink-0 cursor-pointer inline-flex items-center gap-1.5"
          >
            <CreditCard className="w-3.5 h-3.5" />
            Nâng cấp Pro (99.000đ/năm)
          </button>
        )}
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-xl border border-slate-200 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
              Thanh toán Sandbox gói ThuTra Pro (99.000đ/năm)
            </h3>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setGateway('vnpay_sandbox')}
                className={`p-3 rounded-xl border font-semibold cursor-pointer ${
                  gateway === 'vnpay_sandbox' ? 'border-emerald-600 bg-emerald-50 text-emerald-800' : 'border-slate-200 text-slate-700'
                }`}
              >
                VNPay Sandbox (HMAC)
              </button>
              <button
                type="button"
                onClick={() => setGateway('momo_sandbox')}
                className={`p-3 rounded-xl border font-semibold cursor-pointer ${
                  gateway === 'momo_sandbox' ? 'border-pink-600 bg-pink-50 text-pink-800' : 'border-slate-200 text-slate-700'
                }`}
              >
                MoMo Sandbox (HMAC)
              </button>
            </div>

            {message && (
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{message}</span>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={handleSandboxPay}
                className="px-4 py-1.5 rounded-lg bg-[#046a4e] hover:bg-[#03543e] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {loading ? 'Đang xác thực HMAC...' : 'Xác nhận thanh toán Sandbox'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
