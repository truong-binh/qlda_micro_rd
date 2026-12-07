const { startServer } = require('@qlda/shared');
const config = require('./config');
const { app, logger } = require('./app');

startServer(app, { port: config.port, logger, serviceName: config.serviceName });
