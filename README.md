# ĐẢM BẢO CHẤT LƯỢNG VÀ KIỂM THỬ HỆ THỐNG QUẢN LÝ QUY TRÌNH PHÁT TRIỂN SẢN PHẨM R&D MIORA BEAUTY

[![CI](https://github.com/truong-binh/qlda_micro_rd/actions/workflows/ci.yml/badge.svg)](https://github.com/truong-binh/qlda_micro_rd/actions/workflows/ci.yml)

Hệ thống quản lý quy trình R&D 27 bước của Miora Beauty (thương hiệu mỹ phẩm hư cấu dùng cho đồ án), chuyển từ monolith (`ozovn_feelex`) sang **microservices**:
5 service nghiệp vụ, 1 API Gateway, frontend React, mỗi service có database riêng — chạy bằng một lệnh `docker compose up --build`.

| Thành phần | Thư mục | Cổng (container) | Vai trò |
|---|---|---|---|
| API Gateway | `gateway/` | 8080 (public) | Định tuyến, JWT, rate limit, timeout, Circuit Breaker, health tổng hợp, Swagger |
| identity-service | `services/identity-service/` | 4001 | Đăng nhập OTP / bot Lark / khách, JWT, danh bạ PIC |
| project-service | `services/project-service/` | 4002 | Dự án, saga tạo/nhân bản/xoá |
| workflow-service | `services/workflow-service/` | 4003 | Quy trình 27 bước, luật phụ thuộc, upload |
| report-service | `services/report-service/` | 4004 | Báo cáo, thống kê, nhắc việc Lark |
| chatbot-service | `services/chatbot-service/` | 4005 | Bot Lark, trợ lý AI, góp ý |
| frontend | `frontend/` | 80 → 5173 (public) | React SPA (nginx), chỉ gọi gateway |
| Database | `database/` | — | Postgres 16: 5 database + 5 PostgREST |
| Thư viện chung | `shared/` | — | Lỗi chuẩn, auth, HTTP client timeout/retry/Circuit Breaker, logger, idempotency |

Tài liệu: [Kiến trúc](docs/ARCHITECTURE.md) · [API](docs/API.md) · [OpenAPI](docs/openapi/) · [Kiểm thử & kết quả](docs/TESTING.md) ·
[Checklist yêu cầu](docs/REQUIREMENTS_CHECKLIST.md) · [**Kịch bản demo**](docs/DEMO.md) · [Postman](postman/) · [Changelog](CHANGELOG.md) · README trong từng service.

**Bản demo** mang thương hiệu hư cấu **Miora Beauty / Miora QLDA** (dự án mỹ phẩm làm đẹp, dữ liệu giả lập), chạy kèm
“Lark giả lập” để trình diễn bot mà không cần Lark thật:
```bash
docker compose -f docker-compose.yml -f docker-compose.demo.yml up -d --build
node scripts/seed-demo.js        # nạp 7 dự án mỹ phẩm demo
```
Chi tiết, tài khoản và trình tự trình diễn: [docs/DEMO.md](docs/DEMO.md). Tên/logo đổi được (mục 6 của DEMO.md).

## 1. Chạy hệ thống

Yêu cầu: Docker Desktop (Compose v2), Node.js ≥ 20 (chỉ để sinh `.env` và chạy test).

```bash
node scripts/init-env.js          # sinh .env với JWT_SECRET, INTERNAL_SERVICE_TOKEN, mật khẩu DB, MANAGER_CODE ngẫu nhiên
docker compose up --build -d      # build + chạy 13 container
docker compose ps                 # chờ tất cả "healthy"
```

| Địa chỉ | Nội dung |
|---|---|
| http://localhost:5173 | Giao diện web |
| http://localhost:8080/health/services | Tình trạng 5 service + database |
| http://localhost:8080/api-docs | Swagger UI (chọn service ở ô "Select a definition") |
| http://localhost:8080/api-docs/<service>/ | Swagger riêng 1 service, vd `/api-docs/project-service/` |

Trùng cổng với ứng dụng khác? Đặt trong `.env`: `GATEWAY_PORT=8090`, `FRONTEND_PORT=5180`,
`PUBLIC_GATEWAY_URL=http://localhost:8090`, `CORS_ORIGINS=http://localhost:5180`, `APP_URL=http://localhost:5180` rồi `docker compose up --build -d`.

### Đăng nhập thử (dữ liệu mẫu `database/schemas/identity.seed.sql`)
| Email | Người | Vai trò |
|---|---|---|
| truongphong.rd@example.com | Nguyễn Văn An | Trưởng phòng RD |
| pic.rd@example.com | Trần Thị Bình | PIC RD |
| truongphong.pp@example.com / pic.pp@example.com | Lê Văn Cường / Phạm Thị Dung | PP |
| truongphong.tk@example.com / pic.tk@example.com | Hoàng Văn Em / Vũ Thị Giang | TK |

Chưa cấu hình email → mã OTP được in ra log (chỉ cho demo, `OTP_DEV_LOG=true`):
```bash
docker compose logs identity-service | grep "DEV OTP"
```
Quyền Quản lý: sau khi đăng nhập, nhập `MANAGER_CODE` trong `.env`. Hoặc chọn "Chỉ xem" để vào chế độ khách.

### Dừng / xoá
```bash
docker compose down        # dừng, GIỮ dữ liệu (volume pgdata)
docker compose down -v     # dừng và XOÁ dữ liệu database
```

## 2. Kiểm thử

```bash
# Unit test (không cần Docker)
(cd shared && npm install && npm test)
(cd gateway && npm install && npm test)
for s in identity project workflow report chatbot; do (cd services/$s-service && npm install && npm test); done
(cd frontend && npm install && npm test)

# Kiểm thử hệ thống: chạy stack với cấu hình test (timeout ngắn, Fake Lark thay Lark thật)
docker compose -f docker-compose.yml -f docker-compose.test.yml up -d --build
cd tests
npm run test:api            # API qua gateway
npm run test:integration    # liên service: saga, sự kiện, phân quyền, bot Lark
npm run test:frontend       # nginx, SPA, bundle trỏ gateway, CORS
npm run test:fault          # dừng/treo service, mất DB, Lark lỗi, crash, ghi đồng thời (dừng/bật container!)
node run-postman.js         # Postman collection bằng Newman
```
Kết quả JUnit trong `tests/results/`. Kết quả đã chạy và lỗi tìm được: [docs/TESTING.md](docs/TESTING.md).

**CI (GitHub Actions, `.github/workflows/ci.yml`):** mỗi lần push lên `main` hoặc mở pull request, GitHub tự chạy unit test
của `shared`, gateway và 5 service (song song) cùng lint + unit test + build frontend. Kết quả ở tab **Actions** và huy hiệu đầu
trang. Kiểm thử hệ thống/fault cần Docker Compose đầy đủ nên vẫn chạy trên máy nhóm theo lệnh ở trên.

## 3. Cấu hình bên ngoài (production)

| Dịch vụ | Biến | Khi không cấu hình |
|---|---|---|
| Email OTP | `BREVO_API_KEY` / `SENDGRID_API_KEY` / `RESEND_API_KEY` / `SMTP_*`, `MAIL_FROM` | Đặt `OTP_DEV_LOG=true` (demo) — nếu `false` thì gửi OTP trả 503 |
| Lark | `LARK_APP_ID`, `LARK_APP_SECRET`, `LARK_VERIFY_TOKEN`, `LARK_ENCRYPT_KEY`, `LARK_REPORT_CHAT_ID` | Không gửi nhắc việc / bot không trả lời; web vẫn chạy đầy đủ |
| LLM | `LLM_PROVIDER`, `GROQ_API_KEY` / `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` | Bot không trả lời câu hỏi tự do |
| Cloudinary | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Upload đính kèm trả 503 |
| Supabase (thay Postgres local) | `<SVC>_SUPABASE_URL`, `<SVC>_SUPABASE_SERVICE_ROLE_KEY` | Dùng Postgres + PostgREST trong compose (mặc định) |

Dùng Supabase: chạy `database/schemas/<service>.sql` trên project tương ứng. Nếu nhiều service dùng **chung 1 project**
thì database chỉ được tách ở mức logic (mỗi service chỉ đụng bảng của mình) — xem [ARCHITECTURE.md §2](docs/ARCHITECTURE.md).
Không commit `.env`; bí mật chỉ nằm trong `.env` / biến môi trường.

## 4. Phân công nhóm (5 thành viên)

| # | Thành viên (GitHub) | Phần phụ trách | Mã nguồn chính | Kiểm thử chịu trách nhiệm |
|---|---|---|---|---|
| 1 | truong-binh (@truong-binh) — trưởng nhóm | Hạ tầng Docker, API Gateway + tích hợp, chatbot-service, khung frontend, tài liệu tổng | `gateway/`, `services/chatbot-service/`, `docker-compose*.yml`, `database/init/`, `scripts/`, `shared/src/{createApp,errors,logger,requestContext}.js`, `shared/src/lark/`, frontend: cấu hình build/nginx, `App.tsx`, `AppLayout.tsx`, `brand.ts` | GW-U*, CB-U*, FE-*, F-01/F-02/F-08 |
| 2 | caodacduy (@caodacduy) | project-service (saga, đối soát, idempotency) + màn hình dự án | `services/project-service/`, `shared/src/{httpClient,network,idempotency}.js`, `DashboardPage`, `ProjectDetailPage`, `ProjectCard`, `docs/API.md` | PJ-U*, I-01..I-04, F-09/F-10 |
| 3 | Đoàn Ngọc Thắng (@kophaiezio) | workflow-service (27 bước, luật phụ thuộc) + bảng bước, milestone, sơ đồ quy trình | `services/workflow-service/`, `shared/src/{datePlanner,db}.js`, `NodeTable`, `NodeEditModal`, `MilestonePage`, `WorkflowMapPage` | WF-U*, I-05..I-08, F-03 |
| 4 | kietduong09 (@kietduong09) | identity-service (đăng nhập, phân quyền, danh bạ) + design system giao diện | `services/identity-service/`, `shared/src/{auth,validate,pic}.js`, `LoginPage`, `PicMembersPage`, `api.ts`, `auth.tsx`, `frontend/src/styles/` | ID-U*, API auth, I-10/I-16, F-04 |
| 5 | Nguyễn Quốc Việt (@convitkeusao) | report-service + kiểm thử tích hợp / hệ thống | `services/report-service/`, `tests/`, `postman/`, `docs/TESTING.md`, `ReportPage`, `FeedbackPage` | RP-U*, I-09/I-13, F-05/F-06/F-07, Postman |
