// THƯƠNG HIỆU của bản DEMO — đổi tên/logo ở ĐÚNG 1 chỗ này (và logo trong src/assets/brand-logo.svg,
// favicon public/brand-favicon.svg, tiêu đề trong index.html). Phía server: biến APP_NAME, COMPANY_NAME trong .env.
// "Miora Beauty" là thương hiệu HƯ CẤU dùng cho demo đồ án, không phải công ty thật.
import logoUrl from './assets/brand-logo.svg'

export const BRAND = {
  company: 'Miora Beauty',
  appName: 'Miora QLDA',
  botName: 'Miora QLDA Bot',
  title: 'Quản lý dự án R&D mỹ phẩm',
  logoUrl,
  exportPrefix: 'miora-tong-quan-du-an',
}
