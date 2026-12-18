# project-service — Quản lý dự án

**Phụ trách (nhóm):** Thành viên 2.  **Cổng:** 4002.  **Database riêng:** `project_db` (projects).

## Trách nhiệm
- CRUD dự án R&D: mã (UNIQUE), tên, loại, phân loại, nhóm sản phẩm, chủ dự án, ngày bắt đầu, trạng thái dự án.
- **Điều phối saga** với workflow-service (không có transaction xuyên database):
  - Tạo / nhân bản: ghi dự án → workflow khởi tạo/sao chép bước. Lỗi → **bù trừ**: dọn bước (best-effort) + xoá dự án, trả 503.
  - Xoá: workflow xoá bước (trả bản sao) → xoá dự án. Lỗi → **bù trừ**: khôi phục bước.
- **Chống xử lý trùng**: header `Idempotency-Key` cho tạo/nhân bản; UNIQUE mã dự án → 409.
- **Đối soát** định kỳ (`RECONCILE_INTERVAL_MS`, mặc định 10 phút) xoá bước "mồ côi" phát sinh khi workflow treo trong saga.
- Phát sự kiện `project.created` (bất đồng bộ) cho report-service.

## API
| Phương thức | Đường dẫn (qua gateway) | Quyền | Mô tả |
|---|---|---|---|
| GET | /api/projects | PIC trở lên | Danh sách dự án |
| GET | /api/projects/with-nodes | mọi vai trò (kể cả khách) | Dự án kèm bước |
| GET | /api/projects/:id | PIC trở lên | Chi tiết + bước |
| POST | /api/projects | Quản lý | Tạo dự án (saga) |
| POST | /api/projects/:id/copy | Quản lý | Nhân bản (saga) |
| PATCH | /api/projects/:id | Quản lý | Sửa (whitelist trường) |
| DELETE | /api/projects/:id | Quản lý | Xoá (saga) |
| POST | /api/projects/seed/from-payload | Quản lý | Nhập hàng loạt |
| POST | /api/projects/seed/from-json | Quản lý | Nhập từ file trong `SEED_JSON_DIR` |

Nội bộ: `GET /internal/projects`, `/internal/projects/with-nodes`, `/internal/projects/:id`, `/internal/projects/:id/detail`,
`POST /internal/maintenance/reconcile`. Chi tiết: [`docs/openapi/project-service.yaml`](../../docs/openapi/project-service.yaml).

## Phụ thuộc
- Đồng bộ: **workflow-service** (timeout `SERVICE_TIMEOUT_MS`, retry chỉ cho thao tác idempotent).
- Bất đồng bộ: report-service (`POST /internal/events`, best-effort).

## Biến môi trường
`PORT, JWT_SECRET, INTERNAL_SERVICE_TOKEN, WORKFLOW_SERVICE_URL, REPORT_SERVICE_URL, SERVICE_TIMEOUT_MS, SERVICE_RETRIES,
RECONCILE_INTERVAL_MS, SEED_JSON_DIR, DB_REST_URL, DB_JWT_SECRET, DB_ROLE`.

## Chạy & kiểm thử
```bash
npm install && npm test && npm start
```
