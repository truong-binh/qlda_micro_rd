# report-service — Báo cáo, thống kê & nhắc việc

**Phụ trách (nhóm):** Thành viên 5.  **Cổng:** 4004.  **Database riêng:** `report_db` (sent_reminders).

## Trách nhiệm
- Báo cáo tiến độ toàn công ty (quá hạn / đến hạn hôm nay / sắp đến hạn) — cùng nội dung bản tin Lark 9h.
- Thống kê dự án: % hoàn thành, số bước trễ, trễ theo phòng.
- Nhắc việc PIC qua Lark: lịch tự động 8–17h giờ VN (mỗi ngày 1 lần), báo cáo nhóm 9h.
- Xử lý sự kiện bất đồng bộ: `project.created` (báo việc mới), `node.updated` (bước hoàn tất → báo trưởng phòng;
  bước mở khoá → báo PIC; đổi PIC → giao việc; dời hạn → báo PIC).
- **Chống gửi trùng**: UNIQUE `(project_id, node_id, kind, dedup_key)` trên `sent_reminders` — nhận lại sự kiện không gửi lặp.
- Lịch sử thông báo đã gửi; quét Base "Thông tin sản phẩm" trên Lark (tuỳ chọn).

## API
| Phương thức | Đường dẫn (qua gateway) | Quyền | Mô tả |
|---|---|---|---|
| GET | /api/reports/progress | PIC trở lên | Báo cáo tiến độ |
| GET | /api/reports/summary?status= | PIC trở lên | Thống kê dự án |
| POST | /api/reminders/run?dryRun= | Quản lý | Chạy nhắc việc ngay |
| POST | /api/reminders/report?dryRun= | Quản lý | Gửi bản tin nhóm |
| POST | /api/reminders/product-notify?dryRun= | Quản lý | Thông báo Base sản phẩm |
| GET | /api/reminders/history | Quản lý | Lịch sử thông báo |

Nội bộ: `POST /internal/events` (202 Accepted, xử lý nền), `GET /internal/events/recent`.
Chi tiết: [`docs/openapi/report-service.yaml`](../../docs/openapi/report-service.yaml).

## Phụ thuộc
- Đồng bộ: project-service (dự án + bước), identity-service (danh bạ, trưởng phòng).
- Bên ngoài: Lark Open Platform (tuỳ chọn; chưa cấu hình → API gửi tin trả 503, sự kiện vẫn được nhận nhưng không gửi).

## Biến môi trường
`PORT, JWT_SECRET, INTERNAL_SERVICE_TOKEN, PROJECT_SERVICE_URL, IDENTITY_SERVICE_URL, SERVICE_TIMEOUT_MS, SERVICE_RETRIES,
REMINDERS_ENABLED, REMINDER_SCHEDULER_DISABLED, LARK_APP_ID, LARK_APP_SECRET, LARK_BASE_URL, LARK_REPORT_CHAT_ID,
STEP_DONE_WATCHER_OPEN_IDS, APP_URL, PRODUCT_NOTIFY_*, DB_REST_URL, DB_JWT_SECRET, DB_ROLE`.

## Chạy & kiểm thử
```bash
npm install && npm test && npm start
```
