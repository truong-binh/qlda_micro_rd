// API NỘI BỘ (chỉ service khác gọi, bắt buộc X-Internal-Token; gateway chặn /internal).
// Các service khác KHÔNG đọc bảng pic_members trực tiếp mà hỏi qua đây.
const express = require('express');
const {
  asyncHandler,
  requireInternal,
  NotFoundError,
  ValidationError,
  requireString,
  optionalString,
  optionalStringArray,
} = require('@qlda/shared');
const config = require('../config');
const members = require('../services/memberService');
const auth = require('../services/authService');

const router = express.Router();
router.use(requireInternal(config.internalToken));

// Toàn bộ thành viên (đã chuẩn hoá) — report-service (nhắc việc), chatbot (danh bạ).
router.get('/members', asyncHandler(async (_req, res) => {
  res.json(await members.listAllMembers());
}));

// Tra 1 thành viên theo email | open_id | tên (khớp gần đúng). Không thấy -> 404.
router.get('/members/lookup', asyncHandler(async (req, res) => {
  const { email, open_id: openId, name } = req.query;
  let member = null;
  if (email) member = await members.getMemberByEmail(email);
  else if (openId) member = await members.getMemberByOpenId(openId);
  else if (name) member = await members.findMemberByName(name);
  else throw new ValidationError('Cần 1 trong các tham số: email, open_id, name');
  if (!member) throw new NotFoundError('Không tìm thấy thành viên');
  res.json({ ...member, lead_depts: members.leadDeptsOf(member) });
}));

// Map phòng -> tên trưởng phòng.
router.get('/members/dept-leaders', asyncHandler(async (_req, res) => {
  res.json(await members.getDeptLeaderMap());
}));

// Ghi thành viên đồng bộ từ Lark (chatbot-service gọi khi có người vào nhóm).
router.post('/members/sync', asyncHandler(async (req, res) => {
  const b = req.body || {};
  const row = {
    open_id: requireString(b.open_id, 'open_id', { max: 100 }),
    pic_name: requireString(b.pic_name, 'pic_name', { max: 120 }),
  };
  const email = optionalString(b.email, 'email', { max: 254 });
  const phone = optionalString(b.phone, 'phone', { max: 40 });
  if (email) row.email = email.toLowerCase();
  if (phone) row.phone = phone;
  if (b.dept !== undefined && b.dept !== null) {
    row.dept = requireString(b.dept, 'dept', { max: 50 });
    row.lead_depts = optionalStringArray(b.lead_depts, 'lead_depts', { maxItems: 20, maxLen: 50 }) || [];
    row.is_leader = row.lead_depts.length > 0;
  }
  res.json(await members.upsertSyncedMember(row));
}));

// Cấp OTP đăng nhập web cho 1 open_id (bot Lark DM mã này cho đúng người).
router.post('/login-codes/lark', asyncHandler(async (req, res) => {
  const openId = requireString(req.body?.open_id, 'open_id', { max: 100 });
  res.json(await auth.issueLoginCodeForOpenId(openId));
}));

module.exports = { internalRoutes: router };
