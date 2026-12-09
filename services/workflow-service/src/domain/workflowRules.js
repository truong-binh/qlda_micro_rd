// LUẬT NGHIỆP VỤ của quy trình (hàm THUẦN — không đụng DB/mạng nên unit test được).
// Toàn bộ chuyển từ projectController.js / projectService.js / chatbot tools.js của
// backend cũ; hành vi giữ nguyên, chỉ tách ra cho rõ & kiểm thử được.
const { ForbiddenError, ValidationError, datePlanner, pic: picUtils, isIsoDate } = require('@qlda/shared');

const { toPicArray } = picUtils;

const STATUS_OPTIONS = ['Chưa làm', 'Đang làm', 'Đã xong', 'Tạm dừng', 'Bỏ qua'];
// Bước phụ thuộc coi là "thoả" khi đã xong hoặc bỏ qua.
const SATISFIED_DEP = new Set(['Đã xong', 'Bỏ qua']);
const DONE_STATUSES = SATISFIED_DEP;
// Bước có thể bị đưa về 'Chưa làm' khi bước trước nó mở lại ('Bỏ qua' giữ nguyên).
const REVERTABLE = new Set(['Đang làm', 'Đã xong', 'Tạm dừng']);
// Trường khi sửa có thể làm dời ngày dự kiến ('pic'/'notes' thì không).
const DATE_FIELDS = ['duration', 'after', 'actual_date', 'status'];
// Chỉ phòng PP & RD (và Quản lý) được xem Ghi chú/Đính kèm nhánh B.
const STAGE_B_PRIVATE_DEPTS = new Set(['PP', 'RD']);
// Trường của bước được phép sửa qua API (backend cũ nhận mọi trường -> lỗ hổng).
const PATCHABLE_FIELDS = ['status', 'pic', 'duration', 'actual_date', 'notes', 'dept', 'after', 'attachments'];
const NODE_CODE = /^[A-Z]\d{1,2}$/;

function depsOf(node) {
  return Array.isArray(node?.after) ? node.after : [];
}

// Các bước phụ thuộc (after) CHƯA 'Đã xong'/'Bỏ qua' của nodeId. Rỗng = được tích 'Đã xong'.
// Bỏ qua dep trỏ tới bước không tồn tại.
function unsatisfiedDeps(nodes, nodeId) {
  const byId = new Map((nodes || []).map((n) => [n.node_id, n]));
  const self = byId.get(nodeId);
  return depsOf(self).filter((d) => {
    const dep = byId.get(d);
    return dep && !SATISFIED_DEP.has(dep.status);
  });
}

// Bước vừa hoàn tất -> các bước kế tiếp TRỰC TIẾP đang 'Chưa làm' mà mọi bước phụ
// thuộc đều đã thoả thì được mở sang 'Đang làm'. Trả về danh sách node_id.
function successorsToStart(nodes, completedNodeId) {
  const byId = new Map((nodes || []).map((n) => [n.node_id, n]));
  const out = [];
  for (const n of nodes || []) {
    if (n.status !== 'Chưa làm') continue;
    const deps = depsOf(n);
    if (!deps.includes(completedNodeId)) continue;
    const allDone = deps.every((d) => {
      const dep = byId.get(d);
      return !dep || SATISFIED_DEP.has(dep.status);
    });
    if (allDone) out.push(n.node_id);
  }
  return out;
}

// Nghịch đảo: bước RỜI trạng thái hoàn tất -> mọi bước phụ thuộc nó (trực tiếp &
// gián tiếp) đang mở/hoàn tất mà còn dep chưa thoả thì quay về 'Chưa làm'.
function revertCascade(nodes, changedNodeId) {
  const byId = new Map((nodes || []).map((n) => [n.node_id, { ...n }]));
  const successorsOf = new Map();
  for (const n of byId.values()) {
    for (const d of depsOf(n)) {
      if (!successorsOf.has(d)) successorsOf.set(d, []);
      successorsOf.get(d).push(n.node_id);
    }
  }
  const reverted = [];
  const visited = new Set();
  const queue = [changedNodeId];
  while (queue.length) {
    const cur = queue.shift();
    for (const sid of successorsOf.get(cur) || []) {
      if (visited.has(sid)) continue;
      const s = byId.get(sid);
      if (!s || !REVERTABLE.has(s.status)) continue;
      const hasUnsatisfied = depsOf(s).some((d) => {
        const dep = byId.get(d);
        return dep && !SATISFIED_DEP.has(dep.status);
      });
      if (!hasUnsatisfied) continue;
      visited.add(sid);
      reverted.push(sid);
      s.status = 'Chưa làm'; // cập nhật trong bộ nhớ để cascade tính đúng
      queue.push(sid);
    }
  }
  return reverted;
}

