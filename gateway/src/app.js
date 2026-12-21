// API Gateway: đầu mối DUY NHẤT frontend gọi backend.
//  1. Gắn X-Request-Id, log truy cập, CORS.
//  2. Chặn mọi đường /internal (API nội bộ giữa các service).
//  3. Rate-limit API đăng nhập.
//  4. Xác thực JWT (trừ API public) + chính sách khách "chỉ xem".
//  5. Chuyển tiếp tới service theo bảng định tuyến (bỏ tiền tố /api), có timeout.
//  6. Service chết/chậm -> trả JSON lỗi thống nhất 503/504 (không treo, không lộ lỗi nội bộ).
//  7. Circuit Breaker cho từng service: lỗi kết nối/timeout liên tiếp -> ngắt mạch, trả
//     503 ngay thay vì giữ request tới hết timeout; tự đóng mạch khi service sống lại.
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const cors = require('cors');
const { createProxyMiddleware } = require('http-proxy-middleware');
const swaggerUi = require('swagger-ui-express');
const {
  createLogger,
  requestContextMiddleware,
  getBearerToken,
  verifyJwt,
  GUEST_MESSAGE,
  fastFetch,
  createFastHttpAgent,
  getCircuitBreaker,
  listCircuitBreakers,
  circuitDefaults,
} = require('@qlda/shared');
const config = require('./config');
const { resolveRoute, isPublic, guestAllowed } = require('./routes');
const { createRateLimiter } = require('./rateLimit');

const logger = createLogger(config.serviceName);
const SERVICE_LABEL = {
  identity: 'identity-service',
  project: 'project-service',
  workflow: 'workflow-service',
  report: 'report-service',
  chatbot: 'chatbot-service',
};

function sendError(res, status, code, error, req, extra) {
  if (res.headersSent) return;
  const body = { error, code, ...(extra || {}) };
  if (req?.requestId) body.requestId = req.requestId;
  res.status(status).json(body);
}

// ---------- Circuit Breaker cho từng service ----------
const cbDefaults = circuitDefaults();
const breakers = {};
if (cbDefaults.enabled) {
  for (const [s, target] of Object.entries(config.services)) {
    const healthUrl = `${target.replace(/\/+$/, '')}/health`;
    breakers[s] = getCircuitBreaker(`gateway->${s}`, {
      name: SERVICE_LABEL[s],
      trialTimeoutMs: config.proxyTimeoutMs + 1000,
      logger,
      // Service sống lại khi /health trả lời (mã nào cũng được), timeout ngắn.
      probe: async () => {
        const r = await fastFetch(healthUrl, { signal: AbortSignal.timeout(cbDefaults.probeTimeoutMs) });
        await r.arrayBuffer().catch(() => {});
        return true;
      },
    });
  }
}

// Lỗi tầng vận chuyển (không kết nối được / timeout) mới tính là lỗi cho breaker.
const TRANSPORT_ERRORS = new Set(['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ETIMEDOUT', 'EPIPE']);

// ---------- Proxy tới từng service ----------
// Agent dùng DNS "báo lỗi nhanh": service bị dừng -> 503 trong ~1s thay vì treo ~5s.
const upstreamAgent = createFastHttpAgent();

