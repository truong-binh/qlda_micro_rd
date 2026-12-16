// Unit test HTTP client giữa các service: timeout, retry có giới hạn, ánh xạ lỗi.
// Dùng HTTP server thật trên cổng ngẫu nhiên (không mock fetch).
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createServiceClient } = require('../src/httpClient');
const { runWithRequestId } = require('../src/requestContext');

function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}
const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

test('HC-U01 GET thành công, gắn X-Internal-Token và X-Request-Id', async () => {
  let seen;
  const { server, url } = await startServer((req, res) => {
    seen = req.headers;
    json(res, 200, { ok: true });
  });
  try {
    const c = createServiceClient({ name: 'svc', baseUrl: url, internalToken: 'secret-token' });
    const data = await runWithRequestId('req-12345678', () => c.get('/x'));
    assert.deepEqual(data, { ok: true });
    assert.equal(seen['x-internal-token'], 'secret-token');
    assert.equal(seen['x-request-id'], 'req-12345678');
  } finally {
    server.close();
  }
});

test('HC-U02 GET gặp 503 -> retry có giới hạn rồi thành công', async () => {
  let calls = 0;
  const { server, url } = await startServer((_req, res) => {
    calls += 1;
    if (calls < 3) return json(res, 503, { error: 'busy' });
    return json(res, 200, { ok: calls });
  });
  try {
    const c = createServiceClient({ name: 'svc', baseUrl: url, retries: 2, retryDelayMs: 10 });
    assert.deepEqual(await c.get('/x'), { ok: 3 });
    assert.equal(calls, 3);
  } finally {
    server.close();
  }
});

test('HC-U03 POST (không idempotent) KHÔNG retry khi lỗi 503', async () => {
  let calls = 0;
  const { server, url } = await startServer((_req, res) => {
    calls += 1;
    json(res, 503, { error: 'busy' });
  });
  try {
    const c = createServiceClient({ name: 'svc', baseUrl: url, retries: 3, retryDelayMs: 10 });
    await assert.rejects(c.post('/x', { a: 1 }), { status: 503 });
    assert.equal(calls, 1);
  } finally {
    server.close();
  }
});

test('HC-U04 POST đánh dấu idempotent:true thì được retry', async () => {
  let calls = 0;
  const { server, url } = await startServer((_req, res) => {
    calls += 1;
    if (calls === 1) return json(res, 502, { error: 'bad gateway' });
    return json(res, 200, { ok: true });
  });
  try {
    const c = createServiceClient({ name: 'svc', baseUrl: url, retries: 1, retryDelayMs: 10 });
    assert.deepEqual(await c.post('/x', {}, { idempotent: true }), { ok: true });
    assert.equal(calls, 2);
  } finally {
    server.close();
  }
});

test('HC-U05 service chậm -> 504 GatewayTimeout sau đúng số lần thử', async () => {
  let calls = 0;
  const { server, url } = await startServer((_req, res) => {
    calls += 1;
    setTimeout(() => json(res, 200, { late: true }), 500);
  });
  try {
    const c = createServiceClient({ name: 'slow-svc', baseUrl: url, timeoutMs: 100, retries: 1, retryDelayMs: 10 });
    const started = Date.now();
    await assert.rejects(c.get('/x'), (err) => {
      assert.equal(err.status, 504);
      assert.match(err.message, /slow-svc/);
      return true;
    });
    assert.equal(calls, 2);
    assert.ok(Date.now() - started < 1000, 'không được chờ hết 500ms mỗi lần');
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test('HC-U06 service không chạy -> 503 ServiceUnavailable (không treo)', async () => {
  const { server, url } = await startServer(() => {});
  server.close(); // cổng đã đóng
  const c = createServiceClient({ name: 'down-svc', baseUrl: url, retries: 1, retryDelayMs: 10 });
  await assert.rejects(c.get('/x'), (err) => {
    assert.equal(err.status, 503);
    assert.equal(err.code, 'SERVICE_UNAVAILABLE');
    return true;
  });
});

test('HC-U07 lỗi nghiệp vụ 4xx của service đích được giữ nguyên status/thông báo, không retry', async () => {
  let calls = 0;
  const { server, url } = await startServer((_req, res) => {
    calls += 1;
    json(res, 409, { error: 'Bước phụ thuộc chưa xong', code: 'CONFLICT' });
  });
  try {
    const c = createServiceClient({ name: 'svc', baseUrl: url, retries: 3, retryDelayMs: 10 });
    await assert.rejects(c.get('/x'), { status: 409, message: 'Bước phụ thuộc chưa xong', code: 'CONFLICT' });
    assert.equal(calls, 1);
  } finally {
    server.close();
  }
});

test('HC-U08 lỗi 500 của service đích bị che thành 502 (không lộ chi tiết nội bộ)', async () => {
  const { server, url } = await startServer((_req, res) => json(res, 500, { error: 'relation "x" does not exist' }));
  try {
    const c = createServiceClient({ name: 'svc', baseUrl: url, retries: 0 });
    await assert.rejects(c.get('/x'), (err) => {
      assert.equal(err.status, 502);
      assert.doesNotMatch(err.message, /relation/);
      return true;
    });
  } finally {
    server.close();
  }
});

test('HC-U09 tên host không phân giải được (container đã dừng) -> 503 nhanh nhờ DNS timeout, không treo 5s', async () => {
  const c = createServiceClient({ name: 'ghost-svc', baseUrl: 'http://khong-ton-tai.invalid:4999', retries: 1, retryDelayMs: 10, timeoutMs: 5000 });
  const started = Date.now();
  await assert.rejects(c.get('/x'), { status: 503 });
  assert.ok(Date.now() - started < 3000, `mất ${Date.now() - started}ms`);
});

test('HC-U10 fastLookup: timeout DNS + bộ đệm lỗi -> lần gọi kế tiếp báo lỗi ngay', async () => {
  const { fastLookup } = require('../src/network');
  const dns = require('node:dns');
  const original = dns.lookup;
  dns.lookup = () => {}; // giả lập DNS treo (không bao giờ trả lời)
  try {
    const t0 = Date.now();
    const e1 = await new Promise((r) => fastLookup('treo.local', {}, (err) => r(err)));
    assert.equal(e1.code, 'EAI_AGAIN');
    assert.ok(Date.now() - t0 < 1500);
    const t1 = Date.now();
    const e2 = await new Promise((r) => fastLookup('treo.local', {}, (err) => r(err)));
    assert.equal(e2.code, 'EAI_AGAIN');
    assert.ok(Date.now() - t1 < 50, 'lần 2 phải trả lỗi ngay từ bộ đệm');
  } finally {
    dns.lookup = original;
  }
});
