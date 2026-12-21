// Unit/component test API Gateway với các "service" HTTP thật chạy tạm trên cổng ngẫu nhiên.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');

const SECRET = 'gateway-test-secret-gateway-test-secret';
const received = [];

function listen(handler) {
  return new Promise((resolve) => {
    const s = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(s));
  });
}
const urlOf = (s) => `http://127.0.0.1:${s.address().port}`;

let gw;
let upstreams;
let deadPort;
let echoOf;
test.before(async () => {
  const echo = (name) => (req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      received.push({ service: name, method: req.method, url: req.url, headers: req.headers, body });
      if (req.url === '/health') return res.end(JSON.stringify({ status: 'UP' }));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ service: name, url: req.url }));
    });
  };
  echoOf = echo;
  const slow = (_req, res) => setTimeout(() => res.end('{}'), 2000);
  upstreams = {
    identity: await listen(echo('identity')),
    project: await listen(echo('project')),
    workflow: await listen(echo('workflow')),
    report: await listen(slow), // report "treo" -> kiểm tra timeout
  };
  const dead = await listen(() => {});
  const deadUrl = urlOf(dead);
  deadPort = dead.address().port;
  dead.close(); // chatbot "chết" -> kiểm tra 503

  Object.assign(process.env, {
    JWT_SECRET: SECRET,
    IDENTITY_SERVICE_URL: urlOf(upstreams.identity),
    PROJECT_SERVICE_URL: urlOf(upstreams.project),
    WORKFLOW_SERVICE_URL: urlOf(upstreams.workflow),
    REPORT_SERVICE_URL: urlOf(upstreams.report),
    CHATBOT_SERVICE_URL: deadUrl,
    GATEWAY_PROXY_TIMEOUT_MS: '300',
    GATEWAY_HEALTH_TIMEOUT_MS: '300',
    OTP_REQUEST_LIMIT_PER_MINUTE: '3',
    CIRCUIT_FAILURE_THRESHOLD: '3',
    CIRCUIT_OPEN_MS: '100',
    CIRCUIT_PROBE_TIMEOUT_MS: '200',
    LOG_LEVEL: 'error',
  });
  const { app } = require('../src/app');
  gw = await listen(app);
});
test.after(() => {
  gw?.close();
  for (const s of Object.values(upstreams || {})) {
    s.closeAllConnections();
    s.close();
  }
});

const token = (role, extra = {}) => jwt.sign({ sub: 1, role, picName: 'An', leadDepts: [], ...extra }, SECRET);
async function call(method, path, { auth, body, headers = {} } = {}) {
  const res = await fetch(urlOf(gw) + path, {
    method,
    headers: {
      ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, body: json, headers: res.headers };
}

test('GW-U01 bảng định tuyến: đúng service đích cho từng tiền tố', () => {
  const { resolveRoute } = require('../src/routes');
  const r = (p) => resolveRoute(p)?.service;
  assert.equal(r('/api/auth/verify'), 'identity');
  assert.equal(r('/api/pic-members'), 'identity');
  assert.equal(r('/api/projects'), 'project');
  assert.equal(r('/api/projects/12'), 'project');
  assert.equal(r('/api/projects/12/copy'), 'project');
  assert.equal(r('/api/projects/12/nodes'), 'workflow');
  assert.equal(r('/api/projects/12/nodes/B5'), 'workflow');
  assert.equal(r('/api/nodes'), 'workflow');
  assert.equal(r('/api/uploads'), 'workflow');
  assert.equal(r('/api/reports/summary'), 'report');
  assert.equal(r('/api/reminders/run'), 'report');
  assert.equal(r('/api/feedback'), 'chatbot');
  assert.equal(r('/api/lark/webhook'), 'chatbot');
  assert.equal(r('/api/projectsX'), undefined);
  assert.equal(r('/api/unknown'), undefined);
});

test('GW-U02 chuyển tiếp: bỏ tiền tố /api, giữ query, chuyển Authorization + X-Request-Id', async () => {
  received.length = 0;
  const t = token('PIC');
  const res = await call('GET', '/api/projects/7/nodes?x=1', { auth: t, headers: { 'X-Request-Id': 'test-req-0001' } });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { service: 'workflow', url: '/projects/7/nodes?x=1' });
  assert.equal(received[0].headers.authorization, `Bearer ${t}`);
  assert.equal(received[0].headers['x-request-id'], 'test-req-0001');
  assert.equal(res.headers.get('x-request-id'), 'test-req-0001');
});

test('GW-U03 chuyển tiếp body POST nguyên vẹn (gateway không parse/sửa body)', async () => {
  received.length = 0;
  const body = { code: 'RD-1', name: 'Gel bôi trơn — thử nghiệm', type: 'Mới', start_date: '2026-12-01' };
  const res = await call('POST', '/api/projects', { auth: token('manager'), body });
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(received[0].body), body);
});

