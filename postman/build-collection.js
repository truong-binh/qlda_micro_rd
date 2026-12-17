// Sinh Postman collection (chạy: node build-collection.js). Giữ nguồn ở dạng JS cho dễ đọc/sửa.
const fs = require('node:fs');

const req = (name, method, path, { body, auth = 'token', tests = [], prerequest = [], headers = [] } = {}) => ({
  name,
  event: [
    ...(prerequest.length ? [{ listen: 'prerequest', script: { type: 'text/javascript', exec: prerequest } }] : []),
    { listen: 'test', script: { type: 'text/javascript', exec: tests } },
  ],
  request: {
    method,
    header: [
      ...(body ? [{ key: 'Content-Type', value: 'application/json' }] : []),
      ...(auth ? [{ key: 'Authorization', value: `Bearer {{${auth}}}` }] : []),
      ...headers,
    ],
    ...(body ? { body: { mode: 'raw', raw: JSON.stringify(body, null, 2) } } : {}),
    url: { raw: `{{baseUrl}}${path}`, host: ['{{baseUrl}}'], path: path.split('?')[0].split('/').filter(Boolean),
      ...(path.includes('?') ? { query: path.split('?')[1].split('&').map((kv) => ({ key: kv.split('=')[0], value: kv.split('=')[1] })) } : {}) },
  },
});
const status = (code) => [`pm.test('HTTP ${code}', () => pm.response.to.have.status(${code}));`];
const errShape = [
  "pm.test('Lỗi có định dạng thống nhất { error, code, requestId }', () => {",
  '  const j = pm.response.json();',
  "  pm.expect(j.error).to.be.a('string');",
  "  pm.expect(j.code).to.be.a('string');",
  "  pm.expect(j.requestId).to.be.a('string');",
  '});',
];

