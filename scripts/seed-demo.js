#!/usr/bin/env node
// NẠP DỮ LIỆU DEMO qua API THẬT của hệ thống (API Gateway) — không ghi thẳng vào database.
// Mọi luật nghiệp vụ được áp dụng như khi người dùng thao tác: saga tạo dự án (project -> workflow
// khởi tạo 27 bước), luật phụ thuộc, tự mở bước kế tiếp, tự điền ngày, phân quyền Quản lý.
//
// Cách dùng (sau khi hệ thống đã chạy):
//   node scripts/seed-demo.js
// Yêu cầu: .env có MANAGER_CODE, OTP_DEV_LOG=true (đọc mã OTP từ log identity-service để đăng nhập).
// Chạy lại an toàn: dự án demo đã có (cùng mã) sẽ được bỏ qua.
//
// Dữ liệu là GIẢ ĐỊNH cho demo (tên sản phẩm, người phụ trách, ghi chú) — không phải dữ liệu thật của công ty.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
// Dùng CHÍNH bộ tính hạn của hệ thống (giống web & report-service) để ngày thực tế khớp với hạn hiển thị.
const planner = require(path.join(ROOT, 'shared', 'src', 'datePlanner.js'));
const ENV = Object.fromEntries(
  fs
    .readFileSync(path.join(ROOT, '.env'), 'utf8')
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);
const GATEWAY = process.env.GATEWAY_URL || `http://localhost:${ENV.GATEWAY_PORT || 8080}`;
const FAKE_LARK = `http://127.0.0.1:${ENV.FAKE_LARK_PORT || 9999}`;
const LOGIN_EMAIL = 'truongphong.rd@example.com';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- DỮ LIỆU DEMO
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());

const PROJECTS = [
  // Thương hiệu & sản phẩm HƯ CẤU (Miora Beauty) — chỉ dùng cho demo đồ án.
  {
    code: 'MR-SR-HB5',
    name: 'Serum cấp ẩm Miora Hydra B5 30ml',
    type: 'Mỹ phẩm', category: 'Chăm sóc da', product_group: 'A1', owner: 'Nguyễn Văn An',
    start_date: '2026-06-01', cutoff: 'yesterday', jitter: [-2, 0],
    story: 'Đúng tiến độ, sắp xong — đang theo dõi ổn định tại nhà máy',
  },
  {
    code: 'MR-KCN-SPF50',
    name: 'Kem chống nắng Miora Daily Shield SPF50+ PA++++ 50ml',
    type: 'Mỹ phẩm', category: 'Chống nắng', product_group: 'A1', owner: 'Nguyễn Văn An',
    start_date: '2026-08-03', cutoff: '2026-11-20', jitter: [0, 4],
    story: 'Trễ hạn: kẹt ở bước theo dõi ổn định, có bước quá hạn',
  },
  {
    code: 'MR-SRM-GF',
    name: 'Sữa rửa mặt dịu nhẹ Miora Gentle Foam 150ml',
    type: 'Mỹ phẩm', category: 'Làm sạch', product_group: 'A2', owner: 'Trần Thị Bình',
    start_date: '2026-09-07', cutoff: '2026-11-27', jitter: [0, 3],
    story: 'Trễ hạn ở giai đoạn nghiên cứu bào chế (chờ kết quả ổn định)',
  },
  {
    code: 'MR-SON-VM',
    name: 'Son kem lì Miora Velvet Matte (bộ 6 màu)',
    type: 'Mỹ phẩm', category: 'Trang điểm', product_group: 'A2', owner: 'Trần Thị Bình',
    start_date: '2026-11-16', cutoff: 'yesterday', jitter: [-1, 0],
    story: 'Mới khởi động, đúng tiến độ',
  },
  {
    code: 'MR-DG-HERB',
    name: 'Dầu gội thảo dược Miora Herbal Care 300ml',
    type: 'Mỹ phẩm', category: 'Chăm sóc tóc', product_group: 'A2', owner: 'Nguyễn Văn An',
    start_date: '2026-12-14', cutoff: null, jitter: [0, 0], startFirst: true,
    story: 'Vừa tạo, đang chờ phê duyệt triển khai',
  },
  {
    code: 'MR-TT-MIC',
    name: 'Nước tẩy trang Miora Micellar Water 400ml',
    type: 'Mỹ phẩm', category: 'Làm sạch', product_group: 'A1', owner: 'Lê Văn Cường',
    start_date: '2026-01-05', cutoff: 'all', jitter: [-2, 0], projectStatus: 'Hoàn tất',
    story: 'Đã hoàn tất 27/27 bước, đã mở bán',
  },
  {
    code: 'MR-COL-GLOW',
    name: 'Viên uống Collagen Miora Glow (hộp 30 viên)',
    type: 'TPBS', category: 'Thực phẩm làm đẹp', product_group: 'A3', owner: 'Lê Văn Cường',
    start_date: '2026-07-06', cutoff: '2026-10-02', jitter: [0, 2], projectStatus: 'Pending',
    paused: { B6: 'Tạm dừng theo dõi ổn định: chờ NCC giao lại lô collagen peptide đạt chuẩn.' },
    story: 'Tạm dừng (Pending) chờ nguyên liệu collagen',
  },
];

