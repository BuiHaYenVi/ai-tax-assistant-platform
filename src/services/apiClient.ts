// ==============================================================================
// Cấu hình Khách hàng Mạng HTTP Axios Tập trung (Axios API Client)
// Hệ thống: ThuTra TNCN - Tầng 1: Network Layer
// ==============================================================================

import axios, { 
  type AxiosInstance, 
  type AxiosRequestConfig, 
  type AxiosResponse, 
  type InternalAxiosRequestConfig,
  type AxiosProgressEvent
} from 'axios';
import { 
  type ApiResponse, 
  type ApiErrorResponse, 
  ApiClientError, 
  ApiErrorCode 
} from '../types/api.types';
import { storageUtil } from '../utils/storage.util';

/**
 * Địa chỉ gốc của Backend API (ưu tiên biến môi trường VITE_API_BASE_URL, mặc định localhost:5000/api)
 */
const DEFAULT_API_BASE_URL = 'http://localhost:5000/api';
export const API_BASE_URL: string = 
  (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_API_BASE_URL)
    ? String(import.meta.env.VITE_API_BASE_URL)
    : DEFAULT_API_BASE_URL;

/**
 * Khởi tạo cá thể Axios chuẩn hóa toàn hệ thống
 */
export const axiosInstance: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000, // 30 giây thời gian chờ tối đa
  headers: {
    'Accept': 'application/json',
    'Content-Type': 'application/json',
  },
});

export function isJwtExpired(token: string | null | undefined): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const decoded = JSON.parse(atob(padded)) as { exp?: unknown };
    return typeof decoded.exp === 'number' && decoded.exp <= Date.now() / 1000;
  } catch {
    return false;
  }
}

function clearSessionAndEmitUnauthorized(message: string): void {
  storageUtil.clearAllAuthData();
  delete axiosInstance.defaults.headers.common['Authorization'];
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('thutra:unauthorized', {
        detail: {
          message,
          timestamp: new Date().toISOString(),
        },
      })
    );
  }
}

axiosInstance.interceptors.request.use(
  (config: InternalAxiosRequestConfig): InternalAxiosRequestConfig | Promise<never> => {
    const rawToken = storageUtil.getAccessToken();
    const requestUrl = String(config.url || '');
    const isPublicAuthEndpoint = /\/auth\/(login|refresh|register|forgot-password|reset-password|send-otp)/.test(
      requestUrl
    );

    if (rawToken) {
      const cleanToken = rawToken.replace(/^Bearer\s+/i, '').trim();
      if (!isPublicAuthEndpoint && isJwtExpired(cleanToken)) {
        const rawRefresh = storageUtil.getRefreshToken();
        const cleanRefresh = rawRefresh ? rawRefresh.replace(/^Bearer\s+/i, '').trim() : '';
        if (!cleanRefresh || isJwtExpired(cleanRefresh)) {
          const expiredMsg = 'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.';
          clearSessionAndEmitUnauthorized(expiredMsg);
          return Promise.reject(
            new ApiClientError(expiredMsg, 401, ApiErrorCode.UNAUTHORIZED)
          );
        }
      }
      config.headers.set('Authorization', `Bearer ${cleanToken}`);
      config.headers['Authorization'] = `Bearer ${cleanToken}`;
    }

    if (config.data instanceof FormData) {
      config.headers.delete('Content-Type');
    }

    return config;
  },
  (error: unknown) => {
    return Promise.reject(ApiClientError.fromError(error));
  }
);

// Hàng đợi phục vụ cơ chế tự động Refresh Token khi gặp lỗi 401
let isRefreshingToken = false;
let refreshQueue: Array<{
  resolve: (value?: unknown) => void;
  reject: (reason?: unknown) => void;
}> = [];

const processRefreshQueue = (error: unknown, token: string | null = null) => {
  refreshQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  refreshQueue = [];
};

