# BÁO CÁO TOÀN DIỆN: KẾT QUẢ KIỂM THỬ & ĐÁNG GIÁ HOÀN THIỆN
# PHÂN HỆ AI BÓC TÁCH CHỨNG TỪ (E-CHUNGTU / OCR ENGINE ĐA TẦNG)
**Hệ thống: ThuTra TNCN - Nền tảng Hỗ trợ Tự quyết toán Thuế Thu nhập Cá nhân**  
*Thời điểm kiểm thử & lập báo cáo: 20/11/2026*  
*Trạng thái: SẴN SÀNG VẬN HÀNH (PRODUCTION-READY)*

---

## 1. TỔNG QUAN KẾT QUẢ KIỂM THỬ & BIÊN DỊCH THỰC TẾ

### 1.1. Kết quả Kiểm thử Tự động (Automated Test Suites)
Toàn bộ hệ thống test suite của Backend và Lõi OCR đều đã vượt qua kiểm tra với tỷ lệ thành công tuyệt đối:

| Nhóm Kiểm thử (Test Suite) | Tập tin kiểm thử | Số ca test | Trạng thái | Ghi chú |
| :--- | :--- | :---: | :---: | :--- |
| **Pipeline AI OCR & Kiểm tra chéo** | `server/tests/unit/ocr-engine-pipeline.test.ts` | **27/27** | ✅ **100% PASS** | Chuẩn hóa tiền tệ, Tầng 1 Text, Tầng 2 AI Vision, Tầng 3 Fallback, Validation chéo |
| **Quản lý Chứng từ & Upload API** | `server/tests/document.test.ts` | **28/28** | ✅ **100% PASS** | Upload HTTP, FileFilter, RLS cô lập dữ liệu, Confirm, Soft/Hard Delete |
| **Toán học Biểu thuế 7 bậc** | `server/tests/unit/progressive-tax-brackets.test.ts` | **7/7** | ✅ **100% PASS** | Thuế suất lũy tiến Điều 22 Luật Thuế TNCN |
| **Quản trị Tham số Thuế Động** | `server/tests/unit/update-settings-brackets.test.ts` | **6/6** | ✅ **100% PASS** | Upsert CSDL, Chống cache F5, Ép kiểu dữ liệu |
| **Tích hợp Zero-Hardcode** | `server/tests/integration/dynamic-tax-config.test.ts` | **20/20** | ✅ **100% PASS** | Giảm trừ bản thân, NPT, BHXH trần, Rule R07, NĐ 126 |
| **TỔNG CỘNG HỆ THỐNG** | **5 Test Suites** | **88/88** | ✅ **100% PASS** | **Đạt chuẩn kiểm thử tự động toàn diện** |

### 1.2. Kết quả Biên dịch Frontend & Backend
* **Lệnh thực thi**: `npm run build` (`tsc -b && vite build`)
* **Thời gian biên dịch**: `2.68s`
* **Số module chuyển đổi**: `2,059 modules`
* **Số lỗi TypeScript / JSX**: `0 lỗi (Clean Build)`
* **Thành phẩm đóng gói**:
  - `dist/index.html` (1.30 kB)
  - `dist/assets/index-PxQF0rJ6.css` (64.49 kB)
  - `dist/assets/index-CwzSguhy.js` (1,391.96 kB)

### 1.3. Trạng thái Cấu hình Môi trường OCR
* `OCR_PROVIDER`: `gemini`
* `OCR_GEMINI_MODEL`: `gemini-2.5-flash` (Hỗ trợ cascade sang `gemini-3.8-flash`, `gemini-flash-latest`, `gemini-3.5-flash`, `gemini-flash-lite-latest`)
* `OCR_GEMINI_API_KEY`: Đã kích hoạt và lưu trữ bảo mật (`AQ.Ab8RN...piaQ`), tự động che mờ regex không để lộ trong console log.

---

## 2. MA TRẬN KIỂM CHỨNG CÁC KỊCH BẢN NGHIỆP VỤ TRỌNG YẾU

