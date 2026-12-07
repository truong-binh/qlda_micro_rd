// Cấu hình identity-service (đọc từ biến môi trường; file .env chỉ dùng khi chạy local).
require('dotenv').config({ quiet: true });

const nodeEnv = process.env.NODE_ENV || 'development';
const jwtSecret = (process.env.JWT_SECRET || '').trim();
if (!jwtSecret) throw new Error('Thiếu JWT_SECRET (identity-service ký JWT đăng nhập)');
if (nodeEnv === 'production' && jwtSecret.length < 32) {
  throw new Error('JWT_SECRET phải dài tối thiểu 32 ký tự ở môi trường production');
}

module.exports = {
  serviceName: 'identity-service',
  port: Number(process.env.PORT || 4001),
  nodeEnv,
  internalToken: (process.env.INTERNAL_SERVICE_TOKEN || '').trim(),

  // Auth
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  otpTtlMinutes: Number(process.env.OTP_TTL_MINUTES || 10),
  otpMaxAttempts: Number(process.env.OTP_MAX_ATTEMPTS || 5),
  // Chỉ cho phép email thuộc domain này đăng nhập (để trống = cho tất cả)
  allowedEmailDomain: (process.env.ALLOWED_EMAIL_DOMAIN || '').trim().toLowerCase(),
  // Mã bí mật chung để PIC nâng quyền lên Quản lý (sửa tất cả)
  managerCode: (process.env.MANAGER_CODE || '').trim(),
  // DEV/DEMO: chưa cấu hình mail -> in OTP ra log. Mặc định CHỈ bật khi không phải
  // production; môi trường demo Docker local bật tường minh bằng OTP_DEV_LOG=true.
  // Production thật phải cấu hình mail và để OTP_DEV_LOG=false.
  devPrintOtp: process.env.OTP_DEV_LOG
    ? String(process.env.OTP_DEV_LOG).toLowerCase() === 'true'
    : nodeEnv !== 'production',

  // Gửi OTP qua email
  brevoApiKey: (process.env.BREVO_API_KEY || '').trim(),
  sendgridApiKey: (process.env.SENDGRID_API_KEY || '').trim(),
  resendApiKey: (process.env.RESEND_API_KEY || '').trim(),
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpSecure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true',
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  mailFrom: process.env.MAIL_FROM || '',
  // Địa chỉ web hiển thị trong email OTP.
  appUrl: (process.env.APP_URL || 'http://localhost:5173').trim(),
  // Tên hệ thống / công ty hiển thị trong tin nhắn (đổi thương hiệu demo: APP_NAME, COMPANY_NAME).
  appName: (process.env.APP_NAME || 'Miora QLDA').trim(),
  companyName: (process.env.COMPANY_NAME || 'Miora Beauty').trim(),
};
