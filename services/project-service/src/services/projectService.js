// Nghiệp vụ DỰ ÁN + điều phối (SAGA) với workflow-service.
//
// Dự án gồm 2 phần dữ liệu thuộc 2 service:
//   - project-service: thông tin chung (mã, tên, loại, nhóm, chủ dự án, ngày bắt đầu, trạng thái)
//   - workflow-service: các bước của dự án (project_nodes)
// Không có transaction xuyên DB -> các luồng ghi liên service dùng SAGA có BÙ TRỪ:
//   Tạo/Nhân bản: (1) tạo dự án -> (2) workflow tạo bước; (2) lỗi => xoá dự án vừa tạo.
//   Xoá:          (1) workflow xoá bước (trả về dòng đã xoá) -> (2) xoá dự án;
//                 (2) lỗi => workflow khôi phục lại các bước.
const fs = require('node:fs/promises');
const path = require('node:path');
const {
  ValidationError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  AppError,
  createLogger,
  requireString,
  optionalString,
  requireIsoDate,
  requireOneOf,
} = require('@qlda/shared');
const config = require('../config');
const repo = require('./projectRepository');
const { workflow, emitEvent } = require('../clients');

const logger = createLogger(config.serviceName);

// Trùng với PROJECT_STATUS_OPTIONS ở frontend và check constraint DB.
const PROJECT_STATUSES = ['Đang hoạt động', 'Pending', 'Hoàn tất'];
const EDITABLE_FIELDS = ['code', 'name', 'type', 'category', 'product_group', 'owner', 'start_date', 'status'];

// ---------- Kiểm tra dữ liệu ----------

function validateCreate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ValidationError('Body phải là JSON object');
  const { code, name, type, start_date } = body;
  if (!code || !name || !type || !start_date) {
    throw new ValidationError('code, name, type, start_date là bắt buộc');
  }
  const row = {
    code: requireString(code, 'Mã dự án', { max: 50 }),
    name: requireString(name, 'Tên dự án', { max: 300 }),
    type: requireString(type, 'Loại dự án', { max: 100 }),
    category: optionalString(body.category, 'Phân loại', { max: 100 }) ?? null,
    product_group: optionalString(body.product_group, 'Nhóm sản phẩm', { max: 100 }) ?? null,
    owner: optionalString(body.owner, 'Chủ dự án', { max: 120 }) ?? null,
    start_date: requireIsoDate(start_date, 'Ngày bắt đầu (start_date)'),
  };
  if (body.status !== undefined) row.status = requireOneOf(String(body.status).trim(), 'Trạng thái dự án', PROJECT_STATUSES);
  return row;
}

function validatePatch(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ValidationError('Body phải là JSON object');
  const unknown = Object.keys(body).filter((k) => !EDITABLE_FIELDS.includes(k));
  if (unknown.length) {
    throw new ValidationError(`Không được sửa trường: ${unknown.join(', ')}`, { allowed: EDITABLE_FIELDS });
  }
  const patch = {};
  if (body.code !== undefined) patch.code = requireString(body.code, 'Mã dự án', { max: 50 });
  if (body.name !== undefined) patch.name = requireString(body.name, 'Tên dự án', { max: 300 });
  if (body.type !== undefined) patch.type = requireString(body.type, 'Loại dự án', { max: 100 });
  for (const [f, label] of [['category', 'Phân loại'], ['product_group', 'Nhóm sản phẩm'], ['owner', 'Chủ dự án']]) {
    if (body[f] !== undefined) patch[f] = optionalString(body[f], label, { max: 120 }) ?? null;
  }
  if (body.start_date !== undefined) patch.start_date = requireIsoDate(body.start_date, 'Ngày bắt đầu (start_date)');
  if (body.status !== undefined) {
    patch.status = requireOneOf(String(body.status || '').trim(), 'Trạng thái dự án', PROJECT_STATUSES);
  }
  if (Object.keys(patch).length === 0) throw new ValidationError('Không có trường nào để cập nhật');
  return patch;
}

