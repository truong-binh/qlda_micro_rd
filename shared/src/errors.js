// Phân biệt LỖI NGHIỆP VỤ (4xx — thông báo rõ cho người dùng) và LỖI HỆ THỐNG
// (5xx — chỉ trả thông báo chung, chi tiết chỉ ghi log để không lộ thông tin nội bộ).
// Body lỗi thống nhất: { error: string, code: string, details?, requestId? }
// (giữ khoá `error` vì frontend hiện tại đọc body.error).

class AppError extends Error {
  constructor(status, message, code = 'APP_ERROR', details) {
    super(message);
    this.name = this.constructor.name;
    this.status = status;
    this.code = code;
    if (details !== undefined) this.details = details;
    this.expose = status < 500;
  }
}

class ValidationError extends AppError {
  constructor(message, details) {
    super(400, message, 'VALIDATION_ERROR', details);
  }
}
class UnauthorizedError extends AppError {
  constructor(message = 'Chưa đăng nhập') {
    super(401, message, 'UNAUTHORIZED');
  }
}
class ForbiddenError extends AppError {
  constructor(message = 'Bạn không có quyền thực hiện thao tác này') {
    super(403, message, 'FORBIDDEN');
  }
}
class NotFoundError extends AppError {
  constructor(message = 'Không tìm thấy dữ liệu') {
    super(404, message, 'NOT_FOUND');
  }
}
class ConflictError extends AppError {
  constructor(message, details) {
    super(409, message, 'CONFLICT', details);
  }
}
class TooManyRequestsError extends AppError {
  constructor(message = 'Quá nhiều yêu cầu, vui lòng thử lại sau') {
    super(429, message, 'TOO_MANY_REQUESTS');
  }
}
// Lỗi khi gọi service khác: không kết nối được / service báo đang lỗi.
class ServiceUnavailableError extends AppError {
  constructor(message = 'Dịch vụ tạm thời không khả dụng, vui lòng thử lại sau', details) {
    super(503, message, 'SERVICE_UNAVAILABLE', details);
    this.expose = true; // thông báo này an toàn để hiển thị
  }
}
class GatewayTimeoutError extends AppError {
  constructor(message = 'Dịch vụ phản hồi quá chậm, vui lòng thử lại sau', details) {
    super(504, message, 'UPSTREAM_TIMEOUT', details);
    this.expose = true;
  }
}

// Lỗi từ PostgREST/Supabase -> lỗi nghiệp vụ tương ứng (nếu nhận ra được).
function fromDbError(error, context = 'dữ liệu') {
  if (!error) return null;
  const code = String(error.code || '');
  const msg = String(error.message || '');
  if (code === '23505' || /duplicate key|unique/i.test(msg)) {
    return new ConflictError(`${context} đã tồn tại.`);
  }
  if (code === 'PGRST116') return new NotFoundError(`Không tìm thấy ${context}`);
  if (code === '23503') return new ConflictError(`${context} đang được tham chiếu, không thể thao tác`);
  if (code === '22P02' || code === '22007' || code === '22008') {
    return new ValidationError(`Giá trị không hợp lệ cho ${context}`);
  }
  if (code === '23514') return new ValidationError(`Giá trị vi phạm ràng buộc của ${context}`);
  // Không kết nối được tầng dữ liệu (PostgREST/Supabase chết, Postgres mất kết nối,
  // mạng lỗi) -> 503: lỗi HỆ THỐNG tạm thời, client có thể thử lại. Không lộ chi tiết.
  if (/^PGRST00[0-3]$/.test(code) || /fetch failed|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET|socket hang up|TimeoutError|AbortError|could not connect/i.test(msg)) {
    const unavailable = new AppError(503, 'Cơ sở dữ liệu tạm thời không khả dụng, vui lòng thử lại sau', 'DB_UNAVAILABLE');
    unavailable.expose = true;
    unavailable.cause = error;
    return unavailable;
  }
  const sys = new AppError(500, `DB error: ${msg}`, 'DB_ERROR');
  sys.cause = error;
  return sys;
}

// Ném lỗi nếu kết quả truy vấn có error (dùng sau mỗi lệnh supabase/postgrest).
function throwIfDbError(error, context) {
  if (error) throw fromDbError(error, context);
}

function notFoundHandler(req, res) {
  res.status(404).json({ error: `Không có API ${req.method} ${req.path}`, code: 'ROUTE_NOT_FOUND' });
}

// Middleware xử lý lỗi cuối cùng của Express.
function createErrorHandler(logger) {
  // eslint-disable-next-line no-unused-vars
  return function errorHandler(err, req, res, _next) {
    // Lỗi parse JSON body của express.json()
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Body JSON không hợp lệ', code: 'INVALID_JSON' });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Dữ liệu gửi lên quá lớn', code: 'PAYLOAD_TOO_LARGE' });
    }
    const status = Number(err?.status) || 500;
    const expose = err?.expose === true || (err instanceof AppError && status < 500);
    if (status >= 500) {
      logger.error('Lỗi hệ thống khi xử lý request', {
        method: req.method,
        path: req.originalUrl,
        status,
        error: { message: err?.message, code: err?.code, stack: err?.stack },
      });
    } else {
      logger.warn('Lỗi nghiệp vụ', { method: req.method, path: req.originalUrl, status, message: err?.message });
    }
    const body = {
      error: expose ? err.message : 'Lỗi hệ thống, vui lòng thử lại sau',
      code: (expose && err?.code) || (status >= 500 ? 'INTERNAL_ERROR' : 'ERROR'),
    };
    if (expose && err?.details !== undefined) body.details = err.details;
    if (req.requestId) body.requestId = req.requestId;
    res.status(status).json(body);
  };
}

module.exports = {
  AppError,
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  TooManyRequestsError,
  ServiceUnavailableError,
  GatewayTimeoutError,
  fromDbError,
  throwIfDbError,
  notFoundHandler,
  createErrorHandler,
};
