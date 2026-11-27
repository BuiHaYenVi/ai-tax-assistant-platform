import React, { useState, useEffect } from 'react';
import { 
  Mail, 
  Lock, 
  Eye, 
  EyeOff, 
  ShieldCheck, 
  HelpCircle, 
  ArrowRight,
  ArrowLeft,
  Calculator,
  CheckCircle2,
  AlertCircle,
  X,
  RotateCw,
  KeyRound
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { ApiClientError } from '../types/api.types';
import { storageUtil } from '../utils/storage.util';

export interface LoginPageProps {
  onLoginSuccess?: (role?: string) => void;
  onNavigateToRegister?: () => void;
  onForgotPassword?: () => void;
  onOpenGuide?: () => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  onLoginSuccess,
  onNavigateToRegister,
  onForgotPassword,
  onOpenGuide
}) => {
  const { toast } = useToast();

  // Form states
  const [email, setEmail] = useState(() => {
    try {
      return localStorage.getItem('thutra_registered_email') || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  
  // UI interactive states
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showDisclaimerModal, setShowDisclaimerModal] = useState(false);
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotStep, setForgotStep] = useState<'email' | 'otp' | 'success'>('email');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [forgotCountdown, setForgotCountdown] = useState(60);
  const [isForgotSendingOtp, setIsForgotSendingOtp] = useState(false);
  const [isForgotResetting, setIsForgotResetting] = useState(false);
  const [forgotErrorMessage, setForgotErrorMessage] = useState<string | null>(null);

  // Đếm ngược gửi lại mã OTP khôi phục mật khẩu
  useEffect(() => {
    let timer: ReturnType<typeof setInterval>;
    if (showForgotModal && forgotStep === 'otp' && forgotCountdown > 0) {
      timer = setInterval(() => {
        setForgotCountdown((prev) => (prev > 0 ? prev - 1 : 0));
      }, 1000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [showForgotModal, forgotStep, forgotCountdown]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    toast.success(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  const { login, forgotPassword, resetPassword } = useAuth();

  // Form submit handler
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    // Validation
    if (!email.trim()) {
      setErrorMessage('Vui lòng nhập Địa chỉ Email');
      return;
    }
    if (!password) {
      setErrorMessage('Vui lòng nhập Mật khẩu của bạn');
      return;
    }

    setIsLoading(true);

    try {
      await login({
        email: email.trim(),
        password,
      });
      showToast('Đăng nhập thành công! Đang chuyển hướng...');
      const role = storageUtil.getUserProfile()?.role;
      if (onLoginSuccess) {
        onLoginSuccess(role);
      }
    } catch (err: unknown) {
      const clientErr = ApiClientError.fromError(err);
      if (clientErr.errorCode === 'INVALID_CREDENTIALS') {
        setErrorMessage('Email hoặc mật khẩu không chính xác. Vui lòng thử lại.');
      } else {
        setErrorMessage(clientErr.message || 'Đăng nhập không thành công. Vui lòng kiểm tra lại kết nối mạng.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  // Bước 1: Gửi mã OTP khôi phục mật khẩu
  const handleForgotSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotErrorMessage(null);
    if (!forgotEmail.trim()) {
      setForgotErrorMessage('Vui lòng nhập địa chỉ email của bạn.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(forgotEmail.trim())) {
      setForgotErrorMessage('Định dạng email không hợp lệ.');
      return;
    }

    setIsForgotSendingOtp(true);
    try {
      const msg = await forgotPassword(forgotEmail.trim());
      toast.success(msg || 'Mã xác thực OTP đã được gửi về email của bạn.');
      setForgotStep('otp');
      setForgotCountdown(60);
      setForgotOtp('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: unknown) {
      const clientErr = ApiClientError.fromError(err);
      setForgotErrorMessage(clientErr.message || 'Không thể gửi mã OTP. Vui lòng thử lại.');
    } finally {
      setIsForgotSendingOtp(false);
    }
  };

  // Gửi lại mã OTP
  const handleResendForgotOtp = async () => {
    if (forgotCountdown > 0 || isForgotSendingOtp) return;
    setForgotErrorMessage(null);
    setIsForgotSendingOtp(true);
    try {
      const msg = await forgotPassword(forgotEmail.trim());
      toast.success(msg || 'Đã gửi lại mã OTP mới!');
      setForgotCountdown(60);
      setForgotOtp('');
    } catch (err: unknown) {
      const clientErr = ApiClientError.fromError(err);
      setForgotErrorMessage(clientErr.message || 'Không thể gửi lại mã OTP.');
    } finally {
      setIsForgotSendingOtp(false);
    }
  };

  // Bước 2: Xác thực mã OTP & Đặt mật khẩu mới
  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotErrorMessage(null);

    if (forgotOtp.trim().length !== 6) {
      setForgotErrorMessage('Vui lòng nhập đầy đủ mã xác thực OTP gồm đúng 6 chữ số.');
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      setForgotErrorMessage('Mật khẩu mới phải có tối thiểu 6 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setForgotErrorMessage('Mật khẩu xác nhận không khớp với mật khẩu mới.');
      return;
    }

    setIsForgotResetting(true);
    try {
      const msg = await resetPassword({
        email: forgotEmail.trim(),
        otpCode: forgotOtp.trim(),
        newPassword,
      });

      setForgotStep('success');
      setEmail(forgotEmail.trim());
      setPassword('');
      showToast(msg || 'Đặt lại mật khẩu thành công! Bạn có thể đăng nhập ngay.');
      setTimeout(() => {
        setShowForgotModal(false);
        setForgotStep('email');
      }, 1500);
    } catch (err: unknown) {
      const clientErr = ApiClientError.fromError(err);
      setForgotErrorMessage(clientErr.message || 'Đặt lại mật khẩu thất bại. Vui lòng kiểm tra lại OTP.');
    } finally {
      setIsForgotResetting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between antialiased selection:bg-emerald-100 selection:text-emerald-900 font-sans text-slate-800">
      {/* Toast notification */}
      {toastMessage && (
        <div className="fixed top-5 right-5 z-50 flex items-center gap-2.5 px-4 py-2.5 bg-slate-900 text-white text-xs font-medium rounded-xl shadow-lg transition-all animate-bounce">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* ========================================================= */}
      {/* A. TOP HEADER BAR                                         */}
      {/* ========================================================= */}
      <header className="w-full bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between sticky top-0 z-20">
        {/* Bên trái: Logo + Tên + Badge SaaS */}
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-700 flex items-center justify-center text-white shadow-2xs shrink-0">
            <Calculator className="w-5 h-5 text-emerald-50" />
          </div>
          <div className="flex items-center gap-2.5">
            <span className="font-bold text-slate-900 text-[17px] tracking-tight">
              ThuTra TNCN
            </span>
            <span className="bg-slate-100 text-slate-600 text-[11px] font-medium px-2 py-0.5 rounded-full border border-slate-200 select-none">
              SaaS v2.4
            </span>
          </div>
        </div>

        {/* Bên phải: Nút Hướng dẫn + Vách ngăn + Badge Phiên bản độc lập */}
        <div className="flex items-center gap-3 sm:gap-3.5">
          <button
            type="button"
            onClick={() => {
              setShowGuideModal(true);
              if (onOpenGuide) onOpenGuide();
            }}
            className="flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900 font-medium transition-colors cursor-pointer py-1 px-1.5 rounded-md hover:bg-slate-100"
          >
            <HelpCircle className="w-4 h-4 text-slate-500" />
            <span>Hướng dẫn</span>
          </button>

          {/* Vách ngăn dọc mỏng */}
          <div className="h-4 w-px bg-slate-200" />

          {/* Badge viền mỏng: Phiên bản độc lập */}
          <button
            type="button"
            onClick={() => setShowDisclaimerModal(true)}
            className="text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 rounded-lg px-3 py-1 shadow-2xs transition-colors cursor-pointer"
          >
            Phiên bản độc lập
          </button>
        </div>
      </header>

      {/* ========================================================= */}
      {/* MAIN CONTENT AREA                                         */}
      {/* ========================================================= */}
      <main className="flex-1 min-h-[calc(100vh-65px)] flex flex-col items-center justify-center py-10 px-4 bg-slate-50">
        {/* B. THẺ THÔNG TIN NỔI PHÍA TRÊN FORM (Top Status Pill) */}
        <div className="inline-flex items-center gap-2 bg-white border border-slate-200 px-4 py-1.5 rounded-full shadow-2xs mb-4 text-xs text-slate-600 font-normal">
          <span className="w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-emerald-100 animate-pulse shrink-0" />
          <span className="text-[11.5px] sm:text-xs">
            Công cụ Hỗ trợ Độc lập v2.4 <span className="text-slate-300 mx-1">•</span> Không cần chữ ký số HSM
          </span>
        </div>

        {/* C. KHUNG ĐĂNG NHẬP CHÍNH (Centered Login Card) */}
        <div className="w-full max-w-[450px] bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8">
          {/* Icon nhận diện thương hiệu nhỏ đồ họa đường ziczac / mầm cây */}
          <div className="w-10 h-10 rounded-xl bg-[#e7f5f0] border border-emerald-100 flex items-center justify-center mx-auto mb-3 text-[#046a4e]">
            <svg 
              className="w-5 h-5 text-emerald-700" 
              viewBox="0 0 24 24" 
              fill="none" 
              stroke="currentColor" 
              strokeWidth="2.4" 
              strokeLinecap="round" 
              strokeLinejoin="round"
            >
              <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
              <polyline points="16 7 22 7 22 13" />
            </svg>
          </div>

          {/* Tiêu đề chính */}
          <h1 className="text-2xl font-bold text-slate-900 text-center tracking-tight">
            Đăng nhập ThuTra
          </h1>

          {/* Phụ đề */}
          <p className="text-xs text-slate-500 text-center mt-1.5 mb-6 max-w-xs mx-auto leading-relaxed">
            Lưu trữ hồ sơ tính toán và tra cứu lỗi quyết toán thuế TNCN của bạn
          </p>

          {/* Thông báo lỗi nếu có */}
          {errorMessage && (
            <div className="mb-4 p-2.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-600 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Form Fields */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Trường 1: Địa chỉ Email */}
            <div>
              <label 
                htmlFor="login-email" 
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Địa chỉ Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="vi-du@thutra.vn"
                  className="w-full pl-10 pr-3.5 py-2.5 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500 transition-all placeholder:text-slate-400 text-slate-800"
                  autoComplete="username"
                  required
                />
              </div>
            </div>

            {/* Trường 2: Mật khẩu */}
            <div>
              <label 
                htmlFor="login-password" 
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Mật khẩu
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="Nhập mật khẩu của bạn"
                  className="w-full pl-10 pr-10 py-2.5 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500 transition-all placeholder:text-slate-400 text-slate-800"
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 rounded transition-colors cursor-pointer"
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Dòng tùy chọn phụ bên dưới input: Checkbox + Quên mật khẩu */}
            <div className="flex items-center justify-between pt-0.5 pb-1">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer accent-emerald-600"
                />
                <span className="text-xs text-slate-600">
                  Ghi nhớ đăng nhập trên thiết bị này
                </span>
              </label>

              <button
                type="button"
                onClick={() => {
                  setShowForgotModal(true);
                  if (onForgotPassword) onForgotPassword();
                }}
                className="text-xs text-emerald-700 hover:text-emerald-800 font-medium hover:underline cursor-pointer"
              >
                Quên mật khẩu?
              </button>
            </div>

            {/* Nút bấm Hành động Chính (CTA Button) */}
            <button
              type="submit"
              disabled={isLoading}
              className="w-full bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-medium py-3 px-4 rounded-xl flex items-center justify-center gap-2 shadow-sm hover:shadow transition-all duration-150 cursor-pointer text-xs sm:text-sm group disabled:opacity-75 disabled:cursor-wait"
            >
              {isLoading ? (
                <>
                  <svg 
                    className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" 
                    fill="none" 
                    viewBox="0 0 24 24"
                  >
                    <circle 
                      className="opacity-25" 
                      cx="12" 
                      cy="12" 
                      r="10" 
                      stroke="currentColor" 
                      strokeWidth="4" 
                    />
                    <path 
                      className="opacity-75" 
                      fill="currentColor" 
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" 
                    />
                  </svg>
                  <span>Đang kết nối không gian làm việc...</span>
                </>
              ) : (
                <>
                  <span>Đăng nhập vào không gian làm việc</span>
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                </>
              )}
            </button>
          </form>

          {/* Chuyển hướng Đăng ký */}
          <div className="mt-6 text-center text-xs text-slate-500">
            Chưa có tài khoản?{' '}
            <button
              type="button"
              onClick={() => {
                if (onNavigateToRegister) {
                  onNavigateToRegister();
                } else {
                  showToast('Chuyển hướng đến màn hình Đăng ký dùng thử miễn phí!');
                }
              }}
              className="text-emerald-700 hover:text-emerald-800 font-semibold hover:underline cursor-pointer"
            >
              Đăng ký dùng thử miễn phí
            </button>
          </div>
        </div>

        {/* D. HỘP TUYÊN BỐ TÍNH ĐỘC LẬP PHÁP LÝ (Legal Disclaimer Box) */}
        <div className="w-full max-w-[450px] mt-4 bg-emerald-50/60 border border-emerald-100 rounded-xl p-3.5 sm:p-4 flex items-start gap-3 text-left">
          <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-xs font-semibold text-emerald-950 mb-0.5">
              Tuyên bố tính độc lập của dịch vụ
            </h2>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Lưu ý: ThuTra là công cụ hỗ trợ tính toán và kiểm tra lỗi độc lập. Dữ liệu thuế do người dùng tự nhập và tự chịu trách nhiệm khi nộp lên cơ quan thuế. ThuTra không phải là cơ quan nhà nước hay cổng dịch vụ công.
            </p>
          </div>
        </div>
      </main>

      {/* ========================================================= */}
      {/* E. FOOTER TRANG                                           */}
      {/* ========================================================= */}
      <footer className="w-full bg-white border-t border-slate-200 px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
        {/* Bên trái: Bản quyền & giới thiệu ngắn */}
        <div className="text-slate-500 text-center sm:text-left">
          © 2024 ThuTra TNCN. Hệ thống tối ưu & rà soát hồ sơ thuế cá nhân.
        </div>

        {/* Bên phải: Danh sách links ngang phân tách bằng dấu chấm */}
        <div className="flex items-center gap-2 sm:gap-3 text-slate-600">
          <button 
            type="button" 
            onClick={() => showToast('Chính sách bảo mật: Dữ liệu được mã hoá và bảo vệ tuyệt đối.')}
            className="hover:text-slate-900 transition-colors cursor-pointer"
          >
            Chính sách bảo mật
          </button>
          <span className="text-slate-300">•</span>
          <button 
            type="button" 
            onClick={() => showToast('Điều khoản dịch vụ: ThuTra cung cấp giải pháp hỗ trợ thuế độc lập.')}
            className="hover:text-slate-900 transition-colors cursor-pointer"
          >
            Điều khoản dịch vụ
          </button>
          <span className="text-slate-300">•</span>
          <button 
            type="button" 
            onClick={() => showToast('Hỗ trợ kỹ thuật: support@thutra.vn')}
            className="hover:text-slate-900 transition-colors cursor-pointer"
          >
            Hỗ trợ kỹ thuật
          </button>
        </div>
      </footer>

      {/* ========================================================= */}
      {/* MODAL: Hướng dẫn nhanh                                    */}
      {/* ========================================================= */}
      {showGuideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 relative">
            <button
              onClick={() => setShowGuideModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2.5 mb-3 text-[#046a4e]">
              <HelpCircle className="w-5 h-5" />
              <h3 className="font-bold text-base text-slate-900">Hướng dẫn sử dụng ThuTra TNCN</h3>
            </div>
            <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80">
                <p className="font-semibold text-slate-800 mb-1">1. Đăng nhập hoặc Dùng thử</p>
                <p>Nhập email / tên đăng nhập và mật khẩu hoặc nhấn nút <strong>Đăng nhập vào không gian làm việc</strong> để vào giao diện quản trị.</p>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80">
                <p className="font-semibold text-slate-800 mb-1">2. Rà soát & Bổ sung chứng từ</p>
                <p>Tự động phân loại chứng từ khấu trừ thuế điện tử XML và tính mức giảm trừ gia cảnh 2024 - 2026.</p>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80">
                <p className="font-semibold text-slate-800 mb-1">3. Kiểm tra lỗi & Xuất XML nộp eTax</p>
                <p>Kiểm tra chéo quy tắc nghiệp vụ theo Thông tư 111 & Nghị định 126 trước khi nộp lên cổng thuế.</p>
              </div>
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="bg-[#046a4e] text-white text-xs font-semibold px-4 py-2 rounded-xl hover:bg-[#03543e] cursor-pointer"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: Tuyên bố độc lập                                    */}
      {/* ========================================================= */}
      {showDisclaimerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 relative">
            <button
              onClick={() => setShowDisclaimerModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2.5 mb-3 text-[#046a4e]">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              <h3 className="font-bold text-base text-slate-900">Tính độc lập của ThuTra TNCN</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed mb-4">
              ThuTra là giải pháp SaaS độc lập được phát triển nhằm mục đích hỗ trợ cá nhân tự quyết toán thuế TNCN, kiểm tra sai sót trong chứng từ khấu trừ điện tử và tối ưu quyền lợi hoàn thuế hợp pháp.
            </p>
            <ul className="text-xs text-slate-600 space-y-2 list-disc list-inside bg-slate-50 p-3 rounded-xl border border-slate-200">
              <li>Không yêu cầu mã PIN chữ ký số HSM hoặc mật khẩu cấp cao eTax.</li>
              <li>Mã nguồn xử lý dữ liệu hoàn toàn tuân thủ chuẩn XML TCT của Tổng cục Thuế.</li>
              <li>Người nộp thuế chịu trách nhiệm tính chính xác đối với số liệu kê khai.</li>
            </ul>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowDisclaimerModal(false)}
                className="bg-slate-900 text-white text-xs font-semibold px-4 py-2 rounded-xl hover:bg-slate-800 cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: Quên mật khẩu & Đặt lại mật khẩu bằng OTP         */}
      {/* ========================================================= */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 relative text-left">
            <button
              onClick={() => {
                setShowForgotModal(false);
                setForgotStep('email');
                setForgotErrorMessage(null);
              }}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Bước 1: Nhập Email nhận OTP */}
            {forgotStep === 'email' && (
              <>
                <div className="flex items-center gap-2.5 mb-2">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 border border-emerald-100">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-base text-slate-900">Quên mật khẩu?</h3>
                    <p className="text-xs text-slate-500">Khôi phục mật khẩu tài khoản qua mã OTP Email</p>
                  </div>
                </div>

                <p className="text-xs text-slate-600 my-3 leading-relaxed">
                  Nhập địa chỉ email đăng ký tài khoản của bạn. Hệ thống sẽ gửi mã xác thực OTP 6 số để bạn đặt mật khẩu mới.
                </p>

                {forgotErrorMessage && (
                  <div className="mb-3.5 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                    <span>{forgotErrorMessage}</span>
                  </div>
                )}

                <form onSubmit={handleForgotSendOtp} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Địa chỉ Email tài khoản <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <Mail className="w-4 h-4" />
                      </div>
                      <input
                        type="email"
                        required
                        value={forgotEmail}
                        onChange={(e) => {
                          setForgotEmail(e.target.value);
                          if (forgotErrorMessage) setForgotErrorMessage(null);
                        }}
                        placeholder="vidu: nam.nguyen@thutra.vn"
                        className="w-full pl-9 pr-3.5 py-2.5 text-xs sm:text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#046a4e]/20 focus:border-[#046a4e]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isForgotSendingOtp}
                    className="w-full bg-[#046a4e] hover:bg-[#03543e] active:scale-[0.99] text-white text-xs sm:text-sm font-bold py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                  >
                    {isForgotSendingOtp ? (
                      <>
                        <RotateCw className="w-4 h-4 animate-spin" />
                        <span>Đang gửi mã OTP...</span>
                      </>
                    ) : (
                      <>
                        <span>Tiếp tục nhận mã OTP</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>
              </>
            )}

            {/* Bước 2: Nhập OTP & Mật khẩu mới */}
            {forgotStep === 'otp' && (
              <>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 border border-emerald-100">
                      <Lock className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-bold text-base text-slate-900">Xác thực OTP & Đổi mật khẩu</h3>
                      <p className="text-xs text-slate-500">Mã gửi tới: <strong className="text-slate-700">{forgotEmail}</strong></p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotStep('email');
                      setForgotErrorMessage(null);
                    }}
                    className="text-xs text-emerald-700 hover:underline flex items-center gap-1 cursor-pointer font-medium"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Đổi email
                  </button>
                </div>

                {forgotErrorMessage && (
                  <div className="my-3 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                    <span>{forgotErrorMessage}</span>
                  </div>
                )}

                <form onSubmit={handleResetPasswordSubmit} className="space-y-3.5 mt-3">
                  {/* Mã OTP 6 số */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1 text-center">
                      Nhập mã xác thực OTP (6 chữ số)
                    </label>
                    <input
                      type="text"
                      maxLength={6}
                      required
                      value={forgotOtp}
                      onChange={(e) => {
                        setForgotOtp(e.target.value.replace(/\D/g, ''));
                        if (forgotErrorMessage) setForgotErrorMessage(null);
                      }}
                      placeholder="• • • • • •"
                      className="w-full py-2.5 text-center font-mono text-xl tracking-[0.4em] font-bold border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#046a4e]/20 focus:border-[#046a4e] bg-slate-50/50"
                    />
                    <div className="mt-1.5 text-center">
                      {forgotCountdown > 0 ? (
                        <span className="text-xs text-slate-500 font-medium">
                          Gửi lại mã sau: <strong className="text-emerald-700 font-mono font-bold">{forgotCountdown}s</strong>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={handleResendForgotOtp}
                          disabled={isForgotSendingOtp}
                          className="text-xs font-bold text-[#046a4e] hover:text-[#03543e] hover:underline cursor-pointer inline-flex items-center gap-1.5"
                        >
                          <RotateCw className={`w-3.5 h-3.5 ${isForgotSendingOtp ? 'animate-spin' : ''}`} />
                          <span>{isForgotSendingOtp ? 'Đang gửi...' : 'Gửi lại mã OTP'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Mật khẩu mới */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Mật khẩu mới (tối thiểu 6 ký tự) <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <Lock className="w-4 h-4" />
                      </div>
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        required
                        value={newPassword}
                        onChange={(e) => {
                          setNewPassword(e.target.value);
                          if (forgotErrorMessage) setForgotErrorMessage(null);
                        }}
                        placeholder="Nhập mật khẩu mới"
                        className="w-full pl-9 pr-10 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#046a4e]/20 focus:border-[#046a4e]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword(!showNewPassword)}
                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Xác nhận mật khẩu mới */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Xác nhận mật khẩu mới <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <Lock className="w-4 h-4" />
                      </div>
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          if (forgotErrorMessage) setForgotErrorMessage(null);
                        }}
                        placeholder="Nhập lại mật khẩu mới"
                        className="w-full pl-9 pr-10 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#046a4e]/20 focus:border-[#046a4e]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isForgotResetting || forgotOtp.length !== 6 || newPassword.length < 6}
                    className="w-full bg-[#046a4e] hover:bg-[#03543e] active:scale-[0.99] text-white text-xs sm:text-sm font-bold py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed mt-2"
                  >
                    {isForgotResetting ? (
                      <>
                        <RotateCw className="w-4 h-4 animate-spin" />
                        <span>Đang cập nhật mật khẩu...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Xác nhận đặt lại mật khẩu</span>
                      </>
                    )}
                  </button>
                </form>
              </>
            )}

            {/* Bước 3: Đặt lại thành công */}
            {forgotStep === 'success' && (
              <div className="py-6 text-center space-y-3">
                <div className="w-14 h-14 bg-emerald-100 text-emerald-700 rounded-full flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <h3 className="font-bold text-base text-slate-900">Đặt lại mật khẩu thành công!</h3>
                <p className="text-xs text-slate-600 leading-relaxed max-w-xs mx-auto">
                  Mật khẩu mới cho tài khoản <strong>{forgotEmail}</strong> đã được cập nhật. Bạn có thể đăng nhập ngay bây giờ.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShowForgotModal(false);
                    setForgotStep('email');
                  }}
                  className="bg-[#046a4e] text-white text-xs font-semibold px-5 py-2.5 rounded-xl hover:bg-[#03543e] cursor-pointer transition-colors inline-block"
                >
                  Quay lại đăng nhập ngay
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default LoginPage;
