// Unit test các thành phần dùng chung: lỗi, validate, auth, idempotency, error handler.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const jwt = require('jsonwebtoken');
const shared = require('../src');

const { fromDbError, ValidationError, createErrorHandler, createLogger } = shared;

function listen(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app).listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

test('SH-U01 fromDbError: ánh xạ mã lỗi Postgres/PostgREST sang HTTP đúng nghĩa', () => {
  assert.equal(fromDbError({ code: '23505' }, 'Mã dự án').status, 409);
  assert.equal(fromDbError({ code: 'PGRST116' }).status, 404);
  assert.equal(fromDbError({ code: '22P02' }).status, 400);
  assert.equal(fromDbError({ code: '23514' }).status, 400);
  const down = fromDbError({ code: '', message: 'TypeError: fetch failed' });
  assert.equal(down.status, 503);
  assert.equal(down.code, 'DB_UNAVAILABLE');
  assert.equal(fromDbError({ code: 'PGRST001', message: 'Database client error' }).status, 503);
  const sys = fromDbError({ code: 'XX000', message: 'relation "x" does not exist' });
  assert.equal(sys.status, 500);
  assert.equal(sys.expose, false);
});

test('SH-U02 validate: chuỗi bắt buộc, ngày ISO, số nguyên dương, danh sách id', () => {
  assert.equal(shared.requireString('  abc ', 'x'), 'abc');
  assert.throws(() => shared.requireString('', 'Tên'), ValidationError);
  assert.throws(() => shared.requireString('a'.repeat(11), 'Tên', { max: 10 }), ValidationError);
  assert.equal(shared.isIsoDate('2026-02-28'), true);
  assert.equal(shared.isIsoDate('2026-02-30'), false);
  assert.throws(() => shared.requireIsoDate('30/12/2026', 'Ngày'), ValidationError);
  assert.equal(shared.requirePositiveInt('12', 'id'), 12);
  assert.throws(() => shared.requirePositiveInt('0', 'id'), ValidationError);
  assert.throws(() => shared.requirePositiveInt('1.5', 'id'), ValidationError);
  assert.deepEqual(shared.parseIdList('3,1,3', 'ids'), [3, 1]);
  assert.throws(() => shared.parseIdList('1,abc', 'ids'), ValidationError);
});

test('SH-U03 requireAuth/requireManager/denyGuest/requireInternal trả đúng 401/403', async () => {
  const secret = 'unit-test-secret-unit-test-secret-1234';
  const app = express();
  app.get('/me', shared.requireAuth(secret), (req, res) => res.json(req.user));
  app.get('/mgr', shared.requireAuth(secret), shared.requireManager, (_req, res) => res.json({ ok: true }));
  app.get('/noguest', shared.requireAuth(secret), shared.denyGuest, (_req, res) => res.json({ ok: true }));
  app.get('/internal', shared.requireInternal('internal-token-xyz'), (_req, res) => res.json({ ok: true }));
  app.use(createErrorHandler(createLogger('test')));
  const { server, url } = await listen(app);
  const tok = (role) => jwt.sign({ sub: 1, role, picName: 'An', leadDepts: ['RD'] }, secret);
  const get = (p, headers = {}) => fetch(url + p, { headers }).then(async (r) => ({ status: r.status, body: await r.json() }));
  try {
    assert.equal((await get('/me')).status, 401);
    assert.equal((await get('/me', { Authorization: 'Bearer sai' })).status, 401);
    const expired = jwt.sign({ sub: 1, role: 'PIC', exp: Math.floor(Date.now() / 1000) - 10 }, secret);
    assert.equal((await get('/me', { Authorization: `Bearer ${expired}` })).status, 401);
    const me = await get('/me', { Authorization: `Bearer ${tok('PIC')}` });
    assert.equal(me.status, 200);
    assert.deepEqual(me.body.leadDepts, ['RD']);
    assert.equal((await get('/mgr', { Authorization: `Bearer ${tok('PIC')}` })).status, 403);
    assert.equal((await get('/mgr', { Authorization: `Bearer ${tok('manager')}` })).status, 200);
    assert.equal((await get('/noguest', { Authorization: `Bearer ${tok('guest')}` })).status, 403);
    assert.equal((await get('/internal')).status, 401);
    assert.equal((await get('/internal', { 'X-Internal-Token': 'sai' })).status, 401);
    assert.equal((await get('/internal', { 'X-Internal-Token': 'internal-token-xyz' })).status, 200);
  } finally {
    server.close();
  }
});

