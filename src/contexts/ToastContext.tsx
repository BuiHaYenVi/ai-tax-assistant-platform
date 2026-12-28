import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';
import { useAuth } from './AuthContext';
import { notificationApi, type ServerNotificationDto } from '../services/notification.api';
import { storageUtil } from '../utils/storage.util';
import { isJwtExpired } from '../services/apiClient';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  type: ToastType;
  message: string;
  description?: string;
  duration?: number;
}

export interface SystemNotification {
  id: string;
  title: string;
  message: string;
  type: ToastType;
  timestamp: string;
  createdAt: number;
  read: boolean;
  isServerPersisted?: boolean;
  severity?: string;
  sourceType?: string;
  metadata?: Record<string, unknown>;
}

export interface ToastOptions {
  duration?: number;
  persistNotification?: boolean;
}

export interface ToastContextType {
  toast: {
    success: (message: string, description?: string, options?: number | ToastOptions) => string;
    error: (message: string, description?: string, options?: number | ToastOptions) => string;
    warning: (message: string, description?: string, options?: number | ToastOptions) => string;
    info: (message: string, description?: string, options?: number | ToastOptions) => string;
    dismiss: (id: string) => void;
  };
  showToast: (message: string, type?: ToastType, description?: string) => string;
  removeToast: (id: string) => void;
  clearAllToasts: () => void;
  notifications: SystemNotification[];
  unreadCount: number;
  isRealtimeConnected: boolean;
  markAllAsRead: () => void;
  markAsRead: (id: string) => void;
  clearNotifications: () => void;
}

const NOTIFICATIONS_STORAGE_KEY = 'thutra_notifications_history';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function formatNotificationTime(date: Date = new Date()): string {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);

  if (diffSec < 45) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} giờ trước`;

  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${hours}:${minutes} ${day}/${month}`;
}

const mapSeverityToToastType = (severity: string): ToastType => {
  const upper = String(severity || '').toUpperCase();
  if (upper === 'OVERDUE') return 'error';
  if (upper === 'URGENT' || upper === 'UPCOMING') return 'warning';
  if (upper === 'SUBMITTED') return 'success';
  return 'info';
};

