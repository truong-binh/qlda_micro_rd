import { Link } from 'react-router-dom'
import type { ProjectSummary } from '../types'
import { formatDate } from '../utils'
import { DEFAULT_PROJECT_STATUS, PROJECT_STATUS_CLASS } from '../constants'

type Props = {
  project: ProjectSummary
  stats?: {
    done: number
    total: number
    late: number
    pct: number
    currentStep: string
  }
}

export function ProjectCard({ project, stats }: Props) {
  const badge = !stats
    ? null
    : stats.pct >= 1
      ? { text: 'HOÀN TẤT', cls: 'badge badge-done' }
      : stats.late > 0
        ? { text: `${stats.late} trễ`, cls: 'badge badge-late' }
        : { text: 'Đúng tiến độ', cls: 'badge badge-ok' }

  // Dự án chưa có trạng thái (DB cũ) hiển thị như "Đang hoạt động".
  const projectStatus = (project.status || '').trim() || DEFAULT_PROJECT_STATUS

  return (
    <Link to={`/projects/${project.id}`} className="project-card">
      {badge && <span className={badge.cls}>{badge.text}</span>}
      <div className="pid">
        {project.code}
        <span className={`status-pill ${PROJECT_STATUS_CLASS[projectStatus] || 'pstatus-active'}`}>
          {projectStatus}
        </span>
      </div>
      <div className="pname">{project.name}</div>
      <div className="pmeta">
        <span>Loại: {project.type || '-'}</span>
        <span>Ngành hàng: {project.category || '-'}</span>
        <span>Nhóm: {project.product_group || '-'}</span>
        <span>Chủ trì: {project.owner || '-'}</span>
        <span>Bắt đầu: {formatDate(project.start_date)}</span>
      </div>
      {stats && (
        <>
          <div className="progress-bar">
            <div style={{ width: `${Math.max(0, Math.min(100, stats.pct * 100)).toFixed(1)}%` }} />
          </div>
          <div className="progress-label">
            <span>
              {stats.done}/{stats.total} bước
            </span>
            <span>{Math.round(stats.pct * 100)}%</span>
          </div>
          <div className="current-step">
            <strong>Bước hiện tại:</strong> {stats.currentStep}
          </div>
        </>
      )}
    </Link>
  )
}

