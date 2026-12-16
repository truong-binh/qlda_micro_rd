// KIỂM THỬ TÍCH HỢP LIÊN SERVICE (hệ thống Docker thật + Fake Lark làm test double).
// Mỗi test đi qua ít nhất 2 service; ghi rõ luồng trong tên test.
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  api,
  loginByEmail,
  loginManager,
  createProject,
  EMAILS,
  lark,
  internalCall,
  serviceLogs,
  waitFor,
  uniq,
} = require('./lib/helpers');

let manager;
let rdPic; // Trần Thị Bình — PIC phòng RD
let ppPic; // Phạm Thị Dung — PIC phòng PP

test.before(async () => {
  manager = await loginManager();
  rdPic = (await loginByEmail(EMAILS.rdPic)).token;
  ppPic = (await loginByEmail(EMAILS.ppPic)).token;
});

const nodeOf = (detail, id) => detail.nodes.find((n) => n.node_id === id);
const getDetail = async (id, token = manager) => {
  const r = await api('GET', `/api/projects/${id}`, { token });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const patchNode = (projectId, nodeId, body, token = manager) =>
  api('PATCH', `/api/projects/${projectId}/nodes/${nodeId}`, { token, body });
const messagesFor = async (code) => (await lark.messages()).filter((m) => lark.textOf(m).includes(code));

test('I-01 Tạo dự án: gateway -> project-service (ghi projects) -> workflow-service (khởi tạo 27 bước, ngày dự kiến, PIC mặc định)', async () => {
  const p = await createProject(manager, { start_date: '2026-12-07' });
  const d = await getDetail(p.id);
  assert.equal(d.nodes.length, 27);
  const a1 = nodeOf(d, 'A1');
  assert.equal(a1.status, 'Chưa làm');
  assert.deepEqual(a1.pic, ['Trưởng phòng RD']);
  assert.match(a1.planned_date, /^2026-12-\d{2}$/);
  // dữ liệu bước nằm ở workflow-service, truy vấn trực tiếp theo projectIds cũng thấy
  const n = await api('GET', `/api/nodes?projectIds=${p.id}`, { token: manager });
  assert.equal(n.body[p.id].length, 27);
});

test('I-02 Sự kiện project.created: project-service -> report-service (bất đồng bộ) -> identity-service (danh bạ) -> Lark: báo trưởng phòng việc mới', async () => {
  await lark.clear();
  const p = await createProject(manager);
  const msgs = await waitFor(async () => {
    const m = await messagesFor(p.code);
    return m.length ? m : null;
  }, { message: 'tin giao việc tới Lark' });
  const toRdLead = msgs.filter((m) => m.receive_id === 'ou_demo_rd_lead');
  assert.ok(toRdLead.length >= 1, `trưởng phòng RD phải nhận tin; nhận: ${msgs.map((m) => m.receive_id)}`);
  assert.match(lark.textOf(toRdLead[0]), /Việc mới được giao/);
  // report-service ghi nhận sự kiện đã xử lý
  const recent = internalCall('report-service', 4004, 'GET', '/internal/events/recent');
  assert.ok(recent.body.some((e) => e.type === 'project.created' && e.projectId === p.id));
});

test('I-03 CHỐNG GỬI TRÙNG: nhận lại sự kiện project.created lần 2 -> không gửi thêm tin (sent_reminders UNIQUE)', async () => {
  const p = await createProject(manager);
  await waitFor(async () => (await messagesFor(p.code)).length > 0, { message: 'tin lần 1' });
  const before = (await messagesFor(p.code)).length;
  const r = internalCall('report-service', 4004, 'POST', '/internal/events', { type: 'project.created', projectId: p.id });
  assert.equal(r.status, 202);
  await waitFor(() => {
    const recent = internalCall('report-service', 4004, 'GET', '/internal/events/recent?limit=5');
    return recent.body.filter((e) => e.projectId === p.id && e.type === 'project.created').length >= 2;
  }, { message: 'xử lý sự kiện lặp' });
  assert.equal((await messagesFor(p.code)).length, before, 'không được gửi lặp');
  const hist = await api('GET', `/api/reminders/history?projectId=${p.id}&kind=assigned`, { token: manager });
  assert.equal(hist.status, 200);
  const rows = hist.body.items || hist.body;
  assert.ok(rows.length >= 1, 'lịch sử phải ghi các thông báo đã gửi');
});

test('I-04 Hoàn tất bước: workflow-service áp luật -> mở khoá bước kế tiếp; phát node.updated -> report-service báo Lark', async () => {
  const p = await createProject(manager);
  await waitFor(async () => (await messagesFor(p.code)).length > 0, { message: 'tin giao việc' });
  await lark.clear();
  const r = await patchNode(p.id, 'A1', { status: 'Đã xong' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'Đã xong');
  assert.match(r.body.actual_date, /^\d{4}-\d{2}-\d{2}$/, 'tự điền ngày thực tế');
  const d = await getDetail(p.id);
  assert.equal(nodeOf(d, 'B0').status, 'Đang làm', 'bước kế tiếp B0 phải tự mở');
  // report-service nhận node.updated, báo "bước được mở" cho người phụ trách B0
  const recent = await waitFor(() => {
    const ev = internalCall('report-service', 4004, 'GET', '/internal/events/recent?limit=10');
    return ev.body.find((e) => e.type === 'node.updated' && e.projectId === p.id && e.nodeId === 'A1');
  }, { message: 'report-service xử lý node.updated' });
  assert.ok(recent.results.completed || recent.results.started, JSON.stringify(recent.results));
  await waitFor(async () => (await messagesFor(p.code)).length > 0, { message: 'tin Lark sau khi hoàn tất bước' });
});

test('I-05 Luật phụ thuộc: không cho "Đã xong" khi bước trước chưa xong -> 409; dữ liệu không đổi', async () => {
  const p = await createProject(manager);
  const r = await patchNode(p.id, 'B2', { status: 'Đã xong' });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /B1/);
  const d = await getDetail(p.id);
  assert.equal(nodeOf(d, 'B2').status, 'Chưa làm');
});

test('I-06 Mở lại bước đã xong: các bước sau quay về "Chưa làm" (revert cascade), xoá ngày thực tế', async () => {
  const p = await createProject(manager);
  assert.equal((await patchNode(p.id, 'A1', { status: 'Đã xong' })).status, 200);
  assert.equal((await patchNode(p.id, 'B0', { status: 'Đã xong' })).status, 200);
  let d = await getDetail(p.id);
  assert.equal(nodeOf(d, 'B1').status, 'Đang làm');
  const r = await patchNode(p.id, 'A1', { status: 'Đang làm' });
  assert.equal(r.status, 200);
  assert.equal(r.body.actual_date, null);
  d = await getDetail(p.id);
  assert.equal(nodeOf(d, 'B0').status, 'Chưa làm');
  assert.equal(nodeOf(d, 'B1').status, 'Chưa làm');
});

test('I-07 Phân quyền theo danh bạ (identity) khi sửa bước (workflow): PIC sửa bước của mình; PIC phòng khác -> 403', async () => {
  const p = await createProject(manager);
  // Quản lý giao B0 (phòng RD) cho Trần Thị Bình
  assert.equal((await patchNode(p.id, 'B0', { pic: ['Trần Thị Bình'] })).status, 200);
  const own = await patchNode(p.id, 'B0', { notes: 'Đã đặt nguyên liệu' }, rdPic);
  assert.equal(own.status, 200, JSON.stringify(own.body));
  assert.equal(own.body.notes, 'Đã đặt nguyên liệu');
  // PIC thường không được đổi số ngày (trường bị loại bỏ, không lỗi) và không sửa bước người khác
  const other = await patchNode(p.id, 'B0', { notes: 'chen ngang' }, ppPic);
  assert.equal(other.status, 403);
  const notOwner = await patchNode(p.id, 'A1', { notes: 'x' }, rdPic);
  assert.equal(notOwner.status, 403);
});

test('I-08 Giao PIC mới: workflow-service phát sự kiện picChanged -> report-service DM đúng người qua Lark', async () => {
  const p = await createProject(manager);
  await waitFor(async () => (await messagesFor(p.code)).length > 0, { message: 'tin giao việc ban đầu' });
  await lark.clear();
  const r = await patchNode(p.id, 'B0', { pic: ['Trần Thị Bình'] });
  assert.equal(r.status, 200);
  const msg = await waitFor(async () => {
    const m = (await messagesFor(p.code)).filter((x) => x.receive_id === 'ou_demo_rd_pic');
    return m.length ? m[0] : null;
  }, { message: 'DM giao việc cho Trần Thị Bình' });
  assert.match(lark.textOf(msg), /B0/);
});

test('I-09 Đổi ngày bắt đầu (project-service): baseline planned_date giữ nguyên như hệ thống gốc; hạn tính động -> báo cáo (report-service) đổi theo', async () => {
  const p = await createProject(manager, { start_date: '2027-03-01' }); // tương lai: chưa có bước quá hạn
  const before = nodeOf(await getDetail(p.id), 'B2').planned_date;
  let prog = await api('GET', '/api/reports/progress', { token: manager });
  assert.ok(!prog.body.overdue.some((x) => x.project_code === p.code));
  const r = await api('PATCH', `/api/projects/${p.id}`, { token: manager, body: { start_date: '2026-09-01' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.start_date, '2026-09-01');
  // Mốc dự kiến (baseline) KHÔNG trôi — đúng thiết kế của backend gốc.
  assert.equal(nodeOf(await getDetail(p.id), 'B2').planned_date, before);
  // Hạn thực tế tính từ start_date mới -> A1 đã quá hạn trong báo cáo.
  prog = await api('GET', '/api/reports/progress', { token: manager });
  assert.ok(prog.body.overdue.some((x) => x.project_code === p.code && x.node_id === 'A1'));
});

test('I-10 Nhân bản dự án: project-service tạo dự án mới -> workflow-service sao chép bước (PIC, ghi chú, trạng thái)', async () => {
  const src = await createProject(manager);
  await patchNode(src.id, 'A1', { notes: 'Ghi chú gốc', pic: ['Nguyễn Văn An'] });
  const code = uniq('CP');
  const r = await api('POST', `/api/projects/${src.id}/copy`, { token: manager, body: { code, name: 'Bản sao kiểm thử' } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const copy = await getDetail(r.body.id);
  assert.equal(copy.project.code, code);
  assert.equal(copy.nodes.length, 27);
  assert.equal(nodeOf(copy, 'A1').notes, 'Ghi chú gốc');
  assert.deepEqual(nodeOf(copy, 'A1').pic, ['Nguyễn Văn An']);
});

test('I-11 Xoá dự án (saga): workflow-service xoá bước -> project-service xoá dự án; không còn dữ liệu mồ côi', async () => {
  const p = await createProject(manager);
  const del = await api('DELETE', `/api/projects/${p.id}`, { token: manager });
  assert.equal(del.status, 200);
  const nodes = internalCall('workflow-service', 4003, 'GET', `/internal/projects/${p.id}/nodes`);
  assert.equal(nodes.status, 200);
  assert.deepEqual(nodes.body, []);
});

test('I-12 Idempotency-Key: gửi lại cùng yêu cầu tạo dự án -> chỉ 1 dự án, lần 2 là bản phát lại', async () => {
  const key = `it-${Date.now()}-abcdef`;
  const body = { code: uniq('IK'), name: 'Idempotent', type: 'Mới', start_date: '2026-12-01' };
  const a = await api('POST', '/api/projects', { token: manager, body, headers: { 'Idempotency-Key': key } });
  const b = await api('POST', '/api/projects', { token: manager, body, headers: { 'Idempotency-Key': key } });
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);
  assert.equal(b.headers.get('idempotent-replay'), 'true');
  assert.equal(a.body.id, b.body.id);
  const list = await api('GET', '/api/projects', { token: manager });
  assert.equal(list.body.filter((x) => x.code === body.code).length, 1);
});

test('I-13 Báo cáo & thống kê (report-service) đọc dữ liệu thật từ project-service + workflow-service', async () => {
  const p = await createProject(manager, { start_date: '2026-10-01' }); // đã quá hạn nhiều bước
  const s = await api('GET', '/api/reports/summary', { token: manager });
  assert.equal(s.status, 200);
  const row = s.body.projects.find((x) => x.project_code === p.code);
  assert.ok(row, 'thống kê phải có dự án vừa tạo');
  assert.equal(row.total, 27);
  assert.equal(row.done, 0);
  assert.ok(row.late >= 1, 'dự án bắt đầu 01/10 phải có bước trễ');
  assert.ok(s.body.total_projects >= 1);
  const prog = await api('GET', '/api/reports/progress', { token: manager });
  assert.ok(prog.body.overdue.some((x) => x.project_code === p.code), 'bước A1 của dự án bắt đầu 01/10 phải quá hạn');
});

test('I-14 Khách chỉ xem: with-nodes (project + workflow) trả bảng Ngày hàng về, ẩn ghi chú nhánh B', async () => {
  const p = await createProject(manager);
  await patchNode(p.id, 'B2', { notes: 'Công thức bí mật' });
  const guest = (await api('POST', '/api/auth/guest')).body.token;
  const r = await api('GET', '/api/projects/with-nodes', { token: guest });
  assert.equal(r.status, 200);
  const mine = r.body.find((x) => x.project.code === p.code);
  assert.ok(mine);
  assert.ok(!JSON.stringify(mine).includes('Công thức bí mật'), 'khách không được thấy ghi chú nhánh B');
});

test('I-15 Đăng nhập qua bot Lark: webhook -> chatbot-service -> identity-service cấp OTP -> Lark DM -> web đăng nhập bằng mã', async () => {
  await lark.clear();
  const evt = {
    schema: '2.0',
    header: { event_id: `evt-${Date.now()}`, event_type: 'im.message.receive_v1', token: 'test-verify-token' },
    event: {
      sender: { sender_id: { open_id: 'ou_demo_rd_pic' } },
      message: { chat_id: 'oc_p2p_binh', chat_type: 'p2p', message_type: 'text', content: JSON.stringify({ text: 'đăng nhập' }) },
    },
  };
  const w = await api('POST', '/api/lark/webhook', { body: evt });
  assert.equal(w.status, 200);
  const msg = await waitFor(async () => (await lark.messages()).find((m) => /Mã đăng nhập/.test(lark.textOf(m))), {
    message: 'bot gửi mã đăng nhập',
  });
  assert.equal(msg.receive_id, 'oc_p2p_binh');
  const code = lark.textOf(msg).match(/(\d{6})/)[1];
  const v = await api('POST', '/api/auth/verify-lark', { body: { code } });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.equal(v.body.user.picName, 'Trần Thị Bình');
  assert.equal(v.body.user.role, 'PIC');
  // dùng lại mã -> bị từ chối
  assert.equal((await api('POST', '/api/auth/verify-lark', { body: { code } })).status, 400);
});

test('I-16 Thành viên mới vào nhóm Lark: chatbot-service đọc Lark -> identity-service lưu danh bạ -> web thấy PIC mới', async () => {
  const evt = {
    schema: '2.0',
    header: { event_id: `evt-add-${Date.now()}`, event_type: 'im.chat.member.user.added_v1', token: 'test-verify-token' },
    event: { chat_id: 'oc_group', users: [{ user_id: { open_id: 'ou_new_member' } }] },
  };
  assert.equal((await api('POST', '/api/lark/webhook', { body: evt })).status, 200);
  const found = await waitFor(async () => {
    const r = await api('GET', '/api/pic-members', { token: manager });
    return JSON.stringify(r.body).includes('Đỗ Thị Hoa') ? r.body : null;
  }, { message: 'PIC mới xuất hiện trong danh bạ' });
  assert.ok(found);
  const lookup = internalCall('identity-service', 4001, 'GET', '/internal/members/lookup?open_id=ou_new_member');
  assert.equal(lookup.body.dept, 'RD');
});

test('I-17 Góp ý qua bot: menu Góp ý -> tin nhắn kế tiếp lưu vào chatbot_db -> Quản lý xem & xử lý trên web', async () => {
  const marker = `Góp ý kiểm thử ${Date.now()}`;
  const menu = {
    schema: '2.0',
    header: { event_id: `evt-menu-${Date.now()}`, event_type: 'application.bot.menu_v6', token: 'test-verify-token' },
    event: { event_key: 'suggestion', operator: { operator_id: { open_id: 'ou_demo_rd_pic' } } },
  };
  assert.equal((await api('POST', '/api/lark/webhook', { body: menu })).status, 200);
  await waitFor(async () => (await lark.messages()).some((m) => /nhập nội dung góp ý/.test(lark.textOf(m))), {
    message: 'bot mời nhập góp ý',
  });
  const msg = {
    schema: '2.0',
    header: { event_id: `evt-msg-${Date.now()}`, event_type: 'im.message.receive_v1', token: 'test-verify-token' },
    event: {
      sender: { sender_id: { open_id: 'ou_demo_rd_pic' } },
      message: { chat_id: 'oc_p2p_binh', chat_type: 'p2p', message_type: 'text', content: JSON.stringify({ text: marker }) },
    },
  };
  assert.equal((await api('POST', '/api/lark/webhook', { body: msg })).status, 200);
  const sug = await waitFor(async () => {
    const r = await api('GET', '/api/feedback', { token: manager });
    return r.body.suggestions.find((s) => s.message === marker);
  }, { message: 'góp ý được lưu' });
  assert.equal(sug.pic_name, 'Trần Thị Bình');
  assert.equal((await api('DELETE', `/api/feedback/suggestion/${sug.id}`, { token: manager })).status, 200);
  assert.equal((await api('DELETE', `/api/feedback/suggestion/${sug.id}`, { token: manager })).status, 404);
});

test('I-18 Truy vết: cùng X-Request-Id xuất hiện trong log gateway, project-service và workflow-service', async () => {
  const rid = `trace-${Date.now()}`;
  const p = await createProject(manager);
  const r = await api('GET', `/api/projects/${p.id}`, { token: manager, headers: { 'X-Request-Id': rid } });
  assert.equal(r.status, 200);
  await waitFor(() => serviceLogs('workflow-service', '2m').includes(rid), { message: 'requestId trong log workflow' });
  assert.ok(serviceLogs('api-gateway', '2m').includes(rid));
  assert.ok(serviceLogs('project-service', '2m').includes(rid));
});
