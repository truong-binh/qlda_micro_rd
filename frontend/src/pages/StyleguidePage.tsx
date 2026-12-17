import { useEffect, useState } from 'react'

// Trang tra cứu hệ thiết kế: bày sẵn token màu/chữ/bóng và mọi mảnh giao diện
// dùng chung. Mục đích: sửa CSS về sau thì mở trang này xem trước, và soi được
// ngay chế độ SÁNG/TỐI có chỗ nào chữ chìm vào nền không.
// Nguồn token: src/styles/tokens.css — thêm token mới thì thêm vào danh sách dưới.

type Swatch = { token: string; note?: string }

const BRAND: Swatch[] = [
  { token: '--brand-500', note: 'màu thương hiệu' },
  { token: '--brand-700' },
  { token: '--brand-300' },
  { token: '--brand-ink', note: 'chữ màu thương hiệu trên nền surface' },
  { token: '--brand-soft', note: 'nền nhạt (hover dòng bảng)' },
  { token: '--brand-soft-2' },
  { token: '--brand-line', note: 'viền' },
]

const ACCENT: Swatch[] = [
  { token: '--accent', note: 'nút chính' },
  { token: '--accent-hover' },
  { token: '--accent-400' },
  { token: '--accent-soft' },
]

const SURFACE: Swatch[] = [
  { token: '--bg', note: 'nền trang' },
  { token: '--surface', note: 'nền thẻ' },
  { token: '--surface-2' },
  { token: '--surface-3' },
  { token: '--surface-inset', note: 'ô nhập trong bảng' },
  { token: '--border' },
  { token: '--border-strong' },
]

const TEXT: Swatch[] = [
  { token: '--text', note: 'chữ chính' },
  { token: '--text-2', note: 'chữ phụ' },
  { token: '--text-3', note: 'chữ mờ / nhãn' },
]

const STATE: Swatch[] = [
  { token: '--ok' },
  { token: '--ok-bg' },
  { token: '--ok-text' },
  { token: '--warn' },
  { token: '--warn-bg' },
  { token: '--warn-text' },
  { token: '--danger' },
  { token: '--danger-bg' },
  { token: '--danger-text' },
  { token: '--info' },
  { token: '--info-bg' },
  { token: '--info-text' },
]

const STAGES = ['a', 'b', 'c', 'd', 'e', 'f', 'g']

const FONT_SIZES = ['--fs-2xs', '--fs-xs', '--fs-sm', '--fs-base', '--fs-md', '--fs-lg', '--fs-xl', '--fs-2xl', '--fs-3xl']
const RADII = ['--r-xs', '--r-sm', '--r', '--r-lg', '--r-xl']
const SHADOWS = ['--shadow-xs', '--shadow-sm', '--shadow', '--shadow-md', '--shadow-lg']
const SPACES = ['--sp-1', '--sp-2', '--sp-3', '--sp-4', '--sp-5', '--sp-6', '--sp-7', '--sp-8']

// Giá trị thật của token (đọc từ CSS đang áp dụng) -> đổi chủ đề là số tự cập nhật.
function useTokenValues(tokens: string[]) {
  const [values, setValues] = useState<Record<string, string>>({})

  useEffect(() => {
    const read = () => {
      const style = getComputedStyle(document.documentElement)
      const next: Record<string, string> = {}
      for (const t of tokens) next[t] = style.getPropertyValue(t).trim()
      setValues(next)
    }
    read()
    // Bấm nút sáng/tối -> data-theme đổi -> đọc lại.
    const observer = new MutationObserver(read)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokens.join(',')])

  return values
}