// Baseline "ngày dự kiến": kế hoạch gốc từ start_date + duration + after, BỎ QUA
// ngày thực tế (mốc không trôi khi các bước hoàn thành sớm/muộn).
function baselinePlannedDates(startDate, nodes) {
  const detail = {
    project: { start_date: startDate },
    nodes: (nodes || []).map((n) => ({
      node_id: n.node_id,
      after: n.after || [],
      duration: n.duration,
      status: n.status,
      actual_date: null,
    })),
  };
  const dates = datePlanner.computeAllDates(detail);
  const out = {};
  for (const n of nodes || []) {
    const d = dates[n.node_id];
    out[n.node_id] = d ? datePlanner.isoLocal(d.due) : null;
  }
  return out;
}

// Gắn node_name + stage: TÊN RIÊNG lưu trên node trước (dự án cũ giữ bố cục cũ),
// rồi mới fallback về master dùng chung.
function enrichNodes(nodes, masterMap) {
  return (nodes || []).map((node) => ({
    ...node,
    node_name: node.name || masterMap[node.node_id]?.name || node.node_id,
    stage: masterMap[node.node_id]?.stage || String(node.node_id).charAt(0),
  }));
}

function canSeeStageBPrivate(user, viewerDepts) {
  if (user?.role === 'manager') return true;
  for (const d of STAGE_B_PRIVATE_DEPTS) if (viewerDepts.has(d)) return true;
  return false;
}

// Xoá notes & attachments của các bước nhánh B (node_id bắt đầu bằng 'B').
function stripStageBPrivate(nodes) {
  return (nodes || []).map((n) =>
    String(n.node_id || '').trim().toUpperCase().startsWith('B') ? { ...n, notes: '', attachments: [] } : n,
  );
}

function affectsDueDates(payload) {
  return DATE_FIELDS.some((f) => payload && payload[f] !== undefined);
}

// Kiểm tra & chuẩn hoá body PATCH 1 bước. Trường lạ -> 400 (chặn sửa project_id...).
function validateNodePatch(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ValidationError('Body phải là JSON object');
  }
  const unknown = Object.keys(body).filter((k) => !PATCHABLE_FIELDS.includes(k));
  if (unknown.length) {
    throw new ValidationError(`Không được sửa trường: ${unknown.join(', ')}`, { allowed: PATCHABLE_FIELDS });
  }
  const out = {};
  if (body.status !== undefined) {
    if (!STATUS_OPTIONS.includes(body.status)) {
      throw new ValidationError(`Trạng thái không hợp lệ. Chọn 1 trong: ${STATUS_OPTIONS.join(', ')}`);
    }
    out.status = body.status;
  }
  if (body.pic !== undefined) {
    // PIC là MẢNG. Web gửi mảng; chatbot/dữ liệu cũ có thể gửi chuỗi.
    const pics = toPicArray(body.pic);
    if (pics.length > 20 || pics.some((p) => p.length > 120)) {
      throw new ValidationError('Danh sách PIC không hợp lệ (tối đa 20 người, mỗi tên ≤120 ký tự)');
    }
    out.pic = pics;
  }
  if (body.duration !== undefined) {
    const n = Number(body.duration);
    if (!Number.isInteger(n) || n < 0 || n > 3650) {
      throw new ValidationError('Số ngày (duration) phải là số nguyên từ 0 đến 3650');
    }
    out.duration = n;
  }
  if (body.actual_date !== undefined) {
    if (body.actual_date === null || body.actual_date === '') out.actual_date = null;
    else if (!isIsoDate(body.actual_date)) throw new ValidationError('Ngày thực tế phải dạng YYYY-MM-DD');
    else out.actual_date = body.actual_date;
  }
  if (body.notes !== undefined) {
    if (body.notes !== null && typeof body.notes !== 'string') throw new ValidationError('Ghi chú phải là chuỗi');
    if ((body.notes || '').length > 20000) throw new ValidationError('Ghi chú quá dài (tối đa 20000 ký tự)');
    out.notes = body.notes || '';
  }
  if (body.dept !== undefined) {
    if (body.dept !== null && typeof body.dept !== 'string') throw new ValidationError('Phòng phải là chuỗi');
    out.dept = (body.dept || '').trim() || null;
  }
  if (body.after !== undefined) {
    if (!Array.isArray(body.after)) throw new ValidationError('after phải là mảng mã bước');
    const after = [...new Set(body.after.map((s) => String(s || '').trim().toUpperCase()).filter(Boolean))];
    const bad = after.filter((c) => !NODE_CODE.test(c));
    if (bad.length) throw new ValidationError(`Mã bước không hợp lệ trong after: ${bad.join(', ')}`);
    out.after = after;
  }
  if (body.attachments !== undefined) {
    if (!Array.isArray(body.attachments) || body.attachments.length > 100) {
      throw new ValidationError('attachments phải là mảng (tối đa 100 file)');
    }
    out.attachments = body.attachments.map((a) => {
      if (!a || typeof a.url !== 'string' || !/^https?:\/\//i.test(a.url)) {
        throw new ValidationError('Mỗi file đính kèm cần { name, url } với url http(s)');
      }
      return { name: String(a.name || 'file').slice(0, 255), url: a.url };
    });
  }
  return out;
}