// ==============================================================================
// 2. RESPONSE INTERCEPTOR: BÓC TÁCH DTO, AUTO-REFRESH TOKEN & BẮT MÃ LỖI 401
// ==============================================================================
axiosInstance.interceptors.response.use(
  (response: AxiosResponse): AxiosResponse => {
    // Trả về response nguyên bản chứa response.data chuẩn ApiResponse<T>
    return response;
  },
  async (error: any) => {
    const originalRequest = error?.config;

    // 2.1. Trường hợp Máy chủ có phản hồi (HTTP Status Codes 4xx, 5xx)
    if (error && error.response) {
      const statusCode = Number(error.response.status) || 500;
      const errorPayload = error.response.data as ApiErrorResponse | undefined;

      // Xử lý biến cố 401 Unauthorized: Cố gắng tự động refresh token nếu có refreshToken
      if (
        statusCode === 401 &&
        originalRequest &&
        !originalRequest._retry &&
        !originalRequest.url?.includes('/auth/login') &&
        !originalRequest.url?.includes('/auth/refresh')
      ) {
        const refreshToken = storageUtil.getRefreshToken();

        if (refreshToken) {
          if (isRefreshingToken) {
            return new Promise((resolve, reject) => {
              refreshQueue.push({ resolve, reject });
            })
              .then((newToken) => {
                originalRequest.headers['Authorization'] = `Bearer ${newToken}`;
                return axiosInstance(originalRequest);
              })
              .catch((err) => Promise.reject(ApiClientError.fromError(err)));
          }

          originalRequest._retry = true;
          isRefreshingToken = true;

          try {
            const cleanRefresh = refreshToken.replace(/^Bearer\s+/i, '').trim();
            const refreshRes = await axios.post<ApiResponse<{ accessToken: string; refreshToken?: string }>>(
              `${API_BASE_URL}/auth/refresh`,
              { refreshToken: cleanRefresh },
              { headers: { 'Content-Type': 'application/json' } }
            );

            if (refreshRes.data && refreshRes.data.data?.accessToken) {
              const newAccessToken = refreshRes.data.data.accessToken;
              storageUtil.setAccessToken(newAccessToken);
              if (refreshRes.data.data.refreshToken) {
                storageUtil.setRefreshToken(refreshRes.data.data.refreshToken);
              }

              axiosInstance.defaults.headers.common['Authorization'] = `Bearer ${newAccessToken}`;
              originalRequest.headers['Authorization'] = `Bearer ${newAccessToken}`;

              processRefreshQueue(null, newAccessToken);
              return axiosInstance(originalRequest);
            }
          } catch (refreshErr) {
            processRefreshQueue(refreshErr, null);
            clearSessionAndEmitUnauthorized('Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.');
            return Promise.reject(ApiClientError.fromError(refreshErr));
          } finally {
            isRefreshingToken = false;
          }
        } else {
          clearSessionAndEmitUnauthorized(
            errorPayload?.message || 'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.'
          );
        }
      }

      // Xử lý biến cố 403 Forbidden: Không đủ thẩm quyền RBAC
      if (statusCode === 403) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('thutra:forbidden', {
              detail: {
                message: errorPayload?.message || 'Bạn không có quyền thực hiện thao tác này.',
                timestamp: new Date().toISOString(),
              },
            })
          );
        }
      }

      // Trích xuất mã lỗi và chi tiết validation từ backend
      const message = errorPayload?.message || error.message || 'Lỗi xử lý yêu cầu từ máy chủ.';
      const errorCode = errorPayload?.errorCode || (
        statusCode === 401 ? ApiErrorCode.UNAUTHORIZED :
        statusCode === 403 ? ApiErrorCode.FORBIDDEN :
        statusCode === 404 ? ApiErrorCode.NOT_FOUND :
        statusCode === 409 ? ApiErrorCode.CONFLICT :
        statusCode === 400 ? ApiErrorCode.VALIDATION_ERROR :
        ApiErrorCode.INTERNAL_SERVER_ERROR
      );
      const errors = errorPayload?.errors;
      const responseData = (errorPayload as { data?: unknown } | undefined)?.data;

      return Promise.reject(
        new ApiClientError(message, statusCode, errorCode, errors, error, responseData)
      );
    }

    // 2.2. Trường hợp Quá thời gian chờ (Timeout)
    if (error && (error.code === 'ECONNABORTED' || (error.message && error.message.includes('timeout')))) {
      const timeoutSec = Math.round((Number(error.config?.timeout) || 30000) / 1000);
      return Promise.reject(
        new ApiClientError(
          `Yêu cầu mạng bị quá thời gian chờ (Timeout ${timeoutSec}s). Vui lòng kiểm tra dung lượng tệp hoặc thử lại sau.`,
          0,
          ApiErrorCode.TIMEOUT_ERROR,
          undefined,
          error
        )
      );
    }

    // 2.3. Trường hợp Mất kết nối mạng / Máy chủ không phản hồi (Network Error)
    return Promise.reject(
      new ApiClientError(
        'Không thể kết nối đến máy chủ Backend ThuTra TNCN (Cổng 5000). Vui lòng kiểm tra dịch vụ máy chủ hoặc kết nối Internet.',
        0,
        ApiErrorCode.NETWORK_ERROR,
        undefined,
        error
      )
    );
  }
);

// ==============================================================================
// 3. TIỆN ÍCH GIAO TIẾP MẠNG ĐỊNH KIỂU CHẶT CHẼ (TYPED CLIENT WRAPPERS)
// ==============================================================================
export const apiClient = {
  /**
   * Gửi HTTP GET request
   */
  async get<T = unknown>(url: string, config?: AxiosRequestConfig): Promise<ApiResponse<T>> {
    const res = await axiosInstance.get<ApiResponse<T>>(url, config);
    return res.data;
  },

  /**
   * Gửi HTTP POST request
   */
  async post<T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<ApiResponse<T>> {
    const res = await axiosInstance.post<ApiResponse<T>>(url, data, config);
    return res.data;
  },

  /**
   * Gửi HTTP PUT request
   */
  async put<T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<ApiResponse<T>> {
    const res = await axiosInstance.put<ApiResponse<T>>(url, data, config);
    return res.data;
  },

  /**
   * Gửi HTTP PATCH request
   */
  async patch<T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<ApiResponse<T>> {
    const res = await axiosInstance.patch<ApiResponse<T>>(url, data, config);
    return res.data;
  },

  /**
   * Gửi HTTP DELETE request
   */
  async delete<T = unknown>(url: string, config?: AxiosRequestConfig): Promise<ApiResponse<T>> {
    const res = await axiosInstance.delete<ApiResponse<T>>(url, config);
    return res.data;
  },

  /**
   * Tải lên tệp tin (Multipart FormData) kèm theo lắng nghe tiến độ upload
   * Mặc định timeout 90 giây cho phân hệ xử lý ảnh & bóc tách AI Vision
   */
  async upload<T = unknown>(
    url: string, 
    formData: FormData, 
    onUploadProgress?: (progressEvent: AxiosProgressEvent) => void,
    config?: AxiosRequestConfig,
    timeoutMs?: number
  ): Promise<ApiResponse<T>> {
    const res = await axiosInstance.post<ApiResponse<T>>(url, formData, {
      timeout: timeoutMs ?? config?.timeout ?? 90000,
      ...config,
      onUploadProgress,
    });
    return res.data;
  },
};

export default apiClient;