// ---------- Đọc (ghép dữ liệu từ workflow-service) ----------

function forwardAuth(authToken) {
  return { headers: { Authorization: `Bearer ${authToken}` } };
}

async function listProjects() {
  return repo.listProjects();
}

// Dự án + các bước (đã áp quyền xem của người dùng: chuyển tiếp JWT sang workflow-service).
async function listProjectsWithNodes(authToken) {
  const projects = await repo.listProjects();
  if (!projects.length) return [];
  const ids = projects.map((p) => p.id);
  const nodesByProject = authToken
    ? await workflow.get('/nodes', { query: { projectIds: ids }, ...forwardAuth(authToken) })
    : await workflow.get('/internal/nodes', { query: { projectIds: ids } });
  return projects.map((p) => ({ project: p, nodes: nodesByProject[p.id] || [] }));
}

async function getProjectDetail(projectId, authToken) {
  const project = await repo.getProject(projectId);
  const nodes = authToken
    ? await workflow.get(`/projects/${projectId}/nodes`, forwardAuth(authToken))
    : await workflow.get(`/internal/projects/${projectId}/nodes`);
  return { project, nodes };
}

// ---------- Saga tạo / nhân bản ----------

async function compensateDelete(projectId, reason) {
  // Bù trừ phải NHANH để phản hồi kịp trong ngân sách timeout của gateway:
  // 1) xoá bản ghi dự án (database cục bộ) ngay; 2) dọn các bước ở workflow-service
  // CHẠY NỀN (lỗi có thể là TIMEOUT trong khi workflow vẫn tạo xong bước). Không dọn được
  // thì job đối soát (reconcileOrphanNodes) dọn sau; id dự án sinh bằng IDENTITY không bao
  // giờ được dùng lại nên bước "mồ côi" không gắn nhầm dự án khác.
  let compensated;
  try {
    await repo.deleteProject(projectId);
    logger.warn('SAGA bù trừ: đã xoá dự án vừa tạo do bước tạo quy trình thất bại', { projectId, reason });
    compensated = true;
  } catch (err) {
    logger.error('SAGA bù trừ THẤT BẠI — dự án còn lại nhưng thiếu bước, cần xử lý tay', {
      projectId,
      reason,
      error: err.message,
    });
    compensated = false;
  }
  if (compensated) {
    pendingCleanup = workflow
      .delete(`/internal/projects/${projectId}/nodes`, { retries: 1 })
      .then((r) => logger.info('SAGA bù trừ: đã dọn bước của dự án bị huỷ', { projectId, deleted: r?.deleted }))
      .catch((err) =>
        logger.warn('SAGA bù trừ: chưa dọn được bước (có thể chưa từng được tạo) — để job đối soát xử lý', {
          projectId,
          error: err.message,
        }),
      );
  }
  return compensated;
}

// Lời gọi sang workflow trong saga: tối đa 2 lần thử để tổng thời gian
// (SERVICE_TIMEOUT_MS x 2 + backoff) nằm TRONG timeout của gateway.
const SAGA_CALL = { idempotent: true, retries: 1 };
let pendingCleanup = Promise.resolve();
// Cho unit test chờ việc dọn chạy nền kết thúc.
const _waitPendingCleanup = () => pendingCleanup;

async function createProject(body) {
  const row = validateCreate(body);
  const created = await repo.insertProject(row); // trùng mã -> 409
  try {
    // init idempotent phía workflow (UNIQUE project_id,node_id) -> retry an toàn
    await workflow.post(`/internal/projects/${created.id}/nodes/init`, { start_date: created.start_date }, SAGA_CALL);
  } catch (err) {
    const compensated = await compensateDelete(created.id, err.message);
    throw new ServiceUnavailableError(
      compensated
        ? 'Không tạo được các bước quy trình (workflow-service lỗi). Dự án CHƯA được tạo, vui lòng thử lại.'
        : 'Không tạo được các bước quy trình và chưa huỷ được dự án vừa tạo. Vui lòng báo quản trị.',
      { saga: 'create-project', step: 'workflow.init', compensated, cause: err.message },
    );
  }
  // Báo "việc mới được giao" cho các PIC (Lark) — chạy nền ở report-service.
  emitEvent({ type: 'project.created', projectId: created.id });
  logger.info('Đã tạo dự án', { projectId: created.id, code: created.code });
  return created;
}

