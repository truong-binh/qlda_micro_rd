// BẢNG ĐỊNH TUYẾN của gateway: đường dẫn public (/api/...) -> service đích.
// Gateway chỉ định tuyến + áp chính sách chung (xác thực, khách chỉ xem); KHÔNG
// chứa logic nghiệp vụ. Đường dẫn được bỏ tiền tố /api khi chuyển tiếp
// (vd /api/projects/5 -> project-service /projects/5).
//
// Thứ tự quan trọng: luật cụ thể đứng trước luật tổng quát.
const ROUTES = [
  // Các bước của dự án thuộc workflow-service (kể cả PATCH sửa bước).
  { service: 'workflow', match: (p) => /^\/api\/projects\/[^/]+\/nodes(\/|$)/.test(p) },
  { service: 'identity', prefix: '/api/auth' },
  { service: 'identity', prefix: '/api/pic-members' },
  { service: 'project', prefix: '/api/projects' },
  { service: 'workflow', prefix: '/api/workflow' },
  { service: 'workflow', prefix: '/api/nodes' },
  { service: 'workflow', prefix: '/api/uploads', upload: true },
  { service: 'report', prefix: '/api/reminders' },
  { service: 'report', prefix: '/api/reports' },
  { service: 'chatbot', prefix: '/api/feedback' },
  // Webhook Lark: Lark gọi trực tiếp, chatbot-service tự xác minh token.
  { service: 'chatbot', prefix: '/api/lark', public: true },
];

// API không cần JWT.
const PUBLIC_ENDPOINTS = new Set([
  'POST /api/auth/request-code',
  'POST /api/auth/verify',
  'POST /api/auth/verify-lark',
  'POST /api/auth/guest',
]);

// Khách "chỉ xem" (role guest) chỉ được đọc bảng Ngày hàng về + xem phiên của mình.
const GUEST_ALLOWED = new Set(['GET /api/projects/with-nodes', 'GET /api/auth/me']);

function matchPrefix(path, prefix) {
  return path === prefix || path.startsWith(`${prefix}/`);
}

function resolveRoute(path) {
  return ROUTES.find((r) => (r.match ? r.match(path) : matchPrefix(path, r.prefix))) || null;
}

function isPublic(method, path, route) {
  return Boolean(route?.public) || PUBLIC_ENDPOINTS.has(`${method} ${path}`);
}

function guestAllowed(method, path) {
  return GUEST_ALLOWED.has(`${method} ${path}`);
}

module.exports = { ROUTES, PUBLIC_ENDPOINTS, GUEST_ALLOWED, resolveRoute, isPublic, guestAllowed, matchPrefix };