function createServiceProxy(service, timeoutMs) {
  const breaker = breakers[service];
  return createProxyMiddleware({
    target: config.services[service],
    agent: upstreamAgent,
    changeOrigin: true,
    xfwd: true,
    pathRewrite: (p) => p.replace(/^\/api(?=\/|$)/, '') || '/',
    on: {
      proxyReq: (proxyReq, req) => {
        proxyReq.setHeader('X-Request-Id', req.requestId);
        // Gateway tự đặt timeout để phân biệt "service chậm" (504) với "service chết" (503).
        proxyReq.setTimeout(timeoutMs, () => {
          req.gatewayTimedOut = true;
          proxyReq.destroy(new Error('upstream timeout'));
        });
      },
      proxyRes: () => breaker?.onSuccess(), // service đã trả lời (mã nào cũng được)
      error: (err, req, res) => {
        const label = SERVICE_LABEL[service];
        // Người dùng tự huỷ request thì không tính là lỗi của service.
        const clientGone = req.socket?.destroyed && !req.gatewayTimedOut;
        if (breaker && !clientGone && (req.gatewayTimedOut || TRANSPORT_ERRORS.has(err.code))) breaker.onFailure();
        if (req.gatewayTimedOut) {
          logger.warn('Service phản hồi quá chậm', { service: label, path: req.originalUrl, timeoutMs });
          return sendError(res, 504, 'UPSTREAM_TIMEOUT', `Dịch vụ ${label} phản hồi quá chậm, vui lòng thử lại sau`, req);
        }
        logger.warn('Không kết nối được service', { service: label, path: req.originalUrl, cause: err.code || err.message });
        return sendError(res, 503, 'SERVICE_UNAVAILABLE', `Dịch vụ ${label} tạm thời không khả dụng, vui lòng thử lại sau`, req);
      },
    },
  });
}

const proxies = {};
const uploadProxies = {};
for (const s of Object.keys(config.services)) {
  proxies[s] = createServiceProxy(s, config.proxyTimeoutMs);
  uploadProxies[s] = createServiceProxy(s, config.uploadTimeoutMs);
}

// ---------- Health ----------
async function checkService(name, baseUrl) {
  const started = Date.now();
  try {
    const res = await fastFetch(`${baseUrl.replace(/\/+$/, '')}/health`, {
      signal: AbortSignal.timeout(config.healthTimeoutMs),
    });
    const body = await res.json().catch(() => ({}));
    return {
      service: SERVICE_LABEL[name],
      status: res.ok ? 'UP' : 'DOWN',
      httpStatus: res.status,
      latencyMs: Date.now() - started,
      database: body.database,
      circuitBreakers: body.circuitBreakers, // mạch từ service này tới service khác
    };
  } catch (err) {
    return {
      service: SERVICE_LABEL[name],
      status: 'DOWN',
      error: err.name === 'TimeoutError' ? 'timeout' : 'unreachable',
      latencyMs: Date.now() - started,
    };
  }
}

// ---------- App ----------
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(requestContextMiddleware);

app.use((req, res, next) => {
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    if (req.path === '/health') return;
    const ms = Math.round(Number(process.hrtime.bigint() - started) / 1e6);
    const meta = { method: req.method, path: req.originalUrl.split('?')[0], status: res.statusCode, durationMs: ms, target: req.targetService };
    if (res.statusCode >= 500) logger.error('request', meta);
    else if (res.statusCode >= 400) logger.warn('request', meta);
    else logger.info('request', meta);
  });
  next();
});

app.use(
  cors({
    origin: config.corsOrigins.length ? config.corsOrigins : true,
    credentials: true,
    exposedHeaders: ['X-Request-Id', 'Idempotent-Replay'],
  }),
);

app.get('/health', (_req, res) => {
  res.json({ service: config.serviceName, status: 'UP', uptimeSeconds: Math.round(process.uptime()) });
});

// Tình trạng toàn hệ thống (gateway hỏi /health của từng service, song song, có timeout).
app.get('/health/services', async (_req, res) => {
  const results = await Promise.all(Object.entries(config.services).map(([n, url]) => checkService(n, url)));
  const allUp = results.every((r) => r.status === 'UP');
  res.status(allUp ? 200 : 503).json({
    gateway: 'UP',
    status: allUp ? 'UP' : 'DEGRADED',
    services: results,
    gatewayCircuitBreakers: listCircuitBreakers(), // mạch từ gateway tới từng service
  });
});

