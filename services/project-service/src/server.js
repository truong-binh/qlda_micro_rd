const { startServer } = require('@qlda/shared');
const config = require('./config');
const { app, logger } = require('./app');
const { reconcileOrphanNodes } = require('./services/projectService');

let timer = null;
function scheduleReconcile() {
  if (!config.reconcileIntervalMs) return;
  const run = () =>
    reconcileOrphanNodes().catch((err) => logger.warn('Đối soát bước mồ côi lỗi (thử lại chu kỳ sau)', { error: err.message }));
  // Lần đầu sau 1 phút (đợi các service khác sẵn sàng), sau đó theo chu kỳ.
  timer = setTimeout(function tick() {
    run().finally(() => {
      timer = setTimeout(tick, config.reconcileIntervalMs);
    });
  }, 60_000);
  timer.unref();
}

startServer(app, {
  port: config.port,
  logger,
  serviceName: config.serviceName,
  onStarted: scheduleReconcile,
  onShutdown: () => clearTimeout(timer),
});
