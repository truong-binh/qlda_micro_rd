// DB của chatbot-service: chat_history, chatbot_feedback, chatbot_suggestions.
const { createDbFromEnv } = require('@qlda/shared');

const db = createDbFromEnv();

module.exports = { db, getDb: () => db.getClient() };
