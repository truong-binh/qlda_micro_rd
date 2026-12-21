// Tiện ích dùng chung cho test API / tích hợp / lỗi chạy trên hệ thống Docker THẬT.
// Mọi request nghiệp vụ đi qua API Gateway (giống frontend).
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..', '..');
const ENV = Object.fromEntries(
  fs
    .readFileSync(path.join(ROOT, '.env'), 'utf8')
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);

const GATEWAY = process.env.GATEWAY_URL || `http://localhost:${ENV.GATEWAY_PORT || 8080}`;
const FRONTEND = process.env.FRONTEND_URL || `http://localhost:${ENV.FRONTEND_PORT || 5173}`;
const FAKE_LARK = process.env.FAKE_LARK_URL || `http://127.0.0.1:${process.env.FAKE_LARK_PORT || 9999}`;
const COMPOSE = ['compose', '-f', 'docker-compose.yml', '-f', 'docker-compose.test.yml'];

const EMAILS = {
  rdLead: 'truongphong.rd@example.com', // Nguyễn Văn An — trưởng phòng RD
  rdPic: 'pic.rd@example.com', // Trần Thị Bình — PIC RD
  ppLead: 'truongphong.pp@example.com', // Lê Văn Cường — trưởng phòng PP
  ppPic: 'pic.pp@example.com', // Phạm Thị Dung — PIC PP
};

function docker(args, opts = {}) {
  return execFileSync('docker', [...COMPOSE, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: opts.timeout || 120_000,
  });
}

// Bật lại container của 1 service. Dùng `docker start <id>` thay vì `docker compose start`
// vì compose kiểm tra health của service phụ thuộc (depends_on) và từ chối khởi động
// khi một service khác đang được test làm hỏng — đúng điều kiện fault test cần tạo ra.
function startService(...services) {
  for (const s of services) {
    const id = docker(['ps', '-aq', s]).trim();
    if (!id) throw new Error(`Không tìm thấy container của ${s}`);
    execFileSync('docker', ['start', id], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 });
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, { timeout = 15_000, interval = 300, message = 'điều kiện' } = {}) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return last;
    } catch (err) {
      last = err;
    }
    await sleep(interval);
  }
  throw new Error(`Hết thời gian chờ ${message} (${timeout}ms). Lần cuối: ${last?.message || JSON.stringify(last)}`);
}

async function api(method, urlPath, { token, body, headers = {}, base = GATEWAY, raw = false, timeoutMs = 30_000 } = {}) {
  const started = Date.now();
  const res = await fetch(base + urlPath, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let parsed = text;
  if (!raw) {
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
  }
  return { status: res.status, body: parsed, headers: res.headers, ms: Date.now() - started };
}

// Lấy OTP mới nhất của email từ log identity-service (chế độ OTP_DEV_LOG=true).
function latestOtpFromLogs(email) {
  const logs = docker(['logs', '--no-log-prefix', '--since', '10m', 'identity-service']);
  const re = new RegExp(`\\[DEV OTP\\] Mã đăng nhập cho ${email.replace(/[.]/g, '\\.')}: (\\d{6})`, 'g');
  let m;
  let code = null;
  while ((m = re.exec(logs))) code = m[1];
  return code;
}

async function loginByEmail(email) {
  const before = latestOtpFromLogs(email);
  const r = await api('POST', '/api/auth/request-code', { body: { email } });
  if (r.status !== 200) throw new Error(`request-code ${r.status} ${JSON.stringify(r.body)}`);
  const code = await waitFor(() => {
    const c = latestOtpFromLogs(email);
    return c && c !== before ? c : null;
  }, { message: `OTP cho ${email}` });
  const v = await api('POST', '/api/auth/verify', { body: { email, code } });
  if (v.status !== 200) throw new Error(`verify ${v.status} ${JSON.stringify(v.body)}`);
  return v.body;
}

async function loginManager() {
  const { token } = await loginByEmail(EMAILS.rdLead);
  const r = await api('POST', '/api/auth/elevate', { token, body: { code: ENV.MANAGER_CODE } });
  if (r.status !== 200) throw new Error(`elevate ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.token;
}

const uniq = (prefix) => `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`.toUpperCase();

async function createProject(token, overrides = {}) {
  const body = {
    code: uniq('T'),
    name: 'Dự án kiểm thử — Serum dưỡng da',
    type: 'Sản phẩm mới',
    product_group: 'Gel',
    owner: 'Nguyễn Văn An',
    start_date: '2026-12-01',
    ...overrides,
  };
  const r = await api('POST', '/api/projects', { token, body });
  if (r.status !== 201) throw new Error(`create project ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

// ---- Fake Lark (test double) ----
const lark = {
  messages: async () => (await api('GET', '/__messages', { base: FAKE_LARK })).body,
  clear: () => api('DELETE', '/__messages', { base: FAKE_LARK }),
  config: (cfg) => api('POST', '/__config', { base: FAKE_LARK, body: cfg }),
  textOf: (m) => {
    try {
      const c = JSON.parse(m.content);
      return c.text || JSON.stringify(c);
    } catch {
      return String(m.content || '');
    }
  },
};

// Gọi API NỘI BỘ của 1 service từ BÊN TRONG mạng Docker (gateway chặn /internal).
function internalCall(service, port, method, urlPath, body, { token = ENV.INTERNAL_SERVICE_TOKEN } = {}) {
  const script = `
    const h = { 'Content-Type': 'application/json' };
    if (process.env.T) h['X-Internal-Token'] = process.env.T;
    fetch('http://127.0.0.1:${port}${urlPath}', { method: '${method}', headers: h, body: process.env.B || undefined })
      .then(async (r) => { console.log(JSON.stringify({ status: r.status, body: await r.json().catch(() => null) })); })
      .catch((e) => { console.log(JSON.stringify({ status: 0, error: e.message })); });`;
  const out = docker([
    'exec', '-T',
    '-e', `T=${token || ''}`,
    '-e', `B=${body === undefined ? '' : JSON.stringify(body)}`,
    service, 'node', '-e', script,
  ]);
  return JSON.parse(out.trim().split('\n').pop());
}

function serviceLogs(service, since = '5m') {
  return docker(['logs', '--no-log-prefix', '--since', since, service]);
}

// Service UP và không còn mạch nào (gateway hoặc service khác) đang NGẮT tới nó.
// Mạch tự đóng lại trong ~CIRCUIT_OPEN_MS sau khi service trả lời /health.
async function waitHealthy(service, timeout = 90_000) {
  return waitFor(async () => {
    const r = await api('GET', '/health/services');
    const s = (r.body?.services || []).find((x) => x.service === service);
    if (!s || s.status !== 'UP') return false;
    const circuits = [
      ...(r.body.gatewayCircuitBreakers || []),
      ...(r.body.services || []).flatMap((x) => x.circuitBreakers || []),
    ];
    return !circuits.some((c) => c.target === service && c.state === 'OPEN');
  }, { timeout, interval: 1000, message: `${service} UP` });
}

module.exports = {
  startService,
  ROOT,
  ENV,
  GATEWAY,
  FRONTEND,
  FAKE_LARK,
  EMAILS,
  docker,
  sleep,
  waitFor,
  api,
  loginByEmail,
  loginManager,
  latestOtpFromLogs,
  uniq,
  createProject,
  lark,
  internalCall,
  serviceLogs,
  waitHealthy,
};
