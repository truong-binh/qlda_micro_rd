// Unit test chatbot-service: giải mã event Lark, xác thực PIC qua identity-service,
// phân quyền công cụ update_node. Client gọi service khác được thay bằng bản giả
// trong bộ nhớ (chỉ ở mức unit test).
process.env.JWT_SECRET = 'chatbot-unit-test-secret';
process.env.INTERNAL_SERVICE_TOKEN = 'unit-internal';
process.env.LARK_ENCRYPT_KEY = 'lark-test-encrypt-key';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const projects = [{ id: 1, code: 'RD-1', name: 'Gel bôi trơn' }];
const nodesById = {
  B2: { node_id: 'B2', status: 'Đang làm', dept: 'RD', pic: ['Trần Thị Bình'], notes: '' },
  B3: { node_id: 'B3', status: 'Đã xong', dept: 'RD', pic: ['Trần Thị Bình'], notes: 'cũ', actual_date: '2026-12-01' },
};
const directory = {
  ou_bình: { pic_name: 'Trần Thị Bình', email: 'pic.rd@example.com', dept: 'RD', lead_depts: [] },
  ou_an: { pic_name: 'Nguyễn Văn An', email: 'tp.rd@example.com', dept: 'RD', lead_depts: ['RD'] },
  ou_cường: { pic_name: 'Lê Văn Cường', dept: 'PP', lead_depts: ['PP'] },
};
const patches = [];
let patchFailure = null; // lỗi giả lập workflow-service trả về (null = thành công)
const fakeClients = {
  listProjects: async () => projects,
  getProjectNode: async (_pid, nodeId) => nodesById[nodeId] || null,
  patchNodeAsChatbot: async (pid, nodeId, payload) => {
    if (patchFailure) throw patchFailure;
    patches.push({ pid, nodeId, payload });
    return { node: { ...nodesById[nodeId], ...payload } };
  },
  findMemberByName: async (name) => Object.values(directory).find((m) => m.pic_name.includes(name)) || null,
  getMemberByOpenId: async (oid) => directory[oid] || null,
  getMemberByEmail: async (email) => Object.values(directory).find((m) => m.email === email) || null,
  listAllMembers: async () => Object.values(directory),
  getTemplateNodes: async () => [],
  listProjectsWithNodes: async () => [],
  getProjectDetail: async () => ({ project: projects[0], nodes: Object.values(nodesById) }),
};
const p = require.resolve('../src/clients');
require.cache[p] = { id: p, filename: p, loaded: true, exports: fakeClients };

const { parseEventBody } = require('../src/lark/larkCrypto');
const { resolvePicByOpenId } = require('../src/chatbot/chatAuth');
const { executeTool } = require('../src/chatbot/tools');

function larkEncrypt(obj, key) {
  const k = crypto.createHash('sha256').update(key).digest();
  const iv = crypto.randomBytes(16);
  const c = crypto.createCipheriv('aes-256-cbc', k, iv);
  return Buffer.concat([iv, c.update(JSON.stringify(obj)), c.final()]).toString('base64');
}

test('CB-U01 giải mã event Lark (AES-256-CBC) đúng chuẩn Lark; body không mã hoá giữ nguyên', () => {
  const evt = { header: { event_type: 'im.message.receive_v1' }, event: { message: { content: '{"text":"Tiến độ RD-1?"}' } } };
  assert.deepEqual(parseEventBody({ encrypt: larkEncrypt(evt, 'lark-test-encrypt-key') }), evt);
  assert.deepEqual(parseEventBody({ type: 'url_verification', challenge: 'abc' }), { type: 'url_verification', challenge: 'abc' });
  assert.throws(() => parseEventBody({ encrypt: larkEncrypt(evt, 'khoa-khac') }));
});

