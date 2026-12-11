// Danh bạ PIC (bảng pic_members) — chuyển từ picMembersService.js + picMembersRoutes.js
// + phần ghi DB của lark/memberSync.js ở backend cũ. Resilient: nếu DB thiếu cột mới
// (dept/is_leader/lead_depts/open_id) thì tự fallback như bản gốc.
const { getDb } = require('../db');
const { NotFoundError, ValidationError, AppError, throwIfDbError } = require('@qlda/shared');

function norm(s) {
  return String(s || '').trim().toLowerCase();
}

// Nhãn PIC mặc định theo vai trò trưởng phòng (không phải tên người cụ thể).
const LEADER_LABEL_PREFIX = 'Trưởng phòng ';

// Cột đọc theo bậc: mới nhất -> cũ dần (để không vỡ khi DB thiếu cột).
const SELECT_SPECS = [
  'pic_name,email,open_id,dept,is_leader,lead_depts',
  'pic_name,email,dept,is_leader,lead_depts',
  'pic_name,dept,is_leader,lead_depts',
  'pic_name,dept,is_leader',
  'pic_name,dept',
  'pic_name',
];

// Cột trả cho trang Quản lý PIC (giống backend cũ).
const LIST_SPECS = [
  'open_id,email,pic_name,dept,is_leader,lead_depts',
  'email,pic_name,dept,is_leader,lead_depts',
  'email,pic_name,dept,is_leader',
  'email,pic_name,dept',
  'email,pic_name',
];

function normalizeRow(data) {
  if (!data) return null;
  return {
    pic_name: data.pic_name || null,
    email: (data.email || '').trim() || null,
    open_id: (data.open_id || '').trim() || null,
    dept: (data.dept || '').trim() || null,
    is_leader: !!data.is_leader,
    lead_depts: Array.isArray(data.lead_depts) ? data.lead_depts : [],
  };
}

function cleanDeptList(v) {
  const arr = Array.isArray(v) ? v : String(v || '').split(',');
  return Array.from(new Set(arr.map((s) => String(s || '').trim()).filter(Boolean)));
}

// Các phòng 1 người làm TRƯỞNG PHÒNG. Ưu tiên lead_depts; fallback is_leader + dept.
function leadDeptsOf(member) {
  if (!member) return [];
  if (Array.isArray(member.lead_depts) && member.lead_depts.length) {
    return member.lead_depts.map((d) => String(d || '').trim()).filter(Boolean);
  }
  if (member.is_leader && member.dept) return [member.dept];
  return [];
}

function nameMatches(a, b) {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  return x === y || x.endsWith(y) || y.endsWith(x);
}

async function getMemberByEmail(email) {
  const e = norm(email);
  if (!e) return null;
  for (const spec of SELECT_SPECS) {
    const { data, error } = await getDb().from('pic_members').select(spec).eq('email', e).maybeSingle();
    if (!error) return normalizeRow(data);
  }
  return null;
}

async function getMemberByOpenId(openId) {
  const oid = String(openId || '').trim();
  if (!oid) return null;
  for (const spec of SELECT_SPECS) {
    if (!spec.includes('open_id')) break; // cột chưa tồn tại -> khỏi tra
    const { data, error } = await getDb().from('pic_members').select(spec).eq('open_id', oid).maybeSingle();
    if (!error) return normalizeRow(data);
  }
  return null;
}

async function listAllMembers() {
  for (const spec of SELECT_SPECS) {
    const { data, error } = await getDb().from('pic_members').select(spec);
    if (!error) return (data || []).map(normalizeRow).filter(Boolean);
  }
  return [];
}

async function findMemberByName(name) {
  if (!norm(name)) return null;
  const all = await listAllMembers();
  return all.find((m) => nameMatches(m.pic_name, name)) || null;
}

// Map mã phòng -> tên PIC trưởng phòng (1 phòng nhiều leader -> người đầu tiên).
async function getDeptLeaderMap() {
  let rows = null;
  for (const spec of ['pic_name,dept,is_leader,lead_depts', 'pic_name,dept,is_leader']) {
    const { data, error } = await getDb().from('pic_members').select(spec);
    if (!error) {
      rows = data;
      break;
    }
  }
  if (!rows) return {};
  const map = {};
  for (const r of rows) {
    for (const d of leadDeptsOf(normalizeRow(r))) {
      if (d && r.pic_name && !map[d]) map[d] = r.pic_name;
    }
  }
  return map;
}

