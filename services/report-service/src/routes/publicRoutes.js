// API công khai (qua gateway) của report-service.
//   POST /reminders/run?dryRun=true          chạy nhắc việc (Quản lý) — chuyển từ backend cũ
//   POST /reminders/report?dryRun&force      gửi báo cáo tiến độ vào nhóm Lark (Quản lý) — từ backend cũ
//   POST /reminders/product-notify?dryRun    quét Base "cập nhật sản phẩm" ngay (Quản lý)
//   GET  /reminders/history                  nhật ký nhắc việc đã gửi (Quản lý)
//   GET  /reports/progress                   báo cáo quá hạn / tới hạn / sắp tới hạn (JSON)
//   GET  /reports/summary?status=            thống kê % hoàn thành, số bước trễ theo dự án/phòng
const express = require('express');
const {
  asyncHandler,
  requireAuth,
  requireManager,
  denyGuest,
  parseBool,
  ServiceUnavailableError,
  ValidationError,
  requireOneOf,
} = require('@qlda/shared');
const { isLarkConfigured } = require('@qlda/shared/src/lark/larkClient');
const config = require('../config');
const { runReminders } = require('../services/reminderService');
const { sendDailyReport, computeReport } = require('../services/reportService');
const { runProductBaseNotifier } = require('../services/productBaseNotifier');
const stats = require('../services/statsService');

const router = express.Router();
router.use(requireAuth(config.jwtSecret), denyGuest);

const flag = (req, name) => parseBool(req.query[name] ?? req.body?.[name]);

function requireLark(dryRun) {
  if (!dryRun && !isLarkConfigured) {
    throw new ServiceUnavailableError('Chưa cấu hình Lark (LARK_APP_ID/LARK_APP_SECRET) nên không gửi được. Dùng ?dryRun=true để xem trước.');
  }
}

router.post('/reminders/run', requireManager, asyncHandler(async (req, res) => {
  const dryRun = flag(req, 'dryRun');
  requireLark(dryRun);
  res.json(await runReminders({ dryRun }));
}));

router.post('/reminders/report', requireManager, asyncHandler(async (req, res) => {
  const dryRun = flag(req, 'dryRun');
  requireLark(dryRun);
  res.json(await sendDailyReport({ dryRun, force: flag(req, 'force') }));
}));

router.post('/reminders/product-notify', requireManager, asyncHandler(async (req, res) => {
  const dryRun = flag(req, 'dryRun');
  requireLark(dryRun);
  res.json(await runProductBaseNotifier({ dryRun }));
}));

router.get('/reminders/history', requireManager, asyncHandler(async (req, res) => {
  const limit = req.query.limit === undefined ? 100 : Number(req.query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new ValidationError('limit phải từ 1 đến 1000');
  const kinds = ['assigned', 'due_soon', 'overdue', 'started', 'completed', 'date_changed', 'daily_report'];
  const kind = req.query.kind ? requireOneOf(String(req.query.kind), 'kind', kinds) : undefined;
  const projectId = req.query.projectId ? Number(req.query.projectId) : undefined;
  if (projectId !== undefined && (!Number.isInteger(projectId) || projectId < 0)) {
    throw new ValidationError('projectId không hợp lệ');
  }
  res.json(await stats.reminderHistory({ limit, kind, projectId }));
}));

// Báo cáo tiến độ toàn công ty (cùng nội dung bản tin Lark 9h sáng).
router.get('/reports/progress', asyncHandler(async (_req, res) => {
  const rep = await computeReport();
  const row = (r) => ({
    project_id: r.project.id,
    project_code: r.project.code,
    project_name: r.project.name,
    node_id: r.node.node_id,
    node_name: r.node.node_name,
    dept: r.node.dept || null,
    status: r.node.status,
    pic: r.pic,
    due: r.dueLabel,
    late_days: r.lateDays || 0,
    days_left: r.diff,
  });
  res.json({
    date: rep.today.iso,
    counts: { overdue: rep.overdue.length, dueToday: rep.dueToday.length, dueSoon: rep.dueSoon.length },
    overdue: rep.overdue.map(row),
    dueToday: rep.dueToday.map(row),
    dueSoon: rep.dueSoon.map(row),
  });
}));

router.get('/reports/summary', asyncHandler(async (req, res) => {
  const statuses = ['Đang hoạt động', 'Pending', 'Hoàn tất'];
  const status = req.query.status ? requireOneOf(String(req.query.status), 'status', statuses) : undefined;
  res.json(await stats.projectSummary({ status }));
}));

module.exports = { publicRoutes: router };
