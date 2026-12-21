// HTTP client gọi giữa các service:
//  - Timeout cho MỌI lần gọi (AbortSignal.timeout).
//  - Retry CÓ GIỚI HẠN, chỉ cho thao tác idempotent (GET/PUT/DELETE, hoặc gọi
//    tường minh idempotent:true) và chỉ khi lỗi mạng / timeout / 502-503-504.
//  - Service đích không khả dụng -> ServiceUnavailableError (503); quá chậm ->
//    GatewayTimeoutError (504); service đích trả 4xx -> giữ nguyên status + thông báo.
//  - Tự gắn X-Internal-Token (nếu có) và truyền tiếp X-Request-Id.
//  - Circuit Breaker (./circuitBreaker.js): service đích lỗi kết nối/timeout liên tiếp
//    -> ngắt mạch, các lời gọi sau báo 503 NGAY thay vì chờ hết timeout; tự kiểm tra
//    /health của service đích để đóng mạch lại khi nó hoạt động trở lại.
const { getRequestId } = require('./requestContext');
const { fastFetch } = require('./network');
const { AppError, ServiceUnavailableError, GatewayTimeoutError } = require('./errors');
const { getCircuitBreaker, circuitDefaults } = require('./circuitBreaker');

const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS']);
const RETRYABLE_STATUS = new Set([502, 503, 504]);

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

class UpstreamError extends AppError {
  constructor(status, message, code, details, service) {
    super(status, message, code || 'UPSTREAM_ERROR', details);
    this.service = service;
  }
}

function buildUrl(baseUrl, path, query) {
  // Nối chuỗi (không dùng new URL(path, base)) để giữ được tiền tố path của baseUrl.
  const url = new URL(`${baseUrl.replace(/\/+$/, '')}/${String(path).replace(/^\/+/, '')}`);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === '') continue;
      url.searchParams.set(k, Array.isArray(v) ? v.join(',') : String(v));
    }
  }
  return url;
}

// Kiểm tra nhanh service đích còn sống: /health trả lời (mã nào cũng được) là sống.
function healthProbe(baseUrl, timeoutMs) {
  const url = buildUrl(baseUrl, '/health');
  return async () => {
    const res = await fastFetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    await res.arrayBuffer().catch(() => {});
    return true;
  };
}

function circuitOpenError(name) {
  const err = new ServiceUnavailableError(
    `Dịch vụ ${name} tạm thời không khả dụng (đã ngắt mạch để báo lỗi ngay, hệ thống tự thử lại)`,
    { service: name, circuit: 'OPEN' },
  );
  err.circuitOpen = true;
  return err;
}

/**
 * @param {object} opts
 * @param {false|object} [opts.circuitBreaker] false = tắt; object = tuỳ chỉnh
 *   { failureThreshold, openMs, probe } (mặc định lấy từ biến môi trường CIRCUIT_*).
 */
function createServiceClient({
  name,
  baseUrl,
  timeoutMs = 5000,
  retries = 2,
  retryDelayMs = 200,
  internalToken,
  logger,
  circuitBreaker,
}) {
  if (!baseUrl) throw new Error(`Thiếu URL cho service ${name}`);

  const cbDefaults = circuitDefaults();
  const breaker =
    circuitBreaker === false || !cbDefaults.enabled
      ? null
      : getCircuitBreaker(`${name}|${baseUrl}`, {
          name,
          trialTimeoutMs: timeoutMs + 1000,
          probe: healthProbe(baseUrl, cbDefaults.probeTimeoutMs),
          logger,
          ...(circuitBreaker || {}),
        });

  async function request(method, path, opts = {}) {
    const m = method.toUpperCase();
    const idempotent = opts.idempotent ?? IDEMPOTENT_METHODS.has(m);
    const maxAttempts = idempotent ? 1 + (opts.retries ?? retries) : 1;
    const timeout = opts.timeoutMs ?? timeoutMs;
    const url = buildUrl(baseUrl, path, opts.query);

    const headers = { Accept: 'application/json', ...(opts.headers || {}) };
    if (internalToken && !opts.skipInternalToken) headers['X-Internal-Token'] = internalToken;
    const requestId = getRequestId();
    if (requestId) headers['X-Request-Id'] = requestId;
    let body;
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.body);
    }

    let lastError;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      // Mạch đang mở (kể cả vừa mở giữa các lần thử lại) -> báo lỗi ngay, không gọi nữa.
      if (breaker && !breaker.allowRequest()) {
        logger?.warn(`Gọi ${name} bị từ chối ngay (mạch đang mở)`, { method: m, path, attempt });
        throw circuitOpenError(name);
      }
      const started = Date.now();
      try {
        const res = await fastFetch(url, { method: m, headers, body, signal: AbortSignal.timeout(timeout) });
        breaker?.onSuccess(); // service đích đã trả lời (mã nào cũng được)
        const text = await res.text();
        let data = null;
        if (text) {
          try {
            data = JSON.parse(text);
          } catch {
            data = { raw: text };
          }
        }
        if (res.ok) return data;

        if (RETRYABLE_STATUS.has(res.status) && attempt < maxAttempts) {
          logger?.warn(`Gọi ${name} lỗi ${res.status}, thử lại`, { method: m, path, attempt });
          await sleep(retryDelayMs * 2 ** (attempt - 1));
          continue;
        }
        const message = data?.error || `Dịch vụ ${name} trả lỗi ${res.status}`;
        if (res.status >= 500) {
          // Lỗi hệ thống ở service đích: báo 502/503 thay vì lộ chi tiết nội bộ.
          const status = res.status === 503 || res.status === 504 ? res.status : 502;
          const err = new UpstreamError(
            status,
            res.status === 503 || res.status === 504 ? message : `Dịch vụ ${name} đang gặp lỗi, vui lòng thử lại sau`,
            data?.code || 'UPSTREAM_ERROR',
            undefined,
            name,
          );
          err.expose = true;
          throw err;
        }
        throw new UpstreamError(res.status, message, data?.code, data?.details, name);
      } catch (err) {
        if (err instanceof AppError) throw err;
        breaker?.onFailure();
        const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
        lastError = isTimeout
          ? new GatewayTimeoutError(`Dịch vụ ${name} phản hồi quá chậm (>${timeout}ms)`, { service: name })
          : new ServiceUnavailableError(`Dịch vụ ${name} tạm thời không khả dụng`, { service: name });
        logger?.warn(`Gọi ${name} thất bại (${isTimeout ? 'timeout' : 'mất kết nối'})`, {
          method: m,
          path,
          attempt,
          maxAttempts,
          elapsedMs: Date.now() - started,
          cause: err?.cause?.code || err?.message,
        });
        if (attempt < maxAttempts) {
          await sleep(retryDelayMs * 2 ** (attempt - 1));
          continue;
        }
        throw lastError;
      }
    }
    throw lastError;
  }

  return {
    name,
    breaker,
    request,
    get: (path, opts) => request('GET', path, opts),
    post: (path, body, opts) => request('POST', path, { ...opts, body }),
    put: (path, body, opts) => request('PUT', path, { ...opts, body }),
    patch: (path, body, opts) => request('PATCH', path, { ...opts, body }),
    delete: (path, opts) => request('DELETE', path, opts),
  };
}

module.exports = { createServiceClient, UpstreamError, buildUrl };
