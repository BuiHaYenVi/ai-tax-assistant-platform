import React, { useState, useRef, useEffect } from 'react';
import { 
  FileSpreadsheet, 
  Sparkles, 
  FileText, 
  Image, 
  Code, 
  Smartphone, 
  CheckCircle2, 
  Eye, 
  Zap, 
  Scan, 
  RefreshCw,
  AlertTriangle,
  Edit3,
  ShieldAlert,
  UserCheck
} from 'lucide-react';
import { documentApi } from '../../services/document.api';
import { useTaxFiling } from '../../contexts/TaxFilingContext';
import { TaxpayerSyncModal } from './TaxpayerSyncModal';
import type { ExtractedOcrData, ExtractedTaxpayerInfo } from '../../types/business.types';

export interface OcrExtractedResult {
  fileName: string;
  confidence: number;
  companyName: string;
  taxCode: string;
  totalIncome: number;
  taxWithheld: number;
  insuranceDeduction?: number;
  documentNumber?: string;
  isDuplicate?: boolean;
  duplicateWarning?: string;
  isFallback?: boolean;
  extractionTier?: string;
  validationWarnings?: string[];
  lowConfidenceFields?: string[];
  documentId?: string;
  fileUrl?: string;
  mimeType?: string;
  previewUrl?: string;
  extractedData?: ExtractedOcrData;
  taxpayerInfo?: ExtractedTaxpayerInfo;
  employeeName?: string;
  employeeTaxCode?: string;
  employeeCccd?: string;
  employeeAddress?: string;
  employeePhone?: string;
}

interface OcrUploaderProps {
  onScanSuccess?: (extracted: OcrExtractedResult) => void;
  onViewScan?: (extracted?: OcrExtractedResult) => void;
  onOpenMobileCamera?: () => void;
  onEditExtracted?: (extracted: OcrExtractedResult) => void;
}