// Tài liệu API (OpenAPI của từng service, xem bằng Swagger UI):
//   /api-docs/                 trang chung, chọn service ở ô "Select a definition"
//   /api-docs/<tên-service>/   trang riêng của 1 service (vd /api-docs/project-service/)
//   /api-docs/specs/<tên>.yaml file OpenAPI gốc
// Mỗi trang dùng serveFiles() để có swagger-ui-init.js RIÊNG: swaggerUi.serve dùng chung 1 biến toàn cục,
// trang dựng sau sẽ ghi đè cấu hình của trang dựng trước.
const openapiDir = process.env.OPENAPI_DIR || path.resolve(__dirname, '../../docs/openapi');
if (fs.existsSync(openapiDir)) {
  app.use('/api-docs/specs', express.static(openapiDir));
  const urls = fs
    .readdirSync(openapiDir)
    .filter((f) => f.endsWith('.yaml'))
    .sort()
    .map((f) => ({ url: `/api-docs/specs/${f}`, name: f.replace('.yaml', '') }));
  for (const { url, name } of urls) {
    const opts = { swaggerOptions: { url }, customSiteTitle: `Swagger — ${name}` };
    app.use(`/api-docs/${name}`, swaggerUi.serveFiles(null, opts), swaggerUi.setup(null, opts));
  }
  const allOpts = { explorer: true, swaggerOptions: { urls }, customSiteTitle: 'Swagger — QLDA microservices' };
  app.use('/api-docs', swaggerUi.serveFiles(null, allOpts), swaggerUi.setup(null, allOpts));
}

// Không bao giờ cho bên ngoài gọi API nội bộ giữa các service.
app.use((req, res, next) => {
  if (/(^|\/)internal(\/|$)/i.test(req.path)) {
    return sendError(res, 404, 'ROUTE_NOT_FOUND', `Không có API ${req.method} ${req.path}`, req);
  }
  return next();
});

// Rate limit API đăng nhập.
const otpLimiter = createRateLimiter({ limit: config.otpRequestLimitPerMinute });
const authLimiter = createRateLimiter({ limit: config.authRateLimitPerMinute });
app.use((req, res, next) => {
  if (req.method !== 'POST' || !req.path.startsWith('/api/auth/')) return next();
  if (req.path === '/api/auth/guest') return next();
  const limiter = req.path === '/api/auth/request-code' ? otpLimiter : authLimiter;
  const r = limiter(`${req.ip}|${req.path}`);
  if (!r.allowed) {
    res.setHeader('Retry-After', String(r.retryAfterSec));
    return sendError(res, 429, 'TOO_MANY_REQUESTS', `Thao tác quá nhiều lần, thử lại sau ${r.retryAfterSec} giây`, req);
  }
  return next();
});

// Định tuyến + xác thực + chính sách khách chỉ xem.
app.use((req, res, next) => {
  const route = resolveRoute(req.path);
  if (!route) return next();
  req.targetService = SERVICE_LABEL[route.service];

  if (req.method !== 'OPTIONS' && !isPublic(req.method, req.path, route)) {
    const token = getBearerToken(req);
    if (!token) return sendError(res, 401, 'UNAUTHORIZED', 'Chưa đăng nhập', req);
    let user;
    try {
      user = verifyJwt(token, config.jwtSecret);
    } catch {
      return sendError(res, 401, 'UNAUTHORIZED', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn', req);
    }
    if (user.role === 'guest' && !guestAllowed(req.method, req.path)) {
      return sendError(res, 403, 'FORBIDDEN', GUEST_MESSAGE, req);
    }
  }
  // Mạch tới service đang mở -> báo lỗi ngay, không chuyển tiếp.
  const breaker = breakers[route.service];
  if (breaker && !breaker.allowRequest()) {
    res.set('Retry-After', String(breaker.retryAfterSec()));
    return sendError(
      res,
      503,
      'SERVICE_UNAVAILABLE',
      `Dịch vụ ${req.targetService} tạm thời không khả dụng (đã ngắt mạch để báo lỗi ngay, hệ thống tự thử lại)`,
      req,
      { circuit: 'OPEN' },
    );
  }
  const proxy = route.upload ? uploadProxies[route.service] : proxies[route.service];
  return proxy(req, res, next);
});

app.use((req, res) => sendError(res, 404, 'ROUTE_NOT_FOUND', `Không có API ${req.method} ${req.path}`, req));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  logger.error('Lỗi gateway', { error: err.message, stack: err.stack });
  sendError(res, 500, 'INTERNAL_ERROR', 'Lỗi hệ thống, vui lòng thử lại sau', req);
});

module.exports = { app, logger };
