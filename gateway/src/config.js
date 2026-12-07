// Cấu hình API Gateway — địa chỉ các service lấy từ biến môi trường.
require('dotenv').config({ quiet: true });

const jwtSecret = (process.env.JWT_SECRET || '').trim();
if (!jwtSecret) throw new Error('Thiếu JWT_SECRET (gateway cần để xác thực token)');

function list(v) {
  return String(v || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

module.exports = {
  serviceName: 'api-gateway',
  port: Number(process.env.PORT || 8080),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret,
  // Danh sách origin được gọi API (frontend). Trống = cho phép mọi origin (dev).
  corsOrigins: list(process.env.CORS_ORIGINS),

  services: {
    identity: (process.env.IDENTITY_SERVICE_URL || 'http://localhost:4001').trim(),
    project: (process.env.PROJECT_SERVICE_URL || 'http://localhost:4002').trim(),
    workflow: (process.env.WORKFLOW_SERVICE_URL || 'http://localhost:4003').trim(),
    report: (process.env.REPORT_SERVICE_URL || 'http://localhost:4004').trim(),
    chatbot: (process.env.CHATBOT_SERVICE_URL || 'http://localhost:4005').trim(),
  },

  // Thời gian tối đa chờ service phản hồi (ms). Upload file được chờ lâu hơn.
  proxyTimeoutMs: Number(process.env.GATEWAY_PROXY_TIMEOUT_MS || 15000),
  uploadTimeoutMs: Number(process.env.GATEWAY_UPLOAD_TIMEOUT_MS || 60000),
  healthTimeoutMs: Number(process.env.GATEWAY_HEALTH_TIMEOUT_MS || 2000),

  // Rate limit các API đăng nhập (chống dò OTP / spam email).
  authRateLimitPerMinute: Number(process.env.AUTH_RATE_LIMIT_PER_MINUTE || 10),
  otpRequestLimitPerMinute: Number(process.env.OTP_REQUEST_LIMIT_PER_MINUTE || 5),
};