// Người phụ trách theo phòng (khớp danh bạ mẫu database/schemas/identity.seed.sql).
const PIC_BY_DEPT = { RD: 'Trần Thị Bình', PP: 'Phạm Thị Dung', TK: 'Vũ Thị Giang', PC: 'Đặng Thu Hà', Sale: 'Bùi Quang Huy', '': 'Đặng Thu Hà' };
const PIC_BY_NODE = { A1: 'Nguyễn Văn An', B5: 'Nguyễn Văn An', B8: 'Nguyễn Văn An', D3: 'Lê Văn Cường', C3: 'Hoàng Văn Em', F1: 'Nguyễn Văn An' };

const NOTES = {
  A1: 'Đã duyệt tại họp BGĐ, ngân sách R&D đã phê duyệt.',
  B0: 'Đã đặt nguyên liệu mẫu từ NCC trong nước.',
  B1: 'Nguyên liệu đã về kho, đủ cho 3 mẻ thử.',
  B2: 'Chốt công thức thử nghiệm F3 sau 5 lần điều chỉnh.',
  B3: 'Test cảm quan nội bộ 12 người (kết cấu, mùi hương, độ thấm): 10/12 đánh giá đạt.',
  B4: 'Patch test 30 tình nguyện viên: không ghi nhận kích ứng da.',
  B5: 'Chốt mẫu F3, lưu mẫu đối chứng.',
  B6: 'Lão hoá cấp tốc 40°C/75%RH: màu, mùi, pH ổn định sau 3 tháng.',
  B7: 'Đã gửi order pha mẫu tại nhà máy gia công.',
  B8: 'Hoàn thiện hồ sơ sản phẩm dự kiến (spec, TCCS nháp).',
  C1: 'Chốt concept bao bì tông hồng pastel.',
  C2: 'Nhận mẫu bao bì từ NCC, đạt yêu cầu.',
  C3: 'Brief thiết kế đã duyệt.',
  C4: 'Thiết kế phiên bản 3 được duyệt.',
  C5: 'File in đã duyệt, đã gửi nhà in.',
  D1: 'Đủ điều kiện công bố theo quy định hiện hành.',
  D2: 'Pha mẫu tại nhà máy 2 lần, mẫu lần 2 đạt.',
  D3: 'Duyệt NCC gia công: Nhà máy gia công A (Bình Dương).',
  D4: 'Độ ổn định tại nhà máy đạt.',
  E1: 'Đã soạn xong hồ sơ công bố (phiếu công bố mỹ phẩm).',
  E2: 'Hồ sơ công bố được cấp số tiếp nhận.',
  E3: 'Đã đăng ký nội dung quảng cáo.',
  F1: 'Đã đào tạo sản phẩm cho Sale & CSKH.',
  F2: 'Kế hoạch launching đã chốt.',
  G1: 'Hoàn thiện tài liệu sản xuất.',
  G2: 'Mẫu lô đầu đạt cảm quan.',
  G3: 'Lô đầu sản xuất xong, kiểm nghiệm đạt.',
};

