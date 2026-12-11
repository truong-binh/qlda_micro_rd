// API NỘI BỘ của workflow-service (bắt buộc X-Internal-Token; gateway không mở ra ngoài).
// project-service gọi trong các saga tạo/nhân bản/xoá dự án; chatbot-service gọi để
// đọc/sửa bước thay người chat trên Lark.
const express = require('express');
const {
  asyncHandler,
  requireInternal,
  requirePositiveInt,
  requireIsoDate,
  parseIdList,
  ValidationError,
} = require('@qlda/shared');
const config = require('../config');
const nodes = require('../services/nodeService');
const repo = require('../services/nodeRepository');

const router = express.Router();
router.use(requireInternal(config.internalToken));

function projectIdParam(req) {
  return requirePositiveInt(req.params.projectId, 'projectId');
}
function nodeIdParam(req) {
  const id = String(req.params.nodeId || '').trim().toUpperCase();
  if (!/^[A-Z]\d{1,2}$/.test(id)) throw new ValidationError('Mã bước không hợp lệ');
  return id;
}

router.get('/workflow/template', (_req, res) => res.json(nodes.getTemplate()));

// Các project_id đang có bước — project-service dùng để đối soát bước "mồ côi".
router.get('/nodes/project-ids', asyncHandler(async (_req, res) => {
  res.json(await repo.listProjectIdsWithNodes());
}));

// Bản đầy đủ (không ẩn) các bước của nhiều dự án.
router.get('/nodes', asyncHandler(async (req, res) => {
  res.json(await nodes.listNodesInternal(parseIdList(req.query.projectIds, 'projectIds')));
}));

router.get('/projects/:projectId/nodes', asyncHandler(async (req, res) => {
  const id = projectIdParam(req);
  res.json((await nodes.listNodesInternal([id]))[id] || []);
}));

router.get('/projects/:projectId/nodes/:nodeId', asyncHandler(async (req, res) => {
  res.json(await nodes.getNodeOrThrow(projectIdParam(req), nodeIdParam(req)));
}));

// Saga tạo dự án — bước 2: tạo các bước theo quy trình mẫu (idempotent).
router.post('/projects/:projectId/nodes/init', asyncHandler(async (req, res) => {
  const startDate = requireIsoDate(req.body?.start_date, 'start_date');
  res.status(201).json(await nodes.initNodes(projectIdParam(req), startDate));
}));

// Saga nhân bản dự án — bước 2: copy các bước từ dự án nguồn (idempotent).
router.post('/projects/:projectId/nodes/copy', asyncHandler(async (req, res) => {
  const sourceProjectId = requirePositiveInt(req.body?.sourceProjectId, 'sourceProjectId');
  res.status(201).json(await nodes.copyNodes(projectIdParam(req), sourceProjectId));
}));

// Seed: upsert các bước từ JSON.
router.put('/projects/:projectId/nodes', asyncHandler(async (req, res) => {
  const startDate = requireIsoDate(req.body?.start_date, 'start_date');
  res.json(await nodes.seedNodes(projectIdParam(req), startDate, req.body?.nodes));
}));

// Saga xoá dự án — bước 1: xoá bước (trả về dòng đã xoá để bù trừ nếu cần).
router.delete('/projects/:projectId/nodes', asyncHandler(async (req, res) => {
  res.json(await nodes.deleteNodes(projectIdParam(req)));
}));

// Bù trừ saga xoá dự án: khôi phục các bước đã xoá.
router.post('/projects/:projectId/nodes/restore', asyncHandler(async (req, res) => {
  res.json(await nodes.restoreNodes(projectIdParam(req), req.body?.rows));
}));

// Sửa bước thay người chat (chatbot-service đã kiểm quyền theo luật kênh Lark).
router.patch('/projects/:projectId/nodes/:nodeId', asyncHandler(async (req, res) => {
  const source = String(req.headers['x-change-source'] || 'internal').slice(0, 30);
  const result = await nodes.updateNodeTrusted(projectIdParam(req), nodeIdParam(req), req.body, { source });
  res.json(result);
}));

module.exports = { internalRoutes: router };
