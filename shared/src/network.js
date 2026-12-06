// Kết nối mạng "báo lỗi nhanh" giữa các service.
//
// Vấn đề đo được khi kiểm thử lỗi: container bị DỪNG thì tên DNS của nó biến mất,
// DNS nội bộ Docker chuyển câu hỏi ra DNS bên ngoài và phải đợi ~5 giây mới trả
// EAI_AGAIN. Hệ quả: gọi tới service đã chết bị TREO 5s mỗi lần thử, khách nhận 504
// thay vì 503 và các tầng phía trên hết timeout dây chuyền.
//
// Giải pháp: DNS lookup có TIMEOUT (mặc định 1s — tên service đang chạy phân giải
// mất ~2ms) + bộ nhớ đệm KẾT QUẢ LỖI ngắn hạn (không dồn hàng loạt lookup treo vào
// threadpool của libuv). Dùng chung cho: HTTP client giữa service, DB client
// (PostgREST/Supabase), health check và proxy của gateway.
const dns = require('node:dns');
const http = require('node:http');
const { Agent, fetch: undiciFetch } = require('undici');

const LOOKUP_TIMEOUT_MS = Number(process.env.DNS_LOOKUP_TIMEOUT_MS || 1000);
const NEGATIVE_TTL_MS = Number(process.env.DNS_NEGATIVE_TTL_MS || 2000);
const failedUntil = new Map(); // hostname -> thời điểm hết hạn bộ đệm lỗi

function dnsError(hostname, code, message) {
  const err = new Error(message || `Không phân giải được ${hostname}`);
  err.code = code;
  err.hostname = hostname;
  return err;
}

// Cùng chữ ký với dns.lookup(hostname, options, callback) — dùng được cho net/http/undici.
function fastLookup(hostname, options, callback) {
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  const until = failedUntil.get(hostname);
  if (until && until > Date.now()) {
    process.nextTick(() => callback(dnsError(hostname, 'EAI_AGAIN', `${hostname} vừa không phân giải được (bộ đệm lỗi)`)));
    return;
  }
  let done = false;
  const timer = setTimeout(() => {
    if (done) return;
    done = true;
    failedUntil.set(hostname, Date.now() + NEGATIVE_TTL_MS);
    callback(dnsError(hostname, 'EAI_AGAIN', `DNS timeout (${LOOKUP_TIMEOUT_MS}ms) khi phân giải ${hostname}`));
  }, LOOKUP_TIMEOUT_MS);
  dns.lookup(hostname, options, (err, ...rest) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    if (err) failedUntil.set(hostname, Date.now() + NEGATIVE_TTL_MS);
    else failedUntil.delete(hostname);
    callback(err, ...rest);
  });
}

// Dispatcher cho fetch: DNS nhanh + timeout kết nối TCP.
const dispatcher = new Agent({
  connect: { lookup: fastLookup, timeout: Number(process.env.CONNECT_TIMEOUT_MS || 3000) },
  keepAliveTimeout: 10_000,
});

const DEFAULT_REQUEST_TIMEOUT_MS = Number(process.env.DB_REQUEST_TIMEOUT_MS || 10_000);

// fetch dùng dispatcher trên. Nếu nơi gọi không truyền signal thì tự gắn timeout
// (vd thư viện PostgREST không tự đặt timeout cho truy vấn DB).
function fastFetch(input, init = {}) {
  const opts = { ...init, dispatcher };
  if (!opts.signal) opts.signal = AbortSignal.timeout(DEFAULT_REQUEST_TIMEOUT_MS);
  return undiciFetch(input, opts);
}

// http.Agent cho proxy của gateway (http-proxy dùng module http, không dùng fetch).
function createFastHttpAgent() {
  return new http.Agent({ keepAlive: true, lookup: fastLookup });
}

module.exports = { fastLookup, fastFetch, createFastHttpAgent, dispatcher };
