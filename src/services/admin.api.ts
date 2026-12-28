// ==============================================================================
// Dịch vụ API Phân hệ Quản trị & Tham số Hệ thống (Admin & Settings API Service)
// Hệ thống: ThuTra TNCN - Tầng 2: Typed API Services
// ==============================================================================

import { apiClient } from './apiClient';
import type { ApiResponse } from '../types/api.types';
import type {
  PublicSettingsDto,
  UpdateSettingsRequestDto,
  TaxRuleDto,
  UpdateTaxRuleDto,
  AuditLogQueryDto,
  AuditLogsResponseDto,
} from '../types/business.types';

export const adminApi = {
  /**
   * Lấy danh mục tham số thuế công khai và biểu lũy tiến 7 bậc (Public, không cần Bearer token)
   * GET /settings/public
   * Sử dụng timestamp param `_t` để chống cache trình duyệt mà vẫn giữ request ở dạng CORS Simple Request
   */
  async getPublicSettings(): Promise<ApiResponse<PublicSettingsDto>> {
    return apiClient.get<PublicSettingsDto>('/settings/public', {
      params: {
        _t: Date.now(),
      },
    });
  },

  /**
   * Cập nhật tham số hệ thống (chỉ Super Admin có quyền)
   * PUT /settings
   */
  async updateSettings(payload: UpdateSettingsRequestDto): Promise<ApiResponse<any>> {
    return apiClient.put<any>('/settings', payload);
  },

  /**
   * Lấy danh mục toàn bộ 15 quy tắc thẩm tra kèm trạng thái và căn cứ pháp lý
   * GET /admin/rules (Dành cho admin_manager & super_admin)
   */
  async getAdminRules(): Promise<ApiResponse<TaxRuleDto[]>> {
    return apiClient.get<TaxRuleDto[]>('/admin/rules');
  },

  /**
   * Xem chi tiết cấu hình và ngưỡng kiểm tra của 1 quy tắc theo ID hoặc Code (ví dụ: R01, R10)
   * GET /admin/rules/:id
   */
  async getAdminRuleById(id: string): Promise<ApiResponse<TaxRuleDto>> {
    return apiClient.get<TaxRuleDto>(`/admin/rules/${id}`);
  },

  /**
   * Cập nhật quy tắc thẩm tra, tự động tăng version và ghi bản ghi vào tax_rule_history
   * PUT /admin/rules/:id (Chỉ Super Admin có quyền)
   */
  async updateAdminRule(id: string, payload: UpdateTaxRuleDto): Promise<ApiResponse<TaxRuleDto>> {
    return apiClient.put<TaxRuleDto>(`/admin/rules/${id}`, payload);
  },

  /**
   * Xem nhật ký kiểm toán hệ thống có phân trang và đã che mờ CCCD/MST/Email theo Nghị định 13/2023
   * GET /admin/audit-logs
   */
  async getAuditLogs(query?: AuditLogQueryDto): Promise<ApiResponse<AuditLogsResponseDto>> {
    return apiClient.get<AuditLogsResponseDto>('/admin/audit-logs', {
      params: query,
    });
  },

  /**
   * ============================================================================
   * PHÂN HỆ KHO TRI THỨC PHÁP LÝ RAG (RAG KNOWLEDGE BASE)
   * ============================================================================
   */

  /**
   * Lấy danh mục văn bản trong kho tri thức RAG kèm số lượng chunks
   * GET /admin/rag/documents
   */
  async getRagDocuments(): Promise<ApiResponse<RagLegalDocumentDto[]>> {
    return apiClient.get<RagLegalDocumentDto[]>('/admin/rag/documents', {
      params: { _t: Date.now() },
      headers: {
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
      },
    });
  },

  /**
   * Tiền phân tích văn bản luật mới bằng AI trước khi lưu chính thức (Human-in-the-Loop)
   * POST /admin/rag/documents/preview
   */
  async previewRagDocument(
    formData: FormData,
    options?: { ocrStartPage?: number; ocrEndPage?: number }
  ): Promise<ApiResponse<PreviewRagDocumentResponseDto>> {
    if (options?.ocrStartPage !== undefined && !formData.has('ocrStartPage')) {
      formData.append('ocrStartPage', String(options.ocrStartPage));
    }
    if (options?.ocrEndPage !== undefined && !formData.has('ocrEndPage')) {
      formData.append('ocrEndPage', String(options.ocrEndPage));
    }
    return apiClient.upload<PreviewRagDocumentResponseDto>(
      '/admin/rag/documents/preview',
      formData,
      undefined,
      undefined,
      660000
    );
  },

  /**
   * Tải lên tài liệu pháp luật (PDF, Word, Text) để bóc tách, chia chunk và sinh vector
   * POST /admin/rag/documents/upload
   */
  async uploadRagDocument(formData: FormData): Promise<ApiResponse<any>> {
    return apiClient.upload<any>('/admin/rag/documents/upload', formData, undefined, undefined, 1200000);
  },

  async repairRagDocument(id: string): Promise<ApiResponse<any>> {
    return apiClient.post<any>(`/admin/rag/documents/${id}/repair`, undefined, {
      timeout: 1200000,
    });
  },

  /**
   * Cập nhật trạng thái hiệu lực (isActive / effectiveFromYear / effectiveToYear) của văn bản RAG
   * PATCH /admin/rag/documents/:id/status
   */
  async updateRagDocumentStatus(
    id: string,
    payload: { isActive?: boolean; effectiveFromYear?: number | null; effectiveToYear?: number | null }
  ): Promise<ApiResponse<RagLegalDocumentDto>> {
    return apiClient.patch<RagLegalDocumentDto>(`/admin/rag/documents/${id}/status`, payload);
  },

  /**
   * Xóa văn bản pháp luật và các vector chunks liên quan
   * DELETE /admin/rag/documents/:id
   */
  async deleteRagDocument(id: string): Promise<ApiResponse<any>> {
    return apiClient.delete<any>(`/admin/rag/documents/${id}`);
  },

  /**
   * Thử nghiệm truy vấn vector ngữ nghĩa (Semantic Search Tester)
   * POST /admin/rag/query
   */
  async queryRag(query: string, taxYear?: number): Promise<ApiResponse<any[]>> {
    return apiClient.post<any[]>('/admin/rag/query', { query, ...(taxYear ? { taxYear } : {}) });
  },
};

