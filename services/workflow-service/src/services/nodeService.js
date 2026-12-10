// Nghiệp vụ các BƯỚC dự án: khởi tạo theo quy trình mẫu, nhân bản, nhập seed,
// xoá/khôi phục (bù trừ saga), đọc theo quyền người xem, và cập nhật 1 bước kèm
// toàn bộ hệ quả (kiểm phụ thuộc, mở khoá bước sau, đưa bước sau về 'Chưa làm',
// đồng bộ số ngày bước song sinh, phát sự kiện nhắc việc).
const {
  ConflictError,
  NotFoundError,
  ValidationError,
  createLogger,
  datePlanner,
  pic: picUtils,
} = require('@qlda/shared');
const config = require('../config');
const repo = require('./nodeRepository');
const rules = require('../domain/workflowRules');
const { WORKFLOW_NODES, NODE_INDEX, TWIN_DURATION_PAIRS, twinDurationOf } = require('../constants/workflowNodes');
const { lookupMember, emitEvent } = require('../clients');

const logger = createLogger(config.serviceName);
const { toPicArray, leaderLabel, isLeaderLabel } = picUtils;

// ---------- Quy trình mẫu ----------

function getTemplate() {
  return {
    total: WORKFLOW_NODES.length,
    statuses: rules.STATUS_OPTIONS,
    twinDurationPairs: TWIN_DURATION_PAIRS,
    nodes: WORKFLOW_NODES,
  };
}

// ---------- Đọc ----------

// Tập mã phòng của người xem: phòng mình quản lý (leadDepts trong token) + phòng
// ghi trong danh bạ (identity-service). identity-service không phản hồi -> chỉ dùng
// leadDepts (an toàn: thiếu quyền thì ẨN, không lộ ghi chú nhánh B).
async function getViewerDepts(user) {
  const depts = new Set();
  for (const d of user?.leadDepts || []) {
    const t = String(d || '').trim().toUpperCase();
    if (t) depts.add(t);
  }
  if (user?.role === 'manager' || user?.role === 'guest') return depts;
  try {
    let member = null;
    if (user?.email) member = await lookupMember({ email: user.email });
    if (!member && user?.picName) member = await lookupMember({ name: user.picName });
    const md = (member?.dept || '').trim().toUpperCase();
    if (md) depts.add(md);
  } catch (err) {
    logger.warn('Không tra được phòng của người xem từ identity-service -> ẩn ghi chú nhánh B', {
      error: err.message,
    });
  }
  return depts;
}

async function enrich(nodes) {
  const masterMap = await repo.getMasterMap();
  return rules.enrichNodes(nodes, masterMap);
}

// Các bước của nhiều dự án, đã áp quyền xem (ẩn ghi chú/đính kèm nhánh B nếu cần).
// Trả về { [projectId]: nodes[] }.
async function listNodesForViewer(user, projectIds) {
  const nodes = await enrich(await repo.listNodesOfProjects(projectIds));
  const visible = rules.canSeeStageBPrivate(user, await getViewerDepts(user)) ? nodes : rules.stripStageBPrivate(nodes);
  return groupByProject(visible, projectIds);
}

// Bản đầy đủ (không lọc) cho service nội bộ (nhắc việc, chatbot).
async function listNodesInternal(projectIds) {
  const nodes = await enrich(await repo.listNodesOfProjects(projectIds));
  return groupByProject(nodes, projectIds);
}

function groupByProject(nodes, projectIds) {
  const out = Object.fromEntries(projectIds.map((id) => [id, []]));
  for (const n of nodes) {
    if (!out[n.project_id]) out[n.project_id] = [];
    out[n.project_id].push(n);
  }
  return out;
}

async function getNodeOrThrow(projectId, nodeId) {
  const node = await repo.getNode(projectId, nodeId);
  if (!node) throw new NotFoundError('Không tìm thấy bước');
  return node;
}

// ---------- Khởi tạo / nhân bản / seed / xoá (được project-service gọi trong saga) ----------

// Tạo các bước cho dự án MỚI theo WORKFLOW_NODES (nguồn chuẩn của quy trình), kèm
// mốc ngày dự kiến cố định. IDEMPOTENT: dự án đã có bước thì không tạo lại.
async function initNodes(projectId, startDate) {
  const existing = await repo.listNodesOfProject(projectId);
  if (existing.length) return { created: 0, existing: existing.length };
  await repo.ensureMasterNodes();
  const rows = WORKFLOW_NODES.map((n) => ({
    project_id: projectId,
    node_id: n.code,
    name: n.name,
    status: 'Chưa làm',
    // PIC là MẢNG (text[]). Mặc định = [nhãn trưởng phòng] nếu bước có phòng.
    pic: n.dept ? [leaderLabel(n.dept)] : [],
    duration: n.defaultDuration,
    actual_date: null,
    notes: '',
    dept: n.dept,
    after: n.defaultAfter || [],
    attachments: [],
  }));
  const planned = rules.baselinePlannedDates(startDate, rows);
  for (const r of rows) r.planned_date = planned[r.node_id] || null;
  return insertNodesIdempotent(projectId, rows);
}

