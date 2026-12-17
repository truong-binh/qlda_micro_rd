# chatbot-service — Bot Lark & trợ lý AI

**Phụ trách (nhóm):** Thành viên 1 (cùng phần tích hợp).  **Cổng:** 4005.  **Database riêng:** `chatbot_db`
(chat_history, chatbot_feedback, chatbot_suggestions).

## Trách nhiệm
- Webhook Lark (`/api/lark/webhook`): xác minh `LARK_VERIFY_TOKEN` (timing-safe), giải mã `LARK_ENCRYPT_KEY`,
  chống xử lý trùng event (Lark gửi lại).
- Trợ lý AI (Groq / Gemini / Anthropic theo `LLM_PROVIDER`) với công cụ tra cứu & cập nhật tiến độ —
  dữ liệu lấy qua API của project/workflow/identity-service; ghi bước qua `PATCH /internal/projects/:id/nodes/:nodeId`
  của workflow-service (luật phụ thuộc, mở khoá bước, sự kiện nhắc việc vẫn áp dụng như trên web).
- Phân quyền chatbot: người nhắn phải có trong danh bạ PIC; chỉ sửa bước của mình hoặc bước thuộc phòng mình làm trưởng phòng.
- Cấp mã đăng nhập web qua tin nhắn riêng ("đăng nhập") — mã do identity-service sinh.
- Đồng bộ thành viên mới vào nhóm Lark sang danh bạ (identity-service).
- Nút đánh giá 👍/👎 câu trả lời, menu Góp ý; Quản lý xem/xử lý trên web.

## API
| Phương thức | Đường dẫn (qua gateway) | Quyền | Mô tả |
|---|---|---|---|
| POST | /api/lark/webhook | Lark (verify token) | Sự kiện Lark |
| GET | /api/feedback | Quản lý | Đánh giá + góp ý |
| DELETE | /api/feedback/feedback/:id | Quản lý | Xử lý xong 1 đánh giá |
| DELETE | /api/feedback/suggestion/:id | Quản lý | Xử lý xong 1 góp ý |

Chi tiết: [`docs/openapi/chatbot-service.yaml`](../../docs/openapi/chatbot-service.yaml).

## Phụ thuộc
- Đồng bộ: project-service, workflow-service, identity-service.
- Bên ngoài: Lark Open Platform, nhà cung cấp LLM — **tuỳ chọn**; chưa cấu hình thì bot không trả lời được,
  API góp ý vẫn hoạt động. Môi trường test dùng Fake Lark (`tests/fake-lark`) làm test double.

## Biến môi trường
`PORT, JWT_SECRET, INTERNAL_SERVICE_TOKEN, PROJECT_SERVICE_URL, WORKFLOW_SERVICE_URL, IDENTITY_SERVICE_URL,
SERVICE_TIMEOUT_MS, SERVICE_RETRIES, LARK_APP_ID, LARK_APP_SECRET, LARK_BASE_URL, LARK_ENCRYPT_KEY, LARK_VERIFY_TOKEN,
LLM_PROVIDER, GROQ_API_KEY, GEMINI_API_KEY, ANTHROPIC_API_KEY (+ *_MODEL), APP_URL, DB_REST_URL, DB_JWT_SECRET, DB_ROLE`.

## Chạy & kiểm thử
```bash
npm install && npm test && npm start
```
