# Kịch bản demo sản phẩm

Hướng dẫn chạy **chế độ demo** và trình tự trình diễn cho buổi báo cáo. Mọi bước dưới đây đã được diễn tập
trên máy phát triển ngày 18/12/2026 (Windows 11, Docker Desktop).

> **Thương hiệu demo:** “Miora Beauty / Miora QLDA” là thương hiệu **hư cấu**, dùng cho đồ án. Toàn bộ người dùng,
> email (`@example.com`), dự án và sản phẩm mỹ phẩm trong dữ liệu demo đều là dữ liệu giả lập.
> Đổi tên/logo: xem [mục 6](#6-đổi-tên-logo-thương-hiệu-demo).

## 1. Chuẩn bị (trước buổi demo ~10 phút)

```bash
# 1) Chạy hệ thống + "Lark giả lập" (14 container)
docker compose -f docker-compose.yml -f docker-compose.demo.yml up -d --build

# 2) Nạp dữ liệu demo (7 dự án mỹ phẩm) — chạy khi database còn trống
node scripts/seed-demo.js
```

Làm lại từ đầu (xoá **toàn bộ** dữ liệu database rồi nạp lại):
```bash
docker compose -f docker-compose.yml -f docker-compose.demo.yml down -v
docker compose -f docker-compose.yml -f docker-compose.demo.yml up -d
node scripts/seed-demo.js
```
`seed-demo.js` bỏ qua dự án đã có cùng mã, nên chạy lại không tạo trùng. Script đăng nhập qua gateway như người dùng thật
(OTP lấy từ log identity-service, nâng quyền bằng `MANAGER_CODE` trong `.env`), cập nhật từng bước qua API, rồi in
**trạng thái thật** do report-service tính.

| Địa chỉ (cấu hình cổng trong `.env` hiện tại) | Nội dung |
|---|---|
| http://localhost:5180 | Web Miora QLDA |
| http://localhost:9999 | **Lark giả lập** — giao diện chat với bot (thay Lark thật) |
| http://localhost:8090/health/services | Tình trạng 5 service + database |
| http://localhost:8090/api-docs | Swagger UI — trang chung, chọn service ở ô "Select a definition" |
| http://localhost:8090/api-docs/project-service/ | Swagger riêng từng service (thay `project-service` bằng `identity-service`, `workflow-service`, `report-service`, `chatbot-service`, `api-gateway`) |

Nếu dùng cổng mặc định (`GATEWAY_PORT=8080`, `FRONTEND_PORT=5173`) thì thay 8090→8080, 5180→5173.

## 2. Dữ liệu demo

Trạng thái do `seed-demo.js` in ra sau khi nạp (ngày 18/12/2026). Ngày thực tế được tính bằng **chính** bộ lập lịch
của hệ thống (`shared/src/datePlanner.js`), nên số liệu trên web, báo cáo Lark và script trùng nhau.
Chạy vào ngày khác, phần trăm/số bước trễ sẽ thay đổi theo ngày hôm nay.

| Mã | Sản phẩm | Ngành hàng | Tiến độ | Kịch bản |
|---|---|---|---|---|
| MR-SR-HB5 | Serum cấp ẩm Miora Hydra B5 30ml | Chăm sóc da | 24/27 (89%) | Đúng tiến độ, sắp xong |
| MR-KCN-SPF50 | Kem chống nắng Miora Daily Shield SPF50+ PA++++ 50ml | Chống nắng | 13/27 (48%) | Trễ hạn |
| MR-SRM-GF | Sữa rửa mặt dịu nhẹ Miora Gentle Foam 150ml | Làm sạch | 9/27 (33%) | Trễ hạn ở nghiên cứu bào chế |
| MR-SON-VM | Son kem lì Miora Velvet Matte (bộ 6 màu) | Trang điểm | 2/27 (7%) | Mới khởi động, có bước tới hạn hôm nay |
| MR-DG-HERB | Dầu gội thảo dược Miora Herbal Care 300ml | Chăm sóc tóc | 0/27 | Vừa tạo, chờ phê duyệt |
| MR-TT-MIC | Nước tẩy trang Miora Micellar Water 400ml | Làm sạch | 27/27 | Hoàn tất, đã mở bán |
| MR-COL-GLOW | Viên uống Collagen Miora Glow | Thực phẩm làm đẹp | 12/27 | Tạm dừng (Pending) chờ nguyên liệu |

Người dùng (`database/schemas/identity.seed.sql`) — mỗi người có sẵn một cuộc trò chuyện trong Lark giả lập:

| Người | Vai trò | Email |
|---|---|---|
| Nguyễn Văn An | Trưởng phòng RD | truongphong.rd@example.com |
| Trần Thị Bình | PIC RD | pic.rd@example.com |
| Lê Văn Cường / Phạm Thị Dung | Trưởng phòng / PIC PP | truongphong.pp@ / pic.pp@example.com |
| Hoàng Văn Em / Vũ Thị Giang | Trưởng phòng / PIC TK | truongphong.tk@ / pic.tk@example.com |
| Đặng Thu Hà | Trưởng phòng Pháp chế | phapche@example.com |
| Bùi Quang Huy | Trưởng phòng Sale | sale@example.com |
| Đỗ Thị Hoa | Nhân viên mới — **chưa** có trong danh bạ | (chỉ có trong Lark giả lập) |

Quyền Quản lý: bấm **Quản lý** trên web và nhập `MANAGER_CODE` trong file `.env` (không ghi mã vào slide/tài liệu).

## 3. Trình tự demo (~15 phút)

| # | Nội dung | Thao tác | Kết quả mong đợi (đã diễn tập) |
|---|---|---|---|
| 1 | Kiến trúc microservices | `docker compose ps`; mở `/health/services`; mở Swagger | 14 container; 5 service `UP`, mỗi service có database riêng |
| 2 | Đăng nhập qua bot Lark | Lark giả lập → chọn **Trần Thị Bình** → nút **đăng nhập** → bot gửi mã 6 số → web → nhập mã | Vào web với tên Trần Thị Bình (PIC RD) |
| 3 | Tổng quan dự án | Lọc theo ngành hàng/trạng thái; **Xuất Excel** | 7 dự án; thẻ “Đúng tiến độ” / “x trễ” |
| 4 | Phân quyền theo PIC | Mở **MR-SON-VM** | PIC chỉ sửa được bước được giao cho mình (ô của người khác bị khoá) |
| 5 | Hoàn thành một bước | Đăng xuất → trong Lark giả lập chọn **Phạm Thị Dung** → đăng nhập → MR-SON-VM → bước **B1**: nhập **Kết quả** → đổi trạng thái **Đã xong** | Web bắt buộc có ghi chú/file trước khi “Đã xong”; ngày thực tế tự điền; B2 tự chuyển “Đang làm”; ngày dự kiến các bước sau được tính lại |
| 6 | Thông báo Lark tự động | Quay lại Lark giả lập | Trưởng phòng PP nhận “✅ Bước đã HOÀN TẤT”; Trần Thị Bình nhận “việc kế tiếp sẵn sàng” (B2); các PIC khác nhận “📅 Ngày dự kiến … vừa thay đổi” |
| 7 | Báo cáo / Milestone / Sơ đồ bước | Các tab trên thanh menu | Báo cáo deadline theo tháng, số bước trễ; mốc ngày hàng về; sơ đồ 27 bước A→G |
| 8 | Báo cáo nhóm & nhắc việc | Lark giả lập → **Nhóm QLDA R&D** | Bản tin “📊 BÁO CÁO TIẾN ĐỘ DỰ ÁN” (quá hạn / tới hạn hôm nay); PIC có việc tới hạn nhận “📋 Nhắc việc” |
| 9 | Góp ý qua bot | Chọn một người → **💡 Menu Góp ý** → gõ nội dung → Gửi | Bot xác nhận “Đã ghi nhận góp ý”; Quản lý xem ở tab **Feedback** |
| 10 | Đồng bộ thành viên mới | Chọn **Đỗ Thị Hoa** → **➕ Thêm vào nhóm Lark** | Không có tin nhắn; Đỗ Thị Hoa được thêm vào danh bạ PIC (tab **PIC**, cần quyền Quản lý) |
| 11 | Chịu lỗi — service phụ | `docker compose -f docker-compose.yml -f docker-compose.demo.yml stop report-service` | `/health/services` = `DEGRADED`, report-service `DOWN`; web vẫn dùng bình thường (trang Báo cáo tính từ dữ liệu dự án) |
| 12 | Chịu lỗi — service lõi | `... stop workflow-service` → tải lại web | Web không sập, hiện “Lỗi tải dữ liệu: Dịch vụ workflow-service tạm thời không khả dụng” |
| 13 | Tự hồi phục | `docker start qlda-feelex-workflow-service-1 qlda-feelex-report-service-1` | Sau vài giây `/health/services` = `UP`, web hoạt động lại |
| 14 | Circuit Breaker | `docker compose -f docker-compose.yml -f docker-compose.demo.yml pause workflow-service` → `node scripts/demo-circuit-breaker.js` → khi script hỏi, `... unpause workflow-service` | 2–3 request đầu chờ hết timeout (504); sau đó **mạch mở**, request bị từ chối ngay (vài ms, “đã ngắt mạch”); web mở trang dự án báo lỗi ngay; unpause → mạch tự đóng trong ~1 s |
| 15 | CI | Mở tab **Actions** của repository GitHub | Mỗi lần push, GitHub chạy unit test 7 package + lint/test/build frontend; dấu ✅ cạnh commit |
| 16 | Kiểm thử (tuỳ chọn) | `cd tests && npm run test:postman` hoặc trình bày [TESTING.md](TESTING.md) | Kết quả kiểm thử đã ghi nhận |

Mẹo trình diễn:
- Mở sẵn 2 cửa sổ cạnh nhau: web (5180) và Lark giả lập (9999). Tin nhắn trong Lark giả lập tự cập nhật mỗi 1,5 giây.
- Nút **Xoá lịch sử tin** (góc phải Lark giả lập) xoá tin cũ để màn hình gọn trước khi diễn.
- Bước 11–14 nên làm cuối. Nếu dùng `docker compose start` sau khi dừng mà bị từ chối, dùng `docker start <tên container>`.
- Sau khi diễn tập, chạy lại “Làm lại từ đầu” ở mục 1 để dữ liệu về trạng thái ban đầu.

## 4. Câu hỏi tự do cho trợ lý AI

Nút “Dự án nào đang trễ hạn?” / “Việc của tôi tuần này?” và câu hỏi tự do cần khoá LLM. Khi chưa cấu hình, bot trả lời
“⚠️ Chatbot chưa cấu hình GROQ_API_KEY.” Muốn demo phần này: tự tạo khoá (ví dụ Groq) và điền vào `.env`
(`LLM_PROVIDER=groq`, `GROQ_API_KEY=...`), rồi `docker compose -f docker-compose.yml -f docker-compose.demo.yml up -d chatbot-service`.
Phần trả lời của AI **chưa được kiểm thử** trong dự án (xem TESTING.md mục 5).

## 5. Dùng Lark thật (tuỳ chọn)

Lark giả lập đủ để demo trên lớp (không cần Internet, không gửi tin thật). Nếu muốn dùng Lark thật:
1. Tạo **ứng dụng thử nghiệm riêng** trên Lark Developer (không dùng bot đang chạy của công ty), bật tính năng Bot.
2. Cấp quyền gửi tin nhắn (`im:message`), đọc thông tin người dùng/phòng ban (contact) theo nhu cầu.
3. Đưa gateway ra Internet bằng tunnel (cloudflared/ngrok) và khai báo Event URL = `https://<tunnel>/api/lark/webhook`;
   đăng ký sự kiện `im.message.receive_v1`, `application.bot.menu_v6`, `card.action.trigger`, `im.chat.member.user.added_v1`.
4. Điền `LARK_APP_ID`, `LARK_APP_SECRET`, `LARK_VERIFY_TOKEN`, `LARK_REPORT_CHAT_ID` vào `.env`, chạy **không** kèm
   `docker-compose.demo.yml`: `docker compose up -d`.
5. Cập nhật `open_id` của người dùng trong danh bạ PIC (`pic_members`) cho khớp tài khoản Lark thật.

Chế độ này **chưa được kiểm thử** trong dự án.

## 6. Đổi tên, logo thương hiệu demo

| Thành phần | Vị trí |
|---|---|
| Tên công ty, tên hệ thống, tên bot, tiêu đề trên web | `frontend/src/brand.ts` |
| Logo (thanh menu + trang đăng nhập) | `frontend/src/assets/brand-logo.svg` |
| Biểu tượng tab trình duyệt, tiêu đề tab | `frontend/public/brand-favicon.svg`, `frontend/index.html` |
| Màu chủ đạo | `frontend/src/styles/tokens.css` (nhóm `--brand-*`) |
| Tên trong tin nhắn Lark, email OTP, trợ lý AI | `.env`: `APP_NAME`, `COMPANY_NAME` |
| Ngành hàng trên form tạo dự án | `frontend/src/constants.ts` (`PRODUCT_CATEGORIES`) |
| Dự án/sản phẩm demo | `scripts/seed-demo.js` (`PROJECTS`, `NOTES`) |
| Tên bot trong Lark giả lập | `tests/fake-lark/console.html` |

Đổi frontend hoặc `.env` xong: `docker compose -f docker-compose.yml -f docker-compose.demo.yml up -d --build`.
