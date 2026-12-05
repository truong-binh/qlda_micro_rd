// Logger tối giản, ghi 1 dòng JSON/log để dễ grep khi chạy nhiều container.
// Tự gắn tên service + requestId (lấy từ AsyncLocalStorage của requestContext).
const { getRequestId } = require('./requestContext');

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

function createLogger(service) {
  const minLevel = LEVELS[(process.env.LOG_LEVEL || 'info').toLowerCase()] || LEVELS.info;

  function write(level, msg, meta) {
    if (LEVELS[level] < minLevel) return;
    const entry = {
      time: new Date().toISOString(),
      level,
      service,
      msg,
    };
    const requestId = getRequestId();
    if (requestId) entry.requestId = requestId;
    if (meta !== undefined) {
      if (meta instanceof Error) entry.error = { message: meta.message, stack: meta.stack };
      else Object.assign(entry, meta);
    }
    const line = JSON.stringify(entry);
    if (level === 'error' || level === 'warn') console.error(line);
    else console.log(line);
  }

  return {
    debug: (msg, meta) => write('debug', msg, meta),
    info: (msg, meta) => write('info', msg, meta),
    warn: (msg, meta) => write('warn', msg, meta),
    error: (msg, meta) => write('error', msg, meta),
  };
}

module.exports = { createLogger };