// Rỗng dưới mọi dạng (null / '' / []) coi như bằng nhau.
function sameValue(a, b) {
  const norm = (v) => (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0) ? null : v);
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

// PHÂN QUYỀN SỬA BƯỚC trên WEB (luật của backend cũ, projectController.patchProjectNode):
//  - Quản lý: sửa mọi trường mọi bước.
//  - PIC: chỉ bước có tên mình, hoặc bước thuộc phòng mình làm trưởng phòng.
//    + Không sửa Phòng / Số ngày / Sau bước (bị loại khỏi payload).
//    + Ngày thực tế: chỉ trưởng phòng của bước sửa tay.
//    + Bước đã kết thúc: PIC thường không sửa Ghi chú/Đính kèm (trừ khi mở lại bước).
//    + Đổi PIC: chỉ trưởng phòng của bước.
//  - viewer/guest: cấm.
// Trả về payload đã lọc (bản sao), hoặc ném ForbiddenError.
function applyWebPermissions(user, node, inputPayload) {
  const payload = { ...inputPayload };
  const role = user?.role;
  if (role === 'manager') return payload;
  if (role !== 'PIC') throw new ForbiddenError('Bạn không có quyền sửa');

  for (const f of ['dept', 'duration', 'after']) delete payload[f];
  const owners = toPicArray(node.pic);
  const nodeDept = (node.dept || '').trim();
  const leadDepts = Array.isArray(user.leadDepts) ? user.leadDepts : [];
  const isLeaderOfDept = Boolean(nodeDept) && leadDepts.includes(nodeDept);
  const isOwner = owners.includes((user.picName || '').trim());
  if (!isLeaderOfDept && !isOwner) {
    throw new ForbiddenError('Bạn chỉ được sửa bước của mình hoặc bước thuộc phòng bạn quản lý');
  }

  if (!isLeaderOfDept) delete payload.actual_date;

  const LOCK_AFTER_DONE = ['notes', 'attachments'];
  const nodeDone = DONE_STATUSES.has(node.status);
  const reopening = payload.status !== undefined && !DONE_STATUSES.has(payload.status);
  if (nodeDone && !isLeaderOfDept && !reopening) {
    const changed = LOCK_AFTER_DONE.filter((f) => payload[f] !== undefined && !sameValue(payload[f], node[f]));
    if (changed.length) {
      throw new ForbiddenError(
        'Bước đã kết thúc — bạn không sửa được Ghi chú / Đính kèm nữa. Nhờ trưởng phòng, hoặc mở lại bước trước khi sửa.',
      );
    }
    for (const f of LOCK_AFTER_DONE) delete payload[f];
  }

  if (!isLeaderOfDept) delete payload.pic;
  return payload;
}

// Luật TỰ ĐỘNG về ngày thực tế/trạng thái (áp cho cả web lẫn chatbot):
//  - Điền ngày thực tế mà không nêu trạng thái -> 'Đã xong'.
//  - Bấm 'Đã xong' mà chưa có ngày thực tế -> tự điền HÔM NAY (giờ VN).
//  - Mở lại bước đã xong mà không nêu ngày -> xoá ngày thực tế cũ.
function applyAutoRules(node, inputPayload, todayIso) {
  const payload = { ...inputPayload };
  if (payload.actual_date && payload.status === undefined) payload.status = 'Đã xong';
  if (payload.status === 'Đã xong' && payload.actual_date === undefined && !node.actual_date) {
    payload.actual_date = todayIso;
  }
  if (
    payload.status !== undefined &&
    payload.status !== 'Đã xong' &&
    node.status === 'Đã xong' &&
    payload.actual_date === undefined &&
    node.actual_date
  ) {
    payload.actual_date = null;
  }
  return payload;
}

module.exports = {
  STATUS_OPTIONS,
  SATISFIED_DEP,
  DONE_STATUSES,
  PATCHABLE_FIELDS,
  STAGE_B_PRIVATE_DEPTS,
  unsatisfiedDeps,
  successorsToStart,
  revertCascade,
  baselinePlannedDates,
  enrichNodes,
  canSeeStageBPrivate,
  stripStageBPrivate,
  affectsDueDates,
  validateNodePatch,
  applyWebPermissions,
  applyAutoRules,
  sameValue,
};