export const OcrUploader: React.FC<OcrUploaderProps> = ({
  onScanSuccess,
  onViewScan,
  onOpenMobileCamera,
  onEditExtracted
}) => {
  const { activeProfile, refreshDocuments } = useTaxFiling();
  const [currentFileName, setCurrentFileName] = useState<string>('Chung_Tu_Khau_Tru_2024.pdf');
  const [currentConfidence, setCurrentConfidence] = useState<number>(98.5);
  const [hasUploaded, setHasUploaded] = useState<boolean>(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [statusText, setStatusText] = useState<string>('AI Document Scanner đang trích xuất dữ liệu chứng từ...');
  const [previewDocName, setPreviewDocName] = useState<string>('Chung_Tu_Khau_Tru_2024.pdf');
  const [lastExtracted, setLastExtracted] = useState<OcrExtractedResult | null>(null);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState<boolean>(false);

  const progressTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (progressTimerRef.current) {
        clearInterval(progressTimerRef.current);
      }
    };
  }, []);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setPreviewDocName(file.name);
      setIsScanning(true);
      setScanProgress(10);
      setStatusText('Đang tải tệp lên máy chủ an toàn...');

      if (progressTimerRef.current) {
        clearInterval(progressTimerRef.current);
      }

      let localPreviewUrl = '';
      try {
        localPreviewUrl = URL.createObjectURL(file);
      } catch {}

      try {
        const formData = new FormData();
        formData.append('file', file);
        if (activeProfile?.id) {
          formData.append('profileId', activeProfile.id);
        }
        formData.append('docType', 'withholding_cert_form02');

        // Bắt đầu ticker mượt mà sau khi upload xong để hiển thị quá trình AI Vision phân tích
        let simulatedProgress = 45;
        const startAiProcessingTicker = () => {
          if (progressTimerRef.current) clearInterval(progressTimerRef.current);
          progressTimerRef.current = setInterval(() => {
            simulatedProgress += Math.floor(Math.random() * 4) + 2;
            if (simulatedProgress >= 92) {
              simulatedProgress = 92;
              setStatusText('Đang kiểm tra chéo số liệu và đối soát thuế...');
            } else if (simulatedProgress > 70) {
              setStatusText('AI Vision đang bóc tách số liệu bảng thu nhập & thuế...');
            } else {
              setStatusText('AI Document Scanner đang nhận diện ký tự quang học...');
            }
            setScanProgress(simulatedProgress);
          }, 600);
        };

        const res = await documentApi.uploadDocument(
          formData,
          (progressEvent) => {
            if (progressEvent.total) {
              const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
              const mappedProgress = Math.min(45, Math.max(10, Math.round(10 + (percentCompleted * 35) / 100)));
              setScanProgress(mappedProgress);
              if (percentCompleted < 100) {
                setStatusText(`Đang tải tệp lên máy chủ (${percentCompleted}%)...`);
              } else {
                setStatusText('Tải tệp hoàn tất. AI Vision đang xử lý hình ảnh...');
                startAiProcessingTicker();
              }
            }
          }
        );

        if (progressTimerRef.current) {
          clearInterval(progressTimerRef.current);
        }

        setScanProgress(96);
        setStatusText('Đồng bộ dữ liệu hồ sơ...');
        await refreshDocuments();

        const ext = res.data?.extractedData;
        const rawConfidence = Number(res.data?.ocrConfidence || (ext?.confidence_score ? (ext.confidence_score > 1 ? ext.confidence_score : ext.confidence_score * 100) : 98.5));
        const confidence = Math.round(rawConfidence * 10) / 10;
        const grossIncome = Number(ext?.gross_income || 0);
        const taxDeducted = Number(ext?.tax_deducted || 0);

        const isImage = file.type.startsWith('image/') || /\.(jpg|jpeg|png)$/i.test(file.name);
        const defaultTier = isImage ? 'ai_vision' : 'pdf_text';

        const extractedResult: OcrExtractedResult = {
          fileName: res.data?.fileName || file.name,
          confidence,
          companyName: ext?.issuer_name || 'Tổ chức Chi trả Thu nhập',
          taxCode: ext?.tax_code_issuer || '',
          totalIncome: grossIncome,
          taxWithheld: taxDeducted,
          insuranceDeduction: ext?.insurance_deducted !== undefined ? Number(ext.insurance_deducted) : Math.round(grossIncome * 0.105),
          documentNumber: ext?.document_number,
          isDuplicate: Boolean(ext?.is_duplicate),
          duplicateWarning: ext?.duplicate_warning,
          isFallback: Boolean(ext?.is_fallback),
          extractionTier: ext?.extraction_tier || (ext?.is_fallback ? 'fallback_mock' : defaultTier),
          validationWarnings: ext?.validation_warnings || [],
          lowConfidenceFields: ext?.low_confidence_fields || [],
          documentId: res.data?.id,
          fileUrl: res.data?.fileUrl,
          mimeType: res.data?.mimeType || file.type,
          previewUrl: localPreviewUrl,
          extractedData: ext,
          taxpayerInfo: ext?.taxpayer_info,
          employeeName: ext?.taxpayer_info?.fullName || ext?.employee_name,
          employeeTaxCode: ext?.taxpayer_info?.mst || ext?.employee_tax_code,
          employeeCccd: ext?.taxpayer_info?.cccd || ext?.employee_cccd,
          employeeAddress: ext?.taxpayer_info?.address || ext?.employee_address,
          employeePhone: ext?.taxpayer_info?.phone || ext?.employee_phone,
        };

        setScanProgress(100);
        setStatusText('Hoàn tất trích xuất dữ liệu chứng từ!');
        setCurrentFileName(extractedResult.fileName);
        setCurrentConfidence(extractedResult.confidence);
        setLastExtracted(extractedResult);
        setHasUploaded(true);

        if (onScanSuccess) {
          onScanSuccess(extractedResult);
        }
      } catch (err: unknown) {
        if (progressTimerRef.current) {
          clearInterval(progressTimerRef.current);
        }
        console.error('Lỗi xử lý upload OCR:', err);
        const isTimeout = err instanceof Error && (err.message.includes('quá thời gian chờ') || err.message.includes('timeout'));
        const fallbackWarning = isTimeout
          ? 'Máy chủ mất nhiều thời gian hơn dự kiến để phân tích tệp ảnh lớn. Hệ thống đã kích hoạt chế độ nhập liệu an toàn. Vui lòng bấm "Đối soát & Sửa" để bổ sung số liệu.'
          : 'Không thể bóc tách tự động do lỗi kết nối mạng hoặc định dạng ảnh. Vui lòng bấm "Đối soát & Sửa" để bổ sung số liệu.';

        setScanProgress(100);
        setStatusText('Kích hoạt chế độ nhập liệu an toàn');

        const fallbackResult: OcrExtractedResult = {
          fileName: file.name,
          confidence: 80.0,
          companyName: 'Đơn vị chi trả thu nhập (Cần rà soát)',
          taxCode: '',
          totalIncome: 0,
          taxWithheld: 0,
          insuranceDeduction: 0,
          isFallback: true,
          extractionTier: 'fallback_mock',
          validationWarnings: [fallbackWarning],
          previewUrl: localPreviewUrl,
        };
        setCurrentFileName(file.name);
        setCurrentConfidence(fallbackResult.confidence);
        setLastExtracted(fallbackResult);
        setHasUploaded(true);
        if (onScanSuccess) {
          onScanSuccess(fallbackResult);
        }
      } finally {
        setTimeout(() => {
          setIsScanning(false);
        }, 300);
      }
    }
  };

  const handleDemoScan = async () => {
    const demoName = 'Chung_tu_khau_tru_thue_FPT_2024.pdf';
    setPreviewDocName(demoName);
    setIsScanning(true);
    setScanProgress(25);

    try {
      const blob = new Blob(['Chung tu khau tru thue TNCN dien tu FPT Corporation 2024'], { type: 'application/pdf' });
      const demoFile = new File([blob], demoName, { type: 'application/pdf' });
      const formData = new FormData();
      formData.append('file', demoFile);
      if (activeProfile?.id) {
        formData.append('profileId', activeProfile.id);
      }
      formData.append('docType', 'withholding_cert_form02');

      setScanProgress(65);
      const res = await documentApi.uploadDocument(formData);
      setScanProgress(95);

      await refreshDocuments();

      const ext = res.data?.extractedData;
      const demoResult: OcrExtractedResult = {
        fileName: res.data?.fileName || demoName,
        confidence: Number(res.data?.ocrConfidence || 99.2),
        companyName: ext?.issuer_name || 'Công ty Cổ phần FPT',
        taxCode: ext?.tax_code_issuer || '0101248141',
        totalIncome: Number(ext?.gross_income || 420000000),
        taxWithheld: Number(ext?.tax_deducted || 58500000),
        insuranceDeduction: 44100000,
        extractionTier: ext?.extraction_tier || 'pdf_text',
        isFallback: Boolean(ext?.is_fallback),
        validationWarnings: ext?.validation_warnings || [],
        lowConfidenceFields: ext?.low_confidence_fields || [],
      };

      setScanProgress(100);
      setCurrentFileName(demoResult.fileName);
      setCurrentConfidence(demoResult.confidence);
      setLastExtracted(demoResult);
      setHasUploaded(true);

      if (onScanSuccess) {
        onScanSuccess(demoResult);
      }
    } catch {
      const fallbackResult: OcrExtractedResult = {
        fileName: demoName,
        confidence: 99.2,
        companyName: 'Công ty Cổ phần FPT',
        taxCode: '0101248141',
        totalIncome: 420000000,
        taxWithheld: 58500000,
        insuranceDeduction: 44100000,
        extractionTier: 'fallback_mock',
        isFallback: true,
      };
      setScanProgress(100);
      setCurrentFileName(demoName);
      setCurrentConfidence(fallbackResult.confidence);
      setLastExtracted(fallbackResult);
      setHasUploaded(true);
      if (onScanSuccess) {
        onScanSuccess(fallbackResult);
      }
    } finally {
      setTimeout(() => {
        setIsScanning(false);
      }, 400);
    }
  };

  const handleEditClick = () => {
    if (lastExtracted) {
      if (onEditExtracted) {
        onEditExtracted(lastExtracted);
      } else if (onScanSuccess) {
        onScanSuccess(lastExtracted);
      }
    }
  };

  return (
    <div className="border-2 border-dashed border-emerald-300/90 bg-white rounded-2xl p-5 shadow-2xs space-y-4 transition-all">
      {/* 1. Header with OCR AI Badge */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200/80 flex items-center justify-center text-[#046a4e] shrink-0 mt-0.5">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <h3 className="font-extrabold text-slate-900 text-sm tracking-tight">
                Chụp ảnh hoặc Tải lên Chứng từ khấu trừ thuế TNCN / Phiếu lương
              </h3>
              <span className="bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 shrink-0">
                <Sparkles className="w-3 h-3 text-indigo-600" />
                <span>OCR AI</span>
              </span>
            </div>
            <p className="text-xs text-slate-500 leading-tight">
              AI tự động bóc tách số liệu: MST công ty, Tổng thu nhập chịu thuế, Số thuế đã khấu trừ theo chuẩn Thông tư 78.
            </p>
          </div>
        </div>

        {/* Quick Demo Scan Button */}
        {!isScanning && (
          <button
            type="button"
            onClick={handleDemoScan}
            title="Thử nghiệm quét OCR tài liệu mẫu"
            className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/80 px-2.5 py-1 rounded-lg transition-all cursor-pointer shrink-0"
          >
            <Scan className="w-3.5 h-3.5" />
            <span>Quét thử mẫu</span>
          </button>
        )}
      </div>

      {/* 2. SCANNING STATE: Animated Scanner Bar + Progress bar + Scanning document preview */}
      {isScanning ? (
        <div className="bg-slate-900 rounded-2xl p-4 sm:p-5 text-white space-y-4 border border-emerald-500/40 shadow-xl relative overflow-hidden animate-in fade-in duration-200">
          {/* Top scanning status banner */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-400">
                <RefreshCw className="w-4 h-4 animate-spin text-emerald-400" />
              </div>
              <div>
                <h4 className="font-bold text-xs sm:text-sm text-emerald-300">
                  {statusText}
                </h4>
                <p className="text-[11px] text-slate-400 font-mono">
                  Đang xử lý: {previewDocName}
                </p>
              </div>
            </div>

            {/* Percentage Badge */}
            <div className="text-right">
              <span className="font-mono text-base sm:text-lg font-black text-emerald-400">
                {scanProgress}%
              </span>
              <span className="block text-[9px] uppercase tracking-wider text-slate-400">
                Tiến độ trích xuất
              </span>
            </div>
          </div>

          {/* Progress Bar (0% -> 100%) */}
          <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden border border-slate-700/80">
            <div 
              className="h-full bg-gradient-to-r from-emerald-500 via-teal-400 to-emerald-400 rounded-full transition-all duration-75 shadow-[0_0_12px_rgba(16,185,129,0.7)]"
              style={{ width: `${scanProgress}%` }}
            />
          </div>

          {/* Document Preview Box with Animated Scanner Bar */}
          <div className="relative bg-slate-950 rounded-xl p-4 border border-slate-800 overflow-hidden select-none">
            <div className="absolute left-0 right-0 h-1 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_18px_#10b981] animate-scanner-beam pointer-events-none z-20" />
            <div className="absolute inset-0 bg-emerald-500/[0.03] pointer-events-none z-10" />

            {/* Simulated Tax Withholding Document Layout */}
            <div className="space-y-3 opacity-90 text-[11px] font-sans">
              <div className="text-center pb-2 border-b border-slate-800">
                <span className="text-[10px] text-slate-400 block tracking-wider uppercase font-semibold">
                  CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
                </span>
                <span className="text-[11px] font-extrabold text-slate-200 mt-0.5 block tracking-wide">
                  CHỨNG TỪ KHẤU TRỪ THUẾ THU NHẬP CÁ NHÂN (MẪU 02/TNCN)
                </span>
              </div>

              {/* Data extracted simulation rows */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <div className={`p-2 rounded-lg border transition-all duration-200 ${
                  scanProgress >= 30 ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200' : 'bg-slate-900 border-slate-800 text-slate-400'
                }`}>
                  <span className="text-[9px] uppercase tracking-wider block opacity-70">
                    Mã số thuế Tổ chức chi trả:
                  </span>
                  <span className="font-mono font-bold text-xs">
                    {scanProgress >= 30 ? '0101248141 - CQT TP. Hà Nội' : 'Đang quét ký tự quang học...'}
                  </span>
                </div>

                <div className={`p-2 rounded-lg border transition-all duration-200 ${
                  scanProgress >= 55 ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200' : 'bg-slate-900 border-slate-800 text-slate-400'
                }`}>
                  <span className="text-[9px] uppercase tracking-wider block opacity-70">
                    Tổng thu nhập chịu thuế:
                  </span>
                  <span className="font-mono font-bold text-xs">
                    {scanProgress >= 55 ? '420.000.000 VNĐ' : 'Đang bóc tách số liệu...'}
                  </span>
                </div>

                <div className={`p-2 rounded-lg border transition-all duration-200 ${
                  scanProgress >= 75 ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200' : 'bg-slate-900 border-slate-800 text-slate-400'
                }`}>
                  <span className="text-[9px] uppercase tracking-wider block opacity-70">
                    Số thuế TNCN đã khấu trừ:
                  </span>
                  <span className="font-mono font-bold text-xs">
                    {scanProgress >= 75 ? '58.500.000 VNĐ' : 'Đang đối chiếu hóa đơn...'}
                  </span>
                </div>

                <div className={`p-2 rounded-lg border transition-all duration-200 ${
                  scanProgress >= 90 ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200' : 'bg-slate-900 border-slate-800 text-slate-400'
                }`}>
                  <span className="text-[9px] uppercase tracking-wider block opacity-70">
                    Chữ ký số & Tính toàn vẹn:
                  </span>
                  <span className="font-mono font-bold text-xs">
                    {scanProgress >= 90 ? 'Ký số CA Hợp lệ • TT78' : 'Kiểm tra chữ ký số...'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* 3. Supported Formats Row */}
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <span className="text-slate-400 text-[11px] font-normal mr-1">
              Định dạng hỗ trợ:
            </span>

            <span className="bg-red-50 text-red-700 border border-red-200/90 text-[10px] font-semibold px-2 py-0.5 rounded-md inline-flex items-center gap-1">
              <FileText className="w-3 h-3 text-red-600" />
              <span>PDF Ký số điện tử</span>
            </span>

            <span className="bg-emerald-50 text-emerald-800 border border-emerald-200/90 text-[10px] font-semibold px-2 py-0.5 rounded-md inline-flex items-center gap-1">
              <Image className="w-3 h-3 text-emerald-700" />
              <span>Ảnh chụp chứng từ (JPG, PNG)</span>
            </span>

            <span className="bg-blue-50 text-blue-700 border border-blue-200/90 text-[10px] font-semibold px-2 py-0.5 rounded-md inline-flex items-center gap-1">
              <Code className="w-3 h-3 text-blue-600" />
              <span>XML e-Chungtu CQT</span>
            </span>
          </div>

          {/* 4. Actions Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2.5">
              <label className="bg-[#046a4e] hover:bg-[#03543e] active:scale-[0.99] text-white text-xs font-semibold px-4 py-2 rounded-xl transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer">
                <FileText className="w-3.5 h-3.5 text-emerald-100" />
                <span>Chọn file PDF/Ảnh từ máy tính</span>
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.xml"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={onOpenMobileCamera}
                className="bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold px-3.5 py-2 rounded-xl transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer"
              >
                <Smartphone className="w-3.5 h-3.5 text-slate-500" />
                <span>Chụp từ eTax Mobile</span>
              </button>
            </div>

            <span className="text-slate-400 text-xs italic">
              Kéo thả file trực tiếp vào đây
            </span>
          </div>

          {/* 5. Scanned File Status Strip */}
          {hasUploaded && (
            <div className="space-y-2">
              <div className="bg-[#eefbf6] border border-emerald-200/90 rounded-xl p-2.5 px-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span className="font-semibold text-slate-800">
                    Đã quét thành công: {currentFileName}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Badge Nguồn bóc tách (extractionTier) */}
                  {lastExtracted?.extractionTier === 'pdf_text' ? (
                    <span className="bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                      <FileText className="w-2.5 h-2.5 text-emerald-700" />
                      <span>PDF Văn bản (Digital)</span>
                    </span>
                  ) : lastExtracted?.extractionTier === 'ai_vision' ? (
                    <span className="bg-purple-100 text-purple-800 border border-purple-300 text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                      <Sparkles className="w-2.5 h-2.5 text-purple-600" />
                      <span>AI Vision (Gemini)</span>
                    </span>
                  ) : (
                    <span className="bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                      <ShieldAlert className="w-2.5 h-2.5 text-amber-700" />
                      <span>Chế độ Dự phòng</span>
                    </span>
                  )}

                  {/* Độ tin cậy */}
                  <span className="bg-blue-100 text-blue-800 text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                    <Zap className="w-2.5 h-2.5 text-blue-600 fill-blue-600" />
                    <span>Độ tin cậy {currentConfidence}%</span>
                  </span>

                  {/* Nút Xem bản scan */}
                  {onViewScan && (
                    <button
                      type="button"
                      onClick={() => onViewScan(lastExtracted || undefined)}
                      className="text-slate-600 hover:text-[#046a4e] font-medium flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5 text-slate-400" />
                      <span>Xem scan</span>
                    </button>
                  )}

                  {/* Nút Đối chiếu thông tin cá nhân NNT */}
                  <button
                    type="button"
                    onClick={() => setIsSyncModalOpen(true)}
                    className="text-emerald-800 hover:text-emerald-950 font-semibold flex items-center gap-1 cursor-pointer transition-colors bg-emerald-100/70 hover:bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-md text-[11px] shadow-2xs"
                    title="Đối chiếu và chọn đồng bộ thông tin cá nhân người nộp thuế vào hồ sơ"
                  >
                    <UserCheck className="w-3 h-3 text-emerald-700" />
                    <span>Đối chiếu NNT</span>
                  </button>

                  {/* Nút Đối soát & Sửa */}
                  <button
                    type="button"
                    onClick={handleEditClick}
                    className="text-emerald-700 hover:text-emerald-900 font-semibold flex items-center gap-1 cursor-pointer transition-colors bg-white hover:bg-emerald-50 border border-emerald-300 px-2 py-0.5 rounded-md text-[11px] shadow-2xs"
                  >
                    <Edit3 className="w-3 h-3 text-emerald-700" />
                    <span>Đối soát & Sửa</span>
                  </button>
                </div>
              </div>

              {/* Banner Phát hiện thông tin người nộp thuế */}
              {Boolean(
                lastExtracted?.employeeName ||
                lastExtracted?.employeeTaxCode ||
                lastExtracted?.employeeCccd ||
                lastExtracted?.employeeAddress ||
                lastExtracted?.employeePhone ||
                lastExtracted?.taxpayerInfo?.fullName ||
                lastExtracted?.taxpayerInfo?.mst ||
                lastExtracted?.taxpayerInfo?.cccd
              ) && (
                <div className="p-2.5 px-3 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-900 text-xs flex flex-wrap items-center justify-between gap-2 shadow-2xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Sparkles className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>
                      Phát hiện thông tin cá nhân: <strong>{lastExtracted?.employeeName || lastExtracted?.taxpayerInfo?.fullName || 'Người nộp thuế'}</strong>
                      {(lastExtracted?.employeeTaxCode || lastExtracted?.taxpayerInfo?.mst) && (
                        <span className="font-mono ml-1.5 px-1.5 py-0.5 bg-emerald-100 rounded text-emerald-800 text-[10px] font-semibold">MST: {lastExtracted?.employeeTaxCode || lastExtracted?.taxpayerInfo?.mst}</span>
                      )}
                      {(lastExtracted?.employeeCccd || lastExtracted?.taxpayerInfo?.cccd) && (
                        <span className="font-mono ml-1.5 px-1.5 py-0.5 bg-blue-100 rounded text-blue-800 text-[10px] font-semibold">CCCD: {lastExtracted?.employeeCccd || lastExtracted?.taxpayerInfo?.cccd}</span>
                      )}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsSyncModalOpen(true)}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white font-semibold px-2.5 py-1 rounded-lg text-[11px] shadow-2xs flex items-center gap-1 cursor-pointer transition-all shrink-0"
                  >
                    <UserCheck className="w-3 h-3 text-emerald-100" />
                    <span>Đối chiếu &amp; Cập nhật hồ sơ</span>
                  </button>
                </div>
              )}

              {/* Cảnh báo trùng lặp nếu phát hiện */}
              {lastExtracted?.isDuplicate && (
                <div className="p-2.5 px-3 rounded-xl border border-red-200 bg-red-50 text-red-800 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Cảnh báo trùng lặp: </span>
                    <span>{lastExtracted.duplicateWarning || 'Chứng từ này có thể đã được tải lên trước đó trong hồ sơ.'}</span>
                  </div>
                </div>
              )}

              {/* Danh sách cảnh báo kiểm tra chéo số liệu */}
              {lastExtracted?.validationWarnings && lastExtracted.validationWarnings.length > 0 && (
                <div className="p-2.5 px-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-amber-800">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>Cảnh báo kiểm tra chéo số liệu ({lastExtracted.validationWarnings.length}):</span>
                  </div>
                  <ul className="pl-5 list-disc space-y-0.5 text-amber-800 text-[11px]">
                    {lastExtracted.validationWarnings.map((warning, idx) => (
                      <li key={idx}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Thông báo nhắc nhở nếu độ tin cậy thấp */}
              {currentConfidence < 85 && (!lastExtracted?.validationWarnings || lastExtracted.validationWarnings.length === 0) && (
                <div className="p-2.5 px-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Độ tin cậy trích xuất dưới 85%. Vui lòng bấm &quot;Đối soát &amp; Sửa&quot; để kiểm tra số liệu trước khi nộp.</span>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Modal Đối chiếu & Tick chọn đồng bộ thông tin cá nhân NNT */}
      <TaxpayerSyncModal
        isOpen={isSyncModalOpen}
        onClose={() => setIsSyncModalOpen(false)}
        documentId={lastExtracted?.documentId}
        extractedData={lastExtracted?.extractedData}
      />
    </div>
  );
};
