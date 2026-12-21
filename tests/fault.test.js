// KIỂM THỬ LỖI (FAULT): dừng / treo service, mất database, Lark lỗi, crash & tự khởi động lại,
// ghi đồng thời, Circuit Breaker. Chạy trên hệ thống Docker thật với docker-compose.test.yml
// (SERVICE_TIMEOUT_MS=2000, SERVICE_RETRIES=1, GATEWAY_PROXY_TIMEOUT_MS=8000).
// LƯU Ý: test này dừng/khởi động container — không chạy song song với test khác.
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  api,
  docker,
  startService,
  loginByEmail,
  loginManager,
  createProject,
  EMAILS,
  lark,
  internalCall,
  serviceLogs,
  waitFor,
  waitHealthy,
  uniq,
  sleep,
} = require('./lib/helpers');

let manager;
let rdPic;

test.before(async () => {
  manager = await loginManager();
  rdPic = (await loginByEmail(EMAILS.rdPic)).token;
});

const ALL = ['identity-service', 'project-service', 'workflow-service', 'report-service', 'chatbot-service'];
// Mỗi test bắt đầu từ trạng thái lành (test trước lỗi giữa chừng không lan sang test sau).
test.beforeEach(async () => {
  for (const s of ALL) await waitHealthy(s);
});

// Luôn khôi phục hệ thống dù test lỗi giữa chừng.
test.after(async () => {
  try {
    docker(['unpause', 'workflow-service']);
  } catch {
    /* không bị pause */
  }
  startService('project-db-api', 'identity-service', 'workflow-service', 'project-service', 'report-service', 'chatbot-service');
  await lark.config({ delayMs: 0, failSends: false });
  for (const s of ['identity-service', 'project-service', 'workflow-service', 'report-service', 'chatbot-service']) {
    await waitHealthy(s);
  }
});

