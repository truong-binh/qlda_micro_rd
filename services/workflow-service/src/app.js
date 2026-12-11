const { createApp, createLogger } = require('@qlda/shared');
const config = require('./config');
const repo = require('./services/nodeRepository');
const { isCloudinaryConfigured } = require('./services/attachmentService');
const { publicRoutes } = require('./routes/publicRoutes');
const { internalRoutes } = require('./routes/internalRoutes');

const logger = createLogger(config.serviceName);

const app = createApp({
  serviceName: config.serviceName,
  logger,
  healthCheck: async () => {
    const database = await repo.db.ping('master_nodes');
    return { ok: database.ok, database, cloudinaryConfigured: isCloudinaryConfigured };
  },
  mount: (a) => {
    a.use('/internal', internalRoutes);
    a.use('/', publicRoutes);
  },
});

module.exports = { app, logger };
