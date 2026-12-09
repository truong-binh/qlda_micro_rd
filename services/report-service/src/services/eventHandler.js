// Xử lý SỰ KIỆN nghiệp vụ do project-service / workflow-service phát ra (thay cho
// các lời gọi notify*() chạy nền trong controller của backend cũ). Mọi thông báo
// đều best-effort; chống gửi trùng bằng sent_reminders nên nhận lại sự kiện (retry)
// không gây gửi lặp.
const { createLogger, ValidationError } = require('@qlda/shared');
const config = require('../config');
const reminders = require('./reminderService');
const { getProjectDetail } = require('../clients');

const logger = createLogger(config.serviceName);
const DONE = new Set(['Đã xong', 'Bỏ qua']);
const EVENT_TYPES = ['project.created', 'node.updated'];

// Nhật ký sự kiện gần đây (bộ nhớ) — phục vụ quan sát & kiểm thử tích hợp.
const recent = [];
const MAX_RECENT = 100;
function remember(entry) {
  recent.unshift(entry);
  if (recent.length > MAX_RECENT) recent.length = MAX_RECENT;
}

function validateEvent(body) {
  if (!body || typeof body !== 'object') throw new ValidationError('Sự kiện phải là JSON object');
  if (!EVENT_TYPES.includes(body.type)) {
    throw new ValidationError(`type không hợp lệ. Hỗ trợ: ${EVENT_TYPES.join(', ')}`);
  }
  const projectId = Number(body.projectId);
  if (!Number.isInteger(projectId) || projectId <= 0) throw new ValidationError('projectId không hợp lệ');
  if (body.type === 'node.updated' && !/^[A-Z]\d{1,2}$/.test(String(body.nodeId || ''))) {
    throw new ValidationError('nodeId không hợp lệ');
  }
  return { ...body, projectId };
}

async function safe(label, fn) {
  try {
    return await fn();
  } catch (err) {
    logger.error(`[${label}] lỗi`, { error: err.message });
    return { ok: false, error: err.message };
  }
}

async function handleNodeUpdated(e) {
  const results = {};
  // (1) Bước vừa 'Đã xong'/'Bỏ qua' -> báo trưởng phòng; (2) báo PIC các bước vừa mở khoá.
  if (e.statusChanged && DONE.has(e.newStatus)) {
    results.completed = await safe('done-notify', () =>
      reminders.notifyStepCompleted(e.projectId, e.nodeId, e.newStatus),
    );
    if (Array.isArray(e.startedNodeIds) && e.startedNodeIds.length) {
      results.started = await safe('start-notify', () =>
        reminders.notifyStepsStarted(e.projectId, e.startedNodeIds),
      );
    }
  }
  // (3) Vừa phân/đổi PIC, hoặc bước rời 'Tạm dừng' -> báo việc mới được giao.
  if (e.picChanged || e.resumedFromPause) {
    results.assigned = await safe('assign-notify', () => reminders.notifyAssignment(e.projectId, e.nodeId));
  }
  // (4) Báo PIC các bước bị dời ngày dự kiến (so ảnh trước/sau khi sửa).
  if (Array.isArray(e.nodesBefore) && e.nodesBefore.length) {
    results.dateChanged = await safe('date-notify', async () => {
      if (!config.remindersEnabled) return { ok: false, reason: 'disabled' };
      const { project } = await getProjectDetail(e.projectId);
      const before = reminders.dueMapFromNodes(project, e.nodesBefore);
      return reminders.notifyDueDateChanges(e.projectId, before);
    });
  }
  return results;
}

async function processEvent(event) {
  const started = Date.now();
  let results;
  if (event.type === 'project.created') {
    results = {
      assigned: await safe('new-project-notify', () => reminders.notifyNewProjectAssignments(event.projectId)),
    };
  } else {
    results = await handleNodeUpdated(event);
  }
  const entry = {
    receivedAt: new Date(started).toISOString(),
    type: event.type,
    projectId: event.projectId,
    nodeId: event.nodeId || null,
    durationMs: Date.now() - started,
    results,
  };
  remember(entry);
  logger.info('Đã xử lý sự kiện', entry);
  return entry;
}

function recentEvents(limit = 20) {
  return recent.slice(0, Math.max(1, Math.min(MAX_RECENT, limit)));
}

module.exports = { validateEvent, processEvent, recentEvents, EVENT_TYPES };
