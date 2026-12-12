// ==============================================================================
// Trang Hỗ trợ Pháp lý TNCN (Tax Legal Consultation Page)
// Hệ thống: ThuTra TNCN - Đồng bộ CSDL PostgreSQL & Trực tiếp Gemini AI
// ==============================================================================

import React, { useState, useEffect, useRef } from 'react';
import { ChatArea, type ChatAreaMessage } from './ChatArea';
import { SyncedProfileSidebar } from './SyncedProfileSidebar';
import { LegalReferenceCard } from './LegalReferenceCard';
import { ExportPdfModal, LegalLibraryModal, AttachDocumentModal } from './TaxChatModals';
import type { PromptChip, LegalDocument } from '../../data/mockChatData';
import { chatApi, type ChatHistoryItem } from '../../services/chat.api';
import { useAuth } from '../../contexts/AuthContext';
import { useTaxFiling } from '../../contexts/TaxFilingContext';

interface TaxChatPageProps {
  onNavigateToOverview?: () => void;
  onNavigateToIncomes?: () => void;
  onNavigateToSettlementStep3?: () => void;
}

export const TaxChatPage: React.FC<TaxChatPageProps> = ({
  onNavigateToSettlementStep3,
}) => {
  const { isAuthenticated } = useAuth();
  const { activeProfile } = useTaxFiling();
  const activeTaxYear = activeProfile?.taxYear;
  const [messages, setMessages] = useState<ChatAreaMessage[]>([]);
  const [isAiTyping, setIsAiTyping] = useState<boolean>(false);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Modals state
  const [isExportPdfOpen, setIsExportPdfOpen] = useState(false);
  const [isLegalLibraryOpen, setIsLegalLibraryOpen] = useState(false);
  const [selectedLegalDoc, setSelectedLegalDoc] = useState<LegalDocument | null>(null);
  const [isAttachDocOpen, setIsAttachDocOpen] = useState(false);

  // Dọn dẹp stream khi component unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  // 1. Tự động đồng bộ lịch sử phiên hội thoại từ CSDL PostgreSQL khi mở trang
  useEffect(() => {
    let isMounted = true;

    const loadHistory = async () => {
      if (!isAuthenticated) return;
      try {
        setIsLoadingHistory(true);
        const res = await chatApi.getHistory();
        if (isMounted && res.success && res.data?.messages) {
          const mapped: ChatAreaMessage[] = res.data.messages.map((m) => ({
            id: m.id,
            sender: m.sender,
            text: m.text,
            legalReferences: m.legalReferences,
            timestamp: m.timestamp,
          }));
          setMessages(mapped);
        }
      } catch (err) {
        console.warn('[TaxChatPage] Không thể tải lịch sử tư vấn từ server:', err);
      } finally {
        if (isMounted) setIsLoadingHistory(false);
      }
    };

    loadHistory();
    return () => {
      isMounted = false;
    };
  }, [isAuthenticated]);

  // Dừng luồng Stream khi người dùng bấm nút Dừng
  const handleStopStream = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsStreaming(false);
    setIsAiTyping(false);
  };

  // 2. Gửi tin nhắn thực tế qua Streaming SSE (POST /api/chat/stream)
  const handleSendMessage = async (text: string) => {
    const cleanText = text.trim();
    if (!cleanText) return;

    // Tự động hủy luồng cũ trước khi mở luồng mới để không chồng chéo trạng thái
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const userMsg: ChatAreaMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: cleanText,
      timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    };

    const updated = [...messages, userMsg];
    setMessages(updated);
    setIsAiTyping(true);
    setIsStreaming(true);

    const botMsgId = `bot-${Date.now()}`;
    let streamedText = '';

    const chatHistory: ChatHistoryItem[] = updated
      .slice(0, -1)
      .slice(-10)
      .map((m) => ({
        role: m.sender === 'user' ? ('user' as const) : ('model' as const),
        parts: [{ text: m.text || '' }],
      }));

    try {
      await chatApi.askStream({
        message: cleanText,
        history: chatHistory,
        taxYear: activeTaxYear,
        signal: controller.signal,
        onChunk: (chunk) => {
          streamedText += chunk;
          setIsAiTyping(false);

          setMessages((prev) => {
            const index = prev.findIndex((m) => m.id === botMsgId);
            if (index === -1) {
              return [
                ...prev,
                {
                  id: botMsgId,
                  sender: 'bot',
                  text: streamedText,
                  timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
                },
              ];
            }
            const updatedList = [...prev];
            updatedList[index] = { ...updatedList[index], text: streamedText };
            return updatedList;
          });
        },
        onDone: (data) => {
          setIsAiTyping(false);
          setIsStreaming(false);
          const finalText = data.reply || streamedText;
          const finalRefs = data.legalReferences || [];
          setMessages((prev) => {
            const index = prev.findIndex((m) => m.id === botMsgId);
            if (index === -1) {
              return [
                ...prev,
                {
                  id: botMsgId,
                  sender: 'bot',
                  text: finalText,
                  legalReferences: finalRefs,
                  timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
                },
              ];
            }
            const updatedList = [...prev];
            updatedList[index] = {
              ...updatedList[index],
              text: finalText,
              legalReferences: finalRefs,
            };
            return updatedList;
          });
        },
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return;
      }

      console.warn('[TaxChatPage] Stream SSE lỗi, chuyển sang fallback ask:', err);
      try {
        const res = await chatApi.ask({
          message: cleanText,
          history: chatHistory,
          taxYear: activeTaxYear,
        });

        if (res.success && res.data?.reply) {
          const botReply: ChatAreaMessage = {
            id: botMsgId,
            sender: 'bot',
            text: res.data.reply,
            legalReferences: res.data.legalReferences || [],
            timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
          };
          setMessages((prev) => {
            const index = prev.findIndex((m) => m.id === botMsgId);
            if (index === -1) {
              return [...prev, botReply];
            }
            const updatedList = [...prev];
            updatedList[index] = botReply;
            return updatedList;
          });
          return;
        }
      } catch (fallbackErr) {
        console.error('[TaxChatPage] Fallback ask lỗi:', fallbackErr);
      }

      if (!streamedText) {
        const fallbackError: ChatAreaMessage = {
          id: `bot-err-${Date.now()}`,
          sender: 'bot',
          text: 'Rất tiếc, đã có sự cố kết nối tới Trợ lý AI. Bạn vui lòng kiểm tra lại đường truyền mạng hoặc thử lại sau giây lát nhé.',
          timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
        };
        setMessages((prev) => [...prev, fallbackError]);
      }
    } finally {
      if (abortControllerRef.current === controller) {
        setIsAiTyping(false);
        setIsStreaming(false);
        abortControllerRef.current = null;
      }
    }
  };

  // 3. Chọn Prompt chip nhanh
  const handleSelectPromptChip = (chip: PromptChip) => {
    handleSendMessage(chip.query);
  };

  // 4. Làm mới phiên hội thoại (gọi API tạo conversation mới trên PostgreSQL)
  const handleResetChat = async () => {
    handleStopStream();
    try {
      if (isAuthenticated) {
        await chatApi.reset();
      }
    } catch (err) {
      console.warn('[TaxChatPage] Lỗi khi tạo phiên mới trên server:', err);
    } finally {
      setMessages([]);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Chatbot Area (~68%) */}
        <div className="lg:col-span-8">
              <ChatArea
                messages={messages}
                activeTaxYear={activeTaxYear}
                onSendMessage={handleSendMessage}
                onSelectPromptChip={handleSelectPromptChip}
                onResetChat={handleResetChat}
                onExportPdf={() => setIsExportPdfOpen(true)}
                onShareChat={() => {
                  navigator.clipboard.writeText(window.location.href);
                  alert('Đã sao chép liên kết phiên tư vấn pháp lý AI vào bộ nhớ tạm!');
                }}
                onSettingsClick={() => setIsLegalLibraryOpen(true)}
                onAttachFile={() => setIsAttachDocOpen(true)}
                onCaptureCamera={() => setIsAttachDocOpen(true)}
                onVoiceInput={() =>
                  alert('Chức năng nhận diện giọng nói đang được hoàn thiện trong phiên bản tới.')
                }
                isAiTyping={isAiTyping}
                isStreaming={isStreaming}
                onStopStream={handleStopStream}
                isLoadingHistory={isLoadingHistory}
              />
            </div>

            {/* Right Column: Synced Profile & Legal References (~32%) */}
            <div className="lg:col-span-4 space-y-4">
              {/* Card 1: Hồ sơ đang đồng bộ */}
              <SyncedProfileSidebar onOpenSettlementForm={onNavigateToSettlementStep3} />

              {/* Card 2: Văn bản Pháp luật áp dụng */}
              <LegalReferenceCard
                onViewAll={() => {
                  setSelectedLegalDoc(null);
                  setIsLegalLibraryOpen(true);
                }}
                onSelectDoc={(doc) => {
                  setSelectedLegalDoc(doc);
                  setIsLegalLibraryOpen(true);
                }}
              />
            </div>
          </div>

      {/* 3. Interactive Modals */}
      <ExportPdfModal isOpen={isExportPdfOpen} onClose={() => setIsExportPdfOpen(false)} />

      <LegalLibraryModal
        isOpen={isLegalLibraryOpen}
        onClose={() => {
          setIsLegalLibraryOpen(false);
          setSelectedLegalDoc(null);
        }}
        selectedDoc={selectedLegalDoc}
      />

      <AttachDocumentModal isOpen={isAttachDocOpen} onClose={() => setIsAttachDocOpen(false)} />
    </div>
  );
};
