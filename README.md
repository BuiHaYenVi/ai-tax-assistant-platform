# 🏛️ HỆ THỐNG QUYẾT TOÁN THUẾ THÔNG MINH - THUTRA TNCN

> **Hệ thống hỗ trợ tự động hóa kê khai, rà soát đối soát 15 quy tắc thẩm tra và quyết toán Thuế Thu nhập cá nhân (TNCN) tích hợp Trợ lý AI Pháp lý & OCR chứng từ.**

---

## 📖 1. Giới thiệu Dự án

**ThuTra TNCN** là giải pháp phần mềm chuyên sâu hỗ trợ cá nhân và cán bộ quản lý thực hiện quyết toán thuế TNCN trực tuyến theo chuẩn pháp luật Việt Nam (Luật Thuế TNCN, Nghị định 126/2020/NĐ-CP, Thông tư 111/2013/TT-BTC, Thông tư 80/2021/TT-BTC và Nghị quyết 954/2020/UBTVQH14).

### 🌟 Tính năng Nổi bật
* **Quy trình quyết toán 4 bước trực quan:** Hướng dẫn từng bước từ khai báo thông tin, nạp chứng từ đến tính toán và xuất hồ sơ nộp thuế.
* **AI OCR bóc tách Chứng từ Khấu trừ Thuế (e-ChungTu):** Nhận diện đa định dạng (PDF, PNG, JPG), tự động trích xuất thông tin tổ chức chi trả, tổng thu nhập và số thuế đã khấu trừ.
* **Động cơ Tính thuế Lũy tiến 7 bậc Động (Dynamic Tax Engine):** Tự động áp dụng biểu thuế và các mức giảm trừ gia cảnh được thiết lập linh hoạt từ Quản trị viên (Admin).
* **Động cơ Thẩm tra 15 Quy tắc (Rule Engine R01 - R15):** Phát hiện tức thì các rủi ro trùng lặp chứng từ, sai lệch khấu trừ, vượt ngưỡng giảm trừ người phụ thuộc và điều kiện ủy quyền quyết toán.
* **Xuất Tờ khai XML chuẩn Mẫu 02/QTT-TNCN:** Tương thích 100% với cổng dịch vụ công của Tổng cục Thuế (canhan.gdt.gov.vn và eTax Mobile).
* **Báo cáo Giải trình Quyết toán PDF:** Định dạng A4 chuyên nghiệp tổng hợp toàn bộ căn cứ tính thuế phục vụ lưu trữ và nộp kèm giải trình.
* **Trợ lý AI ThuTra Chatbot (Streaming SSE & RAG):** Giải đáp pháp luật thuế theo thời gian thực dựa trên kho tri thức văn bản pháp luật được nhúng vector (RAG).

---

## 🏗️ 2. Kiến trúc Công nghệ (Tech Stack)

```
┌─────────────────────────────────────────────────────────────────┐
│                    GIAO DIỆN CLIENT (FRONTEND)                  │
│       React 19 + TypeScript + Vite 8 + Tailwind CSS 3           │
│   Quy trình 4 Bước │ Bảng điều khiển Quản trị │ Chatbot Widget  │
└────────────────────────────────┬────────────────────────────────┘
                                 │ HTTP REST / Server-Sent Events (SSE)
┌────────────────────────────────▼────────────────────────────────┐
│                   MÁY CHỦ DỊCH VỤ (BACKEND API)                 │
│         Express 5 + TypeScript + JWT + Rate Limiter             │
│   ┌───────────────────────────┬─────────────────────────────┐   │
│   │ Tax Calculator Engine     │ Rule Engine (R01 - R15)     │   │
│   ├───────────────────────────┼─────────────────────────────┤   │
│   │ Gemini AI Vision OCR      │ RAG Legal Search Engine     │   │
│   └───────────────────────────┴─────────────────────────────┘   │
└────────────────────────────────┬────────────────────────────────┘
                                 │ PostgreSQL RLS Connection Pool
┌────────────────────────────────▼────────────────────────────────┐
│                   CƠ SỞ DỮ LIỆU (DATABASE & AI)                 │
│       PostgreSQL 15+ │ Row-Level Security (RLS) Session         │
│   - Bảng người dùng, hồ sơ, thu nhập, người phụ thuộc, chứng từ │
│   - Kho tri thức RAG nhúng vector embedding 768 chiều           │
└─────────────────────────────────────────────────────────────────┘
```

* **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS 3, Lucide React, jsPDF.
* **Backend:** Node.js, Express 5, TypeScript (TSX), JWT, Rate Limiting Middleware.
* **Database:** PostgreSQL (bảo mật Row-Level Security theo phiên người dùng).
* **AI & Machine Learning:** Google Gemini (`gemini-3.5-flash-lite`), Gemini AI Vision OCR, Vector Embeddings.

---

## 📋 3. Quy trình Quyết toán 4 Bước Chuẩn

1. **Bước 1 - Khai báo Người nộp thuế & Người phụ thuộc:**
   - Khai báo thông tin định danh (MST, CCCD, nơi cư trú, Cơ quan thuế quản lý).
   - Đăng ký danh sách người phụ thuộc để nhận mức giảm trừ gia cảnh (4.400.000 đ/tháng/người).
2. **Bước 2 - Tải lên Chứng từ Khấu trừ Thuế (e-ChungTu):**
   - Tải tệp ảnh hoặc PDF chứng từ khấu trừ thuế TNCN từ các tổ chức chi trả.
   - AI OCR tự động trích xuất mã số thuế, tổng thu nhập và số thuế đã khấu trừ.
