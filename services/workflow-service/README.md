# workflow-service — Quy trình & các bước dự án

**Phụ trách (nhóm):** Thành viên 3.  **Cổng:** 4003.  **Database riêng:** `workflow_db` (master_nodes, project_nodes).

## Trách nhiệm
- Quy trình mẫu 27 bước (A1..G3): phòng phụ trách, thời lượng mặc định, phụ thuộc; đồng bộ vào `master_nodes` khi khởi động.
- Bước của từng dự án: khởi tạo (idempotent), sao chép, nhập, xoá/khôi phục (phục vụ saga của project-service).
- Luật nghiệp vụ (hàm thuần trong `src/domain/workflowRules.js`, có unit test):
  - Không cho "Đã xong" khi bước phụ thuộc chưa xong/bỏ qua → **409**.
  - Hoàn tất bước → tự mở bước kế tiếp; mở lại bước → các bước sau quay về "Chưa làm" (dây chuyền).
  - Tự điền ngày thực tế khi hoàn tất; xoá ngày khi mở lại; đồng bộ thời lượng bước song sinh G2/G3.
  - Phân quyền sửa: Quản lý (mọi trường), PIC của bước, trưởng phòng phụ trách; viewer/khách bị cấm.
  - Ghi chú/đính kèm nhánh B chỉ cho phòng PP/RD và Quản lý (khách luôn bị ẩn).
- Upload file đính kèm (Cloudinary; chưa cấu hình → 503).
- Phát sự kiện `node.updated` (kèm ảnh chụp bước trước khi sửa) cho report-service — bất đồng bộ, không chặn thao tác.

## API
| Phương thức | Đường dẫn (qua gateway) | Quyền | Mô tả |
|---|---|---|---|
| GET | /api/workflow/template | PIC trở lên | Quy trình mẫu |
| GET | /api/nodes?projectIds=1,2 | đăng nhập | Bước của nhiều dự án (lọc quyền xem) |
| GET | /api/projects/:id/nodes | PIC trở lên | Bước của 1 dự án |
| PATCH | /api/projects/:id/nodes/:nodeId | PIC/Trưởng phòng/Quản lý | Sửa bước (whitelist trường) |
| POST | /api/uploads | PIC trở lên | Upload file (multipart) |

Nội bộ: template, nodes, `/internal/nodes/project-ids`, init/copy/put/delete/restore/patch bước.
Chi tiết: [`docs/openapi/workflow-service.yaml`](../../docs/openapi/workflow-service.yaml).

## Phụ thuộc
- Đồng bộ: identity-service (tra phòng của người xem) — **timeout ngắn `IDENTITY_LOOKUP_TIMEOUT_MS`, không retry,
  cache `MEMBER_CACHE_TTL_MS`, dùng dữ liệu cũ khi lỗi**; không tra được → ẩn ghi chú nhánh B (an toàn).
- Bất đồng bộ: report-service.  Bên ngoài: Cloudinary (tuỳ chọn).

## Biến môi trường
`PORT, JWT_SECRET, INTERNAL_SERVICE_TOKEN, IDENTITY_SERVICE_URL, REPORT_SERVICE_URL, SERVICE_TIMEOUT_MS, SERVICE_RETRIES,
IDENTITY_LOOKUP_TIMEOUT_MS, MEMBER_CACHE_TTL_MS, CLOUDINARY_*, MAX_UPLOAD_MB, DB_REST_URL, DB_JWT_SECRET, DB_ROLE`.

## Chạy & kiểm thử
```bash
npm install && npm test && npm start
```
