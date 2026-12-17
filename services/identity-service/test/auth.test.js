// Unit test nghiệp vụ xác thực/phân quyền của identity-service (không cần DB).
process.env.JWT_SECRET = 'identity-unit-test-secret-identity-unit';
process.env.INTERNAL_SERVICE_TOKEN = 'unit-internal';
process.env.MANAGER_CODE = 'QL-TEST-123';

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const auth = require('../src/services/authService');
const members = require('../src/services/memberService');

test('ID-U01 chuẩn hoá & kiểm tra email', () => {
  assert.equal(auth.normalizeEmail('  An.Nguyen@Example.COM '), 'an.nguyen@example.com');
  assert.equal(auth.isValidEmail('a@b.vn'), true);
  assert.equal(auth.isValidEmail('khong-hop-le'), false);
  assert.equal(auth.isValidEmail('a b@c.vn'), false);
  assert.equal(auth.isValidEmail(`${'a'.repeat(250)}@b.vn`), false);
});

test('ID-U02 OTP: 6 chữ số; hash gắn với email (cùng mã, email khác -> hash khác), không lưu mã gốc', () => {
  for (let i = 0; i < 200; i++) assert.match(auth.generateCode(), /^[1-9]\d{5}$/);
  const h1 = auth.hashCode('a@b.vn', '123456');
  assert.equal(h1, auth.hashCode('a@b.vn', '123456'));
  assert.notEqual(h1, auth.hashCode('c@d.vn', '123456'));
  assert.doesNotMatch(h1, /123456/);
});

test('ID-U03 token khách: role guest, ký bằng JWT_SECRET, có hạn dùng', () => {
  const { token, user } = auth.issueGuestToken();
  assert.equal(user.role, 'guest');
  const payload = jwt.verify(token, process.env.JWT_SECRET);
  assert.equal(payload.role, 'guest');
  assert.ok(payload.exp > payload.iat);
});

test('ID-U04 nâng quyền Quản lý: đúng mã -> role manager, giữ tên & phòng trưởng', () => {
  const me = { id: 7, email: 'tp@example.com', role: 'PIC', picName: 'Nguyễn Văn An', leadDepts: ['RD'] };
  const { token, user } = auth.elevateToManager(me, ' QL-TEST-123 ');
  assert.equal(user.role, 'manager');
  const p = jwt.verify(token, process.env.JWT_SECRET);
  assert.equal(p.role, 'manager');
  assert.equal(p.sub, 7);
  assert.deepEqual(p.leadDepts, ['RD']);
});

test('ID-U05 nâng quyền: sai mã -> 403; khách -> 403', () => {
  const me = { id: 7, role: 'PIC', picName: 'An', leadDepts: [] };
  assert.throws(() => auth.elevateToManager(me, 'sai-ma'), { status: 403 });
  assert.throws(() => auth.elevateToManager(me, ''), { status: 403 });
  assert.throws(() => auth.elevateToManager({ id: 0, role: 'guest' }, 'QL-TEST-123'), { status: 403 });
});

test('ID-U06 trưởng phòng: ưu tiên lead_depts, tương thích dữ liệu cũ is_leader + dept', () => {
  assert.deepEqual(members.leadDeptsOf({ lead_depts: ['RD', ' PP '] }), ['RD', 'PP']);
  assert.deepEqual(members.leadDeptsOf({ is_leader: true, dept: 'TK', lead_depts: [] }), ['TK']);
  assert.deepEqual(members.leadDeptsOf({ is_leader: false, dept: 'TK' }), []);
  assert.deepEqual(members.leadDeptsOf(null), []);
  assert.deepEqual(members.cleanDeptList('RD, PP,RD,'), ['RD', 'PP']);
});

test('ID-U07 khớp tên PIC gần đúng (không dấu cách thừa, tên rút gọn)', () => {
  assert.equal(members.nameMatches('Nguyễn Văn An', 'nguyễn văn an'), true);
  assert.equal(members.nameMatches('Nguyễn Văn An', 'Văn An'), true);
  assert.equal(members.nameMatches('Nguyễn Văn An', 'Trần Bình'), false);
  assert.equal(members.nameMatches('', 'An'), false);
});
