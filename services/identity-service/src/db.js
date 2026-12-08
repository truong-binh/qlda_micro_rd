// DB của identity-service: app_users, login_codes, pic_members (không service nào khác truy cập).
const { createDbFromEnv } = require('@qlda/shared');

const db = createDbFromEnv();

module.exports = { db, getDb: () => db.getClient() };
