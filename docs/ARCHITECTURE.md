# Kiến trúc — ĐẢM BẢO CHẤT LƯỢNG VÀ KIỂM THỬ HỆ THỐNG QUẢN LÝ QUY TRÌNH PHÁT TRIỂN SẢN PHẨM R&D MIORA BEAUTY

Hệ thống gốc (`ozovn_feelex`) là 1 backend Express (monolith) + 1 frontend React dùng chung 1 database Supabase.
Bản này tách thành **5 microservice nghiệp vụ + 1 API Gateway + frontend**, mỗi service sở hữu database riêng.

## 1. Sơ đồ

```mermaid
flowchart LR
  user([Trình duyệt]) -->|HTTP :5173| fe[frontend<br/>nginx + React SPA]
  user -->|REST + JWT :8080| gw[API Gateway<br/>định tuyến · JWT · rate limit · timeout]
  lark([Lark Open Platform]) -->|webhook| gw

  subgraph services [mạng services]
    id[identity-service :4001<br/>OTP · JWT · danh bạ PIC]
    pj[project-service :4002<br/>dự án · saga]
    wf[workflow-service :4003<br/>27 bước · luật phụ thuộc]
    rp[report-service :4004<br/>báo cáo · nhắc việc]
    cb[chatbot-service :4005<br/>bot Lark · AI]
  end

  gw --> id & pj & wf & rp & cb

  pj -- "saga: init/copy/delete bước" --> wf
  wf -- "tra phòng người xem (cache)" --> id
  rp -- "đọc dự án + bước" --> pj
  rp -- "danh bạ, trưởng phòng" --> id
  cb --> pj & wf & id
  pj -. "sự kiện project.created (async)" .-> rp
  wf -. "sự kiện node.updated (async)" .-> rp

  id --> idb[(identity_db)]
  pj --> pdb[(project_db)]
  wf --> wdb[(workflow_db)]
  rp --> rdb[(report_db)]
  cb --> cdb[(chatbot_db)]

  rp -->|gửi tin| lark
  cb -->|trả lời| lark
```

Mỗi mũi tên `service → (db)` đi qua **một PostgREST riêng** (`<svc>-db-api`) nằm trong mạng `<svc>-data` riêng.

## 2. Ranh giới & sở hữu dữ liệu

| Service | Sở hữu (bảng) | Không được làm |
|---|---|---|
| identity-service | `app_users`, `login_codes`, `pic_members` | — (gốc, không gọi service khác) |
| project-service | `projects` | Đọc/ghi `project_nodes` trực tiếp → phải gọi workflow-service |
| workflow-service | `master_nodes`, `project_nodes` | Ghi `projects`; tra danh bạ trực tiếp → gọi identity |
| report-service | `sent_reminders` | Đọc DB của service khác → gọi API project/identity |
| chatbot-service | `chat_history`, `chatbot_feedback`, `chatbot_suggestions` | Ghi bước trực tiếp → `PATCH` qua workflow-service (để luật nghiệp vụ & sự kiện vẫn áp dụng) |

Ánh xạ từ mã nguồn gốc: `backend/src/routes/auth.js, picMembers.js` → identity; `projects.js` → project;
`projects.js (phần nodes), nodes.js, uploads.js, lib/workflow*.js` → workflow; `reminders.js, lib/reminders*.js, lark/*notify*` → report;
`lark/webhook*, chatbot/*, feedback.js` → chatbot.

### Tách database — trạng thái thật
| Chế độ | Cách tách | Đánh giá |
|---|---|---|
| **Docker (mặc định)** | 1 container Postgres, **5 database riêng** (`identity_db`…), mỗi database 1 role riêng (`<svc>_svc`), `REVOKE CONNECT ... FROM PUBLIC`; mỗi service chỉ nối được PostgREST của mình (mạng riêng) | Tách **vật lý ở mức database & quyền**; cùng 1 tiến trình Postgres (chung tài nguyên, không độc lập về vận hành) |
| **Supabase (production cũ)** | Các service dùng chung 1 project Supabase, mỗi service chỉ truy cập bảng của mình (quy ước trong code) | **PARTIAL** — chỉ tách logic; muốn tách thật phải dùng project Supabase riêng cho mỗi service |

