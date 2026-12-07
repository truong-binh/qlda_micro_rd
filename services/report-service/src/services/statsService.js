// Thống kê tiến độ dự án (cùng công thức với tool project_stats của chatbot và
// trang Tổng quan): % bước đã xong (không tính 'Bỏ qua'), số bước trễ, bước hiện
// tại, số bước trễ theo phòng. Và nhật ký nhắc việc đã gửi (bảng sent_reminders).
const { datePlanner, throwIfDbError } = require('@qlda/shared');
const { listProjectsWithNodes } = require('../clients');
const { getDb } = require('../db');

const { computeAllDates, lateDays } = datePlanner;

function currentStep(nodes) {
  return (
    nodes.find((n) => n.status === 'Đang làm') ||
    nodes.find((n) => n.status === 'Chưa làm') ||
    nodes.find((n) => n.status === 'Tạm dừng') ||
    null
  );
}

function statOf(detail) {
  const dates = computeAllDates(detail);
  let done = 0;
  let total = 0;
  let late = 0;
  const lateByDept = {};
  for (const node of detail.nodes) {
    const isLate = lateDays(detail, node.node_id, dates) > 0;
    if (isLate) {
      const d = (node.dept || '').trim() || '(chưa gán)';
      lateByDept[d] = (lateByDept[d] || 0) + 1;
    }
    if (node.status === 'Bỏ qua') continue;
    total += 1;
    if (node.status === 'Đã xong') done += 1;
    if (isLate) late += 1;
  }
  const cur = currentStep(detail.nodes);
  return {
    done,
    total,
    late,
    percent: total ? Math.round((done / total) * 100) : 0,
    current_step: cur ? `${cur.node_id} ${cur.node_name || ''}`.trim() : 'Hoàn tất',
    lateByDept,
  };
}

// status: lọc theo trạng thái dự án (vd 'Đang hoạt động'); bỏ trống = tất cả.
async function projectSummary({ status } = {}) {
  let all = await listProjectsWithNodes();
  if (status) all = all.filter((d) => ((d.project.status || '').trim() || 'Đang hoạt động') === status);
  const projects = [];
  const late_by_dept = {};
  let totDone = 0;
  let totTotal = 0;
  let totLate = 0;
  for (const detail of all) {
    const { lateByDept, ...s } = statOf(detail);
    projects.push({
      project_id: detail.project.id,
      project_code: detail.project.code,
      project_name: detail.project.name,
      project_status: detail.project.status || 'Đang hoạt động',
      ...s,
    });
    totDone += s.done;
    totTotal += s.total;
    totLate += s.late;
    for (const [d, c] of Object.entries(lateByDept)) late_by_dept[d] = (late_by_dept[d] || 0) + c;
  }
  projects.sort((a, b) => a.percent - b.percent); // chậm nhất lên đầu
  return {
    generatedAt: new Date().toISOString(),
    total_projects: projects.length,
    total_steps: totTotal,
    total_done: totDone,
    total_percent: totTotal ? Math.round((totDone / totTotal) * 100) : 0,
    total_late: totLate,
    late_by_dept,
    projects,
  };
}

async function reminderHistory({ limit = 100, kind, projectId } = {}) {
  let q = getDb()
    .from('sent_reminders')
    .select('id,project_id,node_id,kind,dedup_key,pic,sent_at')
    .order('sent_at', { ascending: false })
    .limit(limit);
  if (kind) q = q.eq('kind', kind);
  if (projectId) q = q.eq('project_id', projectId);
  const { data, error } = await q;
  throwIfDbError(error, 'nhật ký nhắc việc');
  return data || [];
}

module.exports = { statOf, projectSummary, reminderHistory };
