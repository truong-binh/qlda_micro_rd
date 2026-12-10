const { createApp, createLogger } = require('@qlda/shared');
const config = require('./config');
const { db } = require('./db');
const { isMailConfigured } = require('./mailer');
const { authRoutes } = require('./routes/authRoutes');
const { memberRoutes } = require('./routes/memberRoutes');
const { internalRoutes } = require('./routes/internalRoutes');

const logger = createLogger(config.serviceName);

const app = createApp({
  serviceName: config.serviceName,
  logger,
  healthCheck: async () => {
    const database = await db.ping('pic_members');
    return { ok: database.ok, database, mailConfigured: isMailConfigured };
  },
  mount: (a) => {
    a.use('/auth', authRoutes);
    a.use('/pic-members', memberRoutes);
    a.use('/internal', internalRoutes);
  },
});

module.exports = { app, logger };
