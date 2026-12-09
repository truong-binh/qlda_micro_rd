// API công khai (qua gateway /api/projects) của project-service.
const express = require('express');
const {
  asyncHandler,
  requireAuth,
  requireManager,
  requirePositiveInt,
  ForbiddenError,
  GUEST_MESSAGE,
  createIdempotencyMiddleware,
} = require('@qlda/shared');
const config = require('../config');
const svc = require('../services/projectService');

const router = express.Router();
const idempotency = createIdempotencyMiddleware();

// Mọi API dự án yêu cầu đăng nhập. Khách "chỉ xem" CHỈ được GET /with-nodes
// (nuôi bảng Ngày hàng về ở trang Milestone).
router.use(requireAuth(config.jwtSecret), (req, _res, next) => {
  if (req.user?.role !== 'guest') return next();
  if (req.method === 'GET' && req.path === '/with-nodes') return next();
  return next(new ForbiddenError(GUEST_MESSAGE));
});

const idParam = (req) => requirePositiveInt(req.params.projectId, 'projectId');

router.get('/', asyncHandler(async (_req, res) => {
  res.json(await svc.listProjects());
}));

router.get('/with-nodes', asyncHandler(async (req, res) => {
  res.json(await svc.listProjectsWithNodes(req.authToken));
}));

// Seed: chỉ Quản lý.
router.post('/seed/from-payload', requireManager, asyncHandler(async (req, res) => {
  const result = await svc.seedFromPayload(req.body?.projects ?? []);
  res.json({ ok: result.failed.length === 0, ...result });
}));
router.post('/seed/from-json', requireManager, asyncHandler(async (req, res) => {
  const result = await svc.seedFromJsonFile(req.body?.jsonPath);
  res.json({ ok: result.failed.length === 0, ...result });
}));

// Tạo dự án (Quản lý). Hỗ trợ header Idempotency-Key chống tạo trùng khi bấm/gửi lại.
router.post('/', requireManager, idempotency, asyncHandler(async (req, res) => {
  res.status(201).json(await svc.createProject(req.body));
}));

// Nhân bản dự án (mã + tên mới, copy toàn bộ bước) — Quản lý.
router.post('/:projectId/copy', requireManager, idempotency, asyncHandler(async (req, res) => {
  res.status(201).json(await svc.copyProject(idParam(req), req.body));
}));

router.patch('/:projectId', requireManager, asyncHandler(async (req, res) => {
  res.json(await svc.updateProject(idParam(req), req.body));
}));

router.delete('/:projectId', requireManager, asyncHandler(async (req, res) => {
  res.json(await svc.deleteProject(idParam(req)));
}));

router.get('/:projectId', asyncHandler(async (req, res) => {
  res.json(await svc.getProjectDetail(idParam(req), req.authToken));
}));

module.exports = { projectRoutes: router };
