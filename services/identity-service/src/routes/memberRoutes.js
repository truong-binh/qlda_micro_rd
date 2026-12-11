// API danh bạ PIC (public qua gateway: /api/pic-members). Khách chỉ xem bị chặn.
const express = require('express');
const {
  asyncHandler,
  requireAuth,
  requireManager,
  denyGuest,
  ValidationError,
  requireString,
  optionalString,
  optionalStringArray,
} = require('@qlda/shared');
const config = require('../config');
const members = require('../services/memberService');

const router = express.Router();
router.use(requireAuth(config.jwtSecret), denyGuest);

// Danh sách PIC (mọi user đã đăng nhập dùng cho ô chọn/lọc).
router.get('/', asyncHandler(async (_req, res) => {
  res.json(await members.listMembersForUi());
}));

// Sửa phòng/leader/tên 1 PIC (Quản lý). Không tạo mới: thành viên do Lark đồng bộ về.
router.post('/', requireManager, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const open_id = optionalString(b.open_id, 'open_id', { max: 100 }) || '';
  const email = (optionalString(b.email, 'email', { max: 254 }) || '').toLowerCase();
  if (!open_id && !email) throw new ValidationError('Thiếu open_id (không xác định được thành viên)');
  const pic_name = requireString(b.pic_name, 'Tên PIC', { max: 120 });
  const dept = optionalString(b.dept, 'Phòng', { max: 50 }) || null;
  const lead_depts = optionalStringArray(b.lead_depts, 'lead_depts', { maxItems: 20, maxLen: 50 }) || [];
  res.json(await members.updateMember({ open_id, email, pic_name, dept, lead_depts }));
}));

// Xoá 1 PIC (Quản lý). Khóa open_id nếu có, else email.
router.delete('/', requireManager, asyncHandler(async (req, res) => {
  const open_id = String(req.query.open_id || req.body?.open_id || '').trim();
  const email = String(req.query.email || req.body?.email || '').trim().toLowerCase();
  if (!open_id && !email) throw new ValidationError('Thiếu open_id/email');
  res.json(await members.deleteMember({ open_id, email }));
}));

module.exports = { memberRoutes: router };
