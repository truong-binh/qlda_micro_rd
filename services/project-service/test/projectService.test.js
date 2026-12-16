// Unit test nghiệp vụ dự án + SAGA bù trừ. Repository (DB) và client workflow-service
// được thay bằng bản giả TRONG BỘ NHỚ chỉ ở mức unit test — luồng thật chạy trong
// tests/integration & tests/fault với Docker.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test-secret';
process.env.INTERNAL_SERVICE_TOKEN = process.env.INTERNAL_SERVICE_TOKEN || 'unit-internal';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ServiceUnavailableError, ConflictError } = require('@qlda/shared');

// ----- bản giả repository + client -----
const db = { projects: new Map(), nextId: 1, failDelete: false };
const calls = [];
const fakeRepo = {
  async listProjects() {
    return [...db.projects.values()];
  },
  async insertProject(row) {
    for (const p of db.projects.values()) if (p.code === row.code) throw new ConflictError(`Mã dự án "${row.code}" đã tồn tại.`);
    const p = { id: db.nextId++, status: 'Đang hoạt động', ...row };
    db.projects.set(p.id, p);
    return p;
  },
  async getProject(id) {
    const p = db.projects.get(id);
    if (!p) {
      const { NotFoundError } = require('@qlda/shared');
      throw new NotFoundError('Không tìm thấy dự án');
    }
    return p;
  },
  async deleteProject(id) {
    if (db.failDelete) throw new Error('DB lỗi giả lập');
    return db.projects.delete(id) ? 1 : 0;
  },
};
const workflowBehavior = { init: 'ok', del: 'ok' };
const fakeWorkflow = {
  async post(path, body, opts) {
    calls.push(['POST', path, body, opts]);
    if (/\/nodes\/(init|copy)$/.test(path) && workflowBehavior.init === 'down') {
      throw new ServiceUnavailableError('Dịch vụ workflow-service tạm thời không khả dụng');
    }
    return { ok: true };
  },
  async delete(path) {
    calls.push(['DELETE', path]);
    if (workflowBehavior.del === 'down') throw new ServiceUnavailableError('down');
    return { deleted: 27, rows: [{ node_id: 'A1' }] };
  },
  async get(path) {
    if (path === '/internal/nodes/project-ids') return workflowBehavior.nodeProjectIds || [];
    return [];
  },
};
const events = [];
function stub(relPath, exportsObj) {
  const p = require.resolve(relPath);
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj };
}
stub('../src/services/projectRepository', fakeRepo);
stub('../src/clients', { workflow: fakeWorkflow, report: {}, emitEvent: (e) => events.push(e) });

const svc = require('../src/services/projectService');

function reset() {
  db.projects.clear();
  db.failDelete = false;
  calls.length = 0;
  events.length = 0;
  workflowBehavior.init = 'ok';
  workflowBehavior.del = 'ok';
}
const valid = { code: 'RD-001', name: 'Gel bôi trơn mới', type: 'Sản phẩm mới', start_date: '2026-12-01' };

test('PJ-U01 validateCreate: thiếu trường bắt buộc / ngày sai / trạng thái sai -> 400', () => {
  assert.throws(() => svc.validateCreate({ name: 'x' }), { status: 400 });
  assert.throws(() => svc.validateCreate({ ...valid, start_date: '01/12/2026' }), { status: 400 });
  assert.throws(() => svc.validateCreate({ ...valid, status: 'Đã huỷ' }), { status: 400 });
  assert.throws(() => svc.validateCreate({ ...valid, code: 'x'.repeat(51) }), { status: 400 });
  assert.throws(() => svc.validateCreate(['x']), { status: 400 });
  assert.equal(svc.validateCreate(valid).code, 'RD-001');
});

test('PJ-U02 validatePatch: chỉ cho sửa trường trong whitelist (chặn id, created_at...)', () => {
  assert.throws(() => svc.validatePatch({ id: 5 }), { status: 400 });
  assert.throws(() => svc.validatePatch({ created_at: '2020-01-01' }), { status: 400 });
  assert.deepEqual(svc.validatePatch({ name: ' Tên mới ', status: 'Pending' }), { name: 'Tên mới', status: 'Pending' });
});

test('PJ-U03 SAGA tạo dự án thành công: ghi dự án -> khởi tạo bước -> phát sự kiện project.created', async () => {
  reset();
  const created = await svc.createProject(valid);
  assert.equal(db.projects.size, 1);
  const init = calls.find((c) => c[1] === `/internal/projects/${created.id}/nodes/init`);
  assert.ok(init, 'phải gọi workflow-service khởi tạo bước');
  assert.equal(init[2].start_date, '2026-12-01');
  assert.equal(init[3].idempotent, true);
  assert.deepEqual(events, [{ type: 'project.created', projectId: created.id }]);
});

