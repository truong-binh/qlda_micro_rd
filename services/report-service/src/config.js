// Cấu hình report-service (Báo cáo & Nhắc việc).
require('dotenv').config({ quiet: true });

function parseListRaw(value) {
  return String(value || '')
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const jwtSecret = (process.env.JWT_SECRET || '').trim();
if (!jwtSecret) throw new Error('Thiếu JWT_SECRET');

module.exports = {
  serviceName: 'report-service',
  port: Number(process.env.PORT || 4004),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret,
  internalToken: (process.env.INTERNAL_SERVICE_TOKEN || '').trim(),

  projectServiceUrl: (process.env.PROJECT_SERVICE_URL || 'http://localhost:4002').trim(),
  identityServiceUrl: (process.env.IDENTITY_SERVICE_URL || 'http://localhost:4001').trim(),
  serviceTimeoutMs: Number(process.env.SERVICE_TIMEOUT_MS || 8000),
  serviceRetries: Number(process.env.SERVICE_RETRIES ?? 1),

  // Nhắc việc cho PIC qua Lark (scheduler 8–17h giờ VN). REMINDERS_ENABLED=false để tắt.
  remindersEnabled: String(process.env.REMINDERS_ENABLED || 'true').toLowerCase() !== 'false',
  // Tắt riêng LỊCH TỰ ĐỘNG (8h/9h) nhưng vẫn gửi thông báo theo sự kiện — dùng khi kiểm thử.
  schedulerDisabled: String(process.env.REMINDER_SCHEDULER_DISABLED || '').toLowerCase() === 'true',
  // Người theo dõi: nhận DM MỌI bước 'Đã xong'/'Bỏ qua' (open_id, cách nhau dấu phẩy).
  stepDoneWatcherOpenIds: parseListRaw(process.env.STEP_DONE_WATCHER_OPEN_IDS),
  // Nhóm Lark nhận báo cáo 9h sáng; trống = mọi nhóm bot tham gia.
  larkReportChatId: (process.env.LARK_REPORT_CHAT_ID || '').trim(),
  appUrl: (process.env.APP_URL || 'http://localhost:5173').trim(),
  // Tên hệ thống / công ty hiển thị trong tin nhắn (đổi thương hiệu demo: APP_NAME, COMPANY_NAME).
  appName: (process.env.APP_NAME || 'Miora QLDA').trim(),
  companyName: (process.env.COMPANY_NAME || 'Miora Beauty').trim(),

  // Thông báo cập nhật sản phẩm (Lark Base watcher).
  productNotifyEnabled: String(process.env.PRODUCT_NOTIFY_ENABLED || 'true').toLowerCase() !== 'false',
  productNotifyFolderToken: (process.env.PRODUCT_NOTIFY_FOLDER_TOKEN || '').trim(),
  productNotifyChatId: (process.env.PRODUCT_NOTIFY_CHAT_ID || '').trim(),
  productNotifyWebhook: (process.env.PRODUCT_NOTIFY_WEBHOOK || '').trim(),
  productNotifyWebhookSecret: (process.env.PRODUCT_NOTIFY_WEBHOOK_SECRET || '').trim(),
};
