// Đăng nhập OTP (email / bot Lark), khách chỉ xem, nâng quyền Quản lý, phát JWT.
// Chuyển từ backend cũ (services/authService.js); logic nghiệp vụ giữ nguyên.
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const {
  ValidationError,
  ForbiddenError,
  ConflictError,
  TooManyRequestsError,
  ServiceUnavailableError,
  throwIfDbError,
  createLogger,
} = require('@qlda/shared');
const { getDb } = require('../db');
const { isMailConfigured, sendLoginCode } = require('../mailer');
const { getMemberByEmail, getMemberByOpenId, leadDeptsOf } = require('./memberService');
const config = require('../config');

const logger = createLogger(config.serviceName);

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

// Vai trò khi đăng nhập: PIC (nếu email nằm trong pic_members) hoặc viewer.
async function resolveRole(email) {
  const member = await getMemberByEmail(email);
  if (member && member.pic_name) {
    return { role: 'PIC', picName: member.pic_name, leadDepts: leadDeptsOf(member) };
  }
  return { role: 'viewer', picName: null, leadDepts: [] };
}

async function resolveRoleByOpenId(openId) {
  const member = await getMemberByOpenId(openId);
  if (member && member.pic_name) {
    return { role: 'PIC', picName: member.pic_name, leadDepts: leadDeptsOf(member), email: member.email || null };
  }
  return { role: 'viewer', picName: null, leadDepts: [], email: null };
}

function hashCode(subject, code) {
  return crypto.createHmac('sha256', config.jwtSecret).update(`${subject}:${code}`).digest('hex');
}

function generateCode() {
  // 6 chữ số, không bắt đầu bằng 0 để luôn đủ 6 ký tự
  return String(crypto.randomInt(100000, 1000000));
}

function signToken(claims) {
  return jwt.sign(claims, config.jwtSecret, { algorithm: 'HS256', expiresIn: config.jwtExpiresIn });
}

// Bước 1: yêu cầu mã đăng nhập -> gửi email (hoặc in log ở DEV).
async function requestLoginCode(rawEmail) {
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) throw new ValidationError('Email không hợp lệ');
  if (config.allowedEmailDomain && !email.endsWith(`@${config.allowedEmailDomain}`)) {
    throw new ForbiddenError(`Chỉ chấp nhận email @${config.allowedEmailDomain}`);
  }
  if (!isMailConfigured && !config.devPrintOtp) {
    throw new ServiceUnavailableError('Máy chủ chưa cấu hình dịch vụ gửi email OTP');
  }

  const db = getDb();
  const code = generateCode();
  const expiresAt = new Date(Date.now() + config.otpTtlMinutes * 60_000).toISOString();

  // Vô hiệu các mã cũ chưa dùng của email này.
  const { error: invalidateError } = await db
    .from('login_codes')
    .update({ consumed: true })
    .eq('email', email)
    .eq('consumed', false);
  throwIfDbError(invalidateError, 'mã đăng nhập');

  const { error } = await db.from('login_codes').insert([
    { email, code_hash: hashCode(email, code), expires_at: expiresAt, consumed: false, attempts: 0 },
  ]);
  throwIfDbError(error, 'mã đăng nhập');

  let delivered = 'email';
  if (isMailConfigured) {
    await sendLoginCode(email, code);
  } else {
    // Chế độ DEV: chưa cấu hình mail -> in mã ra log để test (không bao giờ ở production).
    delivered = 'console';
    console.log(`\n[DEV OTP] Mã đăng nhập cho ${email}: ${code}\n`);
  }
  return { ok: true, delivered, ttlMinutes: config.otpTtlMinutes };
}

