// API xác thực (public qua gateway: /api/auth/*).
const express = require('express');
const { asyncHandler, requireAuth, ValidationError } = require('@qlda/shared');
const config = require('../config');
const auth = require('../services/authService');

const router = express.Router();

function body(req) {
  if (req.body !== undefined && (typeof req.body !== 'object' || Array.isArray(req.body))) {
    throw new ValidationError('Body phải là JSON object');
  }
  return req.body || {};
}

// Bước 1 đăng nhập email: gửi OTP 6 số.
router.post('/request-code', asyncHandler(async (req, res) => {
  res.json(await auth.requestLoginCode(body(req).email));
}));

// Bước 2 đăng nhập email: nhập OTP -> nhận JWT.
router.post('/verify', asyncHandler(async (req, res) => {
  const { email, code } = body(req);
  res.json(await auth.verifyLoginCode(email, code));
}));

// Đăng nhập bằng mã OTP do bot Lark cấp (chỉ mã, không email).
router.post('/verify-lark', asyncHandler(async (req, res) => {
  res.json(await auth.verifyLoginByBotCode(body(req).code));
}));

// Vào chế độ "chỉ xem" (không cần mã): chỉ thấy bảng Ngày hàng về (G3).
router.post('/guest', (_req, res) => {
  res.json(auth.issueGuestToken());
});

// Nâng quyền Quản lý bằng mã quản lý.
router.post('/elevate', requireAuth(config.jwtSecret), asyncHandler(async (req, res) => {
  res.json(auth.elevateToManager(req.user, body(req).code));
}));

router.get('/me', requireAuth(config.jwtSecret), (req, res) => {
  const { id, email, role, picName, leadDepts } = req.user;
  res.json({ user: { id, email, role, picName, leadDepts } });
});

module.exports = { authRoutes: router };
