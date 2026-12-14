// Góp ý & đánh giá câu trả lời chatbot (chỉ Quản lý) — qua gateway /api/feedback.
const express = require('express');
const { asyncHandler, requireAuth, requireManager, denyGuest, requirePositiveInt, NotFoundError } = require('@qlda/shared');
const config = require('../config');
const store = require('../chatbot/feedbackStore');

const router = express.Router();
router.use(requireAuth(config.jwtSecret), denyGuest, requireManager);

// Toàn bộ góp ý + feedback từ chatbot.
router.get('/', asyncHandler(async (_req, res) => {
  const [feedback, suggestions] = await Promise.all([store.listFeedback(), store.listSuggestions()]);
  res.json({ feedback, suggestions });
}));

// Bấm "Xong" -> xoá 1 feedback.
router.delete('/feedback/:id', asyncHandler(async (req, res) => {
  const deleted = await store.deleteFeedback(requirePositiveInt(req.params.id, 'id'));
  if (!deleted) throw new NotFoundError('Không tìm thấy feedback');
  res.json({ ok: true });
}));

// Bấm "Xong" -> xoá 1 góp ý.
router.delete('/suggestion/:id', asyncHandler(async (req, res) => {
  const deleted = await store.deleteSuggestion(requirePositiveInt(req.params.id, 'id'));
  if (!deleted) throw new NotFoundError('Không tìm thấy góp ý');
  res.json({ ok: true });
}));

module.exports = { feedbackRoutes: router };
