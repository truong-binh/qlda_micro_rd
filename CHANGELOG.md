# Changelog (kỹ thuật)

## [1.0.0] — 2026-12-18 — Chuyển monolith `ozovn_feelex` sang microservices

### Kiến trúc
- Tách backend Express thành 5 service: **identity** (đăng nhập, JWT, danh bạ PIC), **project** (dự án, saga),
  **workflow** (27 bước, luật phụ thuộc, upload), **report** (báo cáo, nhắc việc Lark), **chatbot** (bot Lark, AI, góp ý).
- Thêm **API Gateway** (`gateway/`): định tuyến, JWT, chặn khách, chặn `/internal`, rate limit, timeout, health tổng hợp, Swagger UI.
- Thư viện dùng chung `shared/` (`@qlda/shared`): lỗi chuẩn, auth, validate, HTTP client có timeout/retry, logger JSON,
  request id, idempotency, DB client (PostgREST/Supabase), lập lịch ngày làm việc.
- Database-per-service: Postgres 16 (5 database, 5 role) + 5 PostgREST, mỗi cặp trong mạng riêng.
- Đồng bộ dữ liệu liên service bằng REST; thông báo bằng sự kiện bất đồng bộ (`project.created`, `node.updated`) sang report-service.

### Frontend
- `src/api.ts`: base URL = `VITE_API_BASE_URL` (gateway); lỗi mất kết nối → thông báo dễ hiểu. Giao diện không đổi.
- Dockerfile (build Vite → nginx), `nginx.conf` (SPA fallback, cache assets, header bảo mật).
- Unit test Vitest (`src/__tests__`).

### Chịu lỗi
- Saga tạo / nhân bản / xoá dự án có bù trừ; job đối soát bước mồ côi (`RECONCILE_INTERVAL_MS`) + `POST /internal/maintenance/reconcile`.
- Bù trừ saga xoá dự án ngay, dọn bước chạy nền; lời gọi trong saga tối đa 2 lần thử.
- `SERVICE_RETRIES` mặc định 1 (5s x 2 + backoff < timeout gateway 15s).
- `shared/src/network.js`: DNS lookup timeout 1s + negative cache, connect timeout 3s → service bị dừng báo 503 ngay thay vì treo ~5s.
- workflow → identity: client tra cứu riêng (timeout 1.5s, không retry, cache, dữ liệu cũ khi lỗi; fail-closed ẩn ghi chú nhánh B).
- Lỗi kết nối database → 503 `DB_UNAVAILABLE`.
- Khởi tạo / sao chép bước idempotent theo UNIQUE `(project_id, node_id)`.
- `Idempotency-Key` cho tạo / nhân bản dự án; dedup thông báo Lark theo UNIQUE `sent_reminders`.

### Sửa lỗi phát hiện khi kiểm thử
- `parseIdList` loại id trùng; API nội bộ sai token trả 401 (trước là 403).
- Saga trả 504 thay vì 503 khi workflow treo (vượt ngân sách timeout) — đã sửa.
- nginx lộ phiên bản, thiếu header bảo mật — đã sửa.

### Hạ tầng & tài liệu
- `docker-compose.yml` (13 container, health check, `depends_on: service_healthy`, `restart: unless-stopped`);
  `docker-compose.test.yml` (timeout ngắn, Fake Lark).
- `scripts/init-env.js` sinh `.env` với bí mật ngẫu nhiên.
- OpenAPI 3.0.3 cho 5 service + gateway; Postman collection 34 request; `tests/` (API, integration, fault, frontend, Newman).
- Tài liệu: `README.md`, `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/TESTING.md`, `docs/REQUIREMENTS_CHECKLIST.md`, README từng service.