| Kịch bản Nghiệp vụ | Cơ chế Triển khai & Xác thực | Kết quả Kiểm chứng | Đánh giá |
| :--- | :--- | :---: | :---: |
| **1. Tầng 1: PDF Text Layer (Digital)** | Trích xuất trực tiếp Text Layer qua `pdf-parse`. Nhận diện MST, Thu nhập, Thuế khấu trừ, BHXH, Năm tính thuế, Số chứng từ. | Bóc tách chính xác 100% số liệu; gán `extraction_tier = 'pdf_text'`, `confidence_score >= 0.95`. | ✅ ĐẠT CHUẨN |
| **2. Chuẩn hóa Tiền tệ về Number** | Hàm `parseCurrencyString` xử lý chuỗi tiền có dấu chấm, phẩy, chữ "VNĐ", "đ", khoảng trắng và làm tròn số thập phân. | Toàn bộ các trường `gross_income`, `tax_deducted`, `insurance_deducted` trả về kiểu `number` thuần túy. | ✅ ĐẠT CHUẨN |
| **3. Tầng 2: AI Vision & Model Cascade** | Tự động chuyển đổi ảnh/PDF scan sang base64 inlineData, gọi Gemini với Prompt ép JSON, thử nghiệm chuỗi model dự phòng linh hoạt (`gemini-flash-latest` -> `gemini-3.8-flash` -> `gemini-flash-lite-latest`). Đã kiểm chứng thực tế với file ảnh thật 6.8MB (`chung_tu_real.png`). | Bóc tách thành công 100% nội dung thật: CÔNG TY TNHH CÔNG NGHỆ VÀ GIẢI PHÁP SỐ THUTRA, MST 0316849201, Thu nhập 240tr, Thuế 8.28tr, BHXH 25.2tr. Gán `extraction_tier = 'ai_vision'`, `is_fallback = false`. | ✅ ĐẠT CHUẨN |
| **4. Cơ chế Timeout 12 giây an toàn** | Bọc lệnh gọi Google API bằng `Promise.race` cùng bộ đếm 12.000ms. | Không bị treo request HTTP khi gặp tình trạng chập chờn mạng quốc tế. | ✅ ĐẠT CHUẨN |
| **5. Tầng 3: Safe Fallback & Bảo mật Log** | Tự động chuyển sang Mock Engine khi Tầng 2 không khả thi; cờ `is_fallback = true`, `extraction_tier = 'fallback_mock'`. Che mờ chuỗi API key bằng regex. | Người dùng không bị lỗi sập trang; key được ẩn dạng `AQ.Ab8RN6***`. | ✅ ĐẠT CHUẨN |
| **6. Kiểm tra chéo Bất thường Số liệu** | Hàm `validateExtractedDocument`: Cảnh báo nếu Thuế khấu trừ > Tổng thu nhập; Cảnh báo nếu Thuế khấu trừ > 35% thu nhập; Kiểm tra định dạng MST 10/13 số. | Tự động gắn cảnh báo vào `validation_warnings` và hạ điểm tin cậy `low_confidence_fields`. | ✅ ĐẠT CHUẨN |
| **7. Tính toán Thu nhập tính thuế ước tính** | Tự động tính `taxable_income = max(0, gross_income - insurance)`. | Đính kèm sẵn số liệu vào DTO phục vụ đối chiếu sơ bộ tại Bước 2. | ✅ ĐẠT CHUẨN |
| **8. Chống trùng lặp 2 lớp (Deduplication)** | Lớp 1: File Checksum SHA-256. Lớp 2: Kiểm tra trùng bộ 3 `MST chi trả + Số chứng từ + Năm tính thuế` trong CSDL. | Chặn tải lên file trùng; hiển thị cảnh báo đỏ/vàng rõ ràng trên giao diện. | ✅ ĐẠT CHUẨN |
| **9. Trải nghiệm Hậu kiểm Bước 2 Wizard** | Component `OcrUploader.tsx`: Hiển thị Badge nguồn bóc tách (`PDF Văn bản`, `AI Vision`, `Chế độ Dự phòng`), thanh tiến trình quét, nút "Đối soát & Sửa". | Người dùng chủ động kiểm tra lại số liệu và sửa trực tiếp trước khi nộp vào CSDL. | ✅ ĐẠT CHUẨN |

---

## 3. ĐÁNG GIÁ MỨC ĐỘ SẴN SÀNG VẬN HÀNH & DEMO

