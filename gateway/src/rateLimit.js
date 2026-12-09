// Rate limit đơn giản theo cửa sổ cố định 1 phút, khoá = IP + API (bộ nhớ tiến trình).
function createRateLimiter({ limit, windowMs = 60_000 }) {
  const hits = new Map(); // key -> { count, resetAt }
  return function check(key) {
    const now = Date.now();
    if (hits.size > 10_000) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    }
    const cur = hits.get(key);
    if (!cur || cur.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, remaining: limit - 1, retryAfterSec: 0 };
    }
    cur.count += 1;
    if (cur.count > limit) {
      return { allowed: false, remaining: 0, retryAfterSec: Math.ceil((cur.resetAt - now) / 1000) };
    }
    return { allowed: true, remaining: limit - cur.count, retryAfterSec: 0 };
  };
}

module.exports = { createRateLimiter };
