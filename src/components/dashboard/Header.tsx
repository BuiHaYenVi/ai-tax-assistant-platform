import React, { useState } from 'react';
import { 
  FileText,
  Search, 
  Smartphone, 
  Bell, 
  HelpCircle, 
  ChevronDown,
  Menu,
  X,
  Crown,
  CalendarClock
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useNotifications } from '../../contexts/ToastContext';
import { NotificationDropdown } from './NotificationDropdown';
import { Sidebar } from './Sidebar';
import { capstoneApi, type DeadlineReminderDto, type UserSubscriptionDto } from '../../services/capstone.api';
import type { ScreenType } from '../../App';

interface HeaderProps {
  currentScreen?: ScreenType;
  onNavigate?: (screen: ScreenType) => void;
  onSearch?: (query: string) => void;
  onOpenEtaxModal?: () => void;
  onNavigateToForecast?: () => void;
  onNavigateToSettlementStep3?: () => void;
  onNavigateToStep2?: () => void;
  onNavigateToSettings?: () => void;
  onNavigateToHistory?: () => void;
  onLogout?: () => void;
}

export const Header: React.FC<HeaderProps> = ({ 
  currentScreen,
  onNavigate,
  onSearch, 
  onOpenEtaxModal,
  onNavigateToForecast,
  onNavigateToSettlementStep3,
  onNavigateToStep2,
  onNavigateToSettings,
  onNavigateToHistory,
  onLogout
}) => {
  const { user, logout } = useAuth();
  const { unreadCount } = useNotifications();
  const [internalTab, setInternalTab] = useState<'year' | 'form' | 'guide'>('year');
  const [searchVal, setSearchVal] = useState('');
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isReminderOpen, setIsReminderOpen] = useState(false);
  const [reminders, setReminders] = useState<DeadlineReminderDto[]>([]);
  const [subscription, setSubscription] = useState<UserSubscriptionDto | null>(null);

  React.useEffect(() => {
    if (!user) return;
    capstoneApi.getReminders().then((r) => {
      if (r.success && Array.isArray(r.data)) setReminders(r.data);
    }).catch(() => {});
    capstoneApi.getMySubscription().then((r) => {
      if (r.success && r.data?.subscription) setSubscription(r.data.subscription);
    }).catch(() => {});
  }, [user]);

  const getInitials = (name?: string) => {
    if (!name) return 'TT';
    const parts = name.trim().split(' ');
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  const activeTab = (() => {
    if (currentScreen === 'history' || currentScreen === 'forecast' || currentScreen === 'calculation') return 'year';
    if (currentScreen === 'wizard_step3' || currentScreen === 'export') return 'form';
    if (currentScreen === 'wizard_step2' || currentScreen === 'income') return 'guide';
    return internalTab;
  })();

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchVal(e.target.value);
    if (onSearch) onSearch(e.target.value);
  };

  return (
    <header className="h-16 bg-white border-b border-slate-200/90 px-6 flex items-center justify-between sticky top-0 z-30 shadow-2xs">
      {/* Left: Brand/Logo + Search box */}
      <div className="flex items-center gap-3.5 flex-1 max-w-xl">
        {/* Nút Hamburger cho Mobile (< 768px) */}
        <button
          type="button"
          onClick={() => setIsMobileDrawerOpen(!isMobileDrawerOpen)}
          className="p-1.5 -ml-1 text-slate-600 hover:text-slate-900 md:hidden rounded-lg hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          aria-label="Mở menu điều hướng"
          title="Mở menu điều hướng"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Brand Logo ThuTra */}
        <div 
          onClick={() => {
            if (onNavigate) onNavigate('dashboard');
          }}
          className="flex items-center gap-2.5 cursor-pointer hover:opacity-90 transition-opacity shrink-0"
          title="Về Trang chủ Tổng quan quyết toán"
        >
          <div className="w-9 h-9 rounded-xl bg-[#046a4e] flex items-center justify-center text-white shadow-2xs shrink-0">
            <FileText className="w-5 h-5 text-emerald-100" />
          </div>
          <div className="hidden xl:flex flex-col">
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-slate-900 text-sm tracking-tight leading-none">ThuTra TNCN</span>
              <span className="bg-[#dcfce7] text-[#15803d] text-[9px] font-bold px-1.5 py-0.2 rounded-full uppercase tracking-wider">
                THÔNG MINH
              </span>
            </div>
            <span className="text-[10px] text-slate-400 font-normal leading-tight mt-0.5">
              Hệ thống Quyết toán Thuế Cá nhân
            </span>
          </div>
        </div>

        {currentScreen === 'admin' && (
          <div className="hidden lg:flex items-center gap-1.5 bg-emerald-50 text-[#046a4e] border border-emerald-200 text-[11px] font-bold px-2.5 py-1 rounded-lg shrink-0 select-none shadow-2xs">
            <span className="w-1.5 h-1.5 rounded-full bg-[#046a4e]"></span>
            <span>Admin Engine</span>
          </div>
        )}
        <div className="relative w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchVal}
            onChange={handleSearchChange}
            placeholder={currentScreen === 'admin' ? "Tìm rule, căn cứ pháp lý, thông tư..." : "Tìm chứng từ, mã số thuế, cơ quan..."}
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#046a4e]/20 focus:border-[#046a4e] transition-all text-slate-700 placeholder-slate-400"
          />
        </div>
      </div>

      {/* Middle: Navigation tabs matching two-line label style */}
      <div className="flex items-center gap-6 h-full text-xs font-medium text-slate-600">
        <button
          type="button"
          onClick={() => {
            setInternalTab('year');
            if (onNavigate) onNavigate('history');
            else if (onNavigateToHistory) onNavigateToHistory();
            else if (onNavigateToForecast) onNavigateToForecast();
          }}
          className={`h-full flex flex-col justify-center text-left relative transition-colors cursor-pointer py-1 ${
            activeTab === 'year' && currentScreen !== 'admin'
              ? 'text-slate-900 font-semibold after:content-[""] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-[#046a4e]'
              : 'hover:text-slate-900'
          }`}
          title="Xem Lịch sử quyết toán các năm (2022 - 2024)"
        >
          <span className="leading-tight text-[11px] text-slate-400 font-normal">Kỳ tính thuế</span>
          <span className="leading-tight font-bold text-xs text-slate-800">2024</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setInternalTab('form');
            if (onNavigate) onNavigate('export');
            else if (onNavigateToSettlementStep3) onNavigateToSettlementStep3();
          }}
          className={`h-full flex flex-col justify-center text-left relative transition-colors cursor-pointer py-1 ${
            activeTab === 'form' && currentScreen !== 'admin'
              ? 'text-slate-900 font-semibold after:content-[""] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-[#046a4e]'
              : 'hover:text-slate-900'
          }`}
          title="Xem Tờ khai quyết toán 02/QTT & Kiểm tra lỗi"
        >
          <span className="leading-tight text-[11px] text-slate-400 font-normal">Tờ khai</span>
          <span className="leading-tight font-bold text-xs text-slate-800">02/QTT</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setInternalTab('guide');
            if (onNavigate) onNavigate('income');
            else if (onNavigateToStep2) onNavigateToStep2();
          }}
          className={`h-full flex flex-col justify-center text-left relative transition-colors cursor-pointer py-1 ${
            activeTab === 'guide' && currentScreen !== 'admin'
              ? 'text-slate-900 font-semibold after:content-[""] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-[#046a4e]'
              : 'hover:text-slate-900'
          }`}
          title="Nạp chứng từ khấu trừ & Hướng dẫn eTax"
        >
          <span className="leading-tight text-[11px] text-slate-400 font-normal">Hướng dẫn</span>
          <span className="leading-tight font-bold text-xs text-slate-800">eTax</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (onNavigate) onNavigate('admin');
          }}
          className={`h-full flex flex-col justify-center text-left relative transition-colors cursor-pointer py-1 ${
            currentScreen === 'admin'
              ? 'text-slate-900 font-semibold after:content-[""] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-[#046a4e]'
              : 'hover:text-slate-900'
          }`}
          title="Quản trị Rule Engine & Vận hành Hệ thống"
        >
          <span className="leading-tight text-[11px] text-slate-400 font-normal">Quản trị</span>
          <span className="leading-tight font-bold text-xs text-[#046a4e]">Rule Engine</span>
        </button>

        {/* MST Pill */}
        <div className="hidden xl:flex items-center gap-1.5 bg-slate-100 text-slate-700 font-mono text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-slate-200 select-none">
          <span className="text-slate-400 font-sans font-normal">MST:</span>
          <span>{user?.mst || 'Chưa cập nhật'}</span>
        </div>

        {/* Nộp eTax Mobile Button */}
        <button 
          type="button"
          onClick={() => {
            if (onOpenEtaxModal) onOpenEtaxModal();
            else if (onNavigate) onNavigate('wizard_step3');
          }}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#046a4e] hover:bg-[#03543e] text-white text-xs font-medium transition-all shadow-xs cursor-pointer ml-1"
        >
          <Smartphone className="w-3.5 h-3.5 text-emerald-200" />
          <span>Nộp eTax Mobile</span>
        </button>
      </div>

      {/* Right: Notifications & User profile */}
      <div className="flex items-center gap-3">
        {subscription && (
          <span
            className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
              subscription.plan_type === 'pro_yearly' && subscription.status === 'active'
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            <Crown className="w-3 h-3 text-amber-600" />
            {subscription.plan_type === 'pro_yearly' && subscription.status === 'active'
              ? 'PRO'
              : `Free ${subscription.free_audits_used}/${subscription.free_audits_limit}`}
          </span>
        )}

        {/* Deadline Reminders (31/3 & 30/4) */}
        <div className="relative">
          <button
            type="button"
            aria-label="Lịch nhắc Deadline quyết toán"
            onClick={() => setIsReminderOpen(!isReminderOpen)}
            className="p-2 rounded-xl text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            title="Cảnh báo Deadline 31/03 & 30/04"
          >
            <CalendarClock className="w-4 h-4" />
          </button>
          {isReminderOpen && (
            <div className="absolute right-0 mt-2 w-80 bg-white rounded-xl shadow-lg border border-slate-200/90 p-3 z-50">
              <div className="text-xs font-bold text-slate-800 pb-2 mb-2 border-b border-slate-100 flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-emerald-700" />
                Cảnh báo Deadline Quyết toán
              </div>
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {reminders.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">Không có lịch nhắc mới.</p>
                ) : (
                  reminders.map((rem) => (
                    <div
                      key={rem.id}
                      onClick={() => {
                        if (!rem.isRead) {
                          capstoneApi.markReminderRead(rem.id).catch(() => {});
                          setReminders((prev) => prev.map((x) => (x.id === rem.id ? { ...x, isRead: true } : x)));
                        }
                      }}
                      className={`p-2 rounded-lg border text-xs cursor-pointer ${
                        rem.isRead ? 'bg-slate-50 border-slate-100 text-slate-600' : 'bg-amber-50/70 border-amber-200 text-slate-800'
                      }`}
                    >
                      <div className="font-semibold">{rem.title}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{rem.message}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Notification Bell with Dropdown */}
        <div className="relative">
          <button 
            type="button"
            aria-label="Thông báo"
            onClick={() => setIsNotificationOpen(!isNotificationOpen)}
            className={`relative p-2 rounded-xl transition-colors cursor-pointer ${
              isNotificationOpen 
                ? 'text-[#046a4e] bg-emerald-50' 
                : 'text-slate-500 hover:text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 bg-emerald-600 text-white text-[10px] font-bold rounded-full px-1 flex items-center justify-center ring-2 ring-white">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          <NotificationDropdown
            isOpen={isNotificationOpen}
            onClose={() => setIsNotificationOpen(false)}
          />
        </div>

        {/* Help Icon */}
        <button 
          type="button"
          aria-label="Trợ giúp"
          onClick={() => {
            if (onNavigate) onNavigate('chatbot');
          }}
          className="p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        {/* User Profile dropdown */}
        <div className="relative">
          <div 
            onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
            className="flex items-center gap-2.5 pl-2 cursor-pointer hover:opacity-90 transition-opacity select-none"
          >
            <div className="w-9 h-9 rounded-full bg-emerald-100 text-[#046a4e] font-bold text-xs flex items-center justify-center ring-1 ring-emerald-200">
              {getInitials(user?.fullName)}
            </div>
            <div className="hidden sm:flex flex-col text-left">
              <span className="text-xs font-semibold text-slate-900 leading-tight">
                {user?.fullName || 'Chưa đăng nhập'}
              </span>
              <span className="text-[11px] text-slate-400 leading-tight mt-0.5">
                {user?.mst ? `MST: ${user.mst}` : `Vai trò: ${user?.role || 'Khách'}`}
              </span>
            </div>
            <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isUserMenuOpen ? 'rotate-180' : ''}`} />
          </div>

          {isUserMenuOpen && (
            <div className="absolute right-0 mt-2 w-56 bg-white rounded-xl shadow-lg border border-slate-200 py-1.5 z-50">
              <div className="px-3 py-2 border-b border-slate-100 text-[11px] text-slate-500">
                Đăng nhập với tư cách: <br/>
                <strong className="text-slate-800">{user?.fullName || 'Người nộp thuế'}</strong>
                <span className="block text-[10px] text-emerald-700 font-bold uppercase mt-0.5">
                  [{user?.role || 'user'}]
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsUserMenuOpen(false);
                  if (onNavigate) onNavigate('settings');
                  else if (onNavigateToSettings) onNavigateToSettings();
                }}
                className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer transition-colors"
              >
                <span>⚙️</span>
                <span>Hồ sơ cá nhân & Cài đặt</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsUserMenuOpen(false);
                  if (onNavigate) onNavigate('history');
                  else if (onNavigateToHistory) onNavigateToHistory();
                }}
                className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer transition-colors"
              >
                <span>📜</span>
                <span>Lịch sử quyết toán các năm</span>
              </button>
              {(user?.role === 'admin_manager' || user?.role === 'super_admin') && (
                <button
                  type="button"
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    if (onNavigate) onNavigate('admin');
                  }}
                  className="w-full text-left px-3 py-2 text-xs text-[#046a4e] hover:bg-emerald-50 font-medium flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <span>🛡️</span>
                  <span>Trung tâm Quản trị Rule Engine</span>
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  setIsUserMenuOpen(false);
                  await logout();
                  if (onLogout) onLogout();
                  else if (onNavigate) onNavigate('login');
                }}
                className="w-full text-left px-3 py-2 text-xs text-red-600 hover:bg-red-50 flex items-center gap-2 cursor-pointer transition-colors border-t border-slate-100"
              >
                <span>🚪</span>
                <span>Đăng xuất phiên làm việc</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {isMobileDrawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex animate-in fade-in duration-200">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity"
            onClick={() => setIsMobileDrawerOpen(false)}
          />

          {/* Drawer content panel */}
          <div className="relative w-72 max-w-[85vw] bg-white h-full shadow-2xl p-4 flex flex-col z-10 overflow-y-auto">
            <div className="flex items-center justify-between pb-3 mb-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#046a4e] flex items-center justify-center text-white shadow-2xs">
                  <FileText className="w-4 h-4 text-emerald-100" />
                </div>
                <span className="font-extrabold text-slate-900 text-sm tracking-tight">ThuTra TNCN</span>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer transition-colors"
                aria-label="Đóng menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <Sidebar
              currentScreen={currentScreen}
              onNavigate={(screen) => {
                if (onNavigate) onNavigate(screen);
                setIsMobileDrawerOpen(false);
              }}
            />
          </div>
        </div>
      )}
    </header>
  );
};