// Ghi bước mới cho 1 dự án, AN TOÀN khi bị gọi trùng/song song (retry của saga sau
// timeout): UNIQUE (project_id, node_id) chặn bản ghi thứ 2 -> coi là đã tạo xong.
async function insertNodesIdempotent(projectId, rows) {
  try {
    await repo.writeNodes(rows);
    return { created: rows.length, existing: 0 };
  } catch (err) {
    if (err.status !== 409) throw err;
    const existing = await repo.listNodesOfProject(projectId);
    logger.info('Khởi tạo bước bị gọi trùng -> dùng bản đã có (idempotent)', { projectId, existing: existing.length });
    return { created: 0, existing: existing.length };
  }
}

// Nhân bản: copy TOÀN BỘ bước của dự án nguồn sang dự án đích (giữ PIC, số ngày,
// trạng thái, ngày thực tế, phòng, sau bước, ghi chú, đính kèm, mốc dự kiến).
async function copyNodes(targetProjectId, sourceProjectId) {
  const existing = await repo.listNodesOfProject(targetProjectId);
  if (existing.length) return { created: 0, existing: existing.length };
  const masterMap = await repo.getMasterMap();
  const source = rules.enrichNodes(await repo.listNodesOfProject(sourceProjectId), masterMap);
  const rows = source.map((n) => ({
    project_id: targetProjectId,
    node_id: n.node_id,
    name: n.name || n.node_name || null,
    status: n.status,
    pic: toPicArray(n.pic),
    duration: n.duration,
    actual_date: n.actual_date || null,
    notes: n.notes || '',
    dept: n.dept || null,
    after: Array.isArray(n.after) ? n.after : [],
    attachments: Array.isArray(n.attachments) ? n.attachments : [],
    planned_date: n.planned_date || null,
  }));
  if (!rows.length) return { created: 0, existing: 0 };
  return insertNodesIdempotent(targetProjectId, rows);
}

// Seed từ JSON (feelex-data.json cũ): upsert các bước theo (project_id, node_id).
async function seedNodes(projectId, startDate, nodesJson) {
  if (!nodesJson || typeof nodesJson !== 'object' || Array.isArray(nodesJson)) {
    throw new ValidationError('nodes phải là object { mã bước: dữ liệu }');
  }
  await repo.ensureMasterNodes();
  const rows = Object.entries(nodesJson).map(([nodeId, nodeData]) => {
    const meta = NODE_INDEX[nodeId];
    const d = nodeData || {};
    return {
      project_id: projectId,
      node_id: nodeId,
      name: d.name || meta?.name || nodeId,
      status: rules.STATUS_OPTIONS.includes(d.status) ? d.status : 'Chưa làm',
      pic: toPicArray(d.pic),
      duration: typeof d.duration === 'number' ? d.duration : meta?.defaultDuration || 1,
      actual_date: d.actualDate || null,
      notes: d.notes || '',
      dept: d.dept || meta?.dept || null,
      after: Array.isArray(d.after) ? d.after : meta?.defaultAfter || [],
      attachments: Array.isArray(d.attachments) ? d.attachments : [],
    };
  });
  if (rows.length) {
    const planned = rules.baselinePlannedDates(startDate, rows);
    for (const r of rows) r.planned_date = planned[r.node_id] || null;
    await repo.writeNodes(rows, { upsert: true });
  }
  return { upserted: rows.length };
}

// Xoá mọi bước của 1 dự án. Trả về các dòng đã xoá để project-service BÙ TRỪ
// (khôi phục) nếu bước xoá dự án phía sau thất bại. Idempotent.
async function deleteNodes(projectId) {
  const deleted = await repo.deleteNodesOfProject(projectId);
  return { deleted: deleted.length, rows: deleted };
}

// Bù trừ: khôi phục các bước đã xoá (upsert để chạy lại nhiều lần vẫn an toàn).
async function restoreNodes(projectId, rows) {
  if (!Array.isArray(rows)) throw new ValidationError('rows phải là mảng');
  const clean = rows.map(({ node_name: _n, stage: _s, ...r }) => ({ ...r, project_id: projectId }));
  if (clean.length) await repo.writeNodes(clean, { upsert: true });
  return { restored: clean.length };
}

// ---------- Cập nhật 1 bước ----------

