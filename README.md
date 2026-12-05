# ĐẢM BẢO CHẤT LƯỢNG VÀ KIỂM THỬ HỆ THỐNG QUẢN LÝ QUY TRÌNH PHÁT TRIỂN SẢN PHẨM R&D MIORA BEAUTY

Hệ thống quản lý quy trình R&D 27 bước của Miora Beauty (thương hiệu mỹ phẩm hư cấu dùng cho đồ án), chuyển từ monolith (`ozovn_feelex`) sang **microservices**:
5 service nghiệp vụ, 1 API Gateway, frontend React, mỗi service có database riêng — chạy bằng một lệnh `docker compose up --build`.

| Thành phần | Thư mục | Cổng (container) | Vai trò |
|---|---|---|---|
| API Gateway | `gateway/` | 8080 (public) | Định tuyến, JWT, rate limit, timeout, health tổng hợp, Swagger |
| identity-service | `services/identity-service/` | 4001 | Đăng nhập OTP / bot Lark / khách, JWT, danh bạ PIC |
| project-service | `services/project-service/` | 4002 | Dự án, saga tạo/nhân bản/xoá |
| workflow-service | `services/workflow-service/` | 4003 | Quy trình 27 bước, luật phụ thuộc, upload |
| report-service | `services/report-service/` | 4004 | Báo cáo, thống kê, nhắc việc Lark |
| chatbot-service | `services/chatbot-service/` | 4005 | Bot Lark, trợ lý AI, góp ý |
| frontend | `frontend/` | 80 → 5173 (public) | React SPA (nginx), chỉ gọi gateway |
| Database | `database/` | — | Postgres 16: 5 database + 5 PostgREST |
| Thư viện chung | `shared/` | — | Lỗi chuẩn, auth, HTTP client timeout/retry, logger, idempotency |
