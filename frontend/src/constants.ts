export const STAGE_ORDER = ['A', 'B', 'C', 'D', 'E', 'F', 'G']

export const STATUS_OPTIONS = ['Chưa làm', 'Đang làm', 'Đã xong', 'Tạm dừng', 'Bỏ qua']

// Trạng thái của cả DỰ ÁN (khác STATUS_OPTIONS ở trên là trạng thái từng bước).
// Chỉ admin sửa được ở modal "Sửa thông tin dự án"; Tổng quan lọc theo giá trị này.
export const PROJECT_STATUS_OPTIONS = ['Đang hoạt động', 'Pending', 'Hoàn tất']

export const DEFAULT_PROJECT_STATUS = 'Đang hoạt động'

// Class CSS cho viên thuốc trạng thái dự án (xem styles/components/badge.css).
export const PROJECT_STATUS_CLASS: Record<string, string> = {
  'Đang hoạt động': 'pstatus-active',
  Pending: 'pstatus-pending',
  'Hoàn tất': 'pstatus-done',
}

// Loại sản phẩm
export const PRODUCT_TYPES = ['Mỹ phẩm', 'TPBS', 'TPBVSK', 'Khác']

// Phân nhóm sản phẩm
export const PRODUCT_GROUPS = ['A1', 'A2', 'A3']

// Phân loại ngành hàng
export const PRODUCT_CATEGORIES = [
  'Chăm sóc da',
  'Chống nắng',
  'Trang điểm',
  'Làm sạch',
  'Chăm sóc tóc',
  'Thực phẩm làm đẹp',
]

// Danh sách PIC mẫu (demo) — danh bạ thật lấy từ identity-service (/api/pic-members).
export const PIC_DIRECTORY: [string, string][] = [
  ['Nguyễn Văn An', 'RD'],
  ['Trần Thị Bình', 'RD'],
]

export const DEFAULT_DEPTS = [
  'BGĐ',
  'NCC',
  'PC',
  'PC-DV',
  'PP',
  'RD',
  'Sale',
  'TK',
]