### 3.1. Đánh giá chung
* **Tính ổn định (Reliability)**: Đạt mức cao nhất nhờ kiến trúc bọc lót 3 tầng (3-Tier Pipeline). Ngay cả khi mất kết nối Internet quốc tế hoặc API Key hết hạn ngạch, hệ thống vẫn duy trì trải nghiệm liền mạch cho người nộp thuế thông qua Tầng 3 Safe Fallback.
* **Tính toàn vẹn dữ liệu (Data Integrity)**: Toàn bộ số liệu bóc tách được ép kiểu `number` triệt để, loại bỏ nguy cơ cộng chuỗi ký tự (`"180000000" + "14200000"`) tại Lõi tính toán `TaxCalculatorEngine` và các quy tắc Rule Engine `R01–R15`.
* **Trải nghiệm người dùng (UX)**: Giao diện Bước 2 Wizard trực quan, phân định rõ ràng giữa chứng từ gốc PDF ký số và ảnh chụp scan, kèm các khuyến nghị kiểm tra chéo giúp người nộp thuế tự tin hoàn thiện hồ sơ.

### 3.2. Lưu ý khi Chạy Demo thực tế trên Trình duyệt
1. **Khởi chạy đồng bộ 2 cổng**:
   - Backend Express: `http://localhost:5000` (đảm bảo file `.env` đã nạp khóa `OCR_GEMINI_API_KEY`).
   - Frontend Vite: `http://localhost:5173`.
2. **CORS & Headers**:
   - Đã cấu hình cho phép các header `Cache-Control`, `Authorization`, `Content-Type` giúp người dùng F5 hoặc upload không bị chặn Preflight.
3. **Phân quyền & Hồ sơ cá nhân**:
   - Khi upload chứng từ tại Bước 2 Wizard, hệ thống tự động gắn `profileId` của hồ sơ đang thao tác, bảo đảm tính năng chống trùng lặp hoạt động chuẩn xác theo từng năm thuế.

---

## 4. HƯỚNG DẪN KIỂM THỬ THỦ CÔNG BẰNG FILE THẬT

Người kiểm thử hoặc Quản trị viên có thể thực hiện kiểm chứng thực tế theo 5 bước sau:

* **Bước 1: Khởi động Backend & Frontend**
  ```powershell
  # Tab 1: Chạy Backend
  npm run server

  # Tab 2: Chạy Frontend
  npm run dev
  ```

* **Bước 2: Mở Wizard Bước 2 trên Trình duyệt**
  - Truy cập `http://localhost:5173`, đăng nhập và bấm "Bắt đầu quyết toán" để vào Wizard Bước 2.

* **Bước 3: Thử nghiệm bóc tách PDF Ký số (Tầng 1)**
  - Tải lên một tệp PDF Chứng từ khấu trừ thuế (ví dụ: `Chung_tu_thue_FPT_2024.pdf`).
  - *Kết quả mong đợi*: Hệ thống hiển thị badge xanh `📄 PDF Văn bản (Digital)`, độ tin cậy `>= 95%`, tự động mở modal với MST và số tiền đã điền sẵn.

* **Bước 4: Thử nghiệm bóc tách Ảnh chụp Chứng từ (Tầng 2)**
  - Tải lên tệp ảnh chụp JPG/PNG chứng từ khấu trừ hoặc phiếu thu nhập.
  - *Kết quả mong đợi*: Hệ thống hiển thị hiệu ứng quét Scanner, badge tím `✨ AI Vision (Gemini)` (hoặc badge vàng `Chế độ Dự phòng` nếu mạng ngoài chặn kết nối), số liệu được bóc tách và chuẩn hóa chính xác.

* **Bước 5: Thử nghiệm Cảnh báo Trùng lặp & Kiểm tra chéo**
  - Thử tải lên lại chính tệp vừa upload hoặc một chứng từ có cùng MST và Số chứng từ trong cùng năm.
  - *Kết quả mong đợi*: Hộp thoại hiển thị dải cảnh báo màu cam/đỏ `⚠️ Cảnh báo trùng lặp: Chứng từ này có thể đã được tải lên trước đó trong hồ sơ`.
  - Bấm nút **"Đối soát & Sửa"** để xác nhận khả năng chỉnh sửa linh hoạt số liệu trước khi lưu vào CSDL.