## 3. Giao tiếp

| Loại | Khi nào | Cơ chế |
|---|---|---|
| Đồng bộ REST | Cần kết quả ngay (đọc dự án + bước, saga) | `shared/src/httpClient.js`: timeout, retry có giới hạn chỉ cho thao tác idempotent, Circuit Breaker, lỗi mạng/timeout → 503/504 |
| Bất đồng bộ (sự kiện) | Thông báo Lark sau khi tạo dự án / sửa bước | `POST /internal/events` → report-service trả **202** rồi xử lý nền; lỗi không ảnh hưởng thao tác chính |
| Xác thực | Mọi request người dùng | JWT HS256 do identity phát; gateway và từng service tự kiểm (không gọi lại identity) |
| Nội bộ | Service ↔ service | Header `X-Internal-Token`; gateway chặn mọi `/internal/*` (404) |
| Truy vết | Mọi request | `X-Request-Id` sinh ở gateway, chuyển tiếp qua mọi lời gọi, có trong log JSON và body lỗi |

## 4. Xử lý lỗi & khả năng chịu lỗi

**Định dạng lỗi thống nhất:** `{ "error": "<thông báo cho người dùng>", "code": "<MÃ>", "details"?: ..., "requestId": "..." }`.
Lỗi nghiệp vụ (400/403/404/409/422) có thông báo cụ thể; lỗi hệ thống 5xx **ẩn chi tiết** (chỉ log phía server).

| Mã | Ý nghĩa |
|---|---|
| 400 `VALIDATION_ERROR` | Dữ liệu vào sai |
| 401 `UNAUTHORIZED` | Thiếu/sai JWT hoặc `X-Internal-Token` |
| 403 `FORBIDDEN` | Không đủ quyền |
| 404 `NOT_FOUND` | Không có tài nguyên / API nội bộ bị chặn |
| 409 `CONFLICT` | Trùng mã, bước trước chưa xong, vòng lặp phụ thuộc |
| 429 `TOO_MANY_REQUESTS` | Quá nhiều yêu cầu đăng nhập (kèm `Retry-After`) |
| 503 `SERVICE_UNAVAILABLE` / `DB_UNAVAILABLE` | Service / database phụ thuộc không truy cập được |
| 504 `UPSTREAM_TIMEOUT` | Service phụ thuộc quá thời gian |

**Ngân sách timeout (phân tầng, mặc định):**

```
gateway → service          15 s   (GATEWAY_PROXY_TIMEOUT_MS; upload 60 s)
service → service           5 s x tối đa 2 lần thử + backoff 0.2 s = 10.2 s  (< 15 s)
workflow → identity (tra phòng người xem)   1.5 s, không retry, cache 60 s, dùng dữ liệu cũ ≤ 10 phút khi lỗi
DNS tới container          1 s (+ negative cache 2 s) — container bị dừng báo lỗi ngay thay vì treo ~5 s
kết nối TCP                3 s ;  truy vấn database (PostgREST)  10 s
```
Môi trường test (`docker-compose.test.yml`) thu nhỏ: gateway 8 s, service 2 s, identity lookup 1 s.

**Circuit Breaker** (`shared/src/circuitBreaker.js`), dùng ở 2 tầng: HTTP client giữa các service (mỗi service đích
1 breaker / tiến trình) và API Gateway (1 breaker cho mỗi service phía sau).

```
CLOSED ──(5 lỗi kết nối/timeout LIÊN TIẾP)──► OPEN ──(mỗi 1 s gọi /health của service đích, timeout 1 s;
  ▲                                             │       trả lời được)──► HALF_OPEN ──(1 request thử)──┐
  └──────────────── thử thành công ◄────────────┴──────────────── thử thất bại → OPEN ◄──────────────┘
```
- OPEN: từ chối ngay (503 `SERVICE_UNAVAILABLE`, `details.circuit = "OPEN"` hoặc `circuit: "OPEN"` ở gateway, header
  `Retry-After`) thay vì giữ request tới hết timeout.
