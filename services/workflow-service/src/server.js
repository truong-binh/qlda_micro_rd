const { startServer } = require('@qlda/shared');
const config = require('./config');
const { app, logger } = require('./app');
const repo = require('./services/nodeRepository');

// Đồng bộ quy trình mẫu vào master_nodes khi khởi động. DB có thể chưa sẵn sàng
// (PostgREST còn đang khởi động) -> thử lại có giới hạn, giãn cách tăng dần.
async function syncMasterNodesWithRetry(maxAttempts = 10) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await repo.ensureMasterNodes();
      logger.info('Đã đồng bộ quy trình mẫu (master_nodes)', { attempt });
      return;
    } catch (err) {
      const waitMs = Math.min(1000 * attempt, 5000);
      logger.warn('Chưa đồng bộ được master_nodes, sẽ thử lại', { attempt, waitMs, error: err.message });
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  logger.error('Không đồng bộ được master_nodes sau nhiều lần thử (sẽ thử lại khi khởi tạo bước dự án)');
}

startServer(app, {
  port: config.port,
  logger,
  serviceName: config.serviceName,
  onStarted: () => {
    syncMasterNodesWithRetry();
  },
});
