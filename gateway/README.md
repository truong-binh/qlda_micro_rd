# API Gateway

**Phụ trách (nhóm):** Thành viên 1.  **Cổng:** 8080 (đổi bằng `GATEWAY_PORT` khi chạy compose).
Không chứa logic nghiệp vụ, không có database.

## Chức năng
| Chức năng | Cách làm |
|---|---|
| Định tuyến | Bảng trong `src/routes.js`; bỏ tiền tố `/api` khi chuyển tiếp; body chuyển nguyên vẹn (không parse) |
| Xác thực | JWT HS256 (`JWT_SECRET`) cho mọi API trừ đăng nhập công khai và webhook Lark |
| Phân quyền chung | Khách (`guest`) chỉ được `GET /api/projects/with-nodes`, `GET /api/auth/me`; quyền chi tiết do từng service kiểm |
| Chặn API nội bộ | Mọi đường dẫn chứa `/internal` → 404 |
| Rate limit | Gửi OTP 5/phút/IP, xác thực/nâng quyền 10/phút/IP → 429 + `Retry-After` |
| Timeout | `GATEWAY_PROXY_TIMEOUT_MS` (15s), upload 60s → 504 `UPSTREAM_TIMEOUT` |
| Service chết | DNS báo lỗi nhanh → 503 `SERVICE_UNAVAILABLE` trong ~1s (không treo) |
| Lỗi thống nhất | `{ error, code, requestId }` |
| Truy vết | Gắn/chuyển tiếp `X-Request-Id`, log JSON mỗi request (service đích, mã, thời gian) |
| Health | `/health` (gateway), `/health/services` (5 service + database, 503 `DEGRADED` nếu có service DOWN) |
| Tài liệu | Swagger UI `/api-docs` (chung) và `/api-docs/<service>/` (riêng từng service); file gốc `/api-docs/specs/<service>.yaml` |

## Biến môi trường
`PORT, JWT_SECRET, CORS_ORIGINS, IDENTITY_SERVICE_URL, PROJECT_SERVICE_URL, WORKFLOW_SERVICE_URL, REPORT_SERVICE_URL,
CHATBOT_SERVICE_URL, GATEWAY_PROXY_TIMEOUT_MS, GATEWAY_UPLOAD_TIMEOUT_MS, GATEWAY_HEALTH_TIMEOUT_MS,
AUTH_RATE_LIMIT_PER_MINUTE, OTP_REQUEST_LIMIT_PER_MINUTE, OPENAPI_DIR`.

## Kiểm thử
```bash
npm install && npm test   # 12 test: định tuyến, 401/403, chặn /internal, 503/504, rate limit, health tổng hợp
```
Giới hạn: rate limit & idempotency lưu trong bộ nhớ tiến trình (1 instance). Chạy nhiều instance cần Redis.
