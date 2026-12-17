# Đối chiếu yêu cầu — bằng chứng & trạng thái

Quy ước: **PASS** = đã triển khai *và* đã kiểm chứng bằng test/chạy thật · **PARTIAL** = đạt một phần ·
**FAIL** = chưa đạt · **NOT TESTED** = chưa có điều kiện kiểm chứng. Kết quả test: [TESTING.md](TESTING.md).

## A. Mục tiêu bắt buộc

| # | Yêu cầu | Bằng chứng | Trạng thái |
|---|---|---|---|
| 1 | ≥ 4 microservice độc lập có nghiệp vụ thực | 5 service: identity, project, workflow, report, chatbot — mỗi service 1 thư mục, `package.json`, `src/server.js`, Dockerfile, database riêng; chạy 5 container riêng (`docker compose ps`) | PASS |
| 2 | API Gateway triển khai riêng (không tính vào 4) | `gateway/` + container `api-gateway`; GW-U01..13, A-GW-01..03 | PASS |
| 3 | Ranh giới nghiệp vụ rõ ràng | Bảng sở hữu dữ liệu [ARCHITECTURE.md §2]; service chỉ truy cập DB của mình (mạng `<svc>-data` riêng) và gọi service khác qua API | PASS |
| 4 | Frontend chỉ giao tiếp qua Gateway | FE-03 (bundle chỉ chứa URL gateway), E2E-03/04/07 (mọi request tới `:8090`), FE-U01 | PASS |
| 5 | Bảo toàn chức năng hiện tại | Đăng nhập OTP / bot Lark / khách / nâng quyền; CRUD dự án; nhân bản; 27 bước + luật phụ thuộc; báo cáo; nhắc việc; chatbot; góp ý — API 32, Integration 18, E2E 7 PASS | PASS (trừ phần cần dịch vụ ngoài thật, xem mục E) |
| 6 | Service hoạt động, giao tiếp, kiểm thử thực tế | 154 test tự động chạy trên container thật, 0 FAIL | PASS |
| 7 | Khởi chạy bằng Docker Compose | `docker compose up --build -d` chạy 13 container, 5 service + gateway + frontend healthy (đã chạy, không cần dịch vụ ngoài) | PASS |
| 8 | Tài liệu API + bộ kiểm thử | 6 file OpenAPI 3.0.3 (parse hợp lệ), Swagger UI `/api-docs` (FE-06), `docs/API.md`, Postman 34 request | PASS |

## B. Yêu cầu cho từng service

| Yêu cầu | identity | project | workflow | report | chatbot | Bằng chứng |
|---|---|---|---|---|---|---|
| Cấu trúc & entrypoint riêng | ✔ | ✔ | ✔ | ✔ | ✔ | `services/<svc>/src/server.js` |
| Cấu hình môi trường riêng | ✔ | ✔ | ✔ | ✔ | ✔ | `src/config.js` + biến trong compose |
| ≥ 4 API nghiệp vụ (không tính health) | 9 | 9 | 5 | 6 | 4 | [API.md](API.md) |
| Validation đầu vào | ✔ | ✔ | ✔ | ✔ | ✔ | A-ID-01, A-PJ-01, A-WF-03, A-RP-02/04, A-CB-02 |
| Mã HTTP phù hợp, tách lỗi nghiệp vụ/hệ thống | ✔ | ✔ | ✔ | ✔ | ✔ | SH-U05, HC-U07/U08, API test |
| Không lộ lỗi nội bộ | ✔ | ✔ | ✔ | ✔ | ✔ | SH-U05, F-01/F-05/F-06 (`noLeak`) |
| Health check | ✔ | ✔ | ✔ | ✔ | ✔ | A-GW-01, F-06 |
| Logging | ✔ | ✔ | ✔ | ✔ | ✔ | Log JSON có `requestId`; I-18 |
| Tài liệu API riêng | ✔ | ✔ | ✔ | ✔ | ✔ | `docs/openapi/<svc>.yaml` + README service |
| **Trạng thái** | PASS | PASS | PASS | PASS | PASS | |

## C. Giao tiếp & chịu lỗi

| Yêu cầu | Bằng chứng | Trạng thái |
|---|---|---|
| Timeout khi gọi service khác | HC-U05, GW-U08, F-02 (504 trong 2–8s; gateway cắt < 10s) | PASS |
| Retry có giới hạn, chỉ cho thao tác phù hợp | HC-U02/U03/U04 (GET retry, POST không retry trừ khi idempotent), PJ-U11 (saga tối đa 2 lần thử) | PASS |
| Xử lý service không khả dụng | F-01, F-03, F-04, F-05, GW-U09 (503 nhanh, suy giảm có kiểm soát) | PASS |
| Service phản hồi chậm | F-02 (pause), F-07 (Lark chậm 3s), GW-U08 | PASS |
| Khôi phục khi service chạy lại | F-01..F-06, F-08 (Docker tự restart sau crash) | PASS |
| Chống xử lý trùng cho thao tác ghi quan trọng | Idempotency-Key (I-12, F-10), UNIQUE mã (F-09), dedup thông báo (I-03), init bước idempotent | PASS — store idempotency trong bộ nhớ, chỉ đúng khi 1 instance |
| Saga / bù trừ cho luồng nhiều service | PJ-U03..U08, U10, U11; I-11; F-01/F-02 (đối soát dọn 27 bước mồ côi thật) | PASS |
| Truyền sự kiện bất đồng bộ | I-02, I-04, I-08, F-03, F-07 | PARTIAL — best-effort, không có hàng đợi bền (mất sự kiện nếu report-service chết đúng lúc) |

