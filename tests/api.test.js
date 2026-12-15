// KIỂM THỬ API (qua API Gateway, hệ thống Docker thật): từng service — dữ liệu hợp lệ,
// dữ liệu sai, phân quyền, mã HTTP, định dạng lỗi thống nhất.
const test = require('node:test');
const assert = require('node:assert/strict');
const { api, loginByEmail, loginManager, createProject, EMAILS, ENV, internalCall, uniq } = require('./lib/helpers');

let manager;
let pic; // Trần Thị Bình (PIC phòng RD)
let viewer; // email không có trong danh bạ PIC
let guest;

test.before(async () => {
  manager = await loginManager();
  pic = (await loginByEmail(EMAILS.rdPic)).token;
  viewer = (await loginByEmail('khach.ngoai@example.com')).token;
  guest = (await api('POST', '/api/auth/guest')).body.token;
});

const isError = (body, code) => {
  assert.equal(typeof body.error, 'string');
  assert.ok(body.error.length > 0);
  if (code) assert.equal(body.code, code);
  assert.ok(body.requestId, 'lỗi phải kèm requestId để tra log');
};

// ======================= GATEWAY =======================
test('A-GW-01 /health và /health/services: gateway + 5 service UP, mỗi service có database OK', async () => {
  assert.equal((await api('GET', '/health')).status, 200);
  const r = await api('GET', '/health/services');
  assert.equal(r.status, 200);
  assert.equal(r.body.services.length, 5);
  for (const s of r.body.services) {
    assert.equal(s.status, 'UP', s.service);
    assert.equal(s.database.ok, true, `${s.service} database`);
  }
});

test('A-GW-02 route không tồn tại -> 404 JSON; /internal bị chặn từ bên ngoài', async () => {
  const r = await api('GET', '/api/khong-ton-tai', { token: manager });
  assert.equal(r.status, 404);
  isError(r.body, 'ROUTE_NOT_FOUND');
  assert.equal((await api('GET', '/internal/projects')).status, 404);
  assert.equal((await api('GET', '/api/internal/members', { token: manager })).status, 404);
});

test('A-GW-03 X-Request-Id được trả lại cho client (truy vết xuyên service)', async () => {
  const r = await api('GET', '/api/projects', { token: manager, headers: { 'X-Request-Id': 'api-test-req-0001' } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-request-id'), 'api-test-req-0001');
});

// ======================= IDENTITY =======================
test('A-ID-01 request-code: email sai định dạng / thiếu -> 400', async () => {
  const r = await api('POST', '/api/auth/request-code', { body: { email: 'khong-phai-email' } });
  assert.equal(r.status, 400);
  isError(r.body, 'VALIDATION_ERROR');
  assert.equal((await api('POST', '/api/auth/request-code', { body: {} })).status, 400);
  assert.equal((await api('POST', '/api/auth/request-code', { body: '{hỏng', headers: { 'Content-Type': 'application/json' } })).status, 400);
});

// Giữ đúng hành vi backend gốc: sai OTP trả 400 + thông báo (frontend hiển thị body.error).
test('A-ID-02 verify: mã OTP sai -> 400 "Mã không đúng"; thiếu mã -> 400', async () => {
  await api('POST', '/api/auth/request-code', { body: { email: EMAILS.ppPic } });
  const r = await api('POST', '/api/auth/verify', { body: { email: EMAILS.ppPic, code: '000000' } });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Mã không đúng');
  isError(r.body);
  assert.equal((await api('POST', '/api/auth/verify', { body: { email: EMAILS.ppPic } })).status, 400);
});

test('A-ID-03 verify-lark: mã bot không tồn tại -> 400; mã sai định dạng -> 400', async () => {
  const r = await api('POST', '/api/auth/verify-lark', { body: { code: '999999' } });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Mã không đúng hoặc đã hết hạn/);
  assert.equal((await api('POST', '/api/auth/verify-lark', { body: { code: 'abc' } })).status, 400);
});

test('A-ID-04 đăng nhập OTP: PIC trong danh bạ -> role PIC; email ngoài danh bạ -> viewer', async () => {
  const me = await api('GET', '/api/auth/me', { token: pic });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.role, 'PIC');
  assert.equal(me.body.user.picName, 'Trần Thị Bình');
  const v = await api('GET', '/api/auth/me', { token: viewer });
  assert.equal(v.body.user.role, 'viewer');
});

