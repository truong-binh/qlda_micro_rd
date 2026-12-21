// Khung Express chuẩn cho mọi service: requestId, CORS, JSON body, log truy cập,
// /health, 404 + xử lý lỗi thống nhất. Service chỉ việc gắn router nghiệp vụ.
const express = require('express');
const cors = require('cors');
const { requestContextMiddleware } = require('./requestContext');
const { notFoundHandler, createErrorHandler } = require('./errors');
const { listCircuitBreakers } = require('./circuitBreaker');

function accessLog(logger) {
  return function accessLogMiddleware(req, res, next) {
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      if (req.path === '/health') return; // healthcheck chạy liên tục -> không log
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      const meta = {
        method: req.method,
        path: req.originalUrl.split('?')[0],
        status: res.statusCode,
        durationMs: Math.round(ms),
      };
      if (res.statusCode >= 500) logger.error('request', meta);
      else if (res.statusCode >= 400) logger.warn('request', meta);
      else logger.info('request', meta);
    });
    next();
  };
}

/**
 * @param {object} opts
 * @param {string} opts.serviceName
 * @param {object} opts.logger
 * @param {() => Promise<object>} [opts.healthCheck] trả { ok, ...chi tiết }
 * @param {(app: import('express').Express) => void} opts.mount gắn các router
 * @param {string} [opts.jsonLimit]
 */
function createApp({ serviceName, logger, healthCheck, mount, jsonLimit = '2mb' }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(requestContextMiddleware);
  app.use(accessLog(logger));
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: jsonLimit }));

  app.get('/health', async (_req, res) => {
    const startedAt = process.uptime();
    let details = { ok: true };
    try {
      if (healthCheck) details = await healthCheck();
    } catch (err) {
      details = { ok: false, error: err.message };
    }
    const circuits = listCircuitBreakers();
    res.status(details.ok ? 200 : 503).json({
      service: serviceName,
      status: details.ok ? 'UP' : 'DOWN',
      uptimeSeconds: Math.round(startedAt),
      ...details,
      // Trạng thái ngắt mạch của các lời gọi TỪ service này tới service khác.
      ...(circuits.length ? { circuitBreakers: circuits } : {}),
    });
  });

  mount(app);

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}

// Chạy server + tắt êm (graceful shutdown) khi nhận SIGTERM/SIGINT từ Docker.
function startServer(app, { port, logger, serviceName, onStarted, onShutdown }) {
  const server = app.listen(port, () => {
    logger.info(`${serviceName} đang lắng nghe cổng ${port}`);
    if (onStarted) onStarted();
  });
  const shutdown = (signal) => {
    logger.info(`Nhận ${signal}, đang tắt ${serviceName}...`);
    if (onShutdown) {
      try {
        onShutdown();
      } catch (err) {
        logger.error('Lỗi khi dọn dẹp trước khi tắt', err);
      }
    }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    logger.error('unhandledRejection', reason instanceof Error ? reason : { reason: String(reason) });
  });
  return server;
}

module.exports = { createApp, startServer };
