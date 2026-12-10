// Client gọi workflow-service (đồng bộ, trong saga) và report-service (sự kiện, chạy nền).
const { createServiceClient, createLogger } = require('@qlda/shared');
const config = require('./config');

const logger = createLogger(config.serviceName);

const workflow = createServiceClient({
  name: 'workflow-service',
  baseUrl: config.workflowServiceUrl,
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

// Sự kiện nghiệp vụ -> report-service (gửi tin giao việc qua Lark). Best-effort.
function emitEvent(event) {
  report
    .post('/internal/events', event, { idempotent: true, retries: 2 })
    .then(() => logger.info('Đã gửi sự kiện sang report-service', { type: event.type, projectId: event.projectId }))
    .catch((err) =>
      logger.warn('Không gửi được sự kiện sang report-service (bỏ qua)', {
        type: event.type,
        projectId: event.projectId,
        error: err.message,
      }),
    );
}

module.exports = { workflow, report, emitEvent };