function SwatchGrid({ items }: { items: Swatch[] }) {
  const values = useTokenValues(items.map((i) => i.token))
  return (
    <div className="sg-swatches">
      {items.map((item) => (
        <div className="sg-swatch" key={item.token}>
          <span className="sg-swatch-chip" style={{ background: `var(${item.token})` }} />
          <span className="sg-swatch-text">
            <code>{item.token}</code>
            <span className="sg-swatch-val">{values[item.token] || '—'}</span>
            {item.note && <span className="sg-swatch-note">{item.note}</span>}
          </span>
        </div>
      ))}
    </div>
  )
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="sg-section">
      <h3 className="sg-section-title">{title}</h3>
      {hint && <p className="sg-section-hint">{hint}</p>}
      {children}
    </section>
  )
}

export function StyleguidePage() {
  const fontValues = useTokenValues(FONT_SIZES)
  const spaceValues = useTokenValues(SPACES)

  return (
    <div className="sg-page">
      <div className="project-header">
        <h2>Hệ thiết kế — bảng tra cứu</h2>
        <div className="meta">
          <span>
            Token khai báo ở <b>src/styles/tokens.css</b>
          </span>
          <span>
            Thứ tự nạp CSS: <b>tokens → base → components → pages</b>
          </span>
          <span>Bấm nút ☀/🌙 trên thanh trên để soi chế độ tối</span>
        </div>
      </div>

      <Section title="Màu thương hiệu" hint="Trong component hãy dùng --brand-ink / --brand-soft / --brand-line thay vì --brand-700 hay --brand-50: bộ ngữ nghĩa này tự lật đúng ở chế độ tối.">
        <SwatchGrid items={BRAND} />
      </Section>

      <Section title="Màu nhấn (nút chính)">
        <SwatchGrid items={ACCENT} />
      </Section>

      <Section title="Nền, bề mặt & viền">
        <SwatchGrid items={SURFACE} />
      </Section>

      <Section title="Chữ">
        <SwatchGrid items={TEXT} />
      </Section>

      <Section title="Màu trạng thái" hint="Công thức: nền -bg + chữ -text + viền -line, luôn đi thành bộ.">
        <SwatchGrid items={STATE} />
      </Section>

      <Section title="Màu 7 giai đoạn A–G" hint="Dùng cho viền nhóm bước ở trang chi tiết và chip ở Milestone.">
        <div className="sg-stages">
          {STAGES.map((s) => (
            <div className="sg-stage" key={s} style={{ background: `var(--stage-${s}-soft)`, borderColor: `var(--stage-${s})` }}>
              <span className="sg-stage-dot" style={{ background: `var(--stage-${s})` }} />
              {s.toUpperCase()}
            </div>
          ))}
        </div>
      </Section>

      <Section title="Thang chữ">
        <div className="sg-type">
          {FONT_SIZES.map((t) => (
            <div className="sg-type-row" key={t}>
              <code>{t}</code>
              <span className="sg-swatch-val">{fontValues[t]}</span>
              <span style={{ fontSize: `var(${t})` }}>Quản lý dự án ra mắt sản phẩm — 0123456789</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Khoảng cách">
        <div className="sg-spaces">
          {SPACES.map((t) => (
            <div className="sg-space-row" key={t}>
              <code>{t}</code>
              <span className="sg-swatch-val">{spaceValues[t]}</span>
              <span className="sg-space-bar" style={{ width: `var(${t})` }} />
            </div>
          ))}
        </div>
      </Section>

      <Section title="Bo góc & bóng đổ">
        <div className="sg-boxes">
          {RADII.map((t) => (
            <div className="sg-box" key={t} style={{ borderRadius: `var(${t})` }}>
              <code>{t}</code>
            </div>
          ))}
        </div>
        <div className="sg-boxes">
          {SHADOWS.map((t) => (
            <div className="sg-box" key={t} style={{ boxShadow: `var(${t})` }}>
              <code>{t}</code>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Nút bấm">
        <div className="sg-row">
          <button className="btn primary">Nút chính</button>
          <button className="btn action-btn">Nút phụ</button>
          <button className="btn ghost">Nút chìm</button>
          <button className="btn action-btn danger-btn">Nguy hiểm</button>
          <button className="btn sm">Nhỏ (sm)</button>
          <button className="btn primary" disabled>
            Khoá
          </button>
        </div>
      </Section>

      <Section title="Ô nhập">
        <div className="sg-row">
          <input placeholder="Ô nhập chữ" className="sg-input" />
          <select className="sg-input">
            <option>Ô chọn</option>
          </select>
          <input type="date" className="sg-input" />
          <input placeholder="Chỉ đọc" readOnly className="sg-input" />
          <div className="dur-stepper">
            <button type="button">−</button>
            <input defaultValue={30} />
            <button type="button">+</button>
          </div>
        </div>
      </Section>

      <Section title="Nhãn & chip">
        <div className="sg-row">
          <span className="status-pill status-todo">Chưa làm</span>
          <span className="status-pill status-doing">Đang làm</span>
          <span className="status-pill status-done">Đã xong</span>
          <span className="status-pill status-pause">Tạm dừng</span>
          <span className="status-pill status-skip">Bỏ qua</span>
          <span className="badge badge-ok">Đúng tiến độ</span>
          <span className="badge badge-late">3 trễ</span>
          <span className="badge badge-done">HOÀN TẤT</span>
          <span className="count-pill">7</span>
          <span className="node-id">G2</span>
          <span className="pic-chip">
            <span className="pic-chip-name">Phạm Khánh Ly</span>
            <button className="pic-x" type="button">
              ×
            </button>
          </span>
          <span className="att-chip">
            📕 <a href="#hs">HSSX.pdf</a>
          </span>
        </div>
      </Section>

      <Section title="Thẻ số liệu">
        <div className="stat-row">
          <div className="stat-card">
            <div className="label">Tổng dự án</div>
            <div className="value">24</div>
          </div>
          <div className="stat-card">
            <div className="label">Đang chạy</div>
            <div className="value">18</div>
          </div>
          <div className="stat-card">
            <div className="label">Bước trễ hạn</div>
            <div className="value" style={{ color: 'var(--danger-text)' }}>
              11
            </div>
          </div>
        </div>
      </Section>

      <Section title="Bảng">
        <div className="report-card">
          <div className="report-head">
            <div className="left">
              <h3>Bước đến hạn</h3>
              <span className="range-label">03/08 – 09/08/2026</span>
            </div>
            <div className="report-filters">
              <button className="btn sm">⬇ Xuất Excel</button>
            </div>
          </div>
          <div className="report-body">
            <table className="report-table">
              <thead>
                <tr>
                  <th>Dự án</th>
                  <th>Bước</th>
                  <th>PIC</th>
                  <th>Dự kiến</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>NA213 · Recare</td>
                  <td>G2 — Kiểm tra cảm quan mẫu</td>
                  <td>Phạm Khánh Ly</td>
                  <td>05/08/2026</td>
                  <td>
                    <span className="status-pill status-doing">Đang làm</span>
                  </td>
                </tr>
                <tr>
                  <td>SR-01 · Miora</td>
                  <td>D2 — Pha mẫu &amp; sửa mẫu</td>
                  <td>Nguyễn Văn Hùng</td>
                  <td>07/08/2026</td>
                  <td>
                    <span className="status-pill status-todo">Chưa làm</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </Section>

      <Section title="Khối thông báo">
        <div className="help-text">
          <strong>Mẹo:</strong> chọn ngày dự kiến ở G2 thì G3 tự nhảy theo — hai bước chạy song song nên luôn cùng số ngày.
        </div>
        <div className="login-info">Đã gửi mã tới email của bạn. Mã có hiệu lực 10 phút.</div>
        <div className="login-error">Mã không đúng hoặc đã hết hạn.</div>
        <div className="computed-note">Ngày dự kiến tính tự động theo chuỗi bước phụ thuộc.</div>
      </Section>
    </div>
  )
}
