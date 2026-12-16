// Unit test report-service: kiểm tra sự kiện, tính ngày dự kiến, thống kê, soạn tin nhắc việc.
process.env.JWT_SECRET = 'report-unit-test-secret';
process.env.INTERNAL_SERVICE_TOKEN = 'unit-internal';
process.env.APP_URL = 'https://qlda.example.com';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateEvent } = require('../src/services/eventHandler');
const reminders = require('../src/services/reminderService');
const { statOf } = require('../src/services/statsService');

test('RP-U01 validateEvent: chỉ nhận project.created / node.updated với projectId, nodeId hợp lệ', () => {
  assert.deepEqual(validateEvent({ type: 'project.created', projectId: '5' }), { type: 'project.created', projectId: 5 });
  assert.equal(validateEvent({ type: 'node.updated', projectId: 5, nodeId: 'B12' }).nodeId, 'B12');
  assert.throws(() => validateEvent({ type: 'project.deleted', projectId: 5 }), { status: 400 });
  assert.throws(() => validateEvent({ type: 'project.created', projectId: 0 }), { status: 400 });
  assert.throws(() => validateEvent({ type: 'project.created', projectId: 'abc' }), { status: 400 });
  assert.throws(() => validateEvent({ type: 'node.updated', projectId: 5, nodeId: '../x' }), { status: 400 });
  assert.throws(() => validateEvent(null), { status: 400 });
});

const project = { id: 1, code: 'RD-1', name: 'Gel', start_date: '2026-12-01', status: 'Đang hoạt động' };
const nodes = [
  { node_id: 'A1', node_name: 'Phê duyệt', after: [], duration: 3, status: 'Đã xong', actual_date: '2026-12-03', dept: 'RD', pic: ['An'] },
  { node_id: 'B0', node_name: 'Order', after: ['A1'], duration: 2, status: 'Đang làm', actual_date: null, dept: 'RD', pic: ['Bình'] },
  { node_id: 'B1', node_name: 'Chuẩn bị', after: ['B0'], duration: 5, status: 'Chưa làm', actual_date: null, dept: 'PP', pic: [] },
  { node_id: 'B2', node_name: 'Bỏ', after: ['B1'], duration: 1, status: 'Bỏ qua', actual_date: null, dept: 'RD', pic: [] },
];

test('RP-U02 dueMapFromNodes: ngày dự kiến tăng dần theo phụ thuộc, đổi duration -> dời ngày', () => {
  const m1 = reminders.dueMapFromNodes(project, nodes);
  assert.ok(m1.B0 > m1.A1 || m1.B0 >= '2026-12-03');
  assert.ok(m1.B1 > m1.B0);
  const longer = nodes.map((n) => (n.node_id === 'B0' ? { ...n, duration: 10 } : n));
  const m2 = reminders.dueMapFromNodes(project, longer);
  assert.ok(m2.B1 > m1.B1, 'tăng số ngày bước trước phải dời hạn bước sau');
  assert.equal(m2.A1, m1.A1);
});

test('RP-U03 statOf: % hoàn thành không tính bước Bỏ qua, xác định bước hiện tại', () => {
  const s = statOf({ project, nodes });
  assert.equal(s.total, 3);
  assert.equal(s.done, 1);
  assert.equal(s.percent, 33);
  assert.match(s.current_step, /^B0/);
});

test('RP-U04 composeMessage: tin nhắc việc có mã + tên dự án, link mở dự án, cảnh báo chưa phân công', () => {
  const it = (kind, extra = {}) => ({
    kind,
    project,
    node: nodes[1],
    dueLabel: '05/12',
    lateDays: 2,
    ...extra,
  });
  const msg = reminders.composeMessage([it('assigned'), it('overdue', { unassigned: true })]);
  assert.match(msg, /Việc mới được giao/);
  assert.match(msg, /\[RD-1\] Gel – B0 Order/);
  assert.match(msg, /quá hạn 2 ngày/);
  assert.match(msg, /CHƯA PHÂN CÔNG/);
  assert.match(msg, /https:\/\/qlda\.example\.com/);
});

test('RP-U05 affectsDueDates: chỉ trạng thái/số ngày/phụ thuộc/ngày thực tế mới làm dời hạn', () => {
  assert.equal(reminders.affectsDueDates({ notes: 'x', pic: ['An'] }), false);
  assert.equal(reminders.affectsDueDates({ status: 'Đã xong' }), true);
  assert.equal(reminders.affectsDueDates({ after: ['A1'] }), true);
});
