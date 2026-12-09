const { createApp, createLogger } = require('@qlda/shared');
const config = require('./config');
const repo = require('./services/projectRepository');
const { projectRoutes } = require('./routes/projectRoutes');
const { internalRoutes } = require('./routes/internalRoutes');

const logger = createLogger(config.serviceName);

const app = createApp({
  serviceName: config.serviceName,
  logger,
  healthCheck: async () => {
    const database = await repo.db.ping('projects');
    return { ok: database.ok, database };
  },
  mount: (a) => {
    a.use('/projects', projectRoutes);
    a.use('/internal', internalRoutes);
  },
});

module.exports = { app, logger };