async function copyProject(sourceProjectId, body) {
  const code = String(body?.code || '').trim();
  const name = String(body?.name || '').trim();
  if (!code || !name) throw new ValidationError('Mã và tên dự án mới là bắt buộc');
  if (code.length > 50 || name.length > 300) throw new ValidationError('Mã (≤50) / tên (≤300 ký tự) quá dài');

  const source = await repo.getProject(sourceProjectId);
  const created = await repo.insertProject({
    code,
    name,
    type: source.type,
    category: source.category || null,
    product_group: source.product_group || null,
    owner: source.owner || null,
    start_date: source.start_date,
  });
  try {
    await workflow.post(`/internal/projects/${created.id}/nodes/copy`, { sourceProjectId }, SAGA_CALL);
  } catch (err) {
    const compensated = await compensateDelete(created.id, err.message);
    throw new ServiceUnavailableError(
      compensated
        ? 'Không sao chép được các bước (workflow-service lỗi). Dự án mới CHƯA được tạo, vui lòng thử lại.'
        : 'Không sao chép được các bước và chưa huỷ được dự án mới. Vui lòng báo quản trị.',
      { saga: 'copy-project', step: 'workflow.copy', compensated, cause: err.message },
    );
  }
  // Nhân bản cũng là PHÂN CÔNG: báo việc mới cho từng PIC của dự án vừa copy.
  emitEvent({ type: 'project.created', projectId: created.id, copiedFrom: sourceProjectId });
  logger.info('Đã nhân bản dự án', { from: sourceProjectId, projectId: created.id, code });
  return created;
}

async function updateProject(projectId, body) {
  const patch = validatePatch(body);
  return repo.updateProject(projectId, patch);
}

// ---------- Saga xoá ----------

async function deleteProject(projectId) {
  await repo.getProject(projectId); // 404 nếu không có

  // Bước 1: xoá các bước ở workflow-service (lỗi -> dừng, chưa có gì bị xoá).
  const removed = await workflow.delete(`/internal/projects/${projectId}/nodes`);

  // Bước 2: xoá dự án. Lỗi -> BÙ TRỪ: khôi phục các bước đã xoá.
  try {
    const count = await repo.deleteProject(projectId);
    if (!count) throw new NotFoundError('Không tìm thấy dự án');
  } catch (err) {
    try {
      await workflow.post(`/internal/projects/${projectId}/nodes/restore`, { rows: removed.rows || [] }, {
        idempotent: true,
      });
      logger.warn('SAGA bù trừ: đã khôi phục các bước do xoá dự án thất bại', { projectId });
    } catch (restoreErr) {
      logger.error('SAGA bù trừ THẤT BẠI khi khôi phục bước', { projectId, error: restoreErr.message });
    }
    throw err;
  }
  logger.info('Đã xoá dự án', { projectId, nodesDeleted: removed.deleted });
  return { ok: true, nodesDeleted: removed.deleted };
}

// ---------- Đối soát dữ liệu giữa 2 database ----------
// Trường hợp hiếm: saga tạo dự án đã BÙ TRỪ (xoá dự án) vì workflow-service treo,
// nhưng sau đó workflow-service vẫn xử lý yêu cầu đã xếp hàng -> sinh bước "mồ côi"
// (có bước mà không có dự án). Đối soát định kỳ xoá các bước này.
// Đọc phía workflow TRƯỚC rồi mới đọc dự án: bước luôn được tạo SAU dự án, nên id có
// bước mà không có dự án (đọc sau) chắc chắn là mồ côi — không xoá nhầm dự án mới tạo.
async function reconcileOrphanNodes() {
  const nodeProjectIds = await workflow.get('/internal/nodes/project-ids');
  const existing = new Set((await repo.listProjects()).map((p) => Number(p.id)));
  const orphans = (nodeProjectIds || []).map(Number).filter((id) => !existing.has(id));
  const removed = [];
  for (const id of orphans) {
    try {
      const r = await workflow.delete(`/internal/projects/${id}/nodes`);
      removed.push({ projectId: id, deleted: r.deleted });
    } catch (err) {
      logger.warn('Đối soát: chưa xoá được bước mồ côi', { projectId: id, error: err.message });
    }
  }
  if (orphans.length) logger.warn('Đối soát: phát hiện & xử lý bước mồ côi', { orphans, removed });
  return { checkedProjects: (nodeProjectIds || []).length, orphanProjects: orphans, removed };
}

