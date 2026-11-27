// ==============================================================================
// Quản lý Cấu hình Biến môi trường (Environment Configuration)
// Hệ thống: ThuTra TNCN
// ==============================================================================

import dotenv from 'dotenv';
import path from 'path';

// Nạp file .env từ thư mục gốc và server/.env (hỗ trợ cả chạy từ thư mục gốc lẫn server/)
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), 'server/.env') });

const DEFAULT_JWT_SECRET = 'thutra_tncn_jwt_secure_access_secret_key_2026_!@#$';
const DEFAULT_REFRESH_TOKEN_SECRET = 'thutra_tncn_jwt_secure_refresh_secret_key_2026_!@#$';
const DEFAULT_PG_PASSWORD = '2026';

const nodeEnv = process.env.NODE_ENV || 'development';

if (nodeEnv === 'production') {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET === DEFAULT_JWT_SECRET) {
    throw new Error('[Bảo mật Production] Yêu cầu cấu hình biến môi trường JWT_SECRET an toàn, không sử dụng giá trị mặc định.');
  }
  if (!process.env.REFRESH_TOKEN_SECRET || process.env.REFRESH_TOKEN_SECRET === DEFAULT_REFRESH_TOKEN_SECRET) {
    throw new Error('[Bảo mật Production] Yêu cầu cấu hình biến môi trường REFRESH_TOKEN_SECRET an toàn, không sử dụng giá trị mặc định.');
  }
  if (!process.env.PGPASSWORD || process.env.PGPASSWORD === DEFAULT_PG_PASSWORD) {
    throw new Error('[Bảo mật Production] Yêu cầu cấu hình mật khẩu cơ sở dữ liệu PGPASSWORD an toàn, không sử dụng mật khẩu mặc định.');
  }
}

export const env = {
  NODE_ENV: nodeEnv,
  PORT: parseInt(process.env.PORT || '5000', 10),

  // Database PostgreSQL
  DB: {
    connectionString: process.env.DATABASE_URL,
    host: process.env.PGHOST || 'localhost',
    port: parseInt(process.env.PGPORT || '5432', 10),
    user: process.env.PGUSER || 'postgres',
    password: process.env.PGPASSWORD || DEFAULT_PG_PASSWORD,
    database: process.env.PGDATABASE || 'thutra_tncn',
    maxPool: parseInt(process.env.PGMAX_POOL || '20', 10),
    idleTimeoutMillis: parseInt(process.env.PG_IDLE_TIMEOUT || '30000', 10),
    connectionTimeoutMillis: parseInt(process.env.PG_CONN_TIMEOUT || '5000', 10),
    ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : false,
  },

  // JWT Tokens
  JWT: {
    secret: process.env.JWT_SECRET || DEFAULT_JWT_SECRET,
    expiresIn: process.env.JWT_EXPIRES_IN || '3600s', // 1 giờ
    expiresInSeconds: 3600,
    refreshSecret: process.env.REFRESH_TOKEN_SECRET || DEFAULT_REFRESH_TOKEN_SECRET,
    refreshExpiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN || '7d', // 7 ngày
    refreshExpiresInSeconds: 7 * 24 * 3600,
  },

  // CORS
  CORS_ORIGIN: process.env.CORS_ORIGIN || 'http://localhost:5173',

  // SMTP Email
  SMTP: {
    host: process.env.SMTP_HOST || '',
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: process.env.SMTP_SECURE === 'true' || process.env.SMTP_PORT === '465',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || '"ThuTra TNCN" <no-reply@thutra.vn>',
  },

  // Gemini AI Chatbot
  GEMINI: {
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_CHAT_MODEL || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  },

  // OCR AI Bóc tách Chứng từ Thuế
  OCR: {
    provider: process.env.OCR_PROVIDER || 'gemini',
    apiKey: process.env.OCR_GEMINI_API_KEY || process.env.GEMINI_API_KEY || '',
    model: process.env.OCR_GEMINI_MODEL || 'gemini-3.5-flash-lite',
  },
};
