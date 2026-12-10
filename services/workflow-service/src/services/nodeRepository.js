// Truy cập DB của workflow-service: bảng master_nodes (quy trình mẫu) & project_nodes
// (các bước của từng dự án). project_id chỉ là THAM CHIẾU tới project-service —
// không có khoá ngoại xuyên DB; tính nhất quán do saga ở project-service đảm bảo.
const { createDbFromEnv, throwIfDbError } = require('@qlda/shared');
const { WORKFLOW_NODES } = require('../constants/workflowNodes');

const db = createDbFromEnv();
const getDb = () => db.getClient();

async function ensureMasterNodes() {
  const rows = WORKFLOW_NODES.map((node) => ({
    code: node.code,
    stage: node.stage,
    name: node.name,
    dept: node.dept,
    default_duration: node.defaultDuration,
    default_after: node.defaultAfter,
  }));
  const { error } = await getDb().from('master_nodes').upsert(rows, { onConflict: 'code' });
  throwIfDbError(error, 'quy trình mẫu');
}

async function getMasterMap() {
  const { data, error } = await getDb().from('master_nodes').select('code,name,stage').order('code', { ascending: true });
  throwIfDbError(error, 'quy trình mẫu');
  return Object.fromEntries((data ?? []).map((item) => [item.code, item]));
}

// Insert/upsert node kèm planned_date/name; DB cũ chưa có cột thì bỏ cột đó rồi thử lại.
async function writeNodes(rows, { upsert = false } = {}) {
  const run = (data) =>
    upsert
      ? getDb().from('project_nodes').upsert(data, { onConflict: 'project_id,node_id' })
      : getDb().from('project_nodes').insert(data);
  let { error } = await run(rows);
  for (const col of ['planned_date', 'name']) {
    if (error && new RegExp(col, 'i').test(error.message || '')) {
      rows = rows.map(({ [col]: _omit, ...rest }) => rest);
      ({ error } = await run(rows));
    }
  }
  throwIfDbError(error, 'bước dự án');
}

async function listNodesOfProject(projectId) {
  const { data, error } = await getDb()
    .from('project_nodes')
    .select('*')
    .eq('project_id', projectId)
    .order('node_id', { ascending: true });
  throwIfDbError(error, 'bước dự án');
  return data ?? [];
}

// PostgREST giới hạn ~1000 dòng/response -> phân trang để lấy ĐỦ node mọi dự án.
async function listNodesOfProjects(projectIds) {
  if (!projectIds.length) return [];
  const PAGE = 1000;
  const nodes = [];
  for (let from = 0; ; from += PAGE) {
    const { data: page, error } = await getDb()
      .from('project_nodes')
      .select('*')
      .in('project_id', projectIds)
      .order('project_id', { ascending: true })
      .order('node_id', { ascending: true })
      .range(from, from + PAGE - 1);
    throwIfDbError(error, 'bước dự án');
    if (!page || page.length === 0) break;
    nodes.push(...page);
    if (page.length < PAGE) break;
  }
  return nodes;
}

async function getNode(projectId, nodeId) {
  const { data, error } = await getDb()
    .from('project_nodes')
    .select('*')
    .eq('project_id', projectId)
    .eq('node_id', nodeId)
    .maybeSingle();
  throwIfDbError(error, 'bước dự án');
  return data;
}

async function updateNode(projectId, nodeId, patch) {
  const { data, error } = await getDb()
    .from('project_nodes')
    .update(patch)
    .eq('project_id', projectId)
    .eq('node_id', nodeId)
    .select('*')
    .single();
  throwIfDbError(error, 'bước dự án');
  return data;
}

async function setStatusMany(projectId, nodeIds, patch) {
  if (!nodeIds.length) return;
  const { error } = await getDb()
    .from('project_nodes')
    .update(patch)
    .eq('project_id', projectId)
    .in('node_id', nodeIds);
  throwIfDbError(error, 'bước dự án');
}

async function deleteNodesOfProject(projectId) {
  const { data, error } = await getDb().from('project_nodes').delete().eq('project_id', projectId).select('*');
  throwIfDbError(error, 'bước dự án');
  return data ?? [];
}

// Danh sách project_id đang có bước (phục vụ đối soát dữ liệu mồ côi với project-service).
async function listProjectIdsWithNodes() {
  const PAGE = 1000;
  const ids = new Set();
  for (let from = 0; ; from += PAGE) {
    const { data: page, error } = await getDb()
      .from('project_nodes')
      .select('project_id')
      .order('project_id', { ascending: true })
      .range(from, from + PAGE - 1);
    throwIfDbError(error, 'bước dự án');
    if (!page || page.length === 0) break;
    for (const r of page) ids.add(Number(r.project_id));
    if (page.length < PAGE) break;
  }
  return [...ids];
}

module.exports = {
  db,
  listProjectIdsWithNodes,
  ensureMasterNodes,
  getMasterMap,
  writeNodes,
  listNodesOfProject,
  listNodesOfProjects,
  getNode,
  updateNode,
  setStatusMany,
  deleteNodesOfProject,
};
