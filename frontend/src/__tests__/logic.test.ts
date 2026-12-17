// FE-U: logic nghiệp vụ phía giao diện (phụ thuộc bước, tính ngày) + ĐỐI CHIẾU với backend
// (shared/src/datePlanner.js) để bảo đảm web và report-service tính hạn giống nhau.
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { afterStringToArray, createsCycle, unsatisfiedDeps } from '../nodeDeps'
import { computeAllDates, lateDays } from '../datePlanner'
import type { ProjectDetail, ProjectNode } from '../types'

const require = createRequire(import.meta.url)
// eslint-disable-next-line @typescript-eslint/no-require-imports
const backendPlanner = require('../../../shared/src/datePlanner.js')

const n = (node_id: string, status: string, after: string[] = [], duration = 2, actual_date: string | null = null) =>
  ({ node_id, status, after, duration, actual_date, pic: [], notes: '', dept: 'RD' }) as unknown as ProjectNode

describe('Phụ thuộc bước', () => {
  it('FE-U09 nhập "a1, b2;b2" -> ["A1","B2"]', () => {
    expect(afterStringToArray('a1, b2;b2')).toEqual(['A1', 'B2'])
  })
  it('FE-U10 bước phụ thuộc chưa xong bị liệt kê; Bỏ qua coi như xong', () => {
    const nodes = [n('A1', 'Đang làm'), n('A2', 'Bỏ qua'), n('A3', 'Chưa làm', ['A1', 'A2'])]
    expect(unsatisfiedDeps(nodes[2], nodes)).toEqual(['A1'])
  })
  it('FE-U11 phát hiện vòng lặp phụ thuộc khi sửa "Sau bước"', () => {
    const nodes = [n('A1', 'Chưa làm'), n('A2', 'Chưa làm', ['A1']), n('A3', 'Chưa làm', ['A2'])]
    const ids = new Set(nodes.map((x) => x.node_id))
    expect(createsCycle(nodes, 'A1', ['A3'], ids)).toBe(true)
    expect(createsCycle(nodes, 'A3', ['A1'], ids)).toBe(false)
  })
})

describe('Tính ngày: frontend == backend', () => {
  const detail = {
    project: { id: 1, code: 'RD-1', name: 'x', start_date: '2026-12-01' },
    nodes: [
      n('A1', 'Đã xong', [], 3, '2026-12-05'),
      n('B0', 'Đang làm', ['A1'], 4),
      n('B1', 'Chưa làm', ['B0'], 10),
      n('B2', 'Chưa làm', ['B1', 'A1'], 1),
    ],
  } as unknown as ProjectDetail

  it('FE-U12 hạn từng bước do web tính trùng với report-service (shared/datePlanner)', () => {
    const fe = computeAllDates(detail)
    const be = backendPlanner.computeAllDates(detail)
    for (const id of ['A1', 'B0', 'B1', 'B2']) {
      expect(fe[id].due.toDateString()).toBe(be[id].due.toDateString())
    }
    // Bước CHƯA xong: số ngày đang trễ phải giống nhau (dùng cho nhắc việc).
    for (const id of ['B0', 'B1', 'B2']) {
      expect(lateDays(detail, id, fe)).toBe(backendPlanner.lateDays(detail, id, be))
    }
  })

  it('FE-U13 [khác biệt CÓ SẴN ở hệ thống gốc] bước đã xong trễ: web tính trễ theo ngày hoàn thành, backend = 0', () => {
    const fe = computeAllDates(detail)
    const be = backendPlanner.computeAllDates(detail)
    expect(lateDays(detail, 'A1', fe)).toBeGreaterThan(0)
    expect(backendPlanner.lateDays(detail, 'A1', be)).toBe(0)
  })
})