test('A-ID-05 khách chỉ xem: token role guest; nâng quyền bị cấm', async () => {
  const me = await api('GET', '/api/auth/me', { token: guest });
  assert.equal(me.body.user.role, 'guest');
  const r = await api('POST', '/api/auth/elevate', { token: guest, body: { code: ENV.MANAGER_CODE } });
  assert.equal(r.status, 403);
});

test('A-ID-06 nâng quyền: sai mã -> 403; đúng mã -> role manager', async () => {
  assert.equal((await api('POST', '/api/auth/elevate', { token: pic, body: { code: 'SAI-MA' } })).status, 403);
  const me = await api('GET', '/api/auth/me', { token: manager });
  assert.equal(me.body.user.role, 'manager');
});

test('A-ID-07 danh bạ PIC: PIC xem được; khách bị cấm', async () => {
  const r = await api('GET', '/api/pic-members', { token: pic });
  assert.equal(r.status, 200);
  const names = JSON.stringify(r.body);
  assert.match(names, /Trần Thị Bình/);
  assert.match(names, /Nguyễn Văn An/);
  assert.equal((await api('GET', '/api/pic-members', { token: guest })).status, 403);
});

test('A-ID-08 sửa danh bạ PIC: chỉ Quản lý; thiếu tên -> 400; xoá người không tồn tại -> 404', async () => {
  const body = { email: EMAILS.ppPic, pic_name: 'Phạm Thị Dung', dept: 'PP', lead_depts: [] };
  assert.equal((await api('POST', '/api/pic-members', { token: pic, body })).status, 403);
  assert.equal((await api('POST', '/api/pic-members', { token: manager, body: { email: EMAILS.ppPic } })).status, 400);
  const ok = await api('POST', '/api/pic-members', { token: manager, body });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const del = await api('DELETE', '/api/pic-members?email=khong.ton.tai@example.com', { token: manager });
  assert.equal(del.status, 404);
});

