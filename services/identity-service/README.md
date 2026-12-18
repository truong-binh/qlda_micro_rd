# identity-service — User & Authorization

**Phụ trách (nhóm):** Thành viên 4.  **Cổng:** 4001.  **Database riêng:** `identity_db` (app_users, login_codes, pic_members).

## Trách nhiệm
- Đăng nhập OTP qua email (6 số, hash HMAC, hết hạn, giới hạn số lần nhập sai).
- Đăng nhập bằng mã do bot Lark gửi (mã gắn với open_id).
- Chế độ khách "chỉ xem" (role `guest`); nâng quyền Quản lý bằng mã quản lý (so sánh timing-safe).
- Phát JWT HS256 (gateway + mọi service tự xác thực, không cần gọi lại identity).
- Danh bạ PIC & trưởng phòng (`pic_members`) — nguồn dữ liệu duy nhất; service khác hỏi qua API nội bộ.

## API
| Phương thức | Đường dẫn (qua gateway) | Quyền | Mô tả |
|---|---|---|---|
| POST | /api/auth/request-code | public | Gửi OTP tới email |
| POST | /api/auth/verify | public | Đổi OTP lấy JWT |
| POST | /api/auth/verify-lark | public | Đăng nhập bằng mã bot Lark |
| POST | /api/auth/guest | public | Token khách chỉ xem |
| POST | /api/auth/elevate | đăng nhập | Nâng quyền Quản lý |
| GET | /api/auth/me | đăng nhập | Phiên hiện tại |
| GET | /api/pic-members | PIC trở lên | Danh bạ PIC |
| POST | /api/pic-members | Quản lý | Sửa phòng / trưởng phòng của PIC |
| DELETE | /api/pic-members?open_id= \| email= | Quản lý | Xoá PIC |

Nội bộ (`X-Internal-Token`): `GET /internal/members`, `GET /internal/members/lookup?email|open_id|name`,
`GET /internal/members/dept-leaders`, `POST /internal/members/sync`, `POST /internal/login-codes/lark`.
Chi tiết: [`docs/openapi/identity-service.yaml`](../../docs/openapi/identity-service.yaml).

## Phụ thuộc
Không gọi service nào khác (là gốc của đồ thị phụ thuộc). Bên ngoài: dịch vụ email (Brevo/SendGrid/Resend/SMTP) — tuỳ chọn.

## Biến môi trường
`PORT, JWT_SECRET (≥32 ký tự ở production), JWT_EXPIRES_IN, INTERNAL_SERVICE_TOKEN, MANAGER_CODE, ALLOWED_EMAIL_DOMAIN,
OTP_TTL_MINUTES, OTP_MAX_ATTEMPTS, OTP_DEV_LOG, DB_REST_URL, DB_JWT_SECRET, DB_ROLE` (hoặc `SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY`),
`BREVO_API_KEY | SENDGRID_API_KEY | RESEND_API_KEY | SMTP_*`, `MAIL_FROM`.

`OTP_DEV_LOG=true` in OTP ra log khi chưa cấu hình email — **chỉ dùng cho demo/local**.

## Chạy & kiểm thử
```bash
npm install
npm test           # unit test (node:test)
npm start          # cần DB_REST_URL... (hoặc chạy bằng docker compose ở thư mục gốc)
```
Health: `GET /health` (kiểm tra kết nối database).
