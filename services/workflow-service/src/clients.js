// Client gọi các service khác (timeout + retry giới hạn + xử lý service không khả dụng).
const { createServiceClient, createLogger } = require('@qlda/shared');
const config = require('./config');

const logger = createLogger(config.serviceName);

const identity = createServiceClient({
  name: 'identity-service',
  baseUrl: config.identityServiceUrl,
  timeoutMs: config.serviceTimeoutMs,
  retries: config.serviceRetries,
  internalToken: config.internalToken,
  logger,
});

const report = createServiceClient({
  name: 'report-service',
  baseUrl: config.reportServiceUrl,
  timeoutMs: config.serviceTimeoutMs,
  retries: config.serviceRetries,
  internalToken: config.internalToken,
  logger,
});

// Client riêng cho tra cứu danh bạ trên đường ĐỌC: timeout ngắn, không retry.
const identityLookup = createServiceClient({
  name: 'identity-service',
  baseUrl: config.identityServiceUrl,
  timeoutMs: config.identityLookupTimeoutMs,
  retries: 0,
  internalToken: config.internalToken,
  logger,
});

// Cache kết quả tra cứu: tươi trong memberCacheTtlMs; identity lỗi thì dùng bản cũ
// (tối đa 10 phút) thay vì suy giảm ngay.
const memberCache = new Map(); // key -> { at, value }
const STALE_MAX_MS = 10 * 60 * 1000;

// Tra 1 thành viên (null nếu không có). Lỗi kết nối (không có cache) được ném ra để
// nơi gọi quyết định (vd ẩn ghi chú nhánh B).
async function lookupMember(query) {
  const key = JSON.stringify(query);
  const hit = memberCache.get(key);
  if (hit && Date.now() - hit.at < config.memberCacheTtlMs) return hit.value;
  try {
    const value = await identityLookup.get('/internal/members/lookup', { query });
    memberCache.set(key, { at: Date.now(), value });
    return value;
  } catch (err) {
    if (err.status === 404) {
      memberCache.set(key, { at: Date.now(), value: null });
      return null;
    }
    if (hit && Date.now() - hit.at < STALE_MAX_MS) {
      logger.warn('identity-service lỗi -> dùng dữ liệu danh bạ đã lưu tạm', { error: err.message });
      return hit.value;
    }
    throw err;
  }
}

// Gửi sự kiện nghiệp vụ sang report-service (nhắc việc qua Lark). CHẠY NỀN, không
// chặn thao tác chính: report-service lỗi/không chạy thì bước vẫn lưu được (giống
// backend cũ: thông báo luôn là best-effort). Retry an toàn vì phía nhận chống gửi
// trùng bằng bảng sent_reminders.
function emitEvent(event) {
  report
    .post('/internal/events', event, { idempotent: true, retries: 2 })
    .then(() => logger.info('Đã gửi sự kiện sang report-service', { type: event.type, projectId: event.projectId }))
    .catch((err) =>
      logger.warn('Không gửi được sự kiện sang report-service (bỏ qua, không ảnh hưởng thao tác chính)', {
        type: event.type,
        projectId: event.projectId,
        error: err.message,
      }),
    );
}

module.exports = { identity, report, lookupMember, emitEvent };