- Chỉ lỗi tầng vận chuyển (không kết nối được, timeout) được đếm. Service đích trả HTTP (kể cả 4xx/5xx) là còn sống, nên
  503 "dây chuyền" (project báo 503 vì workflow chết) không làm gateway ngắt mạch tới project.
- Trạng thái mạch hiện trong `GET /health` của từng service (`circuitBreakers`) và `GET /health/services`
  (`gatewayCircuitBreakers`). Cấu hình: `CIRCUIT_BREAKER_ENABLED`, `CIRCUIT_FAILURE_THRESHOLD`, `CIRCUIT_OPEN_MS`.
- Đánh đổi: sau khi service sống lại, mạch cần tối đa ~1 s (chu kỳ kiểm tra) để đóng.

**Saga (không có transaction xuyên database):**
- *Tạo / nhân bản dự án:* project ghi `projects` → workflow khởi tạo/sao chép bước. Lỗi/timeout → bù trừ: xoá dự án ngay,
  dọn bước chạy nền; job **đối soát** (`RECONCILE_INTERVAL_MS`) xoá bước "mồ côi" nếu workflow tạo xong sau khi đã timeout.
- *Xoá dự án:* workflow xoá bước (trả bản sao) → project xoá dự án. Lỗi → khôi phục bước.

**Chống xử lý trùng:** `Idempotency-Key` (tạo/nhân bản dự án); UNIQUE `projects.code` (409); UNIQUE `(project_id,node_id)`
(khởi tạo bước gọi trùng → coi là đã có); UNIQUE `sent_reminders(project_id,node_id,kind,dedup_key)` (không gửi Lark trùng);
chatbot bỏ qua event Lark lặp lại (theo `event_id`).

**Suy giảm có kiểm soát:**
- identity chết → người đã đăng nhập vẫn dùng được (JWT tự kiểm); đăng nhập mới 503; ghi chú nhánh B bị **ẩn** (fail-closed).
- report chết → sửa bước vẫn thành công; chỉ mất thông báo của sự kiện đó.
- workflow chết → danh sách dự án vẫn xem được; chi tiết/tạo dự án 503 với thông báo rõ.
- Lark lỗi/chậm → không ảnh hưởng thao tác người dùng (gửi tin chạy nền).

## 5. Triển khai (docker-compose)

| Mạng | Thành viên | Mục đích |
|---|---|---|
| `edge` | frontend, api-gateway | Cổng public duy nhất: frontend (`FRONTEND_PORT`) và gateway (`GATEWAY_PORT`) |
| `services` | gateway + 5 service | Gọi nhau bằng tên DNS (`http://project-service:4002`) |
| `<svc>-data` (x5) | 1 service + PostgREST của nó + postgres | Service khác không chạm được database |

Health check: mọi service `GET /health` (kèm kiểm tra DB); `depends_on: condition: service_healthy`; `restart: unless-stopped`.
URL giữa các service lấy từ biến môi trường, không hardcode.

## 6. Giới hạn đã biết (ghi nhận trung thực)

| Giới hạn | Ảnh hưởng | Hướng xử lý |
|---|---|---|
| Idempotency store & rate limit lưu trong bộ nhớ tiến trình | Đúng khi mỗi service chạy 1 instance; mất khi restart | Redis khi scale ngang |
| Sự kiện gửi report-service là best-effort, không có hàng đợi bền | report-service chết đúng lúc → mất thông báo của sự kiện đó (dữ liệu nghiệp vụ không mất; nhắc việc định kỳ vẫn quét lại) | Outbox + message broker (RabbitMQ/NATS) |
| Postgres dùng chung 1 container | Tách database & quyền, nhưng không độc lập tài nguyên | Mỗi service 1 instance DB khi triển khai thật |
| Lark, LLM, Cloudinary, email là dịch vụ ngoài | Không kiểm thử được với hệ thống thật trong môi trường test | Fake Lark (test double) cho kiểm thử tích hợp; cấu hình thật qua `.env` |
| `OTP_DEV_LOG=true` in OTP ra log | Chỉ phục vụ demo/test khi chưa cấu hình email | Tắt (`false`) và cấu hình email ở production |
