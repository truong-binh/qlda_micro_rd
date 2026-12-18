# IMPLEMENTATION PROGRESS

Dự án: **ĐẢM BẢO CHẤT LƯỢNG VÀ KIỂM THỬ HỆ THỐNG QUẢN LÝ QUY TRÌNH PHÁT TRIỂN SẢN PHẨM R&D MIORA BEAUTY**

Nguồn gốc: `D:\CODE\ozovn_feelex` (monolith Express + React) — **không bị sửa**, giữ làm bản đối chiếu.
File `backend/.env` thật của nguồn (chứa bí mật Supabase/Lark/LLM...) **không** được sao chép.

## Trạng thái: hoàn thành giai đoạn triển khai & kiểm thử (18/12/2026)

| Hạng mục | Trạng thái |
|---|---|
| 5 microservice + API Gateway + frontend | Xong |
| Database-per-service (Postgres + 5 PostgREST) | Xong (PARTIAL về độc lập vận hành — xem ARCHITECTURE §2) |
| docker-compose (+ test override với Fake Lark) | Xong — `docker compose up --build` đã chạy, 13 container, mọi service healthy |
| OpenAPI (6 file) + Swagger UI + Postman (34 request) | Xong |
| Kiểm thử | 154 test tự động + Postman 56 assertion + 7 bước E2E trên Chrome — **0 FAIL** ở lần chạy cuối |
| Tài liệu kỹ thuật | README, ARCHITECTURE, API, TESTING, REQUIREMENTS_CHECKLIST, CHANGELOG, README từng service |

## Lệnh đã chạy

```bash
node scripts/init-env.js
docker compose -f docker-compose.yml -f docker-compose.test.yml up -d --build
(cd shared && npm test); (cd gateway && npm test); (cd services/<svc> && npm test); (cd frontend && npm test && npm run build)
(cd tests && npm run test:api && npm run test:integration && npm run test:frontend && npm run test:fault && node run-postman.js)
docker compose up --build -d --remove-orphans     # stack mặc định (không cấu hình test) — đang chạy
```

## Ghi chú môi trường máy phát triển
- Cổng 8080/5173 đang bị ứng dụng Docker khác (`hcns-web-micro`) dùng → `.env` local đặt `GATEWAY_PORT=8090`, `FRONTEND_PORT=5180`.
- Dữ liệu test cũ đã sao lưu ở `backups/20261218-203703/` (không đưa vào git/image), sau đó database được xoá và nạp dữ liệu demo.
- Hiện stack chạy ở **chế độ demo**: `docker compose -f docker-compose.yml -f docker-compose.demo.yml up -d` + `node scripts/seed-demo.js`
  (thương hiệu hư cấu Miora, 7 dự án mỹ phẩm, Lark giả lập cổng 9999). Kịch bản: `docs/DEMO.md`.
- Chạy bộ test hệ thống cần chuyển sang cấu hình test (tạo lại container) rồi quay về chế độ demo và nạp lại dữ liệu.

## Việc còn mở (ngoài phạm vi đã kiểm chứng)
- Kiểm thử với Lark/LLM/Cloudinary/email/Supabase thật (cần tài khoản thật).
- Hàng đợi sự kiện bền (outbox/broker), Redis cho idempotency/rate limit khi chạy nhiều instance.
- Kiểm thử hiệu năng/tải.
