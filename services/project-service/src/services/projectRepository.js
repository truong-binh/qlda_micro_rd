// Truy cập DB của project-service: CHỈ bảng projects (thông tin chung của dự án).
const { createDbFromEnv, throwIfDbError, NotFoundError } = require('@qlda/shared');

const db = createDbFromEnv();
const getDb = () => db.getClient();

// `status` là TRẠNG THÁI DỰ ÁN ('Đang hoạt động' | 'Pending' | 'Hoàn tất').
const PROJECT_COLS = 'id,code,name,type,category,product_group,owner,start_date,status';
const PROJECT_COLS_LEGACY = 'id,code,name,type,category,product_group,owner,start_date';

// DB cũ chưa có cột status (chưa chạy sql/project-status.sql) -> bỏ cột đó rồi thử lại.
async function listProjects() {
  const run = (cols) => getDb().from('projects').select(cols).order('start_date', { ascending: true });
  let { data, error } = await run(PROJECT_COLS);
  if (error && /status/i.test(error.message || '')) ({ data, error } = await run(PROJECT_COLS_LEGACY));
  throwIfDbError(error, 'dự án');
  return data ?? [];
}

async function findProject(projectId) {
  const { data, error } = await getDb().from('projects').select('*').eq('id', projectId).maybeSingle();
  throwIfDbError(error, 'dự án');
  return data;
}

async function getProject(projectId) {
  const p = await findProject(projectId);
  if (!p) throw new NotFoundError('Không tìm thấy dự án');
  return p;
}

async function insertProject(row) {
  const { data, error } = await getDb().from('projects').insert([row]).select('*').single();
  throwIfDbError(error, `Mã dự án "${row.code}"`);
  return data;
}

async function updateProject(projectId, patch) {
  const { data, error } = await getDb()
    .from('projects')
    .update(patch)
    .eq('id', projectId)
    .select('*')
    .maybeSingle();
  throwIfDbError(error, patch.code ? `Mã dự án "${patch.code}"` : 'dự án');
  if (!data) throw new NotFoundError('Không tìm thấy dự án');
  return data;
}

async function deleteProject(projectId) {
  const { data, error } = await getDb().from('projects').delete().eq('id', projectId).select('id');
  throwIfDbError(error, 'dự án');
  return (data || []).length;
}

async function upsertProjectByCode(row) {
  const { data, error } = await getDb()
    .from('projects')
    .upsert([row], { onConflict: 'code' })
    .select('*')
    .single();
  throwIfDbError(error, `Mã dự án "${row.code}"`);
  return data;
}

module.exports = {
  db,
  listProjects,
  findProject,
  getProject,
  insertProject,
  updateProject,
  deleteProject,
  upsertProjectByCode,
};