## D. API Gateway

| Yêu cầu | Bằng chứng | Trạng thái |
|---|---|---|
| Nhận request từ frontend, định tuyến | GW-U01..03, E2E-03 | PASS |
| Xác thực & phân quyền chung | GW-U04..07, A-ID-05, A-PJ-06 | PASS |
| URL service lấy từ biến môi trường | `gateway/src/config.js`, compose `*_SERVICE_URL` | PASS |
| Timeout & lỗi kết nối | GW-U08/U09, F-01, F-02 | PASS |
| Response thống nhất | `{error, code, requestId}` — A-GW-02, Postman (`errShape`) | PASS |
| Không chứa logic nghiệp vụ | Gateway không có DB, không parse body (GW-U03) | PASS |

## E. Frontend

| Yêu cầu | Bằng chứng | Trạng thái |
|---|---|---|
| Giữ nguyên giao diện, màn hình | Chỉ sửa `src/api.ts` (URL gateway + thông báo mất kết nối); E2E-01..07 | PASS |
| Luồng đăng nhập | E2E-02 (OTP email), I-15 (bot Lark), A-ID-05 (khách) | PASS |
| Phân quyền | E2E-06, I-07, I-14, A-PJ-02 | PASS |
| Tạo/sửa/xoá/xem | E2E-04, A-PJ-03/05/07, Postman | PASS (tạo/xoá kiểm qua API; trên UI đã kiểm xem & sửa) |
| Loading / error | FE-U02..U07 (thông báo lỗi thống nhất, 503, mất mạng, 401) | PASS |
| Không dùng dữ liệu giả | Mọi màn hình gọi API thật qua gateway | PASS |

## F. Docker

| Yêu cầu | Bằng chứng | Trạng thái |
|---|---|---|
| Dockerfile frontend, gateway, từng service | 7 Dockerfile, build thành công | PASS |
| Compose: container, network, env, health check, depends_on | `docker-compose.yml`; 7 mạng; `condition: service_healthy` | PASS |
| Database / dịch vụ ngoài | Postgres 16 + 5 PostgREST trong compose; Lark/LLM/Cloudinary/email tuỳ chọn qua `.env` | PASS (local) |
| Database tách theo service | 5 database + 5 role + mạng riêng | PARTIAL — tách database & quyền nhưng chung 1 container Postgres; chế độ Supabase chung 1 project chỉ tách logic |
| Kiểm tra trạng thái container thực tế | `docker compose ps`: 5 service + gateway + frontend healthy | PASS |

## G. Kiểm thử

| Nhóm | Bằng chứng | Trạng thái |
|---|---|---|
| Unit | 86 test (shared, gateway, 5 service, frontend) | PASS |
| API | 32 test | PASS |
| Integration | 18 test | PASS |
| Fault | 10 test | PASS |
| Frontend | 7 test hệ thống + 13 unit + 7 bước E2E trên Chrome | PASS |
| Postman ≥ 10 request | 34 request / 56 assertion qua Newman | PASS |
| Ghi nhận test case / kỳ vọng / thực tế / lỗi / cách sửa | [TESTING.md §3–4](TESTING.md) | PASS |
| Hiệu năng / tải | Không thực hiện | NOT TESTED |
| Lark, LLM, Cloudinary, email, Supabase thật | Cần tài khoản thật; Lark thay bằng Fake Lark | NOT TESTED |

## H. Bảo mật & rà soát (giai đoạn 8)

| Hạng mục | Kết quả | Trạng thái |
|---|---|---|
| Bí mật không hardcode | Quét mã nguồn không thấy khoá; `.env` sinh ngẫu nhiên bởi `scripts/init-env.js`, bị `.gitignore` & `.dockerignore` loại; compose bắt buộc `JWT_SECRET`, `INTERNAL_SERVICE_TOKEN` | PASS |
| API nội bộ không lộ ra ngoài | Gateway chặn `/internal` (GW-U07, A-GW-02); `X-Internal-Token` so sánh timing-safe (A-IN-01) | PASS |
| Database không lộ cổng | Postgres & PostgREST không publish cổng; chỉ gateway & frontend có cổng | PASS |
| Rate limit đăng nhập | GW-U11 | PASS |
| CORS giới hạn origin | FE-04/FE-05 | PASS |
| Container chạy user không phải root | `USER node` trong Dockerfile service/gateway | PASS |
| Header bảo mật frontend | FE-07 (đã sửa khi rà soát) | PASS |
| Dependency thừa | Quét `package.json` của gateway, shared, 5 service: không có dependency không dùng | PASS |
| OTP in ra log | `OTP_DEV_LOG=true` mặc định cho demo — **phải tắt ở production** | PARTIAL (cấu hình) |
