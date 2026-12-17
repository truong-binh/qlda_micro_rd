// Unit test luật nghiệp vụ quy trình (hàm thuần, không cần DB).
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/domain/workflowRules');
const { WORKFLOW_NODES, NODE_INDEX, twinDurationOf } = require('../src/constants/workflowNodes');

const node = (node_id, status, after = [], extra = {}) => ({ node_id, status, after, duration: 1, ...extra });

test('WF-U01 quy trình mẫu có 27 bước, mã duy nhất, phụ thuộc trỏ tới bước có thật', () => {
  assert.equal(WORKFLOW_NODES.length, 27);
  const codes = WORKFLOW_NODES.map((n) => n.code);
  assert.equal(new Set(codes).size, 27);
  for (const n of WORKFLOW_NODES) {
    for (const d of n.defaultAfter || []) assert.ok(NODE_INDEX[d], `${n.code} phụ thuộc ${d} không tồn tại`);
  }
  assert.equal(twinDurationOf('G2'), 'G3');
});

test('WF-U02 unsatisfiedDeps: chặn Đã xong khi bước trước chưa xong; Bỏ qua được coi là thoả', () => {
  const nodes = [node('A1', 'Đang làm'), node('A2', 'Bỏ qua'), node('A3', 'Chưa làm', ['A1', 'A2'])];
  assert.deepEqual(rules.unsatisfiedDeps(nodes, 'A3'), ['A1']);
  nodes[0].status = 'Đã xong';
  assert.deepEqual(rules.unsatisfiedDeps(nodes, 'A3'), []);
});

test('WF-U03 successorsToStart: chỉ mở bước kế tiếp khi MỌI bước phụ thuộc đã thoả', () => {
  const nodes = [
    node('A1', 'Đã xong'),
    node('A2', 'Đang làm'),
    node('B1', 'Chưa làm', ['A1']),
    node('B2', 'Chưa làm', ['A1', 'A2']),
    node('B3', 'Đang làm', ['A1']),
  ];
  assert.deepEqual(rules.successorsToStart(nodes, 'A1'), ['B1']);
});

test('WF-U04 revertCascade: mở lại bước -> các bước sau (trực tiếp & gián tiếp) về Chưa làm, Bỏ qua giữ nguyên', () => {
  const nodes = [
    node('A1', 'Đang làm'), // vừa được mở lại
    node('A2', 'Đã xong', ['A1']),
    node('A3', 'Đang làm', ['A2']),
    node('A4', 'Bỏ qua', ['A1']),
    node('A5', 'Chưa làm', ['A3']),
  ];
  assert.deepEqual(rules.revertCascade(nodes, 'A1'), ['A2', 'A3']);
});

test('WF-U05 validateNodePatch: chặn trường lạ (project_id...) và giá trị sai', () => {
  assert.throws(() => rules.validateNodePatch({ project_id: 9 }), { status: 400 });
  assert.throws(() => rules.validateNodePatch({ status: 'Xong rồi' }), { status: 400 });
  assert.throws(() => rules.validateNodePatch({ duration: -1 }), { status: 400 });
  assert.throws(() => rules.validateNodePatch({ actual_date: '18/12/2026' }), { status: 400 });
  assert.throws(() => rules.validateNodePatch({ after: ['xx'] }), { status: 400 });
  assert.throws(() => rules.validateNodePatch({ attachments: [{ name: 'a', url: 'javascript:alert(1)' }] }), { status: 400 });
  assert.throws(() => rules.validateNodePatch([]), { status: 400 });
});

test('WF-U06 validateNodePatch: chuẩn hoá PIC chuỗi -> mảng 1 phần tử (như dữ liệu cũ), after viết hoa, bỏ trùng', () => {
  const out = rules.validateNodePatch({ pic: '  Trần Thị Bình ', after: ['a1', 'A1', 'b2'], duration: '3', actual_date: '' });
  assert.deepEqual(out.pic, ['Trần Thị Bình']);
  assert.deepEqual(rules.validateNodePatch({ pic: ['An', ' ', 'Bình'] }).pic, ['An', 'Bình']);
  assert.deepEqual(out.after, ['A1', 'B2']);
  assert.equal(out.duration, 3);
  assert.equal(out.actual_date, null);
});

test('WF-U07 applyWebPermissions: Quản lý sửa mọi trường; viewer/guest bị cấm', () => {
  const n = node('B1', 'Đang làm', [], { dept: 'RD', pic: ['An'] });
  const p = { duration: 5, dept: 'PP', notes: 'x' };
  assert.deepEqual(rules.applyWebPermissions({ role: 'manager' }, n, p), p);
  assert.throws(() => rules.applyWebPermissions({ role: 'viewer' }, n, p), { status: 403 });
  assert.throws(() => rules.applyWebPermissions({ role: 'guest' }, n, p), { status: 403 });
});

