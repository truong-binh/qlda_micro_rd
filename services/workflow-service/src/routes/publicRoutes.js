// API công khai (qua gateway) của workflow-service.
//   GET    /workflow/template                     quy trình mẫu 27 bước
//   GET    /projects/:projectId/nodes             các bước của 1 dự án (đã áp quyền xem)
//   GET    /nodes?projectIds=1,2,3                các bước của nhiều dự án (đã áp quyền xem)
//   PATCH  /projects/:projectId/nodes/:nodeId      sửa 1 bước (phân quyền PIC/Trưởng phòng/Quản lý)
//   POST   /uploads                               tải file đính kèm (multipart, field "file")
const express = require('express');
const multer = require('multer');
const {
  asyncHandler,
  requireAuth,
  denyGuest,
  ForbiddenError,
  ValidationError,
  ServiceUnavailableError,
  AppError,
  requirePositiveInt,
  parseIdList,
  GUEST_MESSAGE,
} = require('@qlda/shared');
const config = require('../config');
const nodes = require('../services/nodeService');
const attachments = require('../services/attachmentService');

const router = express.Router();
const auth = requireAuth(config.jwtSecret);

function nodeIdParam(req) {
  const id = String(req.params.nodeId || '').trim().toUpperCase();
  if (!/^[A-Z]\d{1,2}$/.test(id)) throw new ValidationError('Mã bước không hợp lệ (vd B5)');
  return id;
}

router.get('/workflow/template', auth, denyGuest, (_req, res) => {
  res.json(nodes.getTemplate());
});

// Khách chỉ xem được đọc danh sách bước (phục vụ bảng Ngày hàng về), không sửa.
router.get('/nodes', auth, asyncHandler(async (req, res) => {
  const ids = parseIdList(req.query.projectIds, 'projectIds');
  res.json(await nodes.listNodesForViewer(req.user, ids));
}));

router.get('/projects/:projectId/nodes', auth, denyGuest, asyncHandler(async (req, res) => {
  const projectId = requirePositiveInt(req.params.projectId, 'projectId');
  const map = await nodes.listNodesForViewer(req.user, [projectId]);
  res.json(map[projectId] || []);
}));

router.patch('/projects/:projectId/nodes/:nodeId', auth, denyGuest, asyncHandler(async (req, res) => {
  const projectId = requirePositiveInt(req.params.projectId, 'projectId');
  const nodeId = nodeIdParam(req);
  const result = await nodes.updateNodeAsUser(req.user, projectId, nodeId, req.body);
  // Giữ đúng hợp đồng cũ: trả về dòng bước sau khi sửa.
  res.json(result.node);
}));

// ----- Upload file đính kèm -----
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1 },
});

function uploadSingle(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return next(new AppError(413, `File quá nặng — tối đa ${config.maxUploadMb}MB mỗi file.`, 'FILE_TOO_LARGE'));
    }
    return next(new ValidationError(err.message || 'Không đọc được file tải lên'));
  });
}

router.post('/uploads', auth, denyGuest, (req, _res, next) => {
  if (req.user?.role === 'viewer') return next(new ForbiddenError('Bạn không có quyền tải file'));
  if (req.user?.role === 'guest') return next(new ForbiddenError(GUEST_MESSAGE));
  return next();
}, uploadSingle, asyncHandler(async (req, res) => {
  if (!req.file) throw new ValidationError('Thiếu file tải lên');
  if (!attachments.isCloudinaryConfigured) {
    throw new ServiceUnavailableError('Máy chủ chưa cấu hình Cloudinary nên chưa tải file được');
  }
  const name = attachments.displayName(req.file.originalname);
  const result = await attachments.uploadBuffer(req.file.buffer, attachments.asciiName(name), req.file.mimetype);
  res.json({ name, url: result.secure_url });
}));

module.exports = { publicRoutes: router };
