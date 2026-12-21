# Kiểm thử — kết quả thực tế

Mọi số liệu dưới đây là kết quả **đã chạy** trên máy phát triển (Windows 11, Docker Desktop, Node 22) ngày **21/12/2026**
(stack kiểm thử riêng `qlda-baocao`, bản mã có Circuit Breaker — commit `da21660`). Lần chạy trước đó: 18/12/2026.
Không có số liệu hiệu năng/tải nào được đo — hệ thống **chưa được kiểm thử tải**.

## 1. Tổng hợp (lần chạy cuối)

| Mức | Công cụ | Vị trí | Số test | PASS | FAIL |
|---|---|---|---|---|---|
| Unit — shared (lỗi, auth, validate, HTTP client, DNS, Circuit Breaker) | node:test | `shared/test` | 25 | 25 | 0 |
| Unit — gateway | node:test | `gateway/test` | 15 | 15 | 0 |
| Unit — identity-service | node:test | `services/identity-service/test` | 7 | 7 | 0 |
| Unit — project-service | node:test | `services/project-service/test` | 11 | 11 | 0 |
| Unit — workflow-service | node:test | `services/workflow-service/test` | 13 | 13 | 0 |
| Unit — report-service | node:test | `services/report-service/test` | 5 | 5 | 0 |
| Unit — chatbot-service | node:test | `services/chatbot-service/test` | 9 | 9 | 0 |
| Unit — frontend | Vitest + jsdom | `frontend/src/__tests__` | 13 | 13 | 0 |
| API (qua gateway, hệ thống Docker thật) | node:test + fetch | `tests/api.test.js` | 32 | 32 | 0 |
| Integration (liên service) | node:test | `tests/integration.test.js` | 18 | 18 | 0 |
| Frontend (container nginx thật) | node:test | `tests/frontend.test.js` | 7 | 7 | 0 |
| Fault (dừng/treo/crash/mất DB/Lark lỗi/đồng thời/Circuit Breaker) | node:test + docker | `tests/fault.test.js` | 11 | 11 | 0 |
| Postman collection | Newman 6 | `postman/` | 34 request / 56 assertion | 56 | 0 |

**Tổng: 166 test tự động + 56 assertion Postman + 7 bước kiểm thử thủ công trên trình duyệt — PASS toàn bộ ở lần chạy cuối.**