test('GW-U04 API cần đăng nhập: thiếu token / token sai / hết hạn -> 401, không tới service', async () => {
  received.length = 0;
  assert.equal((await call('GET', '/api/projects')).status, 401);
  assert.equal((await call('GET', '/api/projects', { auth: 'abc.def.ghi' })).status, 401);
  const expired = jwt.sign({ sub: 1, role: 'PIC', exp: Math.floor(Date.now() / 1000) - 5 }, SECRET);
  const r = await call('GET', '/api/projects', { auth: expired });
  assert.equal(r.status, 401);
  assert.equal(r.body.code, 'UNAUTHORIZED');
  const forged = jwt.sign({ sub: 1, role: 'manager' }, 'khoa-gia-mao');
  assert.equal((await call('GET', '/api/projects', { auth: forged })).status, 401);
  assert.equal(received.length, 0);
});

test('GW-U05 API public (đăng nhập) không cần token', async () => {
  const r = await call('POST', '/api/auth/guest');
  assert.equal(r.status, 200);
  assert.equal(r.body.service, 'identity');
});

test('GW-U06 khách chỉ xem: chỉ được GET /api/projects/with-nodes và /api/auth/me', async () => {
  const g = token('guest');
  assert.equal((await call('GET', '/api/projects/with-nodes', { auth: g })).status, 200);
  assert.equal((await call('GET', '/api/auth/me', { auth: g })).status, 200);
  const denied = await call('GET', '/api/projects', { auth: g });
  assert.equal(denied.status, 403);
  assert.equal(denied.body.code, 'FORBIDDEN');
  assert.equal((await call('PATCH', '/api/projects/1/nodes/A1', { auth: g, body: { status: 'Đã xong' } })).status, 403);
  assert.equal((await call('GET', '/api/pic-members', { auth: g })).status, 403);
});

test('GW-U07 chặn mọi đường /internal từ bên ngoài (kể cả có token)', async () => {
  received.length = 0;
  for (const p of ['/internal/projects', '/api/internal/members', '/api/projects/internal/x', '/INTERNAL/x']) {
    const r = await call('GET', p, { auth: token('manager') });
    assert.equal(r.status, 404, p);
  }
  assert.equal(received.length, 0);
});

test('GW-U08 service treo -> gateway trả 504 UPSTREAM_TIMEOUT đúng hạn (không treo client)', async () => {
  const started = Date.now();
  const r = await call('GET', '/api/reports/summary', { auth: token('manager') });
  assert.equal(r.status, 504);
  assert.equal(r.body.code, 'UPSTREAM_TIMEOUT');
  assert.match(r.body.error, /report-service/);
  assert.ok(Date.now() - started < 1500);
});

test('GW-U09 service chết -> 503 SERVICE_UNAVAILABLE, thông báo không lộ địa chỉ nội bộ', async () => {
  const r = await call('GET', '/api/feedback', { auth: token('manager') });
  assert.equal(r.status, 503);
  assert.equal(r.body.code, 'SERVICE_UNAVAILABLE');
  assert.doesNotMatch(JSON.stringify(r.body), /127\.0\.0\.1|ECONNREFUSED/);
});

test('GW-U10 route không tồn tại -> 404 JSON thống nhất', async () => {
  const r = await call('GET', '/api/khong-co', { auth: token('manager') });
  assert.equal(r.status, 404);
  assert.equal(r.body.code, 'ROUTE_NOT_FOUND');
});

test('GW-U11 rate limit gửi OTP: vượt ngưỡng/phút -> 429 + Retry-After', async () => {
  const statuses = [];
  for (let i = 0; i < 5; i++) statuses.push((await call('POST', '/api/auth/request-code', { body: { email: 'a@b.c' } })).status);
  assert.deepEqual(statuses.slice(0, 3), [200, 200, 200]);
  assert.equal(statuses[3], 429);
  const r = await call('POST', '/api/auth/request-code', { body: { email: 'a@b.c' } });
  assert.ok(Number(r.headers.get('retry-after')) > 0);
});

test('GW-U12 /health/services: tổng hợp tình trạng, có service DOWN -> 503 DEGRADED', async () => {
  const r = await call('GET', '/health/services');
  assert.equal(r.status, 503);
  assert.equal(r.body.status, 'DEGRADED');
  const by = Object.fromEntries(r.body.services.map((s) => [s.service, s.status]));
  assert.equal(by['identity-service'], 'UP');
  assert.equal(by['chatbot-service'], 'DOWN');
  assert.equal(by['report-service'], 'DOWN'); // treo quá healthTimeout
});