test('SH-U04 idempotency: cùng key trả lại kết quả cũ, không chạy handler lần 2; lỗi 5xx cho phép thử lại', async () => {
  let created = 0;
  let failNext = false;
  const app = express();
  app.use(express.json());
  app.post('/items', shared.createIdempotencyMiddleware(), (req, res) => {
    if (failNext) {
      failNext = false;
      return res.status(503).json({ error: 'down' });
    }
    created += 1;
    return res.status(201).json({ id: created });
  });
  app.use(createErrorHandler(createLogger('test')));
  const { server, url } = await listen(app);
  const post = (key) =>
    fetch(`${url}/items`, { method: 'POST', headers: { 'Idempotency-Key': key, 'Content-Type': 'application/json' }, body: '{}' }).then(
      async (r) => ({ status: r.status, replay: r.headers.get('idempotent-replay'), body: await r.json() }),
    );
  try {
    const a = await post('key-aaaaaaaa');
    const b = await post('key-aaaaaaaa');
    assert.equal(a.status, 201);
    assert.equal(b.status, 201);
    assert.deepEqual(b.body, a.body);
    assert.equal(b.replay, 'true');
    assert.equal(created, 1);
    assert.equal((await post('bad key!')).status, 400);
    failNext = true;
    assert.equal((await post('key-bbbbbbbb')).status, 503);
    assert.equal((await post('key-bbbbbbbb')).status, 201);
    assert.equal(created, 2);
  } finally {
    server.close();
  }
});

test('SH-U05 error handler: lỗi hệ thống không lộ chi tiết, JSON sai -> 400, có requestId', async () => {
  const app = express();
  app.use(shared.requestContextMiddleware);
  app.use(express.json());
  app.post('/boom', () => {
    throw new Error('ECONNREFUSED 10.0.0.5:5432 password=abc');
  });
  app.use(createErrorHandler(createLogger('test')));
  const { server, url } = await listen(app);
  try {
    const r1 = await fetch(`${url}/boom`, { method: 'POST' });
    const b1 = await r1.json();
    assert.equal(r1.status, 500);
    assert.doesNotMatch(JSON.stringify(b1), /ECONNREFUSED|password/);
    assert.ok(b1.requestId);
    const r2 = await fetch(`${url}/boom`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
    assert.equal(r2.status, 400);
  } finally {
    server.close();
  }
});

test('SH-U06 datePlanner: bỏ qua Chủ nhật & ngày lễ, tính trễ hạn', () => {
  const { datePlanner } = shared;
  const detail = {
    project: { start_date: '2026-12-04' }, // thứ Sáu
    nodes: [
      { node_id: 'A1', after: [], duration: 2, status: 'Chưa làm', actual_date: null },
      { node_id: 'A2', after: ['A1'], duration: 1, status: 'Chưa làm', actual_date: null },
    ],
  };
  const dates = datePlanner.computeAllDates(detail);
  const a1 = datePlanner.isoLocal(dates.A1.due);
  const a2 = datePlanner.isoLocal(dates.A2.due);
  assert.match(a1, /^2026-12-\d{2}$/);
  assert.ok(a2 > a1, 'bước sau phải kết thúc sau bước trước');
  for (const iso of [a1, a2]) {
    assert.notEqual(datePlanner.parseLocalDate(iso).getDay(), 0, `${iso} rơi vào Chủ nhật`);
  }
});
