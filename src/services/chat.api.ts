// ==============================================================================
// Dịch vụ API Trợ lý AI Thuế ThuTra (Tax Chat AI API Service)
// Hệ thống: ThuTra TNCN
// ==============================================================================

import { apiClient } from './apiClient';
import { API_BASE_URL } from './apiClient';
import { storageUtil } from '../utils/storage.util';
import type { ApiResponse } from '../types/api.types';

export interface ChatHistoryItem {
  role: 'user' | 'model';
  parts: { text: string }[];
}

export interface AskChatRequestDto {
  message: string;
  history?: ChatHistoryItem[];
  taxYear?: number;
}

export interface AskChatResponseDto {
  reply: string;
  conversationId: string | null;
  legalReferences: string[];
}

export interface StreamChatOptions {
  message: string;
  history?: ChatHistoryItem[];
  taxYear?: number;
  signal?: AbortSignal;
  onChunk: (chunk: string) => void;
  onDone?: (data: AskChatResponseDto) => void;
  onError?: (error: Error) => void;
}

export interface StoredChatMessageDto {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  legalReferences: string[];
  timestamp: string;
}

export interface ChatHistoryResponseDto {
  conversationId: string | null;
  messages: StoredChatMessageDto[];
}

export interface ResetChatResponseDto {
  conversationId: string | null;
}

export const chatApi = {
  /**
   * Gửi câu hỏi đến Trợ lý AI Thuế ThuTra
   * POST /chat/ask
   */
  async ask(payload: AskChatRequestDto): Promise<ApiResponse<AskChatResponseDto>> {
    return apiClient.post<AskChatResponseDto>('/chat/ask', payload);
  },

  /**
   * Gửi câu hỏi và nhận luồng dữ liệu thời gian thực qua Server-Sent Events (SSE)
   * POST /chat/stream
   */
  async askStream(options: StreamChatOptions): Promise<AskChatResponseDto> {
    const { message, history, taxYear, signal, onChunk, onDone, onError } = options;
    const url = `${API_BASE_URL}/chat/stream`;
    const token = storageUtil.getAccessToken();

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Accept': 'text/event-stream',
    };

    if (token) {
      const cleanToken = token.replace(/^Bearer\s+/i, '').trim();
      headers['Authorization'] = `Bearer ${cleanToken}`;
    }

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ message, history, ...(taxYear ? { taxYear } : {}) }),
        signal,
      });

      if (!response.ok) {
        let errorMsg = `Lỗi máy chủ (${response.status})`;
        try {
          const errData = await response.json();
          if (errData?.message) errorMsg = errData.message;
        } catch {
          // ignore
        }
        const err = new Error(errorMsg);
        onError?.(err);
        throw err;
      }

      if (!response.body) {
        throw new Error('Trình duyệt không hỗ trợ ReadableStream cho SSE.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let accumulatedReply = '';
      let finalResult: AskChatResponseDto = {
        reply: '',
        conversationId: null,
        legalReferences: [],
      };
      let buffer = '';
      let isDone = false;

      while (!isDone) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data:')) continue;
          const dataStr = trimmed.slice(5).trim();

          if (dataStr === '[DONE]') {
            isDone = true;
            break;
          }

          try {
            const parsed = JSON.parse(dataStr);
            if (parsed.type === 'init') {
              continue;
            } else if (parsed.type === 'chunk' && typeof parsed.content === 'string') {
              accumulatedReply += parsed.content;
              onChunk(parsed.content);
            } else if (parsed.type === 'done') {
              finalResult = {
                reply: parsed.reply || accumulatedReply,
                conversationId: parsed.conversationId || null,
                legalReferences: Array.isArray(parsed.legalReferences) ? parsed.legalReferences : [],
              };
            } else if (parsed.type === 'error') {
              throw new Error(parsed.message || 'Lỗi luồng stream');
            }
          } catch (e: any) {
            if (e?.message && dataStr.includes('"type":"error"')) {
              throw e;
            }
          }
        }
      }

      try {
        await reader.cancel();
      } catch {
        // ignore
      }

      if (!finalResult.reply) {
        finalResult.reply = accumulatedReply;
      }

      onDone?.(finalResult);
      return finalResult;
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        onError?.(err);
      }
      throw err;
    }
  },

  /**
   * Tải lại lịch sử hội thoại gần nhất của người dùng từ CSDL PostgreSQL
   * GET /chat/history
   */
  async getHistory(): Promise<ApiResponse<ChatHistoryResponseDto>> {
    return apiClient.get<ChatHistoryResponseDto>('/chat/history');
  },

  /**
   * Khởi tạo phiên hội thoại mới khi người dùng bấm nút Làm mới
   * POST /chat/reset
   */
  async reset(): Promise<ApiResponse<ResetChatResponseDto>> {
    return apiClient.post<ResetChatResponseDto>('/chat/reset');
  },
};