// ======================= PROJECT =======================
test('A-PJ-01 tạo dự án: thiếu trường / ngày sai / trạng thái sai -> 400', async () => {
  const base = { code: uniq('V'), name: 'X', type: 'Mới', start_date: '2026-12-01' };
  for (const bad of [
    { ...base, code: undefined },
    { ...base, start_date: '01/12/2026' },
    { ...base, start_date: '2026-02-30' },
    { ...base, status: 'Đã huỷ' },
    { ...base, code: 'x'.repeat(51) },
  ]) {
    const r = await api('POST', '/api/projects', { token: manager, body: bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
    isError(r.body, 'VALIDATION_ERROR');
  }
});

test('A-PJ-02 tạo dự án: PIC / viewer không có quyền -> 403', async () => {
  const body = { code: uniq('V'), name: 'X', type: 'Mới', start_date: '2026-12-01' };
  assert.equal((await api('POST', '/api/projects', { token: pic, body })).status, 403);
  assert.equal((await api('POST', '/api/projects', { token: viewer, body })).status, 403);
});

test('A-PJ-03 tạo dự án hợp lệ -> 201; xem chi tiết có 27 bước; trùng mã -> 409', async () => {
  const p = await createProject(manager);
  assert.ok(p.id > 0);
  const d = await api('GET', `/api/projects/${p.id}`, { token: manager });
  assert.equal(d.status, 200);
  assert.equal(d.body.project.code, p.code);
  assert.equal(d.body.nodes.length, 27);
  const dup = await api('POST', '/api/projects', { token: manager, body: { code: p.code, name: 'Trùng', type: 'X', start_date: '2026-12-01' } });
  assert.equal(dup.status, 409);
  isError(dup.body, 'CONFLICT');
});

test('A-PJ-04 id dự án sai kiểu -> 400; không tồn tại -> 404', async () => {
  assert.equal((await api('GET', '/api/projects/abc', { token: manager })).status, 400);
  const r = await api('GET', '/api/projects/987654321', { token: manager });
  assert.equal(r.status, 404);
  isError(r.body, 'NOT_FOUND');
});

test('A-PJ-05 sửa dự án: trường ngoài whitelist -> 400; trạng thái hợp lệ -> 200; PIC -> 403', async () => {
  const p = await createProject(manager);
  assert.equal((await api('PATCH', `/api/projects/${p.id}`, { token: manager, body: { id: 1 } })).status, 400);
  assert.equal((await api('PATCH', `/api/projects/${p.id}`, { token: manager, body: { status: 'Sai' } })).status, 400);
  assert.equal((await api('PATCH', `/api/projects/${p.id}`, { token: pic, body: { status: 'Pending' } })).status, 403);
  const ok = await api('PATCH', `/api/projects/${p.id}`, { token: manager, body: { status: 'Pending', name: 'Tên đã sửa' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, 'Pending');
  assert.equal(ok.body.name, 'Tên đã sửa');
});

test('A-PJ-06 danh sách dự án & with-nodes: khách chỉ được xem with-nodes', async () => {
  assert.equal((await api('GET', '/api/projects', { token: pic })).status, 200);
  const w = await api('GET', '/api/projects/with-nodes', { token: guest });
  assert.equal(w.status, 200);
  assert.ok(Array.isArray(w.body));
  assert.equal((await api('GET', '/api/projects', { token: guest })).status, 403);
});

test('A-PJ-07 xoá dự án -> 200, xem lại -> 404; xoá lần 2 -> 404', async () => {
  const p = await createProject(manager);
  const del = await api('DELETE', `/api/projects/${p.id}`, { token: manager });
  assert.equal(del.status, 200);
  assert.equal(del.body.nodesDeleted, 27);
  assert.equal((await api('GET', `/api/projects/${p.id}`, { token: manager })).status, 404);
  assert.equal((await api('DELETE', `/api/projects/${p.id}`, { token: manager })).status, 404);
});

test('A-PJ-08 nhập dự án hàng loạt: body sai -> 400', async () => {
  const r = await api('POST', '/api/projects/seed/from-payload', { token: manager, body: { projects: 'x' } });
  assert.equal(r.status, 400);
});

// ======================= WORKFLOW =======================
test('A-WF-01 quy trình mẫu: 27 bước A1..G3 kèm phòng, thời lượng, phụ thuộc', async () => {
  const r = await api('GET', '/api/workflow/template', { token: pic });
  assert.equal(r.status, 200);
  assert.equal(r.body.nodes.length, 27);
  assert.equal(r.body.nodes[0].code, 'A1');
});

test('A-WF-02 lấy bước nhiều dự án: projectIds sai -> 400; danh sách rỗng -> {}', async () => {
  assert.equal((await api('GET', '/api/nodes?projectIds=1,abc', { token: pic })).status, 400);
  assert.equal((await api('GET', '/api/nodes?projectIds=-1', { token: pic })).status, 400);
  const empty = await api('GET', '/api/nodes?projectIds=', { token: pic });
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body, {});
});

test('A-WF-03 sửa bước: trạng thái sai / trường lạ -> 400; bước không tồn tại -> 404; viewer -> 403', async () => {
  const p = await createProject(manager);
  const url = `/api/projects/${p.id}/nodes`;
  assert.equal((await api('PATCH', `${url}/A1`, { token: manager, body: { status: 'Xong' } })).status, 400);
  assert.equal((await api('PATCH', `${url}/A1`, { token: manager, body: { project_id: 1 } })).status, 400);
  assert.equal((await api('PATCH', `${url}/A1`, { token: manager, body: { duration: -3 } })).status, 400);
  assert.equal((await api('PATCH', `${url}/Z9`, { token: manager, body: { notes: 'x' } })).status, 404);
  assert.equal((await api('PATCH', `${url}/A1`, { token: viewer, body: { notes: 'x' } })).status, 403);
  const ok = await api('PATCH', `${url}/A1`, { token: manager, body: { notes: 'Ghi chú hợp lệ' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.notes, 'Ghi chú hợp lệ');
});

test('A-WF-04 upload khi CHƯA cấu hình Cloudinary -> 503 rõ ràng (không treo, không 500)', async () => {
  const fd = new FormData();
  fd.append('file', new Blob(['hello'], { type: 'text/plain' }), 'a.txt');
  const res = await fetch(`${require('./lib/helpers').GATEWAY}/api/uploads`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${manager}` },
    body: fd,
  });
  const body = await res.json();
  assert.equal(res.status, 503);
  assert.match(body.error, /Cloudinary|tải file|upload/i);
});

// ======================= REPORT =======================
test('A-RP-01 báo cáo tiến độ: 200 với counts + danh sách quá hạn/đến hạn/sắp đến hạn', async () => {
  const r = await api('GET', '/api/reports/progress', { token: pic });
  assert.equal(r.status, 200);
  for (const k of ['overdue', 'dueToday', 'dueSoon']) {
    assert.ok(Array.isArray(r.body[k]));
    assert.equal(typeof r.body.counts[k], 'number');
  }
});

test('A-RP-02 thống kê dự án: lọc trạng thái hợp lệ -> 200; trạng thái sai -> 400', async () => {
  const ok = await api('GET', `/api/reports/summary?status=${encodeURIComponent('Đang hoạt động')}`, { token: pic });
  assert.equal(ok.status, 200);
  assert.equal((await api('GET', '/api/reports/summary?status=abc', { token: pic })).status, 400);
});

test('A-RP-03 chạy nhắc việc (dryRun): chỉ Quản lý; PIC -> 403', async () => {
  assert.equal((await api('POST', '/api/reminders/run?dryRun=true', { token: pic })).status, 403);
  const r = await api('POST', '/api/reminders/run?dryRun=true', { token: manager });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('A-RP-04 lịch sử thông báo: limit/kind sai -> 400; hợp lệ -> 200', async () => {
  assert.equal((await api('GET', '/api/reminders/history?limit=0', { token: manager })).status, 400);
  assert.equal((await api('GET', '/api/reminders/history?kind=khong-co', { token: manager })).status, 400);
  const r = await api('GET', '/api/reminders/history?limit=5', { token: manager });
  assert.equal(r.status, 200);
});

// ======================= CHATBOT =======================
test('A-CB-01 góp ý/feedback: Quản lý xem được; PIC -> 403', async () => {
  const r = await api('GET', '/api/feedback', { token: manager });
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.body.feedback) && Array.isArray(r.body.suggestions));
  assert.equal((await api('GET', '/api/feedback', { token: pic })).status, 403);
});

test('A-CB-02 xoá feedback/góp ý: id sai -> 400; không tồn tại -> 404', async () => {
  assert.equal((await api('DELETE', '/api/feedback/feedback/abc', { token: manager })).status, 400);
  assert.equal((await api('DELETE', '/api/feedback/feedback/987654', { token: manager })).status, 404);
  assert.equal((await api('DELETE', '/api/feedback/suggestion/987654', { token: manager })).status, 404);
});

test('A-CB-03 webhook Lark: url_verification đúng token -> challenge; sai token -> 401; payload mã hoá hỏng -> 400', async () => {
  const ok = await api('POST', '/api/lark/webhook', { body: { type: 'url_verification', challenge: 'xyz', token: 'test-verify-token' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.challenge, 'xyz');
  const bad = await api('POST', '/api/lark/webhook', { body: { type: 'url_verification', challenge: 'xyz', token: 'sai' } });
  assert.equal(bad.status, 401);
  const enc = await api('POST', '/api/lark/webhook', { body: { encrypt: 'khong-phai-base64-hop-le' } });
  assert.equal(enc.status, 400);
});

// ======================= INTERNAL API (gọi trong mạng Docker) =======================
test('A-IN-01 API nội bộ: thiếu/sai X-Internal-Token -> 401; đúng token -> 200', async () => {
  assert.equal(internalCall('project-service', 4002, 'GET', '/internal/projects', undefined, { token: '' }).status, 401);
  assert.equal(internalCall('identity-service', 4001, 'GET', '/internal/members', undefined, { token: 'sai' }).status, 401);
  const r = internalCall('identity-service', 4001, 'GET', `/internal/members/lookup?email=${EMAILS.rdLead}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.lead_depts, ['RD']);
  assert.equal(internalCall('identity-service', 4001, 'GET', '/internal/members/lookup?email=x@y.z').status, 404);
});

test('A-IN-02 sự kiện nội bộ sai định dạng -> 400; đúng -> 202 Accepted', async () => {
  assert.equal(internalCall('report-service', 4004, 'POST', '/internal/events', { type: 'hack' }).status, 400);
  const r = internalCall('report-service', 4004, 'POST', '/internal/events', { type: 'project.created', projectId: 987654 });
  assert.equal(r.status, 202);
});
