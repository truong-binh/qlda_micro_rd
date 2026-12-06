// Ngữ cảnh theo request (requestId) dùng AsyncLocalStorage, để logger và HTTP
// client tự gắn/truyền tiếp X-Request-Id qua các service (truy vết 1 luồng).
const { AsyncLocalStorage } = require('node:async_hooks');
const crypto = require('node:crypto');

const storage = new AsyncLocalStorage();

function getRequestId() {
  return storage.getStore()?.requestId || null;
}

function runWithRequestId(requestId, fn) {
  return storage.run({ requestId }, fn);
}

// Middleware Express: nhận X-Request-Id từ gateway (hoặc tạo mới) và trả lại header.
function requestContextMiddleware(req, res, next) {
  const incoming = String(req.headers['x-request-id'] || '').trim();
  const requestId = /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  storage.run({ requestId }, () => next());
}

module.exports = { getRequestId, runWithRequestId, requestContextMiddleware };
