// API NỘI BỘ: nhận sự kiện nghiệp vụ từ project-service / workflow-service.
// Trả 202 ngay rồi xử lý nền (gửi Lark có thể chậm) — bên gửi không phải chờ.
const express = require('express');
const { asyncHandler, requireInternal, createLogger, runWithRequestId, getRequestId } = require('@qlda/shared');
const config = require('../config');
const { validateEvent, processEvent, recentEvents } = require('../services/eventHandler');

const logger = createLogger(config.serviceName);
const router = express.Router();
router.use(requireInternal(config.internalToken));

router.post('/events', asyncHandler(async (req, res) => {
  const event = validateEvent(req.body);
  res.status(202).json({ accepted: true, type: event.type });
  const requestId = getRequestId();
  setImmediate(() => {
    runWithRequestId(requestId, () =>
      processEvent(event).catch((err) => logger.error('Xử lý sự kiện lỗi', { error: err.message })),
    );
  });
}));

router.get('/events/recent', (req, res) => {
  res.json(recentEvents(Number(req.query.limit) || 20));
});

module.exports = { internalRoutes: router };