test('CB-U02 xác thực người nhắn Lark qua identity-service: có trong danh bạ -> authed + phòng trưởng', async () => {
  const an = await resolvePicByOpenId('ou_an');
  assert.equal(an.authed, true);
  assert.equal(an.picName, 'Nguyễn Văn An');
  assert.deepEqual(an.leadDepts, ['RD']);
  const stranger = await resolvePicByOpenId('ou_la');
  assert.equal(stranger.authed, false);
  assert.equal((await resolvePicByOpenId('')).authed, false);
});

const ctxOf = async (oid) => ({ ...(await resolvePicByOpenId(oid)) });

test('CB-U03 update_node: người lạ (chưa xác thực) không sửa được', async () => {
  patches.length = 0;
  const r = await executeTool('update_node', { query: 'RD-1', node_code: 'B2', status: 'Đã xong' }, await ctxOf('ou_la'));
  assert.ok(r.error);
  assert.equal(patches.length, 0);
});

test('CB-U04 update_node: PIC phòng khác (không phải chủ bước, không trưởng phòng RD) bị từ chối', async () => {
  patches.length = 0;
  const r = await executeTool('update_node', { query: 'RD-1', node_code: 'B2', status: 'Đã xong' }, await ctxOf('ou_cường'));
  assert.match(r.error, /chỉ sửa được bước của mình/);
  assert.equal(patches.length, 0);
});

test('CB-U05 update_node: chủ bước báo Đã xong -> gửi workflow-service, tự điền ngày hôm nay', async () => {
  patches.length = 0;
  const r = await executeTool('update_node', { query: 'rd-1', node_code: 'b2', status: 'Đã xong' }, await ctxOf('ou_bình'));
  assert.equal(r.ok, true);
  assert.equal(patches.length, 1);
  assert.equal(patches[0].nodeId, 'B2');
  assert.equal(patches[0].payload.status, 'Đã xong');
  assert.match(patches[0].payload.actual_date, /^\d{4}-\d{2}-\d{2}$/);
});

test('CB-U06 update_node: PIC thường không tự chọn ngày thực tế; bước đã xong không sửa được ghi chú', async () => {
  patches.length = 0;
  await executeTool('update_node', { query: 'RD-1', node_code: 'B2', status: 'Đang làm', actual_date: '2026-01-01' }, await ctxOf('ou_bình'));
  assert.equal(patches[0].payload.actual_date, undefined);
  const r = await executeTool('update_node', { query: 'RD-1', node_code: 'B3', notes: 'mới' }, await ctxOf('ou_bình'));
  assert.match(r.error, /đã kết thúc/);
});

test('CB-U07 update_node: trưởng phòng RD sửa được bước của phòng (kể cả ngày thực tế)', async () => {
  patches.length = 0;
  const r = await executeTool('update_node', { query: 'RD-1', node_code: 'B3', notes: 'TP ghi', actual_date: '2026-12-02' }, await ctxOf('ou_an'));
  assert.equal(r.ok, true);
  assert.deepEqual(patches[0].payload, { notes: 'TP ghi', actual_date: '2026-12-02', status: 'Đã xong' });
});

test('CB-U08 update_node: workflow-service báo 409 (bước phụ thuộc chưa xong) -> trả lời người dùng, không ném lỗi', async () => {
  patchFailure = Object.assign(new Error('Bước phụ thuộc chưa hoàn tất: B1'), { status: 409 });
  try {
    const r = await executeTool('update_node', { query: 'RD-1', node_code: 'B2', status: 'Đã xong' }, await ctxOf('ou_bình'));
    assert.match(r.error, /Chưa thể hoàn tất bước B2: Bước phụ thuộc chưa hoàn tất/);
  } finally {
    patchFailure = null;
  }
});

test('CB-U09 tool không tồn tại / dự án không tìm thấy -> thông báo lỗi thân thiện', async () => {
  assert.match((await executeTool('drop_database', {}, {})).error, /Tool không tồn tại/);
  const r = await executeTool('update_node', { query: 'KHONG-CO', node_code: 'B2', status: 'Đã xong' }, await ctxOf('ou_bình'));
  assert.ok(r.error);
});
