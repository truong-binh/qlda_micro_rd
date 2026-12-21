// KIỂM THỬ FRONTEND (container nginx thật): phục vụ SPA, cấu hình gọi API qua GATEWAY,
// CORS giữa origin frontend và gateway. (Unit test giao diện: frontend/src/__tests__, chạy bằng Vitest.)
const test = require('node:test');
const assert = require('node:assert/strict');
const { api, FRONTEND, GATEWAY, ENV } = require('./lib/helpers');

let bundle = '';

test('FE-01 nginx phục vụ trang chủ (index.html) của ứng dụng React', async () => {
  const r = await api('GET', '/', { base: FRONTEND, raw: true });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/html/);
  assert.match(r.body, /<div id="root">/);
  const js = r.body.match(/src="(\/assets\/index-[^"]+\.js)"/);
  assert.ok(js, 'index.html phải nhúng bundle JS');
  const b = await api('GET', js[1], { base: FRONTEND, raw: true });
  assert.equal(b.status, 200);
  assert.match(b.headers.get('cache-control') || '', /immutable/);
  bundle = b.body;
});

test('FE-07 header bảo mật: không lộ phiên bản nginx, có nosniff / chống nhúng iframe lạ', async () => {
  const r = await api('GET', '/', { base: FRONTEND, raw: true });
  assert.equal(r.headers.get('server'), 'nginx');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN');
});

test('FE-02 SPA fallback: tải thẳng đường dẫn con (/projects/1, /login) vẫn trả index.html', async () => {
  for (const p of ['/projects/1', '/login', '/pic-members']) {
    const r = await api('GET', p, { base: FRONTEND, raw: true });
    assert.equal(r.status, 200, p);
    assert.match(r.body, /<div id="root">/, p);
  }
});

test('FE-03 bundle trỏ tới API GATEWAY, không gọi trực tiếp microservice hay backend cũ', () => {
  assert.ok(bundle.length > 1000);
  // URL gateway mà bundle được build với: biến môi trường của stack đang test (vd stack riêng 8091) ưu tiên hơn .env.
  const expected = process.env.PUBLIC_GATEWAY_URL || ENV.PUBLIC_GATEWAY_URL || GATEWAY;
  assert.ok(bundle.includes(expected), `bundle phải chứa URL gateway ${expected}`);
  assert.ok(!bundle.includes('localhost:4000'), 'không còn trỏ backend monolith cũ :4000');
  for (const port of [4001, 4002, 4003, 4004, 4005]) {
    assert.ok(!bundle.includes(`:${port}`), `không gọi thẳng service cổng ${port}`);
  }
  for (const p of ['/api/auth/verify', '/api/projects', '/api/pic-members', '/api/uploads']) {
    assert.ok(bundle.includes(p), `bundle dùng đường dẫn ${p}`);
  }
});

test('FE-04 CORS: origin của frontend được gateway cho phép (preflight PATCH + Authorization)', async () => {
  const origin = FRONTEND.replace('127.0.0.1', 'localhost');
  const r = await api('OPTIONS', '/api/projects/1/nodes/A1', {
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'PATCH',
      'Access-Control-Request-Headers': 'authorization,content-type',
    },
  });
  assert.ok([200, 204].includes(r.status), `preflight ${r.status}`);
  assert.equal(r.headers.get('access-control-allow-origin'), origin);
  assert.match(r.headers.get('access-control-allow-methods') || '', /PATCH/);
});

test('FE-05 CORS: origin lạ KHÔNG được cấp quyền đọc phản hồi', async () => {
  const r = await api('GET', '/health', { headers: { Origin: 'http://evil.example.com' } });
  assert.equal(r.headers.get('access-control-allow-origin'), null);
});

test('FE-06 Swagger UI của gateway liệt kê tài liệu OpenAPI của 5 service + gateway', async () => {
  const ui = await api('GET', '/api-docs/', { raw: true });
  assert.equal(ui.status, 200);
  for (const f of ['identity-service', 'project-service', 'workflow-service', 'report-service', 'chatbot-service', 'api-gateway']) {
    const spec = await api('GET', `/api-docs/specs/${f}.yaml`, { raw: true });
    assert.equal(spec.status, 200, f);
    assert.match(spec.body, /^openapi: 3\.0\.3/m, f);
  }
});