const noLeak = (body) => assert.doesNotMatch(JSON.stringify(body), /ECONNREFUSED|ENOTFOUND|stack|at \w+ \(|password|postgres:\/\//i);

test('F-01 workflow-service DỪNG: gateway 503 nhanh; project-service suy giảm có kiểm soát; saga tạo dự án bù trừ; khôi phục sau khi bật lại', async () => {
  const p = await createProject(manager);
  docker(['stop', 'workflow-service']);
  try {
    // Gọi thẳng route của workflow qua gateway -> 503, không treo
    const t = await api('GET', '/api/workflow/template', { token: manager });
    assert.equal(t.status, 503);
    assert.equal(t.body.code, 'SERVICE_UNAVAILABLE');
    assert.ok(t.ms < 3000, `phải báo lỗi nhanh, mất ${t.ms}ms`);
    noLeak(t.body);
    // Danh sách dự án (chỉ cần project-service) vẫn chạy
    const list = await api('GET', '/api/projects', { token: manager });
    assert.equal(list.status, 200);
    // Chi tiết dự án cần workflow -> 503 có thông báo dễ hiểu
    const d = await api('GET', `/api/projects/${p.id}`, { token: manager });
    assert.equal(d.status, 503);
    assert.match(d.body.error, /workflow-service/);
    noLeak(d.body);
    // Tạo dự án -> saga bù trừ: 503 và dự án KHÔNG tồn tại
    const code = uniq('SAGA');
    const c = await api('POST', '/api/projects', { token: manager, body: { code, name: 'Saga', type: 'Mới', start_date: '2026-12-01' } });
    assert.equal(c.status, 503);
    assert.match(c.body.error, /CHƯA được tạo/);
    const after = await api('GET', '/api/projects', { token: manager });
    assert.ok(!after.body.some((x) => x.code === code), 'dự án phải bị huỷ (bù trừ)');
  } finally {
    startService('workflow-service');
  }
  await waitHealthy('workflow-service');
  const ok = await createProject(manager);
  assert.equal((await api('GET', `/api/projects/${ok.id}`, { token: manager })).body.nodes.length, 27);
});

test('F-02 workflow-service TREO (pause): timeout có giới hạn -> 504; sau khi hết treo, đối soát dọn bước mồ côi', async (t) => {
  const p = await createProject(manager);
  docker(['pause', 'workflow-service']);
  let sagaCode;
  try {
    // project-service gọi workflow: timeout 2s x 2 lần thử -> 504 trước timeout gateway (8s)
    const d = await api('GET', `/api/projects/${p.id}`, { token: manager });
    assert.equal(d.status, 504);
    assert.equal(d.body.code, 'UPSTREAM_TIMEOUT');
    assert.ok(d.ms >= 2000 && d.ms < 8000, `thời gian ${d.ms}ms`);
    // Gateway tự cắt khi service treo quá GATEWAY_PROXY_TIMEOUT_MS
    const t = await api('GET', '/api/workflow/template', { token: manager });
    assert.equal(t.status, 504);
    assert.equal(t.body.code, 'UPSTREAM_TIMEOUT');
    assert.ok(t.ms < 10000, `gateway phải cắt sau ~8s, mất ${t.ms}ms`);
    // Tạo dự án khi workflow treo -> saga bù trừ
    sagaCode = uniq('HANG');
    const c = await api('POST', '/api/projects', { token: manager, body: { code: sagaCode, name: 'Treo', type: 'Mới', start_date: '2026-12-01' } });
    assert.equal(c.status, 503);
  } finally {
    docker(['unpause', 'workflow-service']);
  }
  await waitHealthy('workflow-service');
  await sleep(2000); // cho workflow xử lý các yêu cầu còn xếp hàng
  const rec = internalCall('project-service', 4002, 'POST', '/internal/maintenance/reconcile');
  assert.equal(rec.status, 200, JSON.stringify(rec));
  // Sau đối soát: không còn project_id nào có bước mà không có dự án
  const ids = internalCall('workflow-service', 4003, 'GET', '/internal/nodes/project-ids').body;
  const projects = (await api('GET', '/api/projects', { token: manager })).body.map((x) => x.id);
  assert.deepEqual(ids.filter((id) => !projects.includes(id)), []);
  assert.ok(!projects.some((id) => id === undefined));
  t.diagnostic(`đối soát: ${JSON.stringify(rec.body)}`);
});

test('F-03 report-service DỪNG: sửa bước vẫn thành công (sự kiện bất đồng bộ); báo cáo 503; bật lại -> nhận sự kiện mới', async () => {
  const p = await createProject(manager);
  docker(['stop', 'report-service']);
  try {
    const r = await api('PATCH', `/api/projects/${p.id}/nodes/A1`, { token: manager, body: { status: 'Đã xong' } });
    assert.equal(r.status, 200, 'luồng chính không được phụ thuộc report-service');
    assert.ok(r.ms < 2000, `sửa bước không được chờ report-service (${r.ms}ms)`);
    const s = await api('GET', '/api/reports/summary', { token: manager });
    assert.equal(s.status, 503);
  } finally {
    startService('report-service');
  }
  await waitHealthy('report-service');
  await lark.clear();
  const r2 = await api('PATCH', `/api/projects/${p.id}/nodes/B0`, { token: manager, body: { pic: ['Trần Thị Bình'] } });
  assert.equal(r2.status, 200);
  await waitFor(async () => (await lark.messages()).some((m) => m.receive_id === 'ou_demo_rd_pic' && lark.textOf(m).includes(p.code)), {
    message: 'report-service xử lý sự kiện sau khi khôi phục',
  });
});

test('F-04 identity-service DỪNG: phiên đăng nhập cũ vẫn dùng được (JWT xác thực cục bộ); đăng nhập mới 503; bước nhánh B ẩn ghi chú (fail-closed)', async () => {
  const p = await createProject(manager);
  await api('PATCH', `/api/projects/${p.id}/nodes/B2`, { token: manager, body: { notes: 'Ghi chú nhánh B' } });
  docker(['stop', 'identity-service']);
  try {
    assert.equal((await api('GET', '/api/projects', { token: rdPic })).status, 200);
    const d = await api('GET', `/api/projects/${p.id}`, { token: rdPic });
    assert.equal(d.status, 200, 'xem dự án vẫn được khi identity chết');
    const b2 = d.body.nodes.find((n) => n.node_id === 'B2');
    assert.equal(b2.notes, '', 'không xác minh được phòng -> ẩn ghi chú nhánh B (an toàn)');
    const login = await api('POST', '/api/auth/request-code', { body: { email: EMAILS.rdPic } });
    assert.equal(login.status, 503);
    assert.equal((await api('GET', '/api/pic-members', { token: rdPic })).status, 503);
  } finally {
    startService('identity-service');
  }
  await waitHealthy('identity-service');
  const d2 = await api('GET', `/api/projects/${p.id}`, { token: rdPic });
  assert.equal(d2.body.nodes.find((n) => n.node_id === 'B2').notes, 'Ghi chú nhánh B', 'PIC phòng RD thấy lại ghi chú sau khi khôi phục');
  assert.equal((await api('POST', '/api/auth/request-code', { body: { email: EMAILS.rdPic } })).status, 200);
});

test('F-05 project-service DỪNG: báo cáo (phụ thuộc project) 503; quy trình mẫu (workflow) vẫn chạy; khôi phục', async () => {
  docker(['stop', 'project-service']);
  try {
    const rp = await api('GET', '/api/reports/progress', { token: manager });
    assert.equal(rp.status, 503);
    assert.match(rp.body.error, /project-service/);
    noLeak(rp.body);
    assert.equal((await api('GET', '/api/workflow/template', { token: manager })).status, 200);
    const h = await api('GET', '/health/services');
    assert.equal(h.status, 503);
    assert.equal(h.body.status, 'DEGRADED');
  } finally {
    startService('project-service');
  }
  await waitHealthy('project-service');
  assert.equal((await api('GET', '/api/reports/progress', { token: manager })).status, 200);
});

test('F-06 DATABASE của project-service mất (dừng PostgREST): health DOWN, API trả 503 DB_UNAVAILABLE không lộ chi tiết; khôi phục', async () => {
  docker(['stop', 'project-db-api']);
  try {
    const r = await api('GET', '/api/projects', { token: manager });
    assert.equal(r.status, 503);
    assert.equal(r.body.code, 'DB_UNAVAILABLE');
    noLeak(r.body);
    await waitFor(async () => {
      const h = await api('GET', '/health/services');
      const s = h.body.services.find((x) => x.service === 'project-service');
      return s.status === 'DOWN' && s.database && s.database.ok === false;
    }, { message: 'project-service báo DOWN', timeout: 10_000 });
    // service khác không bị ảnh hưởng (database riêng)
    assert.equal((await api('GET', '/api/workflow/template', { token: manager })).status, 200);
    assert.equal((await api('GET', '/api/pic-members', { token: manager })).status, 200);
  } finally {
    startService('project-db-api');
  }
  await waitFor(async () => (await api('GET', '/api/projects', { token: manager })).status === 200, {
    message: 'project-service đọc lại được DB',
    timeout: 30_000,
  });
});

test('F-07 Lark (bên ngoài) LỖI / CHẬM: sửa bước vẫn nhanh & thành công; report-service ghi log lỗi, không sập', async () => {
  const p = await createProject(manager);
  await lark.config({ failSends: true });
  try {
    const r = await api('PATCH', `/api/projects/${p.id}/nodes/B0`, { token: manager, body: { pic: ['Trần Thị Bình'] } });
    assert.equal(r.status, 200);
    await waitFor(() => {
      const ev = internalCall('report-service', 4004, 'GET', '/internal/events/recent?limit=10');
      return ev.body.some((e) => e.projectId === p.id && e.nodeId === 'B0');
    }, { message: 'sự kiện được xử lý dù Lark lỗi' });
  } finally {
    await lark.config({ failSends: false });
  }
  await lark.config({ delayMs: 3000 });
  try {
    const r = await api('PATCH', `/api/projects/${p.id}/nodes/A1`, { token: manager, body: { status: 'Đã xong' } });
    assert.equal(r.status, 200);
    assert.ok(r.ms < 2000, `Lark chậm không được làm chậm thao tác người dùng (${r.ms}ms)`);
  } finally {
    await lark.config({ delayMs: 0 });
  }
  const h = await api('GET', '/health/services');
  assert.equal(h.body.services.find((s) => s.service === 'report-service').status, 'UP');
});

test('F-08 CRASH tiến trình project-service -> Docker tự khởi động lại (restart: unless-stopped); trong lúc chết gateway trả 503', async (t) => {
  const before = docker(['ps', '--format', '{{.Service}} {{.RunningFor}}', 'project-service']);
  try {
    docker(['exec', '-T', 'project-service', 'node', '-e', 'process.kill(1, "SIGTERM")']);
  } catch {
    /* exec bị ngắt khi tiến trình chết — bình thường */
  }
  const during = await api('GET', '/api/projects', { token: manager });
  assert.ok([200, 503].includes(during.status), `chỉ được 200 (đã lên lại) hoặc 503, nhận ${during.status}`);
  await waitHealthy('project-service', 60_000);
  assert.equal((await api('GET', '/api/projects', { token: manager })).status, 200);
  t.diagnostic(`trước: ${before.trim()} | trong lúc crash: HTTP ${during.status}`);
});

test('F-09 Ghi đồng thời: 5 yêu cầu tạo cùng mã dự án cùng lúc -> đúng 1 thành công (201), còn lại 409', async () => {
  const code = uniq('RACE');
  const body = { code, name: 'Đua', type: 'Mới', start_date: '2026-12-01' };
  const results = await Promise.all(Array.from({ length: 5 }, () => api('POST', '/api/projects', { token: manager, body })));
  const statuses = results.map((r) => r.status).sort();
  assert.deepEqual(statuses, [201, 409, 409, 409, 409]);
  const list = await api('GET', '/api/projects', { token: manager });
  assert.equal(list.body.filter((x) => x.code === code).length, 1);
});

test('F-10 Idempotency đồng thời: 2 yêu cầu cùng Idempotency-Key gửi cùng lúc -> 1 dự án duy nhất', async () => {
  const key = `race-key-${Date.now()}`;
  const body = { code: uniq('IKR'), name: 'Đua idempotent', type: 'Mới', start_date: '2026-12-01' };
  const results = await Promise.all(
    [0, 1].map(() => api('POST', '/api/projects', { token: manager, body, headers: { 'Idempotency-Key': key } })),
  );
  const statuses = results.map((r) => r.status).sort();
  assert.ok(
    JSON.stringify(statuses) === '[201,201]' || JSON.stringify(statuses) === '[201,409]',
    `kết quả ${statuses}`,
  );
  const list = await api('GET', '/api/projects', { token: manager });
  assert.equal(list.body.filter((x) => x.code === body.code).length, 1);
  assert.ok(serviceLogs('project-service', '2m').length > 0);
});

test('F-11 Circuit Breaker: workflow-service TREO -> project-service và gateway ngắt mạch, trả 503 ngay; hết treo -> tự đóng mạch', async (t) => {
  const p = await createProject(manager);
  const timeline = [];
  const circuitOf = (h, where, target) => {
    const list = where === 'gateway'
      ? h.body.gatewayCircuitBreakers || []
      : (h.body.services.find((x) => x.service === where)?.circuitBreakers || []);
    return list.find((c) => c.target === target)?.state;
  };
  docker(['pause', 'workflow-service']);
  try {
    // (1) project-service -> workflow-service: mỗi request 2 lần thử x timeout 2s.
    //     Đủ 5 lỗi timeout liên tiếp (request thứ 3) thì mạch mở.
    let openedAt = 0;
    for (let i = 1; i <= 4 && !openedAt; i++) {
      const r = await api('GET', `/api/projects/${p.id}`, { token: manager });
      timeline.push(`project#${i} ${r.status} ${r.ms}ms${r.body?.details?.circuit ? ' [mạch mở]' : ''}`);
      if (r.body?.details?.circuit === 'OPEN') openedAt = i;
      else assert.equal(r.status, 504);
    }
    assert.ok(openedAt > 0 && openedAt <= 3, `mạch phải mở chậm nhất ở request thứ 3 (mở ở ${openedAt})`);
    for (let i = 0; i < 5; i++) {
      const r = await api('GET', `/api/projects/${p.id}`, { token: manager });
      timeline.push(`project(mạch mở) ${r.status} ${r.ms}ms`);
      assert.equal(r.status, 503);
      assert.equal(r.body.code, 'SERVICE_UNAVAILABLE');
      assert.equal(r.body.details.circuit, 'OPEN');
      assert.match(r.body.error, /workflow-service.*ngắt mạch/);
      assert.ok(r.ms < 500, `mạch mở phải báo lỗi ngay, mất ${r.ms}ms`);
      noLeak(r.body);
    }
    // Danh sách dự án (không cần workflow) không bị ảnh hưởng
    assert.equal((await api('GET', '/api/projects', { token: manager })).status, 200);

    // (2) gateway -> workflow-service: 5 request cùng lúc chờ hết timeout gateway (8s) -> mạch mở
    const burst = await Promise.all(Array.from({ length: 5 }, () => api('GET', '/api/workflow/template', { token: manager })));
    timeline.push(`gateway burst: ${burst.map((r) => `${r.status}/${r.ms}ms`).join(', ')}`);
    assert.ok(burst.every((r) => r.status === 504));
    const fast = await api('GET', '/api/workflow/template', { token: manager });
    timeline.push(`gateway(mạch mở) ${fast.status} ${fast.ms}ms`);
    assert.equal(fast.status, 503);
    assert.equal(fast.body.circuit, 'OPEN');
    assert.ok(Number(fast.headers.get('retry-after')) >= 1);
    assert.ok(fast.ms < 500, `gateway mạch mở phải trả lỗi ngay, mất ${fast.ms}ms`);

    const h = await api('GET', '/health/services');
    assert.equal(circuitOf(h, 'project-service', 'workflow-service'), 'OPEN');
    assert.equal(circuitOf(h, 'gateway', 'workflow-service'), 'OPEN');
  } finally {
    docker(['unpause', 'workflow-service']);
  }
  // (3) Hết treo -> /health của workflow trả lời -> mạch tự đóng, request đi qua bình thường
  const t0 = Date.now();
  await waitFor(async () => (await api('GET', `/api/projects/${p.id}`, { token: manager })).status === 200, {
    timeout: 20_000,
    interval: 200,
    message: 'chi tiết dự án gọi được sau khi workflow hết treo',
  });
  const recoveredMs = Date.now() - t0;
  await waitFor(async () => (await api('GET', '/api/workflow/template', { token: manager })).status === 200, {
    timeout: 20_000,
    interval: 200,
    message: 'gateway đóng mạch tới workflow',
  });
  const h2 = await api('GET', '/health/services');
  assert.equal(circuitOf(h2, 'project-service', 'workflow-service'), 'CLOSED');
  assert.equal(circuitOf(h2, 'gateway', 'workflow-service'), 'CLOSED');
  t.diagnostic(timeline.join(' | '));
  t.diagnostic(`phục hồi (unpause -> GET chi tiết 200): ${recoveredMs}ms`);
});