const collection = {
  info: {
    name: 'Miora QLDA — Microservices (qua API Gateway)',
    description:
      'Bộ request kiểm thử hệ thống qua API Gateway. Chạy tuần tự.\n' +
      '1) Chạy thư mục "00 Gửi OTP" -> lấy mã trong log: docker compose logs identity-service | grep "DEV OTP".\n' +
      '2) Đặt biến otp = mã 6 số, rồi chạy các thư mục còn lại.\n' +
      'Tự động: tests/run-postman.js làm cả 2 bước bằng Newman.',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  variable: [
    { key: 'baseUrl', value: 'http://localhost:8080' },
    { key: 'email', value: 'truongphong.rd@example.com' },
    { key: 'otp', value: '' },
    { key: 'managerCode', value: '' },
    { key: 'token', value: '' },
    { key: 'managerToken', value: '' },
    { key: 'guestToken', value: '' },
    { key: 'projectId', value: '' },
    { key: 'projectCode', value: '' },
  ],
  item: [
    {
      name: '00 Gửi OTP',
      item: [
        req('Gửi mã OTP tới email PIC', 'POST', '/api/auth/request-code', {
          auth: null,
          body: { email: '{{email}}' },
          tests: [...status(200), "pm.test('Đã tạo mã OTP', () => pm.expect(pm.response.json().ok).to.eql(true));"],
        }),
      ],
    },
    {
      name: '01 Identity — Đăng nhập & phân quyền',
      item: [
        req('Xác thực OTP -> JWT (PIC)', 'POST', '/api/auth/verify', {
          auth: null,
          body: { email: '{{email}}', code: '{{otp}}' },
          tests: [
            ...status(200),
            'const j = pm.response.json();',
            "pm.test('Vai trò PIC', () => pm.expect(j.user.role).to.eql('PIC'));",
            "pm.collectionVariables.set('token', j.token);",
          ],
        }),
        req('Thông tin phiên (me)', 'GET', '/api/auth/me', {
          tests: [...status(200), "pm.test('Có picName', () => pm.expect(pm.response.json().user.picName).to.be.a('string'));"],
        }),
        req('Nâng quyền Quản lý — SAI mã -> 403', 'POST', '/api/auth/elevate', {
          body: { code: 'SAI-MA' },
          tests: [...status(403), ...errShape],
        }),
        req('Nâng quyền Quản lý — đúng mã', 'POST', '/api/auth/elevate', {
          body: { code: '{{managerCode}}' },
          tests: [
            ...status(200),
            "pm.test('role = manager', () => pm.expect(pm.response.json().user.role).to.eql('manager'));",
            "pm.collectionVariables.set('managerToken', pm.response.json().token);",
          ],
        }),
        req('Khách chỉ xem (guest)', 'POST', '/api/auth/guest', {
          auth: null,
          tests: [...status(200), "pm.collectionVariables.set('guestToken', pm.response.json().token);"],
        }),
        req('Danh bạ PIC', 'GET', '/api/pic-members', {
          tests: [...status(200)],
        }),
        req('Gửi OTP — email sai định dạng -> 400', 'POST', '/api/auth/request-code', {
          auth: null,
          body: { email: 'khong-hop-le' },
          tests: [...status(400), ...errShape],
        }),
      ],
    },
    {
      name: '02 Project — Dự án (saga với workflow)',
      item: [
        req('Tạo dự án (Quản lý) — 201 + Idempotency-Key', 'POST', '/api/projects', {
          auth: 'managerToken',
          headers: [{ key: 'Idempotency-Key', value: 'pm-{{projectCode}}' }],
          prerequest: ["pm.collectionVariables.set('projectCode', 'PM-' + Date.now());"],
          body: { code: '{{projectCode}}', name: 'Serum dưỡng da — Postman', type: 'Mỹ phẩm', product_group: 'A1', start_date: '2026-12-01' },
          tests: [...status(201), "pm.collectionVariables.set('projectId', pm.response.json().id);"],
        }),
        req('Tạo lại cùng Idempotency-Key -> phát lại, không tạo trùng', 'POST', '/api/projects', {
          auth: 'managerToken',
          headers: [{ key: 'Idempotency-Key', value: 'pm-{{projectCode}}' }],
          body: { code: '{{projectCode}}', name: 'Serum dưỡng da — Postman', type: 'Mỹ phẩm', product_group: 'A1', start_date: '2026-12-01' },
          tests: [
            ...status(201),
            "pm.test('Idempotent-Replay', () => pm.expect(pm.response.headers.get('Idempotent-Replay')).to.eql('true'));",
            "pm.test('Cùng id', () => pm.expect(String(pm.response.json().id)).to.eql(String(pm.collectionVariables.get('projectId'))));",
          ],
        }),
        req('Tạo trùng mã (không key) -> 409', 'POST', '/api/projects', {
          auth: 'managerToken',
          body: { code: '{{projectCode}}', name: 'Trùng', type: 'X', start_date: '2026-12-01' },
          tests: [...status(409), ...errShape],
        }),
        req('Tạo dự án thiếu trường -> 400', 'POST', '/api/projects', {
          auth: 'managerToken',
          body: { name: 'Thiếu mã' },
          tests: [...status(400), ...errShape],
        }),
        req('Tạo dự án bằng quyền PIC -> 403', 'POST', '/api/projects', {
          body: { code: 'X-1', name: 'X', type: 'X', start_date: '2026-12-01' },
          tests: [...status(403)],
        }),
        req('Chi tiết dự án (27 bước từ workflow-service)', 'GET', '/api/projects/{{projectId}}', {
          tests: [...status(200), "pm.test('27 bước', () => pm.expect(pm.response.json().nodes.length).to.eql(27));"],
        }),
        req('Danh sách dự án kèm bước (khách xem được)', 'GET', '/api/projects/with-nodes', {
          auth: 'guestToken',
          tests: [...status(200)],
        }),
        req('Khách gọi API bị cấm -> 403', 'GET', '/api/projects', {
          auth: 'guestToken',
          tests: [...status(403), ...errShape],
        }),
        req('Sửa trạng thái dự án', 'PATCH', '/api/projects/{{projectId}}', {
          auth: 'managerToken',
          body: { status: 'Đang hoạt động' },
          tests: [...status(200)],
        }),
        req('Dự án không tồn tại -> 404', 'GET', '/api/projects/987654321', {
          tests: [...status(404), ...errShape],
        }),
      ],
    },
    {
      name: '03 Workflow — Quy trình & bước',
      item: [
        req('Quy trình mẫu 27 bước', 'GET', '/api/workflow/template', {
          tests: [...status(200), "pm.test('27 bước', () => pm.expect(pm.response.json().nodes.length).to.eql(27));"],
        }),
        req('Hoàn tất bước khi bước trước chưa xong -> 409', 'PATCH', '/api/projects/{{projectId}}/nodes/B2', {
          auth: 'managerToken',
          body: { status: 'Đã xong' },
          tests: [...status(409), ...errShape],
        }),
        req('Hoàn tất A1 -> tự điền ngày, mở khoá B0', 'PATCH', '/api/projects/{{projectId}}/nodes/A1', {
          auth: 'managerToken',
          body: { status: 'Đã xong' },
          tests: [...status(200), "pm.test('Có ngày thực tế', () => pm.expect(pm.response.json().actual_date).to.match(/^\\d{4}-\\d{2}-\\d{2}$/));"],
        }),
        req('Sửa trường không cho phép -> 400', 'PATCH', '/api/projects/{{projectId}}/nodes/A1', {
          auth: 'managerToken',
          body: { project_id: 1 },
          tests: [...status(400), ...errShape],
        }),
        req('Bước của nhiều dự án', 'GET', '/api/nodes?projectIds={{projectId}}', {
          tests: [...status(200)],
        }),
      ],
    },
    {
      name: '04 Report — Báo cáo & nhắc việc',
      item: [
        req('Báo cáo tiến độ', 'GET', '/api/reports/progress', { tests: [...status(200)] }),
        req('Thống kê dự án', 'GET', '/api/reports/summary', { tests: [...status(200)] }),
        req('Thống kê — trạng thái sai -> 400', 'GET', '/api/reports/summary?status=abc', { tests: [...status(400), ...errShape] }),
        req('Chạy thử nhắc việc (dryRun, Quản lý)', 'POST', '/api/reminders/run?dryRun=true', { auth: 'managerToken', tests: [...status(200)] }),
        req('Lịch sử thông báo (Quản lý)', 'GET', '/api/reminders/history?limit=20', { auth: 'managerToken', tests: [...status(200)] }),
      ],
    },
    {
      name: '05 Chatbot — Góp ý & webhook Lark',
      item: [
        req('Góp ý & đánh giá (Quản lý)', 'GET', '/api/feedback', { auth: 'managerToken', tests: [...status(200)] }),
        req('Xoá góp ý không tồn tại -> 404', 'DELETE', '/api/feedback/suggestion/987654', {
          auth: 'managerToken',
          tests: [...status(404), ...errShape],
        }),
      ],
    },
    {
      name: '06 Gateway — Hệ thống',
      item: [
        req('Health toàn hệ thống', 'GET', '/health/services', {
          auth: null,
          tests: [...status(200), "pm.test('5 service UP', () => pm.response.json().services.forEach((s) => pm.expect(s.status).to.eql('UP')));"],
        }),
        req('Không có token -> 401', 'GET', '/api/projects', { auth: null, tests: [...status(401), ...errShape] }),
        req('API nội bộ bị chặn -> 404', 'GET', '/internal/projects', { auth: 'managerToken', tests: [...status(404)] }),
        req('Xoá dự án (saga) — dọn dữ liệu', 'DELETE', '/api/projects/{{projectId}}', {
          auth: 'managerToken',
          tests: [...status(200), "pm.test('Xoá 27 bước', () => pm.expect(pm.response.json().nodesDeleted).to.eql(27));"],
        }),
      ],
    },
  ],
};

fs.writeFileSync(`${__dirname}/QLDA-Feelex-Microservices.postman_collection.json`, JSON.stringify(collection, null, 2));
fs.writeFileSync(
  `${__dirname}/local.postman_environment.json`,
  JSON.stringify(
    {
      name: 'Miora QLDA — Docker local',
      values: [
        { key: 'baseUrl', value: 'http://localhost:8080', enabled: true },
        { key: 'email', value: 'truongphong.rd@example.com', enabled: true },
        { key: 'managerCode', value: '<MANAGER_CODE trong .env>', enabled: true },
        { key: 'otp', value: '', enabled: true },
      ],
    },
    null,
    2,
  ),
);
const count = collection.item.reduce((s, f) => s + f.item.length, 0);
console.log(`Đã sinh collection: ${count} request`);