export interface RagPreviewChunkItemDto {
  index: number;
  wordCount: number;
  content: string;
}

export interface RagLegalDocumentDto {
  id: string;
  code: string;
  title: string;
  category?: string;
  chunks_count?: number;
  chunksCount?: number;
  vector_status?: 'Ready' | 'Degraded' | 'Indexing' | 'Error';
  is_active?: boolean;
  isActive?: boolean;
  effective_from_year?: number | null;
  effectiveFromYear?: number | null;
  effective_to_year?: number | null;
  effectiveToYear?: number | null;
  replaced_document_codes?: string[];
  replacedDocumentCodes?: string[];
  upload_count?: number;
  uploadCount?: number;
  content_hash?: string | null;
  contentHash?: string | null;
  duplicateOfCodes?: string[];
  last_embedded_at?: string;
  updated_at?: string;
  created_at?: string;
}

export interface RagDuplicateMatchDto {
  id: string;
  code: string;
  title: string;
  matchReason: 'content' | 'title';
}

export interface RagConflictingDocumentDto {
  id: string;
  code: string;
  title: string;
  conflictType: 'repealed' | 'amended';
  isActive: boolean;
}

export interface RagTaxBracketPreviewDto {
  bracket: number;
  level?: number;
  tier?: number;
  min: number;
  minIncome?: number;
  max: number | null;
  maxIncome?: number | null;
  rate: number;
  quickDeduction?: number;
}

export interface RagProposedSettingChangeDto {
  settingKey: string;
  label: string;
  oldValue: number | string | RagTaxBracketPreviewDto[] | null;
  newValue: number | string | RagTaxBracketPreviewDto[];
  unit: string;
  citation: string;
  effectiveDate?: string | null;
  comparisonSummary?: string;
}

export interface PreviewRagDocumentResponseDto {
  extractedMetadata: {
    code: string;
    title: string;
    category: string;
    effectiveFromYear: number | null;
    effectiveToYear: number | null;
    summary: string;
  };
  replacedDocuments: RagConflictingDocumentDto[];
  unmatchedReplacedCodes: string[];
  proposedSettingChanges: RagProposedSettingChangeDto[];
  suggestedSettings?: RagProposedSettingChangeDto[];
  chunksCountPreview: number;
  chunksPreview?: RagPreviewChunkItemDto[];
  contentHash?: string;
  duplicateMatches?: RagDuplicateMatchDto[];
  usedFallback: boolean;
  extractionMethod?: 'pdf_text' | 'gemini_ocr' | 'tesseract_ocr';
  ocrTruncated?: boolean;
  ocrWarnings?: string[];
  totalPages?: number;
  ocrStartPage?: number;
  ocrEndPage?: number;
}

export const ragApi = {
  getDocuments: () => adminApi.getRagDocuments(),
  previewDocument: (
    formData: FormData,
    options?: { ocrStartPage?: number; ocrEndPage?: number }
  ) => adminApi.previewRagDocument(formData, options),
  uploadDocument: (formData: FormData) => adminApi.uploadRagDocument(formData),
  repairDocument: (id: string) => adminApi.repairRagDocument(id),
  updateDocumentStatus: (
    id: string,
    payload: { isActive?: boolean; effectiveFromYear?: number | null; effectiveToYear?: number | null }
  ) => adminApi.updateRagDocumentStatus(id, payload),
  deleteDocument: (id: string) => adminApi.deleteRagDocument(id),
  query: (query: string, taxYear?: number) => adminApi.queryRag(query, taxYear),
};

export default adminApi;