// Bước 2: xác thực mã -> tạo/cập nhật user, phát JWT.
async function verifyLoginCode(rawEmail, rawCode) {
  const email = normalizeEmail(rawEmail);
  const code = String(rawCode || '').trim();
  if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
    throw new ValidationError('Email hoặc mã không hợp lệ');
  }

  const db = getDb();
  const { data: rows, error } = await db
    .from('login_codes')
    .select('*')
    .eq('email', email)
    .eq('consumed', false)
    .order('created_at', { ascending: false })
    .limit(1);
  throwIfDbError(error, 'mã đăng nhập');

  const record = rows && rows[0];
  if (!record) throw new ValidationError('Chưa yêu cầu mã hoặc mã đã dùng. Vui lòng lấy mã mới.');

  if (new Date(record.expires_at).getTime() < Date.now()) {
    await db.from('login_codes').update({ consumed: true }).eq('id', record.id);
    throw new ValidationError('Mã đã hết hạn. Vui lòng lấy mã mới.');
  }
  if (record.attempts >= config.otpMaxAttempts) {
    await db.from('login_codes').update({ consumed: true }).eq('id', record.id);
    throw new TooManyRequestsError('Nhập sai quá số lần cho phép. Vui lòng lấy mã mới.');
  }

  const expected = hashCode(email, code);
  const ok =
    record.code_hash.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(record.code_hash), Buffer.from(expected));
  if (!ok) {
    await db.from('login_codes').update({ attempts: record.attempts + 1 }).eq('id', record.id);
    throw new ValidationError('Mã không đúng');
  }

  // Đúng mã -> tiêu thụ mã (chỉ dùng được 1 lần).
  const { error: consumeError } = await db.from('login_codes').update({ consumed: true }).eq('id', record.id);
  throwIfDbError(consumeError, 'mã đăng nhập');

  const { role, picName, leadDepts } = await resolveRole(email);
  const { data: user, error: upsertError } = await db
    .from('app_users')
    .upsert({ email, role, name: picName, last_login_at: new Date().toISOString() }, { onConflict: 'email' })
    .select('*')
    .single();
  throwIfDbError(upsertError, 'người dùng');

  const token = signToken({ sub: user.id, email: user.email, role, picName, leadDepts });
  logger.info('Đăng nhập OTP email thành công', { userId: user.id, role });
  return { token, user: { id: user.id, email: user.email, role, picName, leadDepts } };
}

// Bot Lark gọi khi user nhắn "đăng nhập": cấp OTP gắn với open_id (chỉ cho PIC).
async function issueLoginCodeForOpenId(openId) {
  const oid = String(openId || '').trim();
  if (!oid) return { ok: false, reason: 'no_open_id' };

  const member = await getMemberByOpenId(oid);
  if (!member || !member.pic_name) return { ok: false, reason: 'not_pic' };

  const db = getDb();
  const code = generateCode();
  const expiresAt = new Date(Date.now() + config.otpTtlMinutes * 60_000).toISOString();
  await db.from('login_codes').update({ consumed: true }).eq('open_id', oid).eq('consumed', false);
  const { error } = await db.from('login_codes').insert([
    {
      open_id: oid,
      email: member.email || null,
      code_hash: hashCode(oid, code),
      expires_at: expiresAt,
      consumed: false,
      attempts: 0,
    },
  ]);
  throwIfDbError(error, 'mã đăng nhập');
  return { ok: true, code, ttlMinutes: config.otpTtlMinutes, picName: member.pic_name };
}

async function upsertAppUserByOpenId({ openId, email, role, picName }) {
  const db = getDb();
  const nowIso = new Date().toISOString();
  let existing = null;
  {
    const { data } = await db.from('app_users').select('*').eq('open_id', openId).maybeSingle();
    if (data) existing = data;
  }
  if (!existing && email) {
    const { data } = await db.from('app_users').select('*').eq('email', email).maybeSingle();
    if (data) existing = data;
  }
  if (existing) {
    const { data, error } = await db
      .from('app_users')
      .update({ open_id: openId, email: email || existing.email || null, role, name: picName, last_login_at: nowIso })
      .eq('id', existing.id)
      .select('*')
      .single();
    throwIfDbError(error, 'người dùng');
    return data;
  }
  const { data, error } = await db
    .from('app_users')
    .insert([{ open_id: openId, email: email || null, role, name: picName, last_login_at: nowIso }])
    .select('*')
    .single();
  throwIfDbError(error, 'người dùng');
  return data;
}

