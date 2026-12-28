// ==============================================================================
// Dịch vụ API Phân hệ Chứng từ Thuế & OCR AI (Document & OCR API Service)
// Hệ thống: ThuTra TNCN - Tầng 2: Typed API Services
// ==============================================================================

import { apiClient, axiosInstance } from './apiClient';
import type { ApiResponse } from '../types/api.types';
import type {
  TaxDocumentDto,
  DocumentListResponseDto,
  ConfirmDocumentDto,
  SyncTaxpayerProfileDto,
  DocumentListQueryDto,
  UserProfileDto,
} from '../types/business.types';
import type { AxiosProgressEvent, AxiosRequestConfig } from 'axios';

export const documentApi = {
  /**
   * Tải lên tệp chứng từ thuế (PDF, JPG, PNG) và kích hoạt bóc tách OCR AI
   * Timeout mặc định 90 giây cho phân hệ xử lý ảnh & bóc tách AI Vision
   * POST /documents/upload
   */
  async uploadDocument(
    formData: FormData,
    onUploadProgress?: (progressEvent: AxiosProgressEvent) => void,
    config?: AxiosRequestConfig
  ): Promise<ApiResponse<TaxDocumentDto>> {
    return apiClient.upload<TaxDocumentDto>('/documents/upload', formData, onUploadProgress, {
      timeout: 90000,
      ...config,
    });
  },

  /**
   * Lấy danh sách chứng từ cá nhân của người nộp thuế (có hỗ trợ phân trang & bộ lọc)
   * GET /documents
   */
  async getDocuments(query?: DocumentListQueryDto): Promise<ApiResponse<DocumentListResponseDto>> {
    return apiClient.get<DocumentListResponseDto>('/documents', {
      params: query,
    });
  },

  /**
   * Xem chi tiết chứng từ kèm kết quả bóc tách OCR thô và chữ ký điện tử
   * GET /documents/:id
   */
  async getDocumentById(id: string): Promise<ApiResponse<TaxDocumentDto>> {
    return apiClient.get<TaxDocumentDto>(`/documents/${id}`);
  },

  /**
   * Xác nhận số liệu đối soát chính thức (chuyển sang trạng thái verified_manual)
   * và tùy chọn tự động đồng bộ sang nguồn thu nhập
   * PUT /documents/:id/confirm
   */
  async confirmDocument(id: string, payload: ConfirmDocumentDto): Promise<ApiResponse<TaxDocumentDto>> {
    return apiClient.put<TaxDocumentDto>(`/documents/${id}/confirm`, payload);
  },

  /**
   * Đồng bộ có chọn lọc các trường thông tin cá nhân từ chứng từ vào hồ sơ User
   * POST /documents/:id/sync-taxpayer
   */
  async syncTaxpayerProfile(
    id: string,
    payload: SyncTaxpayerProfileDto
  ): Promise<ApiResponse<{ updatedFields: string[]; userProfile: UserProfileDto }>> {
    return apiClient.post<{ updatedFields: string[]; userProfile: UserProfileDto }>(
      `/documents/${id}/sync-taxpayer`,
      payload
    );
  },

  async getDocumentFileBlob(id: string): Promise<Blob> {
    const response = await axiosInstance.get<Blob>(`/documents/${id}/file`, {
      responseType: 'blob',
    });
    return response.data;
  },

  async deleteDocument(id: string): Promise<ApiResponse<null>> {
    return apiClient.delete<null>(`/documents/${id}`);
  },
};

export default documentApi;
