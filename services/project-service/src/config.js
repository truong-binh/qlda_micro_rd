// Cấu hình project-service.
require('dotenv').config({ quiet: true });

const jwtSecret = (process.env.JWT_SECRET || '').trim();
if (!jwtSecret) throw new Error('Thiếu JWT_SECRET');

module.exports = {
  serviceName: 'project-service',
  port: Number(process.env.PORT || 4002),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret,
  internalToken: (process.env.INTERNAL_SERVICE_TOKEN || '').trim(),

  workflowServiceUrl: (process.env.WORKFLOW_SERVICE_URL || 'http://localhost:4003').trim(),
  reportServiceUrl: (process.env.REPORT_SERVICE_URL || 'http://localhost:4004').trim(),
  serviceTimeoutMs: Number(process.env.SERVICE_TIMEOUT_MS || 5000),
  serviceRetries: Number(process.env.SERVICE_RETRIES ?? 1),

  // Seed từ file JSON trên máy chủ (tính năng cũ). Chỉ đọc file trong thư mục này.
  // Chu kỳ đối soát bước mồ côi với workflow-service (ms). 0 = tắt.
  reconcileIntervalMs: Number(process.env.RECONCILE_INTERVAL_MS ?? 10 * 60 * 1000),
  seedJsonDir: (process.env.SEED_JSON_DIR || '').trim(),
  seedJsonPath: (process.env.SEED_JSON_PATH || '').trim(),
};