// Web nhập OTP do bot cấp (chỉ mã, không email) -> tìm mã theo open_id -> phát JWT.
async function verifyLoginByBotCode(rawCode) {
  const code = String(rawCode || '').trim();
  if (!/^\d{6}$/.test(code)) throw new ValidationError('Mã không hợp lệ');

  const db = getDb();
  const nowIso = new Date().toISOString();
  const { data: rows, error } = await db
    .from('login_codes')
    .select('*')
    .eq('consumed', false)
    .not('open_id', 'is', null)
    .gt('expires_at', nowIso)
    .order('created_at', { ascending: false })
    .limit(50);
  throwIfDbError(error, 'mã đăng nhập');

  const matches = [];
  for (const r of rows || []) {
    const expected = hashCode(r.open_id, code);
    if (
      r.code_hash &&
      r.code_hash.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(r.code_hash), Buffer.from(expected))
    ) {
      matches.push(r);
    }
  }
  if (matches.length === 0) {
    throw new ValidationError('Mã không đúng hoặc đã hết hạn. Nhắn "đăng nhập" cho bot để lấy mã mới.');
  }
  if (matches.length > 1) {
    throw new ConflictError('Mã bị trùng, không xác định được tài khoản. Nhắn "đăng nhập" cho bot để lấy mã mới.');
  }
  const record = matches[0];
  await db.from('login_codes').update({ consumed: true }).eq('id', record.id);

  const { role, picName, leadDepts, email } = await resolveRoleByOpenId(record.open_id);
  const user = await upsertAppUserByOpenId({ openId: record.open_id, email, role, picName });
  const token = signToken({ sub: user.id, email: email || null, role, picName, leadDepts, openId: record.open_id });
  return { token, user: { id: user.id, email: email || null, role, picName, leadDepts } };
}

// Khách "chỉ xem": không cần OTP, không có dòng app_users (sub=0).
function issueGuestToken() {
  const user = { id: 0, email: null, role: 'guest', picName: null, leadDepts: [] };
  const token = signToken({ sub: 0, email: null, role: 'guest', picName: null, leadDepts: [] });
  return { token, user };
}

// Nâng quyền lên Quản lý bằng mã bí mật chung -> JWT mới role='manager'.
function elevateToManager(currentUser, code) {
  if (currentUser?.role === 'guest') {
    throw new ForbiddenError('Chế độ chỉ xem không nâng quyền được. Vui lòng đăng nhập.');
  }
  if (!config.managerCode) throw new ValidationError('Mã quản lý chưa được cấu hình trên máy chủ');
  const given = Buffer.from(String(code || '').trim());
  const expected = Buffer.from(config.managerCode);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    throw new ForbiddenError('Mã quản lý không đúng');
  }
  const leadDepts = currentUser.leadDepts || [];
  const claims = {
    sub: currentUser.id,
    email: currentUser.email,
    role: 'manager',
    picName: currentUser.picName || null,
    leadDepts,
  };
  if (currentUser.openId) claims.openId = currentUser.openId;
  const token = signToken(claims);
  return {
    token,
    user: { id: currentUser.id, email: currentUser.email, role: 'manager', picName: currentUser.picName || null, leadDepts },
  };
}

module.exports = {
  normalizeEmail,
  isValidEmail,
  hashCode,
  generateCode,
  requestLoginCode,
  verifyLoginCode,
  issueLoginCodeForOpenId,
  verifyLoginByBotCode,
  issueGuestToken,
  elevateToManager,
  resolveRole,
};