// ---------- Seed (nhập dữ liệu cũ từ JSON) ----------

async function upsertProjectFromJsonRow(projectJson) {
  const row = {
    code: requireString(projectJson?.id, 'projects[].id (mã dự án)', { max: 50 }),
    name: requireString(projectJson?.name, 'projects[].name', { max: 300 }),
    type: requireString(projectJson?.type, 'projects[].type', { max: 100 }),
    category: projectJson.category || null,
    product_group: projectJson.group || null,
    owner: projectJson.owner || null,
    start_date: requireIsoDate(projectJson?.startDate, 'projects[].startDate'),
  };
  const project = await repo.upsertProjectByCode(row);
  if (projectJson.nodes && Object.keys(projectJson.nodes).length) {
    await workflow.put(`/internal/projects/${project.id}/nodes`, {
      start_date: project.start_date,
      nodes: projectJson.nodes,
    });
  }
  return project;
}

// Upsert là idempotent -> chạy lại seed an toàn; dự án lỗi được liệt kê để chạy lại.
async function seedFromPayload(projects) {
  if (!Array.isArray(projects)) throw new ValidationError('projects phải là mảng');
  if (projects.length > 1000) throw new ValidationError('Tối đa 1000 dự án mỗi lần seed');
  const failed = [];
  let ok = 0;
  for (const p of projects) {
    try {
      await upsertProjectFromJsonRow(p);
      ok += 1;
    } catch (err) {
      failed.push({ code: p?.id ?? null, error: err.message });
      if (err.status >= 500 && err instanceof AppError && err.code === 'SERVICE_UNAVAILABLE') break;
    }
  }
  return { total: projects.length, succeeded: ok, failed };
}

// Seed từ file JSON trên máy chủ: CHỈ cho phép file nằm trong SEED_JSON_DIR (chặn
// đọc file tuỳ ý trên server — backend cũ nhận đường dẫn bất kỳ).
async function seedFromJsonFile(jsonPath) {
  if (!config.seedJsonDir) {
    throw new ForbiddenError('Chưa cấu hình SEED_JSON_DIR nên không cho phép seed từ file trên máy chủ');
  }
  const base = path.resolve(config.seedJsonDir);
  const target = path.resolve(base, jsonPath || config.seedJsonPath || 'feelex-data.json');
  if (!target.startsWith(base + path.sep) || path.extname(target).toLowerCase() !== '.json') {
    throw new ValidationError('Chỉ được seed từ file .json nằm trong SEED_JSON_DIR');
  }
  let parsed;
  try {
    parsed = JSON.parse(await fs.readFile(target, 'utf8'));
  } catch (err) {
    throw new ValidationError(`Không đọc được file seed: ${err.code === 'ENOENT' ? 'không tồn tại' : 'JSON lỗi'}`);
  }
  const result = await seedFromPayload(parsed.projects || []);
  return { ...result, path: path.basename(target) };
}

module.exports = {
  PROJECT_STATUSES,
  validateCreate,
  validatePatch,
  listProjects,
  listProjectsWithNodes,
  getProjectDetail,
  createProject,
  copyProject,
  updateProject,
  deleteProject,
  seedFromPayload,
  seedFromJsonFile,
  _waitPendingCleanup,
  reconcileOrphanNodes,
};
