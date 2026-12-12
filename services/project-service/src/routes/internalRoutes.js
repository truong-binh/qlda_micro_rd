// API NỘI BỘ của project-service (report-service, chatbot-service đọc dữ liệu đầy đủ).
const express = require('express');
const { asyncHandler, requireInternal, requirePositiveInt } = require('@qlda/shared');
const config = require('../config');
const svc = require('../services/projectService');
const repo = require('../services/projectRepository');

const router = express.Router();
router.use(requireInternal(config.internalToken));

// Chạy đối soát bước mồ côi ngay (vận hành / kiểm thử). Idempotent.
router.post('/maintenance/reconcile', asyncHandler(async (_req, res) => {
  res.json(await svc.reconcileOrphanNodes());
}));

router.get('/projects', asyncHandler(async (_req, res) => {
  res.json(await svc.listProjects());
}));

router.get('/projects/with-nodes', asyncHandler(async (_req, res) => {
  res.json(await svc.listProjectsWithNodes(null));
}));

router.get('/projects/:projectId', asyncHandler(async (req, res) => {
  res.json(await repo.getProject(requirePositiveInt(req.params.projectId, 'projectId')));
}));

router.get('/projects/:projectId/detail', asyncHandler(async (req, res) => {
  res.json(await svc.getProjectDetail(requirePositiveInt(req.params.projectId, 'projectId'), null));
}));

module.exports = { internalRoutes: router };
