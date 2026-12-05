// Xác thực & phân quyền dùng chung. JWT do identity-service ký (HS256, JWT_SECRET);
// gateway và từng service đều tự verify (phòng thủ nhiều lớp: service không tin mù
// quáng vào gateway). Gọi nội bộ giữa các service dùng header X-Internal-Token.
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { UnauthorizedError, ForbiddenError } = require('./errors');

const GUEST_MESSAGE = 'Chế độ chỉ xem: không truy cập được mục này';

function getBearerToken(req) {
  const header = String(req.headers.authorization || '');
  if (header.startsWith('Bearer ')) return header.slice(7).trim() || null;
  return null;
}

// Payload JWT -> req.user (cùng shape với backend cũ).
function userFromPayload(payload) {
  return {
    id: payload.sub,
    email: payload.email || null,
    role: payload.role,
    picName: payload.picName || null,
    leadDepts: Array.isArray(payload.leadDepts) ? payload.leadDepts : [],
    openId: payload.openId || null,
  };
}

function verifyJwt(token, secret) {
  const payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
  return userFromPayload(payload);
}

// requireAuth(secret): bắt buộc có JWT hợp lệ, gắn req.user.
function requireAuth(secret) {
  if (!secret) throw new Error('JWT_SECRET chưa được cấu hình');
  return function requireAuthMiddleware(req, _res, next) {
    const token = getBearerToken(req);
    if (!token) return next(new UnauthorizedError('Chưa đăng nhập'));
    try {
      req.user = verifyJwt(token, secret);
      req.authToken = token;
      return next();
    } catch {
      return next(new UnauthorizedError('Phiên đăng nhập không hợp lệ hoặc đã hết hạn'));
    }
  };
}

function requireManager(req, _res, next) {
  if (!req.user) return next(new UnauthorizedError());
  if (req.user.role !== 'manager') return next(new ForbiddenError('Chỉ Quản lý mới có quyền này'));
  return next();
}

function denyGuest(req, _res, next) {
  if (req.user?.role === 'guest') return next(new ForbiddenError(GUEST_MESSAGE));
  return next();
}

// Chỉ cho phép request nội bộ (service gọi service) có X-Internal-Token đúng.
function requireInternal(internalToken) {
  if (!internalToken) throw new Error('INTERNAL_SERVICE_TOKEN chưa được cấu hình');
  const expected = Buffer.from(internalToken);
  return function requireInternalMiddleware(req, _res, next) {
    const got = Buffer.from(String(req.headers['x-internal-token'] || ''));
    const ok = got.length === expected.length && crypto.timingSafeEqual(got, expected);
    // Thiếu/sai thông tin xác thực của service gọi -> 401 (chưa xác thực), không phải 403.
    if (!ok) return next(new UnauthorizedError('API nội bộ: thiếu hoặc sai X-Internal-Token'));
    return next();
  };
}

module.exports = {
  GUEST_MESSAGE,
  getBearerToken,
  userFromPayload,
  verifyJwt,
  requireAuth,
  requireManager,
  denyGuest,
  requireInternal,
};
