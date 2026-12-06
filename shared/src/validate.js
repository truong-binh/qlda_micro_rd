// Bộ kiểm tra dữ liệu đầu vào nhỏ gọn (không thêm thư viện). Mỗi hàm ném
// ValidationError (400) với thông báo tiếng Việt rõ ràng.
const { ValidationError } = require('./errors');

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function requireString(value, field, { max = 500 } = {}) {
  const s = typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
  if (!s) throw new ValidationError(`${field} là bắt buộc`);
  if (s.length > max) throw new ValidationError(`${field} tối đa ${max} ký tự`);
  return s;
}

function optionalString(value, field, { max = 500 } = {}) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new ValidationError(`${field} phải là chuỗi`);
  }
  const s = String(value).trim();
  if (s.length > max) throw new ValidationError(`${field} tối đa ${max} ký tự`);
  return s || null;
}

function requireIsoDate(value, field) {
  if (!isIsoDate(value)) throw new ValidationError(`${field} phải có dạng YYYY-MM-DD hợp lệ`);
  return value;
}

function optionalIsoDate(value, field) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return requireIsoDate(value, field);
}

function requirePositiveInt(value, field) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new ValidationError(`${field} phải là số nguyên dương`);
  return n;
}

function optionalNonNegativeInt(value, field, { max = 3650 } = {}) {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (value === null || value === '' || !Number.isInteger(n) || n < 0 || n > max) {
    throw new ValidationError(`${field} phải là số nguyên từ 0 đến ${max}`);
  }
  return n;
}

function requireOneOf(value, field, allowed) {
  if (!allowed.includes(value)) {
    throw new ValidationError(`${field} không hợp lệ. Chọn 1 trong: ${allowed.join(', ')}`);
  }
  return value;
}

function optionalStringArray(value, field, { maxItems = 50, maxLen = 200 } = {}) {
  if (value === undefined) return undefined;
  if (value === null) return [];
  const arr = Array.isArray(value) ? value : String(value).split(',');
  if (arr.length > maxItems) throw new ValidationError(`${field} tối đa ${maxItems} phần tử`);
  return arr.map((s) => {
    const t = String(s ?? '').trim();
    if (t.length > maxLen) throw new ValidationError(`Mỗi phần tử của ${field} tối đa ${maxLen} ký tự`);
    return t;
  }).filter(Boolean);
}

function parseIdList(value, field = 'ids', { max = 1000 } = {}) {
  const arr = String(value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (arr.length > max) throw new ValidationError(`${field} tối đa ${max} phần tử`);
  const ids = arr.map((s) => {
    const n = Number(s);
    if (!Number.isInteger(n) || n <= 0) throw new ValidationError(`${field} chứa giá trị không hợp lệ: ${s}`);
    return n;
  });
  return [...new Set(ids)]; // bỏ id trùng, giữ thứ tự xuất hiện
}

function parseBool(value) {
  return String(value ?? '').toLowerCase() === 'true';
}

module.exports = {
  isIsoDate,
  requireString,
  optionalString,
  requireIsoDate,
  optionalIsoDate,
  requirePositiveInt,
  optionalNonNegativeInt,
  requireOneOf,
  optionalStringArray,
  parseIdList,
  parseBool,
};