test('WF-U08 applyWebPermissions: PIC chỉ sửa bước của mình, không sửa phòng/số ngày/ngày thực tế/PIC', () => {
  const n = node('B1', 'Đang làm', [], { dept: 'RD', pic: ['Bình'] });
  const pic = { role: 'PIC', picName: 'Bình', leadDepts: [] };
  const out = rules.applyWebPermissions(pic, n, { status: 'Đã xong', duration: 9, dept: 'PP', actual_date: '2026-12-01', pic: ['X'] });
  assert.deepEqual(out, { status: 'Đã xong' });
  assert.throws(() => rules.applyWebPermissions({ role: 'PIC', picName: 'Người khác', leadDepts: [] }, n, { status: 'Đã xong' }), {
    status: 403,
  });
});

test('WF-U09 applyWebPermissions: trưởng phòng sửa được bước thuộc phòng mình (kể cả PIC, ngày thực tế)', () => {
  const n = node('B1', 'Đã xong', [], { dept: 'RD', pic: ['Bình'], notes: 'cũ' });
  const lead = { role: 'PIC', picName: 'An', leadDepts: ['RD'] };
  const out = rules.applyWebPermissions(lead, n, { pic: ['An'], actual_date: '2026-12-02', notes: 'mới' });
  assert.deepEqual(out, { pic: ['An'], actual_date: '2026-12-02', notes: 'mới' });
});

test('WF-U10 applyWebPermissions: bước đã kết thúc -> PIC thường không sửa được ghi chú (trừ khi mở lại)', () => {
  const n = node('B1', 'Đã xong', [], { dept: 'RD', pic: ['Bình'], notes: 'cũ' });
  const pic = { role: 'PIC', picName: 'Bình', leadDepts: [] };
  assert.throws(() => rules.applyWebPermissions(pic, n, { notes: 'mới' }), { status: 403 });
  assert.deepEqual(rules.applyWebPermissions(pic, n, { status: 'Đang làm', notes: 'mới' }), { status: 'Đang làm', notes: 'mới' });
});

test('WF-U11 applyAutoRules: điền ngày -> Đã xong; Đã xong -> tự điền hôm nay; mở lại -> xoá ngày', () => {
  const today = '2026-12-18';
  assert.deepEqual(rules.applyAutoRules(node('A1', 'Đang làm'), { actual_date: '2026-12-10' }, today), {
    actual_date: '2026-12-10',
    status: 'Đã xong',
  });
  assert.deepEqual(rules.applyAutoRules(node('A1', 'Đang làm'), { status: 'Đã xong' }, today), {
    status: 'Đã xong',
    actual_date: today,
  });
  assert.deepEqual(rules.applyAutoRules(node('A1', 'Đã xong', [], { actual_date: '2026-12-01' }), { status: 'Đang làm' }, today), {
    status: 'Đang làm',
    actual_date: null,
  });
});

test('WF-U12 stripStageBPrivate & canSeeStageBPrivate: ghi chú nhánh B chỉ cho PP/RD/Quản lý', () => {
  const nodes = [node('A1', 'Đang làm', [], { notes: 'a' }), node('B2', 'Đang làm', [], { notes: 'bí mật', attachments: [{}] })];
  const stripped = rules.stripStageBPrivate(nodes);
  assert.equal(stripped[0].notes, 'a');
  assert.equal(stripped[1].notes, '');
  assert.deepEqual(stripped[1].attachments, []);
  assert.equal(rules.canSeeStageBPrivate({ role: 'manager' }, new Set()), true);
  assert.equal(rules.canSeeStageBPrivate({ role: 'PIC' }, new Set(['RD'])), true);
  assert.equal(rules.canSeeStageBPrivate({ role: 'PIC' }, new Set(['TK'])), false);
});

test('WF-U13 baselinePlannedDates: ngày dự kiến tăng dần theo phụ thuộc, bỏ qua ngày làm việc nghỉ', () => {
  const nodes = WORKFLOW_NODES.map((n) => ({ node_id: n.code, after: n.defaultAfter, duration: n.defaultDuration, status: 'Chưa làm' }));
  const planned = rules.baselinePlannedDates('2026-12-01', nodes);
  for (const n of WORKFLOW_NODES) {
    assert.match(planned[n.code], /^\d{4}-\d{2}-\d{2}$/, `${n.code} thiếu ngày dự kiến`);
    for (const d of n.defaultAfter || []) {
      assert.ok(planned[n.code] >= planned[d], `${n.code} (${planned[n.code]}) phải sau ${d} (${planned[d]})`);
    }
  }
  assert.equal(rules.affectsDueDates({ notes: 'x' }), false);
  assert.equal(rules.affectsDueDates({ duration: 2 }), true);
});