// Danh sách cho trang Quản lý PIC (mọi user đã đăng nhập dùng cho ô chọn/lọc).
async function listMembersForUi() {
  for (const spec of LIST_SPECS) {
    const { data, error } = await getDb().from('pic_members').select(spec).order('pic_name', { ascending: true });
    if (!error) return data || [];
  }
  return [];
}

// Sửa phòng/leader/tên 1 PIC (Quản lý). Chỉ cập nhật dòng đã có, khóa open_id (else email).
async function updateMember({ open_id, email, pic_name, dept, lead_depts }) {
  const match = (q) => (open_id ? q.eq('open_id', open_id) : q.eq('email', email));
  const leads = cleanDeptList(lead_depts);
  const attempts = [
    { pic_name, dept, lead_depts: leads, is_leader: leads.length > 0 },
    { pic_name, dept, is_leader: leads.length > 0 },
    { pic_name, dept },
    { pic_name },
  ];
  for (const patch of attempts) {
    const { data, error } = await match(getDb().from('pic_members').update(patch)).select('*').maybeSingle();
    if (!error) {
      if (!data) throw new NotFoundError('Không tìm thấy thành viên để sửa');
      return data;
    }
  }
  throw new AppError(500, 'Không lưu được PIC (kiểm tra cột dept/lead_depts trong DB)', 'DB_ERROR');
}

async function deleteMember({ open_id, email }) {
  let q = getDb().from('pic_members').delete();
  q = open_id ? q.eq('open_id', open_id) : q.eq('email', email);
  const { data, error } = await q.select('pic_name');
  throwIfDbError(error, 'thành viên');
  if (!data || data.length === 0) throw new NotFoundError('Không tìm thấy thành viên để xoá');
  return { ok: true, deleted: data.length };
}

// Ghi 1 thành viên đồng bộ từ Lark (chatbot-service gọi khi có người vào nhóm).
// Update theo id nếu đã có (khớp open_id, rồi email), else insert. Graded fallback.
async function upsertSyncedMember(full) {
  if (!full.open_id || !full.pic_name) {
    throw new ValidationError('Thiếu open_id hoặc pic_name');
  }
  const db = getDb();
  let existingId = null;
  {
    const { data, error } = await db.from('pic_members').select('id').eq('open_id', full.open_id).maybeSingle();
    if (!error && data) existingId = data.id;
  }
  if (!existingId && full.email) {
    const { data } = await db.from('pic_members').select('id').eq('email', full.email).maybeSingle();
    if (data) existingId = data.id;
  }
  const drop = (obj, keys) => {
    const o = { ...obj };
    keys.forEach((k) => delete o[k]);
    return o;
  };
  const attempts = [
    full,
    drop(full, ['phone']),
    drop(full, ['phone', 'open_id']),
    drop(full, ['phone', 'open_id', 'lead_depts']),
    drop(full, ['phone', 'open_id', 'lead_depts', 'is_leader']),
    drop(full, ['phone', 'open_id', 'lead_depts', 'is_leader', 'dept']),
  ];
  for (const row of attempts) {
    const q = existingId
      ? db.from('pic_members').update(row).eq('id', existingId)
      : db.from('pic_members').insert([row]);
    const { error } = await q;
    if (!error) return { ok: true, created: !existingId };
  }
  throw new AppError(500, 'Không ghi được thành viên đồng bộ từ Lark', 'DB_ERROR');
}

module.exports = {
  LEADER_LABEL_PREFIX,
  norm,
  normalizeRow,
  cleanDeptList,
  leadDeptsOf,
  nameMatches,
  getMemberByEmail,
  getMemberByOpenId,
  listAllMembers,
  findMemberByName,
  getDeptLeaderMap,
  listMembersForUi,
  updateMember,
  deleteMember,
  upsertSyncedMember,
};
