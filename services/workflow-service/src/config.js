// Cấu hình workflow-service.
require('dotenv').config({ quiet: true });

const jwtSecret = (process.env.JWT_SECRET || '').trim();
if (!jwtSecret) throw new Error('Thiếu JWT_SECRET');

module.exports = {
  serviceName: 'workflow-service',
  port: Number(process.env.PORT || 4003),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret,
  internalToken: (process.env.INTERNAL_SERVICE_TOKEN || '').trim(),

  // Service phụ thuộc (đọc từ env, không hardcode)
  identityServiceUrl: (process.env.IDENTITY_SERVICE_URL || 'http://localhost:4001').trim(),
  reportServiceUrl: (process.env.REPORT_SERVICE_URL || 'http://localhost:4004').trim(),
  serviceTimeoutMs: Number(process.env.SERVICE_TIMEOUT_MS || 5000),
  // Tra phòng ban người xem (đường đọc nóng): timeout NGẮN hơn timeout project->workflow
  // để workflow kịp suy giảm (ẩn ghi chú nhánh B) trước khi tầng trên hết hạn chờ.
  identityLookupTimeoutMs: Number(process.env.IDENTITY_LOOKUP_TIMEOUT_MS || 1500),
  memberCacheTtlMs: Number(process.env.MEMBER_CACHE_TTL_MS || 60_000),
  serviceRetries: Number(process.env.SERVICE_RETRIES ?? 1),

  // Cloudinary (lưu file đính kèm của bước)
  cloudinaryCloudName: (process.env.CLOUDINARY_CLOUD_NAME || '').trim(),
  cloudinaryApiKey: (process.env.CLOUDINARY_API_KEY || '').trim(),
  cloudinaryApiSecret: (process.env.CLOUDINARY_API_SECRET || '').trim(),
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 25),
};