test('GW-U13 Swagger: mỗi service có trang riêng /api-docs/<service>/, trang chung liệt kê đủ service', async () => {
  const base = urlOf(gw);
  // Không có dấu "/" cuối -> chuyển hướng để tài nguyên tương đối (./swagger-ui-init.js) nạp đúng trang.
  const redir = await fetch(`${base}/api-docs/project-service`, { redirect: 'manual' });
  assert.equal(redir.status, 301);
  assert.match(redir.headers.get('location') || '', /\/api-docs\/project-service\/$/);

  const page = await call('GET', '/api-docs/project-service/');
  assert.equal(page.status, 200);
  assert.match(page.body, /Swagger — project-service/);

  const services = ['api-gateway', 'identity-service', 'project-service', 'workflow-service', 'report-service', 'chatbot-service'];
  for (const s of services) {
    const init = await call('GET', `/api-docs/${s}/swagger-ui-init.js`);
    assert.equal(init.status, 200, s);
    assert.ok(init.body.includes(`/api-docs/specs/${s}.yaml`), `${s}: init trỏ đúng file OpenAPI`);
    const others = services.filter((o) => o !== s);
    assert.ok(others.every((o) => !init.body.includes(`/api-docs/specs/${o}.yaml`)), `${s}: không lẫn spec service khác`);
  }

  const all = await call('GET', '/api-docs/swagger-ui-init.js');
  for (const s of services) assert.ok(all.body.includes(`/api-docs/specs/${s}.yaml`), `trang chung có ${s}`);
});

test('GW-U14 Circuit Breaker: service TREO lỗi timeout liên tiếp -> ngắt mạch, các request sau trả 503 ngay (không chờ timeout)', async () => {
  const auth = token('manager');
  let opened = 0;
  for (let i = 1; i <= 5 && !opened; i++) {
    const r = await call('GET', '/api/reports/summary', { auth });
    if (r.body.circuit === 'OPEN') opened = i;
    else assert.equal(r.status, 504);
  }
  assert.ok(opened > 0 && opened <= 3, `phải ngắt mạch sau tối đa 3 lỗi (GW-U08 đã tính 1), mở ở lần ${opened}`);
  const t0 = Date.now();
  const r = await call('GET', '/api/reports/summary', { auth });
  assert.equal(r.status, 503);
  assert.equal(r.body.code, 'SERVICE_UNAVAILABLE');
  assert.equal(r.body.circuit, 'OPEN');
  assert.match(r.body.error, /report-service.*ngắt mạch/);
  assert.ok(Number(r.headers.get('retry-after')) >= 1);
  assert.ok(Date.now() - t0 < 200, `phải trả lỗi ngay thay vì chờ timeout 300ms, mất ${Date.now() - t0}ms`);
  const h = await call('GET', '/health/services');
  const cb = h.body.gatewayCircuitBreakers.find((x) => x.target === 'report-service');
  assert.equal(cb.state, 'OPEN');
  assert.ok(cb.rejected >= 1);
});

test('GW-U15 Circuit Breaker: service CHẾT -> ngắt mạch; sống lại -> tự đóng mạch, request đi qua bình thường', async () => {
  const auth = token('manager');
  for (let i = 0; i < 3; i++) await call('GET', '/api/feedback', { auth });
  let h = await call('GET', '/health/services');
  assert.equal(h.body.gatewayCircuitBreakers.find((x) => x.target === 'chatbot-service').state, 'OPEN');
  const blocked = await call('GET', '/api/feedback', { auth });
  assert.equal(blocked.body.circuit, 'OPEN');
  // chatbot sống lại trên đúng cổng cũ
  upstreams.chatbot = await new Promise((resolve) => {
    const s = http.createServer(echoOf('chatbot')).listen(deadPort, '127.0.0.1', () => resolve(s));
  });
  const t0 = Date.now();
  let r;
  do {
    await new Promise((res) => setTimeout(res, 50));
    r = await call('GET', '/api/feedback', { auth });
  } while (r.status !== 200 && Date.now() - t0 < 3000);
  assert.equal(r.status, 200, 'phải tự phục hồi khi service sống lại');
  assert.equal(r.body.service, 'chatbot');
  h = await call('GET', '/health/services');
  assert.equal(h.body.gatewayCircuitBreakers.find((x) => x.target === 'chatbot-service').state, 'CLOSED');
});
