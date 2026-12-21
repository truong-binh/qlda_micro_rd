#!/usr/bin/env node
// DEMO CIRCUIT BREAKER — chạy khi workflow-service đang TREO (docker compose pause workflow-service).
//
//   node scripts/demo-circuit-breaker.js [--gateway http://localhost:8090] [--phase all|fault|recover]
//
//   fault   : gửi lần lượt GET /api/projects/with-nodes (project-service -> workflow-service) qua
//             gateway, in mã lỗi + thời gian từng request. Vài request đầu phải chờ hết timeout; khi
//             đủ ngưỡng lỗi, project-service NGẮT MẠCH và các request sau bị từ chối ngay (vài ms).
//   recover : chờ tới khi gọi được lại (sau khi bạn unpause service) và in thời gian phục hồi.
//   all     : fault, rồi chờ bạn unpause để đo phục hồi.
//
// Dùng phiên KHÁCH "chỉ xem" (POST /api/auth/guest): không cần tài khoản hay mật khẩu.
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const GATEWAY = opt('gateway', process.env.GATEWAY_URL || `http://localhost:${process.env.GATEWAY_PORT || 8090}`).replace(/\/+$/, '');
const PHASE = opt('phase', 'all');
const MAX = Number(opt('max', 8));
const PATH = '/api/projects/with-nodes';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (s, n) => String(s).padEnd(n);

async function call(method, path, token) {
  const t0 = Date.now();
  try {
    const res = await fetch(GATEWAY + path, {
      method,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: AbortSignal.timeout(60_000),
    });
    const body = await res.json().catch(() => null);
    return { status: res.status, ms: Date.now() - t0, body };
  } catch (err) {
    return { status: 0, ms: Date.now() - t0, body: { error: err.message } };
  }
}

async function circuits() {
  const h = await call('GET', '/health/services');
  const list = [
    ...(h.body?.gatewayCircuitBreakers || []).map((c) => ({ from: 'api-gateway', ...c })),
    ...(h.body?.services || []).flatMap((s) => (s.circuitBreakers || []).map((c) => ({ from: s.service, ...c }))),
  ];
  return list.filter((c) => c.state !== 'CLOSED' || c.timesOpened > 0);
}

async function printCircuits() {
  const list = await circuits();
  if (!list.length) return console.log('   (mọi mạch đều đóng)');
  for (const c of list) {
    console.log(`   ${pad(c.from, 16)} -> ${pad(c.target, 17)} ${pad(c.state, 9)} đã mở ${c.timesOpened} lần, từ chối ngay ${c.rejected} request`);
  }
}

async function fault(token) {
  console.log(`\n① Gọi ${PATH} khi workflow-service đang treo (tối đa ${MAX} lần, tuần tự)\n`);
  let fastInRow = 0;
  for (let i = 1; i <= MAX; i++) {
    const r = await call('GET', PATH, token);
    const circuit = r.body?.details?.circuit === 'OPEN' || r.body?.circuit === 'OPEN';
    const msg = (r.body?.error || (r.status === 200 ? 'OK' : '')).slice(0, 95);
    console.log(`   #${pad(i, 2)} HTTP ${r.status}  ${pad(`${r.ms} ms`, 9)} ${circuit ? '[MẠCH MỞ] ' : ''}${msg}`);
    if (r.status === 200) {
      console.log('\n   Service vẫn trả lời bình thường — hãy làm treo workflow-service trước khi chạy demo.');
      return false;
    }
    fastInRow = circuit && r.ms < 1000 ? fastInRow + 1 : 0;
    if (fastInRow >= 3) break;
  }
  console.log('\n② Trạng thái mạch (GET /health/services):');
  await printCircuits();
  return true;
}

async function recover(token) {
  console.log('\n③ Chờ workflow-service hoạt động lại (unpause/unfreeze)...');
  let t0 = null;
  for (;;) {
    const r = await call('GET', PATH, token);
    if (r.status === 200) break;
    const health = await call('GET', '/health/services');
    const wf = health.body?.services?.find((s) => s.service === 'workflow-service');
    if (wf?.status === 'UP' && t0 === null) t0 = Date.now(); // service sống lại từ lúc này
    await sleep(200);
  }
  console.log(`   Gọi lại được ${PATH} (HTTP 200)${t0 ? ` sau ${Date.now() - t0} ms kể từ khi service trả lời /health` : ''}.`);
  console.log('\n④ Trạng thái mạch sau phục hồi:');
  await printCircuits();
}

(async () => {
  console.log(`Gateway: ${GATEWAY}`);
  const g = await call('POST', '/api/auth/guest');
  if (!g.body?.token) {
    console.error('Không lấy được phiên khách:', g.status, g.body?.error || '');
    process.exit(1);
  }
  const token = g.body.token;
  if (PHASE === 'fault' || PHASE === 'all') {
    const ok = await fault(token);
    if (!ok) process.exit(2);
  }
  if (PHASE === 'recover' || PHASE === 'all') await recover(token);
})();
