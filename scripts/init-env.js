#!/usr/bin/env node
// Sinh file .env từ .env.example, điền bí mật NGẪU NHIÊN cho các biến bắt buộc còn trống.
// Không ghi đè .env đã có (trừ khi truyền --force).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '..');
const target = path.join(root, '.env');
if (fs.existsSync(target) && !process.argv.includes('--force')) {
  console.log('.env đã tồn tại — giữ nguyên (dùng --force để tạo lại).');
  process.exit(0);
}

const SECRET_KEYS = new Set([
  'JWT_SECRET', 'INTERNAL_SERVICE_TOKEN',
  'POSTGRES_PASSWORD', 'IDENTITY_DB_PASSWORD', 'PROJECT_DB_PASSWORD', 'WORKFLOW_DB_PASSWORD',
  'REPORT_DB_PASSWORD', 'CHATBOT_DB_PASSWORD',
  'IDENTITY_DB_JWT_SECRET', 'PROJECT_DB_JWT_SECRET', 'WORKFLOW_DB_JWT_SECRET',
  'REPORT_DB_JWT_SECRET', 'CHATBOT_DB_JWT_SECRET',
]);

const lines = fs.readFileSync(path.join(root, '.env.example'), 'utf8').split(/\r?\n/);
const out = lines.map((line) => {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (!m) return line;
  const [, key, value] = m;
  if (value) return line;
  if (SECRET_KEYS.has(key)) return `${key}=${crypto.randomBytes(32).toString('hex')}`;
  if (key === 'MANAGER_CODE') return `${key}=QL-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  return line;
});
fs.writeFileSync(target, out.join('\n'), { mode: 0o600 });
console.log('Đã tạo .env với bí mật ngẫu nhiên. MANAGER_CODE:', out.find((l) => l.startsWith('MANAGER_CODE=')).split('=')[1]);
