// DB của report-service: bảng sent_reminders (nhật ký đã gửi — chống gửi trùng).
const { createDbFromEnv } = require('@qlda/shared');

const db = createDbFromEnv();

module.exports = { db, getDb: () => db.getClient() };
