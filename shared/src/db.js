// DB client cho từng service. Giữ nguyên API query của supabase-js (.from().select()...)
// như backend cũ, nhưng hỗ trợ 2 chế độ:
//
//  1) LOCAL / DOCKER (mặc định): mỗi service có DATABASE RIÊNG trên PostgreSQL và
//     1 PostgREST riêng (DB_REST_URL). Service ký JWT ngắn hạn (role = DB_ROLE) bằng
//     DB_JWT_SECRET để PostgREST cho phép truy cập — service khác không có URL/secret
//     này nên không đọc được DB của service khác.
//  2) SUPABASE (production hiện tại): SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY. Mọi
//     bảng vẫn nằm chung 1 project Supabase -> ranh giới sở hữu dữ liệu chỉ được
//     đảm bảo ở tầng mã nguồn (mỗi service chỉ truy cập bảng của mình).
const jwt = require('jsonwebtoken');
const { PostgrestClient } = require('@supabase/postgrest-js');
const { fastFetch } = require('./network');

function createDb({ restUrl, jwtSecret, role, supabaseUrl, supabaseKey, schema = 'public' } = {}) {
  const mode = restUrl ? 'postgrest' : supabaseUrl && supabaseKey ? 'supabase' : 'none';
  const isConfigured = mode !== 'none';

  let cached = null; // { client, refreshAt }

  function getClient() {
    if (mode === 'none') {
      const err = new Error('Chưa cấu hình database (DB_REST_URL hoặc SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY)');
      err.status = 503;
      err.expose = true;
      err.code = 'DB_NOT_CONFIGURED';
      throw err;
    }
    const now = Date.now();
    if (cached && now < cached.refreshAt) return cached.client;

    if (mode === 'postgrest') {
      if (!jwtSecret || !role) throw new Error('Thiếu DB_JWT_SECRET hoặc DB_ROLE cho PostgREST');
      // Token 1 giờ, làm mới trước khi hết hạn 5 phút.
      const token = jwt.sign({ role }, jwtSecret, { algorithm: 'HS256', expiresIn: '1h' });
      const client = new PostgrestClient(restUrl, {
        schema,
        headers: { Authorization: `Bearer ${token}` },
        fetch: fastFetch, // DNS báo lỗi nhanh + timeout mỗi truy vấn
      });
      cached = { client, refreshAt: now + 55 * 60 * 1000 };
      return client;
    }

    // Supabase: dùng supabase-js như backend cũ.
    // eslint-disable-next-line global-require
    const { createClient } = require('@supabase/supabase-js');
    // eslint-disable-next-line global-require
    const WebSocket = require('ws');
    const client = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false },
      db: { schema },
      global: { fetch: fastFetch },
      realtime: { transport: WebSocket },
    });
    cached = { client, refreshAt: Number.POSITIVE_INFINITY };
    return client;
  }

  // Kiểm tra kết nối DB (dùng cho /health): select 1 dòng từ 1 bảng của service.
  async function ping(table, timeoutMs = 2000) {
    if (!isConfigured) return { ok: false, mode, error: 'not_configured' };
    try {
      const query = getClient().from(table).select('*', { head: true, count: 'exact' }).limit(1);
      const result = await Promise.race([
        query,
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs)),
      ]);
      if (result.error) {
        const unreachable = /fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|abort|timeout/i.test(result.error.message || '');
        return { ok: false, mode, error: unreachable ? 'unreachable' : 'query_failed' };
      }
      return { ok: true, mode };
    } catch (err) {
      return { ok: false, mode, error: err.message === 'timeout' ? 'timeout' : 'unreachable' };
    }
  }

  return { getClient, ping, isConfigured, mode };
}

// Đọc cấu hình DB từ biến môi trường chuẩn của mỗi service.
function createDbFromEnv(env = process.env) {
  return createDb({
    restUrl: (env.DB_REST_URL || '').trim(),
    jwtSecret: (env.DB_JWT_SECRET || '').trim(),
    role: (env.DB_ROLE || '').trim(),
    supabaseUrl: (env.SUPABASE_URL || '').trim(),
    supabaseKey: (env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
    schema: (env.DB_SCHEMA || 'public').trim(),
  });
}

module.exports = { createDb, createDbFromEnv };