test('PJ-U04 SAGA bù trừ: workflow-service chết -> xoá dự án vừa tạo, trả 503, không phát sự kiện', async () => {
  reset();
  workflowBehavior.init = 'down';
  await assert.rejects(svc.createProject(valid), (err) => {
    assert.equal(err.status, 503);
    assert.equal(err.details.compensated, true);
    assert.match(err.message, /CHƯA được tạo/);
    return true;
  });
  assert.equal(db.projects.size, 0, 'dự án phải bị huỷ (bù trừ)');
  assert.equal(events.length, 0);
  await svc._waitPendingCleanup();
  assert.ok(calls.some((c) => c[0] === 'DELETE' && /\/nodes$/.test(c[1])), 'dọn bước (có thể đã tạo do timeout) chạy nền');
});

test('PJ-U11 SAGA: lời gọi workflow giới hạn 2 lần thử; bù trừ KHÔNG chờ việc dọn bước (phản hồi kịp trong timeout gateway)', async () => {
  reset();
  workflowBehavior.init = 'down';
  let releaseCleanup;
  const originalDelete = fakeWorkflow.delete;
  fakeWorkflow.delete = (path) => {
    calls.push(['DELETE', path]);
    return new Promise((resolve) => {
      releaseCleanup = () => resolve({ deleted: 0 });
    }); // workflow treo
  };
  try {
    await assert.rejects(svc.createProject(valid), { status: 503 });
    const init = calls.find((c) => /\/nodes\/init$/.test(c[1]));
    assert.equal(init[3].retries, 1);
    assert.equal(db.projects.size, 0, 'đã bù trừ dù việc dọn bước vẫn đang treo');
  } finally {
    releaseCleanup?.();
    fakeWorkflow.delete = originalDelete;
    await svc._waitPendingCleanup();
  }
});

test('PJ-U05 SAGA bù trừ thất bại (DB cũng lỗi) -> báo rõ cần xử lý tay', async () => {
  reset();
  workflowBehavior.init = 'down';
  db.failDelete = true;
  await assert.rejects(svc.createProject(valid), (err) => {
    assert.equal(err.status, 503);
    assert.equal(err.details.compensated, false);
    return true;
  });
});

test('PJ-U06 trùng mã dự án -> 409, không gọi workflow-service', async () => {
  reset();
  await svc.createProject(valid);
  calls.length = 0;
  await assert.rejects(svc.createProject(valid), { status: 409 });
  assert.equal(calls.length, 0);
});

test('PJ-U07 SAGA xoá: xoá bước trước, xoá dự án lỗi -> khôi phục bước (bù trừ)', async () => {
  reset();
  const p = await svc.createProject(valid);
  calls.length = 0;
  db.failDelete = true;
  await assert.rejects(svc.deleteProject(p.id));
  assert.deepEqual(
    calls.map((c) => `${c[0]} ${c[1]}`),
    [`DELETE /internal/projects/${p.id}/nodes`, `POST /internal/projects/${p.id}/nodes/restore`],
  );
  assert.deepEqual(calls[1][2], { rows: [{ node_id: 'A1' }] });
});

test('PJ-U08 SAGA xoá: workflow-service chết -> dừng ngay, dự án còn nguyên', async () => {
  reset();
  const p = await svc.createProject(valid);
  workflowBehavior.del = 'down';
  await assert.rejects(svc.deleteProject(p.id), { status: 503 });
  assert.ok(db.projects.has(p.id));
});

test('PJ-U09 nhân bản dự án: thiếu mã/tên -> 400; nguồn không tồn tại -> 404', async () => {
  reset();
  await assert.rejects(svc.copyProject(1, { code: '', name: 'x' }), { status: 400 });
  await assert.rejects(svc.copyProject(999, { code: 'C-1', name: 'Bản sao' }), { status: 404 });
});

test('PJ-U10 đối soát: xoá bước của project_id không còn dự án (mồ côi), giữ nguyên dự án đang tồn tại', async () => {
  reset();
  const p = await svc.createProject(valid);
  calls.length = 0;
  workflowBehavior.nodeProjectIds = [p.id, 9999];
  const r = await svc.reconcileOrphanNodes();
  assert.deepEqual(r.orphanProjects, [9999]);
  assert.deepEqual(calls.map((c) => `${c[0]} ${c[1]}`), ['DELETE /internal/projects/9999/nodes']);
  workflowBehavior.nodeProjectIds = [];
});