**CI (GitHub Actions):** mỗi lần push/PR, `.github/workflows/ci.yml` chạy lại unit test của 7 package (shared, gateway, 5 service)
và lint + unit test + build frontend trên `ubuntu-latest`, Node 22. Lần chạy đầu (run #1, commit `da21660`, 21/12/2026): 8/8 job
thành công trong 24 s.
Báo cáo JUnit: `tests/results/{api,integration,frontend,fault,postman}.xml`; log: `tests/results/*-run.log`.

**(Lịch sử) Chạy lại sau khi thêm chế độ demo & đổi thương hiệu (v1.1.0, 18/12/2026):** unit identity 7/7, report 5/5, chatbot 9/9,
frontend (Vitest) 13/13; API 32/32, Integration 18/18 (gồm các test dùng Fake Lark đã viết lại), Frontend 7/7 — PASS.
Sau đó thêm trang Swagger riêng từng service + server `/` trong OpenAPI: unit gateway 13/13 (thêm **GW-U13**), kiểm tra thủ công
trên Chrome: "Try it out" gọi `http://localhost:8090/health/services` → 200 và `GET /api/projects` (Authorize bằng token PIC demo) → 200.
Fault, Postman và unit shared/gateway/project/workflow **không chạy lại** ở lần này (không có thay đổi ở các phần đó;
bộ Postman chỉ đổi tên dự án mẫu). Kịch bản demo trong [DEMO.md](DEMO.md) được diễn tập thủ công trên trình duyệt.

Môi trường kiểm thử hệ thống: `docker compose -f docker-compose.yml -f docker-compose.test.yml up -d --build`
— Postgres + 5 PostgREST thật, 5 service + gateway + frontend thật; **chỉ Lark được thay bằng Fake Lark** (`tests/fake-lark`,
test double ghi lại tin nhắn, cấu hình được độ trễ/lỗi). Timeout thu nhỏ: gateway 8s, service 2s, 1 lần retry.

## 2. Cách chạy lại

```bash
# Unit
(cd shared && npm test); (cd gateway && npm test)
for s in identity project workflow report chatbot; do (cd services/$s-service && npm test); done
(cd frontend && npm test)
# Hệ thống
docker compose -f docker-compose.yml -f docker-compose.test.yml up -d --build
cd tests && npm install
npm run test:api && npm run test:integration && npm run test:frontend && npm run test:fault && npm run test:postman
```

## 3. Danh sách test case

### 3.1 Unit
| ID | Nội dung | Kết quả |
|---|---|---|
| SH-U01..06 | Ánh xạ lỗi DB→HTTP; validate; requireAuth/Manager/denyGuest/requireInternal 401/403; idempotency; error handler không lộ chi tiết; datePlanner bỏ CN & ngày lễ | PASS |
| HC-U01..14 | HTTP client: gắn token/requestId; retry có giới hạn cho GET; POST không retry; POST idempotent được retry; chậm→504; không chạy→503; 4xx giữ nguyên; 500→502; DNS không phân giải→503 nhanh; DNS timeout + negative cache; **service treo → mạch mở, từ chối ngay không gọi service; 4xx/5xx không mở mạch; chết rồi sống lại → tự đóng mạch; tắt breaker → hành vi cũ** | PASS |
| CBR-U01..05 | Circuit Breaker: đủ ngưỡng lỗi liên tiếp mới mở; OPEN từ chối ngay, hết thời gian → HALF_OPEN 1 lời gọi thử; thử lỗi → OPEN lại; probe `/health` → HALF_OPEN; lỗi muộn không làm sai trạng thái | PASS |
| GW-U01..15 | Định tuyến; bỏ `/api`; body nguyên vẹn; 401; API public; khách chỉ 2 API; chặn `/internal`; treo→504; chết→503; 404 JSON; rate limit 429 + Retry-After; health DEGRADED; Swagger riêng từng service; **Circuit Breaker: treo → mạch mở, 503 ngay + Retry-After; chết → sống lại → tự đóng mạch** | PASS |
| ID-U01..07 | Email; OTP 6 số + hash theo email; token khách; nâng quyền đúng/sai mã; trưởng phòng (lead_depts / is_leader cũ); khớp tên PIC | PASS |
| PJ-U01..11 | Validate tạo/sửa; saga tạo OK; bù trừ khi workflow chết; bù trừ thất bại báo rõ; trùng mã 409 không gọi workflow; saga xoá + khôi phục; workflow chết khi xoá; nhân bản 400/404; đối soát bước mồ côi; **saga giới hạn 2 lần thử & bù trừ không chờ dọn bước** | PASS |
| WF-U01..13 | 27 bước hợp lệ; chặn Đã xong khi bước trước chưa xong; mở bước kế tiếp; revert cascade; validate patch; phân quyền Quản lý/PIC/trưởng phòng/viewer/khách; tự điền/xoá ngày; ẩn ghi chú nhánh B; ngày dự kiến baseline | PASS |
| RP-U01..05 | Validate sự kiện; hạn theo phụ thuộc; % hoàn thành; nội dung tin nhắc; trường làm dời hạn | PASS |
| CB-U01..09 | Giải mã AES Lark; xác thực người nhắn; phân quyền sửa bước qua bot; 409 từ workflow → trả lời thân thiện; tool/dự án không tồn tại | PASS |
| FE-U01..13 | API client chỉ gọi gateway, Bearer, lỗi thống nhất, 503 thân thiện, 401 → đăng xuất (trừ API đăng nhập), mất mạng → thông báo dễ hiểu; phụ thuộc bước & vòng lặp; **hạn tính ở web == report-service** | PASS |

### 3.2 API (`tests/api.test.js`) — 32/32 PASS
A-GW-01..03 (health, 404, `/internal` bị chặn, X-Request-Id) · A-ID-01..08 (OTP sai → 400, verify-lark, PIC/viewer theo danh bạ,
khách, nâng quyền, danh bạ chỉ Quản lý sửa) · A-PJ-01..08 (400/403/201/409/404, whitelist, khách chỉ with-nodes, xoá 2 lần → 404)
· A-WF-01..04 (27 bước, projectIds sai → 400, sửa bước 400/404/403, upload chưa cấu hình → 503) · A-RP-01..04 · A-CB-01..03
(webhook sai token 401, payload hỏng 400) · A-IN-01..02 (thiếu `X-Internal-Token` → 401, sự kiện 202).

### 3.3 Integration (`tests/integration.test.js`) — 18/18 PASS
| ID | Luồng liên service | Kết quả |
|---|---|---|
| I-01 | gateway → project (ghi) → workflow (27 bước, ngày dự kiến, PIC mặc định) | PASS |
| I-02 | project.created → report → identity (danh bạ) → Lark báo trưởng phòng | PASS |
| I-03 | Gửi lại sự kiện → không gửi Lark trùng (UNIQUE sent_reminders) | PASS |
| I-04 | Hoàn tất bước → mở khoá bước kế tiếp → node.updated → Lark | PASS |
| I-05 | Bước trước chưa xong → 409, dữ liệu không đổi | PASS |
| I-06 | Mở lại bước → revert cascade, xoá ngày thực tế | PASS |
| I-07 | Quyền sửa bước theo danh bạ identity; PIC phòng khác → 403 | PASS |
| I-08 | Đổi PIC → report DM đúng người | PASS |
| I-09 | Đổi ngày bắt đầu: baseline giữ nguyên (như hệ thống gốc), báo cáo tính hạn động đổi theo | PASS |
| I-10 | Nhân bản: copy bước (PIC, ghi chú, trạng thái) | PASS |
| I-11 | Xoá (saga): không còn dữ liệu mồ côi | PASS |
| I-12 | Idempotency-Key → 1 dự án, lần 2 phát lại | PASS |
| I-13 | Báo cáo đọc dữ liệu thật từ project + workflow | PASS |
| I-14 | Khách: with-nodes ẩn ghi chú nhánh B | PASS |
| I-15 | Đăng nhập qua bot Lark: webhook → chatbot → identity cấp mã → DM → web đăng nhập | PASS |
| I-16 | Thành viên mới nhóm Lark → identity → web thấy PIC mới | PASS |
| I-17 | Góp ý qua bot → chatbot_db → Quản lý xem/xử lý | PASS |
| I-18 | Cùng X-Request-Id trong log gateway, project, workflow | PASS |

### 3.4 Frontend (`tests/frontend.test.js`) — 7/7 PASS
FE-01 nginx trả index.html + bundle cache `immutable` · FE-02 SPA fallback `/projects/1`, `/login` · FE-03 bundle chứa URL gateway,
không chứa `localhost:4000` (backend cũ) hay cổng 4001–4005 · FE-04 CORS preflight PATCH từ origin frontend · FE-05 origin lạ không
được `Access-Control-Allow-Origin` · FE-06 Swagger UI + 6 file OpenAPI · FE-07 header bảo mật (`server_tokens off`, `nosniff`, `X-Frame-Options`). Build production (`tsc -b && vite build`) chạy thành công
cả local và trong Docker build.

**Kiểm thử thủ công trên trình duyệt (Chrome, stack mặc định `docker compose up --build`, không có cấu hình test):**
| ID | Bước | Kỳ vọng | Thực tế | Kết quả |
|---|---|---|---|---|
| E2E-01 | Mở `http://localhost:5180` | Chuyển tới `/login` | Trang đăng nhập hiển thị | PASS |
| E2E-02 | Đăng nhập bằng email `truongphong.rd@example.com` + OTP lấy từ log | Vào trang danh sách, hiển thị tên PIC | "PIC · Nguyễn Văn An", danh sách dự án hiển thị | PASS |
| E2E-03 | Mở chi tiết 1 dự án | 27 bước theo 7 nhánh; request đi tới gateway | `GET :8090/api/projects/23` 200, `GET :8090/api/pic-members` 200; preflight CORS 204; không lỗi console | PASS |
| E2E-04 | Đặt A1 = "Đã xong" | `PATCH` 200, tự điền ngày thực tế, B0 tự chuyển "Đang làm" | Đúng như kỳ vọng | PASS |
| E2E-05 | Đặt B2 = "Đã xong" khi B1 chưa xong | Bị chặn | Giao diện chặn ngay phía client (không gửi request), giữ "Chưa làm" — như bản gốc; chặn phía server (409) đã kiểm ở I-05 | PASS |
| E2E-06 | Bước thuộc phòng khác (PP, TK) | Không sửa được | Ô trạng thái/phòng bị khoá | PASS |
| E2E-07 | Trang "Báo cáo" | Bảng deadline, số bước trễ hạn | Hiển thị; dữ liệu từ `GET :8090/api/projects/with-nodes` 200 | PASS |

### 3.5 Fault (`tests/fault.test.js`) — 11/11 PASS
| ID | Tình huống | Kỳ vọng | Thực tế (lần chạy cuối) |
|---|---|---|---|
| F-01 | Dừng workflow-service | Gateway 503 < 3s, danh sách dự án vẫn 200, chi tiết 503 rõ ràng, tạo dự án → saga bù trừ, bật lại → bình thường | PASS (6.5s cả test) |
| F-02 | Treo workflow (`docker pause`) | Chi tiết dự án 504 trong 2–8s; gateway cắt < 10s; tạo dự án 503 + bù trừ; sau khi hết treo, đối soát dọn bước mồ côi | PASS — đối soát tìm thấy **1 dự án mồ côi (27 bước)** do workflow tạo xong sau khi saga đã timeout, và xoá được |
| F-03 | Dừng report-service | Sửa bước 200 < 2s; báo cáo 503; bật lại nhận sự kiện mới | PASS |
| F-04 | Dừng identity-service | JWT cũ vẫn dùng; xem dự án 200 nhưng ẩn ghi chú nhánh B; đăng nhập mới 503; khôi phục thấy lại ghi chú | PASS |
| F-05 | Dừng project-service | Báo cáo 503 nêu đúng service; workflow vẫn 200; health 503 DEGRADED | PASS |
| F-06 | Dừng PostgREST của project (mất DB) | API 503 `DB_UNAVAILABLE` không lộ chi tiết; health DOWN; service khác bình thường; khôi phục | PASS |
| F-07 | Lark lỗi / chậm 3s | Sửa bước vẫn 200 < 2s; sự kiện vẫn được xử lý; report-service vẫn UP | PASS |
| F-08 | Giết tiến trình project-service | Trong lúc chết 503; Docker tự khởi động lại | PASS (trong lúc crash: HTTP 503) |
| F-09 | 5 request tạo cùng mã đồng thời | Đúng 1×201, 4×409, 1 bản ghi | PASS |
| F-10 | 2 request cùng Idempotency-Key đồng thời | 1 dự án duy nhất | PASS |
| F-11 | Treo workflow (`docker pause`) — Circuit Breaker | Chi tiết dự án: tối đa 3 request chờ timeout rồi mạch project→workflow mở, request sau 503 < 500 ms (`details.circuit=OPEN`); gateway: 5 request chờ 8 s rồi mạch mở, 503 ngay + `Retry-After`; danh sách dự án vẫn 200; unpause → mạch tự đóng | PASS — 504/4223, 504/4237, 503/2227 (mạch mở), sau đó 17–38 ms; gateway 5×504/~8 s rồi 503/7 ms; phục hồi 507 ms |

### 3.6 Postman / Newman — 34 request, 56 assertion, 0 lỗi
Thư mục: Gửi OTP → Identity (7) → Project (10) → Workflow (5) → Report (5) → Chatbot (2) → Gateway (4).
`tests/run-postman.js` tự lấy OTP từ log và `MANAGER_CODE` từ `.env`.

## 4. Lỗi phát hiện nhờ kiểm thử & cách sửa

| # | Phát hiện bởi | Lỗi | Sửa | Kiểm chứng |
|---|---|---|---|---|
| 1 | SH-U02 | `parseIdList` không loại id trùng | Loại trùng bằng `Set` | SH-U02 PASS |
| 2 | SH-U03, A-IN-01 | API nội bộ thiếu/sai token trả 403 (sai ngữ nghĩa) | Trả 401 `UNAUTHORIZED` | PASS |
| 3 | Fault lần 1 (4/10 PASS) | Container bị dừng: DNS nội bộ Docker treo ~5s (`EAI_AGAIN` sau 5012 ms) → lời gọi tới service chết trả **504 thay vì 503**, kéo theo timeout dây chuyền | `shared/src/network.js`: DNS lookup timeout 1s + negative cache 2s, connect timeout 3s; dùng cho HTTP client, DB client, gateway proxy & health | HC-U09/U10, F-01, F-03..F-05 PASS |
| 4 | Fault lần 1 | Ngân sách timeout ngược: workflow→identity (tra phòng người xem) chờ lâu hơn project→workflow → chi tiết dự án timeout khi identity chết | Client tra cứu riêng: 1.5s, không retry, cache 60s, dùng dữ liệu cũ ≤ 10 phút; không tra được → ẩn ghi chú nhánh B | F-04 PASS |
| 5 | Fault lần 1 (F-06) | DB không kết nối được trả 500 chung chung | `fromDbError` nhận diện lỗi mạng/PGRST000-003 → 503 `DB_UNAVAILABLE` | F-06 PASS |
| 6 | Phân tích F-02 | Saga timeout nhưng workflow vẫn tạo xong bước → bước mồ côi | Bù trừ dọn bước + job đối soát định kỳ + API `/internal/maintenance/reconcile` | PJ-U10, F-02 PASS |
| 7 | Log workflow khi chạy F-02 | Saga retry `init` sau timeout trong khi lần gọi đầu vẫn đang chạy → 409 "bước dự án đã tồn tại" | `init`/`copy` xử lý idempotent theo UNIQUE `(project_id,node_id)` | F-02, I-01 PASS |
| 8 | Fault lần 2 (F-02) | Bù trừ saga chờ dọn bước (thêm 2×timeout) → tổng thời gian vượt timeout gateway → client nhận **504 thay vì 503**; cấu hình mặc định 5s×3 lần thử = 15.6s cũng vượt gateway 15s | Bù trừ xoá dự án ngay, dọn bước chạy nền; lời gọi saga tối đa 2 lần thử; `SERVICE_RETRIES` mặc định 2→1 (5s×2+0.2s = 10.2s < 15s) | PJ-U11, F-02 PASS |
| 9 | Fault lần 2 (hạ tầng test) | `docker compose start` từ chối bật lại service khi service phụ thuộc đang unhealthy (sau `pause`) → các test sau dây chuyền FAIL, lần chạy đầu treo > 10 phút | Helper `startService` dùng `docker start <id>`; `beforeEach` chờ mọi service UP; `--test-timeout` | Fault 10/10 PASS |
| 10 | FE-U12/U13 | **Khác biệt có sẵn ở hệ thống gốc** (không sửa để giữ hành vi): web tính số ngày trễ của bước *đã xong* theo ngày hoàn thành, backend (nhắc việc) coi bước đã xong là 0 ngày trễ | Ghi nhận bằng test FE-U13; với bước chưa xong hai bên trùng khớp (FE-U12) | — |
| 11 | I-09 | Đổi ngày bắt đầu không tính lại `planned_date` | Xác nhận là hành vi của hệ thống gốc (baseline giữ nguyên) → giữ nguyên, test kiểm tra hạn động | I-09 PASS |
| 12 | Rà soát bảo mật (giai đoạn 8) | nginx của frontend lộ phiên bản (`Server: nginx/1.27.5`), thiếu `X-Content-Type-Options`/`X-Frame-Options` | `server_tokens off` + header bảo mật trong `frontend/nginx.conf` | FE-07 PASS |
| 13 | Diễn tập demo với Lark giả lập | Tin nhắn Lark (nhắc việc, mã đăng nhập) và email OTP chứa **cố định URL production** của hệ thống gốc → người dùng bản local/demo bị dẫn sang hệ thống khác | Dùng `APP_URL` trong report/chatbot/identity | Diễn tập: link trong tin nhắn trỏ `http://localhost:5180` |
| 14 | FE-03 trên stack kiểm thử riêng (21/12) | Test so URL trong bundle với `PUBLIC_GATEWAY_URL` của `.env` (stack demo 8090) trong khi stack kiểm thử build với 8091 → FAIL sai (lỗi của test, không phải hệ thống) | Test ưu tiên `PUBLIC_GATEWAY_URL` của môi trường đang chạy | Frontend 7/7 PASS trên stack kiểm thử |
| 15 | Diễn tập demo trên máy chủ (21/12) | Tài khoản Quản lý: thanh menu xuống 2 hàng ở màn hình 1280–1440 px, icon đổi sáng/tối bị bóp còn 1 chấm | `appbar.css`/`button.css`: menu không co, ẩn bớt email/phụ đề theo độ rộng, icon không bị co (commit `46b2b29`) | Ảnh chụp 420–1906 px; ảnh giao diện trong báo cáo chụp lại |

Các lần sửa test (không phải lỗi hệ thống): kỳ vọng sai về chuẩn hoá PIC dạng chuỗi, OTP sai trả 400 (như bản gốc),
`projectIds` rỗng trả `{}`, cấu trúc `summary`, thiếu `jsonwebtoken` trong devDependencies của gateway, `t.diagnostic`.

## 5. Chưa kiểm thử / giới hạn

| Hạng mục | Lý do | Trạng thái |
|---|---|---|
| Lark thật, LLM (Groq/Gemini/Anthropic), Cloudinary, email thật | Cần tài khoản/bí mật thật; không gọi dịch vụ production khi test | NOT TESTED (Lark dùng Fake Lark) |
| Supabase (chế độ production cũ) | Không chạy test trên dữ liệu thật | NOT TESTED |
| Hiệu năng / tải | Không đo | NOT TESTED |
| Nhiều instance cho 1 service | Idempotency & rate limit trong bộ nhớ | NOT TESTED (giới hạn đã ghi nhận) |