// Chuẩn hoá từng tên PIC về đúng danh bạ (vd "Ly" -> "Phạm Khánh Ly"), loại trùng.
// Không tìm thấy -> giữ nguyên. Nhãn "Trưởng phòng ..." giữ nguyên.
// identity-service không phản hồi -> giữ nguyên tên người dùng nhập (không chặn lưu).
async function canonicalizePics(pics) {
  const out = [];
  const seen = new Set();
  for (const raw of pics) {
    let name = raw;
    if (!isLeaderLabel(raw)) {
      try {
        const canon = await lookupMember({ name: raw });
        if (canon?.pic_name) name = canon.pic_name;
      } catch (err) {
        logger.warn('Không chuẩn hoá được tên PIC (identity-service lỗi), giữ nguyên', { pic: raw, error: err.message });
      }
    }
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

// Ghi `duration` sang bước song sinh (G2 ↔ G3). Lỗi ở đây không làm hỏng lần lưu chính.
async function syncTwinDuration(projectId, nodeId, duration) {
  const twin = twinDurationOf(nodeId);
  if (!twin) return;
  try {
    const t = await repo.getNode(projectId, twin);
    if (!t || t.duration === duration) return;
    await repo.updateNode(projectId, twin, { duration });
  } catch (err) {
    logger.error(`[twin-duration] P${projectId} ${twin} không đồng bộ được`, { error: err.message });
  }
}

const minimalNode = (n) => ({
  node_id: n.node_id,
  after: n.after || [],
  duration: n.duration,
  status: n.status,
  actual_date: n.actual_date || null,
});

// Lõi cập nhật (sau khi đã lọc quyền). Dùng chung cho web và chatbot.
async function applyChange(projectId, nodeId, node, inputPayload, { source }) {
  const payload = rules.applyAutoRules(node, inputPayload, datePlanner.todayIsoVN());

  let allNodes = null;
  if (payload.status === 'Đã xong') {
    allNodes = await repo.listNodesOfProject(projectId);
    const pending = rules.unsatisfiedDeps(allNodes, nodeId);
    if (pending.length) {
      throw new ConflictError(`Chưa thể hoàn tất: bước phụ thuộc chưa xong/bỏ qua — ${pending.join(', ')}`, {
        pending,
      });
    }
  }

  if (Object.keys(payload).length === 0) {
    const [current] = await enrich([await getNodeOrThrow(projectId, nodeId)]);
    return { node: current, payload, started: [], reverted: [], noop: true };
  }

  // Ảnh chụp các bước TRƯỚC khi sửa: report-service so với sau khi sửa để báo
  // PIC các bước bị dời ngày dự kiến (chỉ gửi khi payload có thể làm đổi ngày).
  const nodesBefore = rules.affectsDueDates(payload)
    ? (allNodes || (await repo.listNodesOfProject(projectId))).map(minimalNode)
    : null;
  const statusChanged = payload.status !== undefined && payload.status !== node.status;

  const updated = await repo.updateNode(projectId, nodeId, payload);
  if (payload.duration !== undefined) await syncTwinDuration(projectId, nodeId, updated.duration);

  let started = [];
  let reverted = [];
  if (statusChanged && rules.DONE_STATUSES.has(updated.status)) {
    // Bước vừa 'Đã xong'/'Bỏ qua' -> mở khoá các bước kế tiếp đủ điều kiện.
    started = rules.successorsToStart(await repo.listNodesOfProject(projectId), nodeId);
    await repo.setStatusMany(projectId, started, { status: 'Đang làm' });
  } else if (statusChanged) {
    // Bước RỜI trạng thái hoàn tất -> bước phụ thuộc quay về 'Chưa làm' (đệ quy).
    reverted = rules.revertCascade(await repo.listNodesOfProject(projectId), nodeId);
    await repo.setStatusMany(projectId, reverted, { status: 'Chưa làm', actual_date: null });
  }

  const resumedFromPause =
    statusChanged && node.status === 'Tạm dừng' && !rules.DONE_STATUSES.has(updated.status);

  emitEvent({
    type: 'node.updated',
    source,
    projectId,
    nodeId,
    oldStatus: node.status,
    newStatus: updated.status,
    statusChanged,
    startedNodeIds: started,
    revertedNodeIds: reverted,
    picChanged: payload.pic !== undefined,
    resumedFromPause,
    nodesBefore,
  });

  logger.info('Đã cập nhật bước', {
    projectId,
    nodeId,
    source,
    fields: Object.keys(payload),
    statusChanged,
    started,
    reverted,
  });
  return { node: updated, payload, started, reverted, noop: false };
}

// Cập nhật từ WEB: áp luật phân quyền theo vai trò trong JWT.
async function updateNodeAsUser(user, projectId, nodeId, body) {
  const input = rules.validateNodePatch(body);
  const node = await getNodeOrThrow(projectId, nodeId);
  const payload = rules.applyWebPermissions(user, node, input);
  if (payload.pic !== undefined) payload.pic = await canonicalizePics(payload.pic);
  return applyChange(projectId, nodeId, node, payload, { source: 'web' });
}

// Cập nhật từ service nội bộ tin cậy (chatbot-service đã tự kiểm quyền người chat
// theo luật riêng của kênh Lark). Vẫn kiểm tra dữ liệu & luật quy trình.
async function updateNodeTrusted(projectId, nodeId, body, { source = 'internal' } = {}) {
  const payload = rules.validateNodePatch(body);
  const node = await getNodeOrThrow(projectId, nodeId);
  return applyChange(projectId, nodeId, node, payload, { source });
}

module.exports = {
  getTemplate,
  getViewerDepts,
  listNodesForViewer,
  listNodesInternal,
  getNodeOrThrow,
  initNodes,
  copyNodes,
  seedNodes,
  deleteNodes,
  restoreNodes,
  canonicalizePics,
  updateNodeAsUser,
  updateNodeTrusted,
};
