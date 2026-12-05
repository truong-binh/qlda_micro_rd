const { startServer } = require('@qlda/shared');
const config = require('./config');
const { app, logger } = require('./app');
const { startReminderScheduler, stopReminderScheduler } = require('./services/scheduler');

startServer(app, {
  port: config.port,
  logger,
  serviceName: config.serviceName,
  onStarted: startReminderScheduler,
  onShutdown: stopReminderScheduler,
});
