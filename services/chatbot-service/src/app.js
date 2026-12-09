const { createApp, createLogger, asyncHandler } = require('@qlda/shared');
const { isLarkConfigured } = require('@qlda/shared/src/lark/larkClient');
const config = require('./config');
const { db } = require('./db');
const { isLlmConfigured, provider: llmProvider } = require('./chatbot/agent');
const { larkWebhook } = require('./lark/larkController');
const { feedbackRoutes } = require('./routes/feedbackRoutes');

const logger = createLogger(config.serviceName);

const app = createApp({
  serviceName: config.serviceName,
  logger,
  healthCheck: async () => {
    const database = await db.ping('chatbot_feedback');
    return { ok: database.ok, database, larkConfigured: isLarkConfigured, llmProvider, llmConfigured: isLlmConfigured };
  },
  mount: (a) => {
    // Webhook Lark: Lark gọi trực tiếp (không JWT) — tự xác minh bằng LARK_VERIFY_TOKEN.
    a.post('/lark/webhook', asyncHandler(larkWebhook));
    a.use('/feedback', feedbackRoutes);
  },
});

module.exports = { app, logger };