const mapServerNotification = (item: ServerNotificationDto): SystemNotification => {
  const createdDate = new Date(item.createdAt);
  const createdAtMs = Number.isFinite(createdDate.getTime()) ? createdDate.getTime() : Date.now();
  return {
    id: item.id,
    title: item.title,
    message: item.message,
    type: mapSeverityToToastType(item.severity),
    timestamp: formatNotificationTime(createdDate),
    createdAt: createdAtMs,
    read: Boolean(item.isRead),
    isServerPersisted: true,
    severity: item.severity,
    sourceType: item.type,
    metadata: item.metadata,
  };
};

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [isRealtimeConnected, setIsRealtimeConnected] = useState<boolean>(false);
  const eventSourceRef = useRef<EventSource | null>(null);
  const unauthorizedNotifiedRef = useRef<boolean>(false);

  const closeRealtimeStream = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    setIsRealtimeConnected(false);
  }, []);

  const [notifications, setNotifications] = useState<SystemNotification[]>(() => {
    try {
      const saved = localStorage.getItem(NOTIFICATIONS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((item) => item && item.id !== 'init-1' && item.id !== 'init-2');
        }
      }
    } catch {
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(notifications));
    } catch {
    }
  }, [notifications]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const clearAllToasts = useCallback(() => {
    setToasts([]);
  }, []);

  const pushFloatingToast = useCallback(
    (type: ToastType, message: string, description?: string, duration = 4500): string => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const newToast: ToastItem = {
        id,
        type,
        message,
        description,
        duration,
      };
      setToasts((prev) => [...prev.slice(-3), newToast]);
      if (duration > 0) {
        setTimeout(() => {
          removeToast(id);
        }, duration);
      }
      return id;
    },
    [removeToast]
  );

  useEffect(() => {
    const handleUnauthorized = (event: Event) => {
      closeRealtimeStream();
      setNotifications((prev) => prev.filter((n) => !n.isServerPersisted));
      if (!unauthorizedNotifiedRef.current) {
        unauthorizedNotifiedRef.current = true;
        const customEvent = event as CustomEvent<{ message?: string }>;
        pushFloatingToast(
          'warning',
          'Phiên đăng nhập đã hết hạn',
          customEvent.detail?.message || 'Vui lòng đăng nhập lại để tiếp tục.',
          5000
        );
      }
    };

    window.addEventListener('thutra:unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('thutra:unauthorized', handleUnauthorized);
    };
  }, [closeRealtimeStream, pushFloatingToast]);

  useEffect(() => {
    if (!isAuthenticated) {
      closeRealtimeStream();
      setNotifications((prev) => prev.filter((n) => !n.isServerPersisted));
      return;
    }

    unauthorizedNotifiedRef.current = false;

    const currentToken = storageUtil.getAccessToken();
    if (!currentToken || isJwtExpired(currentToken)) {
      closeRealtimeStream();
      storageUtil.clearAllAuthData();
      window.dispatchEvent(
        new CustomEvent('thutra:unauthorized', {
          detail: {
            message: 'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.',
            timestamp: new Date().toISOString(),
          },
        })
      );
      return;
    }

    let isCancelled = false;

    const loadPersistedNotifications = async () => {
      try {
        const res = await notificationApi.listNotifications();
        if (isCancelled) return;
        const mappedServer = res.items.map(mapServerNotification);
        setNotifications((prev) => {
          const serverIds = new Set(mappedServer.map((item) => item.id));
          const localOnly = prev.filter((item) => !item.isServerPersisted && !serverIds.has(item.id));
          return [...mappedServer, ...localOnly]
            .sort((a, b) => b.createdAt - a.createdAt)
            .slice(0, 50);
        });
      } catch {
      }
    };

    void loadPersistedNotifications();

    const eventSource = notificationApi.createNotificationStream();
    if (!eventSource) {
      return;
    }
    eventSourceRef.current = eventSource;

    const handleConnected = () => {
      if (!isCancelled) {
        setIsRealtimeConnected(true);
      }
    };

    const handleDeadlineAlert = (event: MessageEvent) => {
      if (isCancelled) return;
      try {
        const payload = JSON.parse(event.data || '{}') as { notification?: ServerNotificationDto };
        if (!payload.notification) return;
        const incoming = mapServerNotification(payload.notification);

        setNotifications((prev) => {
          if (prev.some((item) => item.id === incoming.id)) {
            return prev;
          }
          return [incoming, ...prev].slice(0, 50);
        });

        pushFloatingToast(incoming.type, incoming.title, incoming.message, 6000);
      } catch {
      }
    };

    const handleError = () => {
      if (isCancelled) return;
      setIsRealtimeConnected(false);
      const latestToken = storageUtil.getAccessToken();
      if (!latestToken || isJwtExpired(latestToken)) {
        closeRealtimeStream();
        storageUtil.clearAllAuthData();
        window.dispatchEvent(
          new CustomEvent('thutra:unauthorized', {
            detail: {
              message: 'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.',
              timestamp: new Date().toISOString(),
            },
          })
        );
      }
    };

    eventSource.addEventListener('connected', handleConnected);
    eventSource.addEventListener('deadline_alert', handleDeadlineAlert as EventListener);
    eventSource.onerror = handleError;

    return () => {
      isCancelled = true;
      eventSource.removeEventListener('connected', handleConnected);
      eventSource.removeEventListener('deadline_alert', handleDeadlineAlert as EventListener);
      eventSource.close();
      if (eventSourceRef.current === eventSource) {
        eventSourceRef.current = null;
      }
      setIsRealtimeConnected(false);
    };
  }, [isAuthenticated, closeRealtimeStream, pushFloatingToast]);

  const unreadCount = useMemo(() => {
    return notifications.filter((n) => !n.read).length;
  }, [notifications]);

  const markAllAsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    if (isAuthenticated) {
      void notificationApi.markAllAsRead().catch(() => {});
    }
  }, [isAuthenticated]);

  const markAsRead = useCallback(
    (id: string) => {
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read: true } : n))
      );
      if (isAuthenticated && UUID_REGEX.test(id)) {
        void notificationApi.markAsRead(id).catch(() => {});
      }
    },
    [isAuthenticated]
  );

  const clearNotifications = useCallback(() => {
    setNotifications((prev) => prev.filter((n) => n.isServerPersisted));
    try {
      localStorage.removeItem(NOTIFICATIONS_STORAGE_KEY);
    } catch {
    }
  }, []);

  const addToast = useCallback(
    (
      type: ToastType,
      message: string,
      description?: string,
      durationOrOptions: number | ToastOptions = 3800
    ): string => {
      const duration =
        typeof durationOrOptions === 'number'
          ? durationOrOptions
          : (durationOrOptions?.duration ?? 3800);
      const persistNotification =
        typeof durationOrOptions === 'number'
          ? true
          : (durationOrOptions?.persistNotification ?? true);

      const id = pushFloatingToast(type, message, description, duration);

      if (persistNotification) {
        const newNotification: SystemNotification = {
          id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          title: message,
          message: description || message,
          type,
          timestamp: formatNotificationTime(new Date()),
          createdAt: Date.now(),
          read: false,
        };

        setNotifications((prev) => [newNotification, ...prev].slice(0, 50));
      }

      return id;
    },
    [pushFloatingToast]
  );

  const toastMethods = useMemo(
    () => ({
      success: (message: string, description?: string, options?: number | ToastOptions) =>
        addToast('success', message, description, options),
      error: (message: string, description?: string, options?: number | ToastOptions) =>
        addToast('error', message, description, options),
      warning: (message: string, description?: string, options?: number | ToastOptions) =>
        addToast('warning', message, description, options),
      info: (message: string, description?: string, options?: number | ToastOptions) =>
        addToast('info', message, description, options),
      dismiss: (id: string) => {
        removeToast(id);
      },
    }),
    [addToast, removeToast]
  );

  const showToast = useCallback(
    (message: string, type: ToastType = 'success', description?: string) =>
      addToast(type, message, description),
    [addToast]
  );

  return (
    <ToastContext.Provider
      value={{
        toast: toastMethods,
        showToast,
        removeToast,
        clearAllToasts,
        notifications,
        unreadCount,
        isRealtimeConnected,
        markAllAsRead,
        markAsRead,
        clearNotifications,
      }}
    >
      {children}

      <div
        aria-live="polite"
        className="fixed top-5 right-5 z-[9999] flex flex-col gap-2.5 max-w-md w-full pointer-events-none select-none px-4 sm:px-0"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            role="alert"
            className={`
              pointer-events-auto transform transition-all duration-300 ease-out
              animate-in fade-in slide-in-from-top-4 sm:slide-in-from-right-4
              flex items-start gap-3 p-3.5 sm:p-4 rounded-2xl border shadow-xl
              ${
                item.type === 'success'
                  ? 'bg-white/95 backdrop-blur-md border-emerald-200 text-slate-800 shadow-emerald-950/10'
                  : item.type === 'error'
                  ? 'bg-white/95 backdrop-blur-md border-rose-200 text-slate-800 shadow-rose-950/10'
                  : item.type === 'warning'
                  ? 'bg-white/95 backdrop-blur-md border-amber-200 text-slate-800 shadow-amber-950/10'
                  : 'bg-white/95 backdrop-blur-md border-blue-200 text-slate-800 shadow-blue-950/10'
              }
            `}
            style={{
              borderLeftWidth: '5px',
              borderLeftColor:
                item.type === 'success'
                  ? '#046a4e'
                  : item.type === 'error'
                  ? '#e11d48'
                  : item.type === 'warning'
                  ? '#d97706'
                  : '#2563eb',
            }}
          >
            <div className="shrink-0 mt-0.5">
              {item.type === 'success' && (
                <div className="w-7 h-7 rounded-xl bg-emerald-50 text-[#046a4e] border border-emerald-200 flex items-center justify-center">
                  <CheckCircle2 className="w-4 h-4 text-[#046a4e]" />
                </div>
              )}
              {item.type === 'error' && (
                <div className="w-7 h-7 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center">
                  <AlertCircle className="w-4 h-4 text-rose-600" />
                </div>
              )}
              {item.type === 'warning' && (
                <div className="w-7 h-7 rounded-xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                </div>
              )}
              {item.type === 'info' && (
                <div className="w-7 h-7 rounded-xl bg-blue-50 text-blue-600 border border-blue-200 flex items-center justify-center">
                  <Info className="w-4 h-4 text-blue-600" />
                </div>
              )}
            </div>

            <div className="flex-1 min-w-0 pr-2">
              <h5 className="text-xs sm:text-[13px] font-bold text-slate-800 leading-snug">
                {item.message}
              </h5>
              {item.description && (
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                  {item.description}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => removeToast(item.id)}
              className="shrink-0 p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              title="Đóng thông báo"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = (): ToastContextType => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};

export const useNotifications = useToast;