// ---------------------------------------------------------------- TIỆN ÍCH
async function api(method, urlPath, { token, body, headers = {} } = {}) {
  const r = await fetch(GATEWAY + urlPath, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const text = await r.text();
  let parsed;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: r.status, body: parsed };
}
function must(r, expected, what) {
  if (r.status !== expected) throw new Error(`${what}: HTTP ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const notSunday = (iso) => (new Date(`${iso}T00:00:00Z`).getUTCDay() === 0 ? addDays(iso, -1) : iso);
const maxIso = (...xs) => xs.filter(Boolean).sort().pop();
const minIso = (...xs) => xs.filter(Boolean).sort()[0];
// Độ lệch "ngẫu nhiên" nhưng cố định theo (dự án, bước) -> chạy lại ra cùng kết quả.
function jitterOf(seed, [lo, hi]) {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return lo + (h % (hi - lo + 1));
}
function topoOrder(nodes) {
  const byId = new Map(nodes.map((n) => [n.node_id, n]));
  const out = [];
  const seen = new Set();
  const visit = (id) => {
    if (seen.has(id) || !byId.has(id)) return;
    seen.add(id);
    for (const d of byId.get(id).after || []) visit(d);
    out.push(byId.get(id));
  };
  nodes.forEach((n) => visit(n.node_id));
  return out;
}

async function login() {
  const healthy = async () => {
    const h = await api('GET', '/health/services').catch(() => null);
    return h && h.status === 200;
  };
  for (let i = 0; !(await healthy()); i++) {
    if (i > 60) throw new Error(`Gateway ${GATEWAY} chưa sẵn sàng — đã chạy docker compose up chưa?`);
    await sleep(2000);
  }
  if (!ENV.MANAGER_CODE) throw new Error('Thiếu MANAGER_CODE trong .env');
  must(await api('POST', '/api/auth/request-code', { body: { email: LOGIN_EMAIL } }), 200, 'Gửi OTP');
  let code = null;
  for (let i = 0; i < 20 && !code; i++) {
    const logs = execFileSync('docker', ['compose', 'logs', '--no-log-prefix', '--since', '2m', 'identity-service'], { cwd: ROOT, encoding: 'utf8' });
    const all = [...logs.matchAll(new RegExp(`\\[DEV OTP\\] Mã đăng nhập cho ${LOGIN_EMAIL.replace(/\./g, '\\.')}: (\\d{6})`, 'g'))];
    code = all.length ? all[all.length - 1][1] : null;
    if (!code) await sleep(500);
  }
  if (!code) throw new Error('Không đọc được OTP từ log identity-service (cần OTP_DEV_LOG=true)');
  const v = must(await api('POST', '/api/auth/verify', { body: { email: LOGIN_EMAIL, code } }), 200, 'Xác thực OTP');
  const e = must(await api('POST', '/api/auth/elevate', { token: v.token, body: { code: ENV.MANAGER_CODE } }), 200, 'Nâng quyền Quản lý');
  return e.token;
}

// ---------------------------------------------------------------- NẠP 1 DỰ ÁN
async function seedProject(token, spec, existingCodes) {
  if (existingCodes.has(spec.code)) {
    console.log(`  = ${spec.code} đã có — bỏ qua`);
    return;
  }
  const { cutoff: cutoffSpec, jitter, story, paused = {}, projectStatus, startFirst, ...fields } = spec;
  const created = must(
    await api('POST', '/api/projects', { token, body: fields, headers: { 'Idempotency-Key': `demo-${spec.code}` } }),
    201,
    `Tạo dự án ${spec.code}`,
  );
  const detail = must(await api('GET', `/api/projects/${created.id}`, { token }), 200, 'Chi tiết dự án');
  const yesterday = addDays(TODAY, -1);
  const cutoff = cutoffSpec === 'all' || cutoffSpec === 'yesterday' ? yesterday : cutoffSpec;
  // Bản sao để mô phỏng: sau mỗi bước hoàn tất, hạn của các bước sau được tính lại từ ngày thực tế.
  const sim = { project: detail.project, nodes: detail.nodes.map((n) => ({ ...n })) };
  const simNode = new Map(sim.nodes.map((n) => [n.node_id, n]));
  const actualOf = {};
  let done = 0;

  for (const n of topoOrder(detail.nodes)) {
    const id = n.node_id;
    const patch = { pic: [PIC_BY_NODE[id] || PIC_BY_DEPT[n.dept || ''] || 'Nguyễn Văn An'] };
    const depsDone = (n.after || []).every((d) => actualOf[d]);
    const depMax = maxIso(...(n.after || []).map((d) => actualOf[d]));
    const due = planner.isoLocal(planner.computeAllDates(sim)[id].due);
    const finish = cutoff && depsDone && !paused[id] && (cutoffSpec === 'all' || due <= cutoff);
    if (finish) {
      let actual = notSunday(addDays(due, jitterOf(spec.code + id, jitter)));
      actual = minIso(maxIso(actual, depMax, spec.start_date), yesterday);
      patch.actual_date = actual; // điền ngày thực tế -> hệ thống tự chuyển "Đã xong"
      patch.notes = NOTES[id] || '';
      actualOf[id] = actual;
      Object.assign(simNode.get(id), { actual_date: actual, status: 'Đã xong' });
      done++;
    } else if (paused[id] && depsDone) {
      patch.status = 'Tạm dừng';
      patch.notes = paused[id];
    } else if (startFirst && id === 'A1') {
      patch.status = 'Đang làm';
    }
    must(await api('PATCH', `/api/projects/${created.id}/nodes/${id}`, { token, body: patch }), 200, `Cập nhật ${spec.code}/${id}`);
  }
  if (projectStatus) {
    must(await api('PATCH', `/api/projects/${created.id}`, { token, body: { status: projectStatus } }), 200, 'Trạng thái dự án');
  }
  console.log(`  + ${spec.code.padEnd(14)} kịch bản: ${story}`);
}

// ---------------------------------------------------------------- MAIN
(async () => {
  console.log(`Gateway: ${GATEWAY} · hôm nay (giờ VN): ${TODAY}`);
  const token = await login();
  console.log('Đã đăng nhập: Nguyễn Văn An (nâng quyền Quản lý)');

  const existing = must(await api('GET', '/api/projects', { token }), 200, 'Danh sách dự án');
  const demoCodes = new Set(PROJECTS.map((p) => p.code));
  const others = existing.filter((p) => !demoCodes.has(p.code));
  if (others.length) console.log(`Lưu ý: đang có ${others.length} dự án KHÁC (không phải dữ liệu demo) — giữ nguyên.`);

  console.log('Nạp dự án demo:');
  for (const spec of PROJECTS) await seedProject(token, spec, new Set(existing.map((p) => p.code)));

  // Trạng thái THẬT sau khi nạp (do report-service tính, cùng công thức với web).
  const sum = must(await api('GET', '/api/reports/summary', { token }), 200, 'Thống kê dự án');
  console.log('Kết quả (theo report-service):');
  for (const p of sum.projects) {
    console.log(`  ${p.project_code.padEnd(14)} ${String(p.percent).padStart(3)}% (${p.done}/${p.total}) · đang quá hạn: ${p.late} · bước hiện tại: ${p.current_step} · ${p.project_status}`);
  }

  // Lark giả lập (nếu chạy chế độ demo): xoá các thông báo phát sinh khi nạp dữ liệu (ngày quá khứ),
  // rồi chạy nhắc việc + báo cáo nhóm như buổi sáng thật.
  const larkUp = await fetch(`${FAKE_LARK}/health`).then((r) => r.ok).catch(() => false);
  if (larkUp) {
    await sleep(4000); // chờ report-service xử lý xong sự kiện bất đồng bộ
    await fetch(`${FAKE_LARK}/__messages`, { method: 'DELETE' });
    const rem = await api('POST', '/api/reminders/run', { token });
    const rep = await api('POST', '/api/reminders/report?force=true', { token });
    console.log(`Lark giả lập: nhắc việc HTTP ${rem.status}, báo cáo nhóm HTTP ${rep.status} — xem tại ${FAKE_LARK.replace('127.0.0.1', 'localhost')}`);
  } else {
    console.log('(Không thấy Lark giả lập — bỏ qua bước gửi nhắc việc. Chạy kèm docker-compose.demo.yml để demo Lark.)');
  }
  console.log(`Xong. Mở web: http://localhost:${ENV.FRONTEND_PORT || 5173}`);
})().catch((err) => {
  console.error('LỖI:', err.message);
  process.exit(1);
});
