#!/usr/bin/env node
// Chạy Postman collection tự động bằng Newman trên hệ thống Docker đang chạy:
//   1) chạy thư mục "00 Gửi OTP"  2) đọc OTP từ log identity-service  3) chạy các thư mục còn lại.
// Kết quả JUnit: tests/results/postman.xml
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { ENV, GATEWAY, latestOtpFromLogs, ROOT } = require('./lib/helpers');

const collection = path.join(ROOT, 'postman', 'QLDA-Feelex-Microservices.postman_collection.json');
const email = 'truongphong.rd@example.com';
// Gọi thẳng newman bằng node (không qua shell) để đường dẫn có dấu cách/tiếng Việt không bị tách.
const newmanBin = require.resolve('newman/bin/newman.js');
const newman = (args) =>
  execFileSync(process.execPath, [newmanBin, 'run', collection, '--env-var', `baseUrl=${GATEWAY}`, '--env-var', `email=${email}`, ...args], {
    stdio: 'inherit',
  });

const before = latestOtpFromLogs(email);
newman(['--folder', '00 Gửi OTP']);
const otp = latestOtpFromLogs(email);
if (!otp || otp === before) {
  console.error('Không đọc được OTP mới từ log identity-service');
  process.exit(1);
}
const folders = [
  '01 Identity — Đăng nhập & phân quyền',
  '02 Project — Dự án (saga với workflow)',
  '03 Workflow — Quy trình & bước',
  '04 Report — Báo cáo & nhắc việc',
  '05 Chatbot — Góp ý & webhook Lark',
  '06 Gateway — Hệ thống',
].flatMap((f) => ['--folder', f]);
newman([
  ...folders,
  '--env-var', `otp=${otp}`,
  '--env-var', `managerCode=${ENV.MANAGER_CODE}`,
  '--reporters', 'cli,junit',
  '--reporter-junit-export', path.join(__dirname, 'results', 'postman.xml'),
]);
