// Chống xử lý trùng lặp cho thao tác GHI quan trọng (tạo/nhân bản dự án).
// Client gửi header `Idempotency-Key` (UUID). Cùng key + cùng người dùng + cùng
// route trong TTL -> trả lại ĐÚNG kết quả lần trước, không tạo bản ghi thứ hai.
// Request trùng key đang xử lý dở -> 409.
// Lưu ý: kho lưu trong bộ nhớ tiến trình (đủ cho 1 instance/service). Chạy nhiều
// instance thì cần chuyển sang Redis/DB — ghi rõ trong tài liệu kiến trúc.
const { ConflictError, ValidationError } = require('./errors');

function createIdempotencyMiddleware({ ttlMs = 24 * 60 * 60 * 1000, maxEntries = 5000 } = {}) {
  const store = new Map(); // key -> { state: 'pending'|'done', status, body, at }

  function cleanup() {
    const now = Date.now();
    for (const [k, v] of store) {
      if (now - v.at > ttlMs) store.delete(k);
    }
    while (store.size > maxEntries) store.delete(store.keys().next().value);
  }

  return function idempotency(req, res, next) {
    const raw = req.headers['idempotency-key'];
    if (!raw) return next(); // không bắt buộc — tương thích frontend cũ
    const key = String(raw).trim();
    if (!/^[\w-]{8,128}$/.test(key)) {
      return next(new ValidationError('Idempotency-Key không hợp lệ (8-128 ký tự chữ/số/-/_)'));
    }
    cleanup();
    const scoped = `${req.user?.id ?? 'anon'}|${req.method}|${req.baseUrl}${req.path}|${key}`;
    const existing = store.get(scoped);
    if (existing) {
      if (existing.state === 'pending') {
        return next(new ConflictError('Yêu cầu với Idempotency-Key này đang được xử lý'));
      }
      res.setHeader('Idempotent-Replay', 'true');
      return res.status(existing.status).json(existing.body);
    }
    store.set(scoped, { state: 'pending', at: Date.now() });

    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode < 500) {
        store.set(scoped, { state: 'done', status: res.statusCode, body, at: Date.now() });
      } else {
        store.delete(scoped); // lỗi hệ thống -> cho phép thử lại với cùng key
      }
      return originalJson(body);
    };
    res.on('close', () => {
      const cur = store.get(scoped);
      if (cur && cur.state === 'pending') store.delete(scoped);
    });
    return next();
  };
}

module.exports = { createIdempotencyMiddleware };
