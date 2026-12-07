const { startServer } = require('@qlda/shared');
const config = require('./config');
const { app, logger } = require('./app');

logger.info('Bảng địa chỉ service', config.services);
startServer(app, { port: config.port, logger, serviceName: config.serviceName });
