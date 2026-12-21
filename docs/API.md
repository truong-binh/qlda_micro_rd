# API (qua API Gateway)

- Base URL: `http://localhost:8080` (đổi bằng `GATEWAY_PORT` / `PUBLIC_GATEWAY_URL`).
- Swagger UI: `http://localhost:8080/api-docs` (trang chung) và `http://localhost:8080/api-docs/<service>/` (trang riêng: `api-gateway`, `identity-service`, `project-service`, `workflow-service`, `report-service`, `chatbot-service`) — OpenAPI 3.0.3 trong [`docs/openapi/`](openapi/). Server mặc định là `/` nên "Try it out" gọi đúng gateway đang mở trang, ở cổng nào cũng được.
- Postman: [`postman/QLDA-Feelex-Microservices.postman_collection.json`](../postman/) (34 request có script kiểm tra).
- Xác thực: `Authorization: Bearer <JWT>` (lấy từ `/api/auth/verify`, `/verify-lark`, `/guest`, `/elevate`).
- Lỗi: `{ error, code, details?, requestId }` — xem bảng mã lỗi ở [ARCHITECTURE.md](ARCHITECTURE.md#4-xử-lý-lỗi--khả-năng-chịu-lỗi).

Vai trò: `manager` (Quản lý) > `PIC` > `viewer` > `guest` (khách chỉ xem bảng ngày hàng về).

## identity-service
| Method | Path | Quyền | Thành công | Lỗi chính |
|---|---|---|---|---|
| POST | /api/auth/request-code `{email}` | public | 200 `{ok, delivered, ttlMinutes}` | 400 email sai, 403 ngoài domain cho phép, 429, 503 chưa cấu hình email (khi tắt OTP_DEV_LOG) |
| POST | /api/auth/verify `{email, code}` | public | 200 `{token, user}` | 400 sai/hết hạn mã, 429 |
| POST | /api/auth/verify-lark `{code}` | public | 200 `{token, user}` | 400 sai/hết hạn, 409 mã trùng |
| POST | /api/auth/guest | public | 200 `{token, user}` (role guest) | — |
| POST | /api/auth/elevate `{code}` | đăng nhập | 200 token role manager | 403 sai mã |
| GET | /api/auth/me | đăng nhập (kể cả guest) | 200 `{user}` | 401 |
| GET | /api/pic-members | PIC+ | 200 danh bạ | 403 |
| POST | /api/pic-members | manager | 200 | 400, 403, 404 |
| DELETE | /api/pic-members?open_id=\|email= | manager | 200 `{ok}` | 400, 403, 404 |

## project-service
| Method | Path | Quyền | Thành công | Lỗi chính |
|---|---|---|---|---|
| GET | /api/projects | PIC+ | 200 danh sách | — |
| GET | /api/projects/with-nodes | mọi vai trò | 200 dự án + bước (lọc quyền xem ghi chú) | 503 workflow |
| GET | /api/projects/:id | PIC+ | 200 `{project, nodes}` | 404, 503/504 workflow |
| POST | /api/projects `{code,name,type,start_date,...}` (+`Idempotency-Key`) | manager | 201 | 400, 409 trùng mã, 503 saga đã bù trừ |
| POST | /api/projects/:id/copy `{code,name}` | manager | 201 | 400, 404, 409, 503 |
| PATCH | /api/projects/:id | manager | 200 | 400 trường không cho phép, 404 |
| DELETE | /api/projects/:id | manager | 200 `{ok, nodesDeleted}` | 404, 503 (đã khôi phục bước) |
| POST | /api/projects/seed/from-payload | manager | 200 kết quả từng dự án | 400 |
| POST | /api/projects/seed/from-json | manager | 200 | 400, 404 |

## workflow-service
| Method | Path | Quyền | Thành công | Lỗi chính |
|---|---|---|---|---|
| GET | /api/workflow/template | PIC+ | 200 27 bước mẫu | — |
| GET | /api/nodes?projectIds=1,2 | đăng nhập | 200 `{projectId: nodes[]}` | 400 |
| GET | /api/projects/:id/nodes | PIC+ | 200 | 404 |
| PATCH | /api/projects/:id/nodes/:nodeId | PIC của bước / trưởng phòng / manager | 200 bước sau khi sửa | 400, 403, 404, 409 bước trước chưa xong / vòng lặp |
| POST | /api/uploads (multipart `file`) | PIC+ | 200 `{name,url}` | 400, 413, 503 chưa cấu hình Cloudinary |

## report-service
| Method | Path | Quyền | Thành công | Lỗi chính |
|---|---|---|---|---|
| GET | /api/reports/progress | PIC+ | 200 quá hạn / hôm nay / sắp đến hạn | 503 project/identity |
| GET | /api/reports/summary?status= | PIC+ | 200 `{projects[], totals}` | 400 |
| POST | /api/reminders/run?dryRun= | manager | 200 | 503 chưa cấu hình Lark (khi gửi thật) |
| POST | /api/reminders/report?dryRun= | manager | 200 | 503 |
| POST | /api/reminders/product-notify?dryRun= | manager | 200 | 503 |
| GET | /api/reminders/history?limit= | manager | 200 | 400 |

## chatbot-service
| Method | Path | Quyền | Thành công | Lỗi chính |
|---|---|---|---|---|
| POST | /api/lark/webhook | Lark (`LARK_VERIFY_TOKEN`) | 200 (challenge / đã nhận) | 401 sai token |
| GET | /api/feedback | manager | 200 `{feedback[], suggestions[]}` | 403 |
| DELETE | /api/feedback/feedback/:id | manager | 200 | 404 |
| DELETE | /api/feedback/suggestion/:id | manager | 200 | 404 |

## Gateway
| Method | Path | Mô tả |
|---|---|---|
| GET | /health | Gateway sống |
| GET | /health/services | Tình trạng 5 service + database (503 `DEGRADED` nếu có service DOWN); trạng thái Circuit Breaker (`gatewayCircuitBreakers`, `services[].circuitBreakers`) |
| GET | /api-docs | Swagger UI (trang chung) |
| GET | /api-docs/{service}/ | Swagger UI riêng của 1 service |
| GET | /api-docs/specs/{service}.yaml | File OpenAPI gốc |
| * | /internal/* | Luôn 404 (API nội bộ không đi qua gateway) |
