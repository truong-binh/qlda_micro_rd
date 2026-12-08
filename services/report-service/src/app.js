const { createApp, createLogger } = require('@qlda/shared');
const config = require('./config');
const { db } = require('./db');
const { schedulerStatus } = require('./services/scheduler');
const { publicRoutes } = require('./routes/publicRoutes');
const { internalRoutes } = require('./routes/internalRoutes');

const logger = createLogger(config.serviceName);

const app = createApp({
  serviceName: config.serviceName,
  logger,
  healthCheck: async () => {
    const database = await db.ping('sent_reminders');
    return { ok: database.ok, database, scheduler: schedulerStatus() };
  },
  mount: (a) => {
    a.use('/internal', internalRoutes);
    a.use('/', publicRoutes);
  },
});

module.exports = { app, logger };
