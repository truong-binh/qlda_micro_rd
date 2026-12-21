# Changelog (kỹ thuật)

## [1.2.0] — 2026-12-21 — Circuit Breaker & CI

### Chịu lỗi
- **Circuit Breaker** (`shared/src/circuitBreaker.js`) ở HTTP client giữa các service và ở API Gateway: 5 lỗi kết nối/timeout
  liên tiếp → mạch mở, request bị từ chối ngay (503, `circuit: "OPEN"`, `Retry-After`); mỗi 1 s kiểm tra `/health` của
  service đích, trả lời được → cho 1 request thử → đóng mạch. Trạng thái mạch hiện trong `/health` và `/health/services`.
  Biến môi trường: `CIRCUIT_BREAKER_ENABLED`, `CIRCUIT_FAILURE_THRESHOLD`, `CIRCUIT_OPEN_MS`.
- Test mới: CBR-U01..05, HC-U11..14 (shared), GW-U14..15 (gateway), **F-11** (fault: workflow treo → ngắt mạch → tự phục hồi).
  Helper `waitHealthy` chờ thêm tới khi không còn mạch nào đang mở tới service.
- `scripts/demo-circuit-breaker.js`: script trình diễn (dùng phiên khách, không cần mật khẩu).

### CI
- GitHub Actions `.github/workflows/ci.yml`: unit test 7 package (song song) + lint/test/build frontend mỗi lần push / PR.

### Frontend
- Thanh menu của tài khoản Quản lý không còn xuống 2 hàng ở màn hình 1280–1440 px; icon đổi sáng/tối không bị bóp.

## [1.1.0] — 2026-12-18 — Chế độ demo & thương hiệu demo

### Demo
- `docker-compose.demo.yml`: chạy kèm **Lark giả lập** (`tests/fake-lark`) — giao diện chat tại cổng 9999, mô phỏng tin nhắn,
  menu Góp ý, bấm nút thẻ, thêm thành viên vào nhóm; report/chatbot gửi tin tới Lark giả lập thay vì Lark thật.
- `scripts/seed-demo.js`: nạp 7 dự án demo qua gateway (đăng nhập, tạo dự án, cập nhật từng bước như người dùng thật);
  ngày thực tế tính bằng `shared/src/datePlanner.js` để khớp hạn hiển thị; in trạng thái thật từ `/api/reports/summary`.
- `docs/DEMO.md`: kịch bản trình diễn (đã diễn tập), dữ liệu, tài khoản, chịu lỗi, Lark thật (tuỳ chọn).
- Danh bạ mẫu thêm trưởng phòng Pháp chế và Sale (`identity.seed.sql`).

### Thương hiệu cấu hình được
- Frontend: `src/brand.ts` (tên công ty/hệ thống/bot, tiêu đề), logo `src/assets/brand-logo.svg`, favicon
  `public/brand-favicon.svg`, bảng màu `--brand-*` (tông hồng mận). Ngành hàng mặc định đổi sang mỹ phẩm làm đẹp.
- Backend: biến `APP_NAME`, `COMPANY_NAME` cho tin nhắn Lark (nhắc việc, mã đăng nhập, tin gửi hộ), email OTP, lời nhắc trợ lý AI.
- Sửa: link trong tin nhắn Lark/email trước đây **cố định URL production** của hệ thống gốc → dùng `APP_URL`.

### Swagger
- Mỗi service có trang Swagger riêng `/api-docs/<service>/` (mỗi trang một `swagger-ui-init.js` riêng qua `serveFiles`);
  trang chung `/api-docs` giữ nguyên. Test GW-U13.
- Sửa: `servers` trong 6 file OpenAPI cố định `http://localhost:8080` → "Try it out" gọi nhầm cổng khi gateway chạy cổng khác.
  Thêm server `/` lên đầu (gateway đang mở trang).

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