3. **Bước 3 - Xem Bảng kê & Đối soát Tự động 15 Quy tắc:**
   - Hệ thống tự động tính lũy tiến 7 bậc và quét 15 quy tắc thẩm tra (R01 - R15).
   - Xác định chính xác số tiền được **hoàn lại** hoặc số thuế còn **phải nộp thêm**.
4. **Bước 4 - Xuất Tờ khai XML & Báo cáo PDF:**
   - Tải file XML tờ khai **02/QTT-TNCN** chuẩn XSD Tổng cục Thuế để nộp qua cổng eTax.
   - Xuất Báo cáo Phiếu giải trình số liệu quyết toán thuế định dạng PDF A4.

---

## 🚀 4. Hướng dẫn Cài đặt & Khởi chạy Dự án

### 4.1. Yêu cầu Hệ thống
* **Node.js:** Phiên bản >= 20.x
* **npm:** Phiên bản >= 10.x
* **PostgreSQL:** Phiên bản >= 15.x

### 4.2. Cài đặt Dependencies
```bash
# Cài đặt toàn bộ thư viện cho dự án
npm install
```

### 4.3. Cấu hình Biến Môi trường
Tạo tệp `.env` tại thư mục gốc (hoặc sao chép từ `.env.example`):
```bash
cp .env.example .env
```

Cấu hình các tham số cơ bản trong `.env`:
```env
NODE_ENV=development
PORT=5000

# Kết nối Cơ sở dữ liệu PostgreSQL
DATABASE_URL=postgresql://postgres:2026@localhost:5432/thutra_tncn
PGHOST=localhost
PGPORT=5432
PGUSER=postgres
PGPASSWORD=2026
PGDATABASE=thutra_tncn

# Khóa bí mật JWT
JWT_SECRET=thutra_tncn_jwt_secure_access_secret_key_2026_!@#$
JWT_EXPIRES_IN=3600s
REFRESH_TOKEN_SECRET=thutra_tncn_jwt_secure_refresh_secret_key_2026_!@#$
REFRESH_TOKEN_EXPIRES_IN=7d

# Cấu hình CORS
CORS_ORIGIN=http://localhost:5173

# Khóa API Google Gemini (Chatbot & OCR)
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_CHAT_MODEL=gemini-3.5-flash-lite
OCR_GEMINI_MODEL=gemini-3.5-flash-lite
```

### 4.4. Khởi tạo Cơ sở Dữ liệu & Chạy Migration
Tạo cơ sở dữ liệu `thutra_tncn` trong PostgreSQL và chạy lần lượt các tệp migration trong thư mục `database/migrations/`:
1. `database/migrations/20261026_000001_thutra_tncn_schema.sql` (Cấu trúc bảng chính, RLS & seed data)
2. `database/migrations/20261026_000002_audit_runs_and_findings.sql` (Bảng thẩm tra & kết quả 15 rules)
3. `database/migrations/20261108_000003_create_chat_history_tables.sql` (Bảng lịch sử phiên Chatbot)
4. `database/migrations/20261115_000004_create_rag_legal_chunks.sql` (Bảng RAG Vector & hàm `cosine_similarity`)

### 4.5. Khởi chạy Ứng dụng
Khởi động song song 2 dịch vụ:

* **Terminal 1 - Khởi chạy Backend Server (Port 5000):**
  ```bash
  npm run server
  # Hoặc chế độ dev có tự động reload:
  npm run server:dev
  ```

* **Terminal 2 - Khởi chạy Frontend Vite (Port 5173):**
  ```bash
  npm run dev
  ```

Mở trình duyệt truy cập: `http://localhost:5173`

---

## 👤 5. Danh sách Tài khoản Kiểm thử (Demo Accounts)

Hệ thống đã chuẩn bị sẵn các tài khoản demo tương ứng với từng vai trò trong cơ sở dữ liệu:

| Vai trò | Email đăng nhập | Mật khẩu | Mục đích kiểm thử / Demo |
| :--- | :--- | :--- | :--- |
| **Super Admin** | `superadmin@thutra.vn` | `Admin@123456` | Toàn quyền cấu hình tham số thuế động, chỉnh sửa 15 quy tắc, xem audit log toàn hệ thống. |
| **Admin Manager** | `admin.manager@thutra.vn` | `Admin@123456` | Cán bộ pháp chế: xem cấu hình, nạp văn bản pháp luật vào kho tri thức RAG (Read-only rules). |
| **Người nộp thuế (User)** | `nam.nguyen@thutra.vn` | `Admin@123456` | Tài khoản mẫu (Nguyễn Hoàng Nam) đã có sẵn hồ sơ kỳ quyết toán 2024 để demo trọn vẹn 4 bước. |

---

## 🧪 6. Kiểm thử & Đóng gói Dự án

* **Chạy toàn bộ bài kiểm thử tự động (Unit & Integration Tests):**
  ```bash
  npm run test
  ```
  *(Bao gồm kiểm thử toán học 7 bậc thuế, cập nhật tham số động, pipeline OCR, đối soát quy tắc và stream chat SSE).*

* **Kiểm tra biên dịch & Đóng gói Production:**
  ```bash
  npm run build
  ```
  *(Thực thi `tsc -b && vite build` xác nhận không có lỗi cú pháp và đóng gói thành công).*

---

## 📄 7. Bản quyền & Phân phối

Dự án thuộc phân hệ đồ án chuyên ngành phần mềm quyết toán thuế thu nhập cá nhân thông minh **ThuTra TNCN**. Toàn bộ dữ liệu mẫu tuân thủ nguyên tắc che mờ thông tin cá nhân (Data Minimization) theo Nghị định 13/2023/NĐ-CP.
