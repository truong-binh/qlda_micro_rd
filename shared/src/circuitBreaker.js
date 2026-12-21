// Circuit Breaker (ngắt mạch) cho lời gọi tới 1 service đích.
//
// Vấn đề: service đích TREO (không trả lời) thì mỗi lời gọi giữ kết nối tới hết
// timeout (5–15s) rồi mới báo lỗi; người dùng chờ lâu và request dồn ứ ở bên gọi.
//
// Ba trạng thái:
//   CLOSED    : gọi bình thường, đếm lỗi KẾT NỐI / TIMEOUT liên tiếp. Đủ
//               `failureThreshold` lần -> OPEN.
//   OPEN      : từ chối NGAY, không gọi service đích. Cứ mỗi `openMs` kiểm tra lại:
//               - có `probe` (gọi /health của service đích, timeout ngắn): trả lời
//                 được -> HALF_OPEN; không -> vẫn OPEN, chờ lượt kiểm tra sau.
//               - không có `probe`: hết `openMs` thì sang HALF_OPEN.
//   HALF_OPEN : cho đúng 1 lời gọi thật đi qua. Thành công -> CLOSED; lỗi -> OPEN.
//               Lời gọi khác bị từ chối trong lúc chờ (tối đa `trialTimeoutMs`).
//
// Chỉ lỗi tầng vận chuyển (không kết nối được, hết thời gian chờ) mới được đếm.
// Service đích trả về HTTP (kể cả 4xx/5xx) nghĩa là nó vẫn sống: tính là thành công.
// Nhờ vậy lỗi 503 "dây chuyền" (vd project-service trả 503 vì workflow-service chết)
// không làm ngắt mạch tới project-service; các API khác của nó vẫn dùng được.
const STATES = Object.freeze({ CLOSED: 'CLOSED', OPEN: 'OPEN', HALF_OPEN: 'HALF_OPEN' });

const envNumber = (name, fallback) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

function circuitDefaults() {
  return {
    enabled: String(process.env.CIRCUIT_BREAKER_ENABLED ?? 'true').toLowerCase() !== 'false',
    failureThreshold: envNumber('CIRCUIT_FAILURE_THRESHOLD', 5),
    openMs: envNumber('CIRCUIT_OPEN_MS', 1000),
    probeTimeoutMs: envNumber('CIRCUIT_PROBE_TIMEOUT_MS', 1000),
  };
}

class CircuitBreaker {
  /**
   * @param {object} opts
   * @param {string} opts.name tên service đích (log, /health, thông báo lỗi)
   * @param {number} [opts.failureThreshold] số lỗi liên tiếp để ngắt mạch
   * @param {number} [opts.openMs] chu kỳ kiểm tra lại khi đang OPEN
   * @param {number} [opts.trialTimeoutMs] thời gian tối đa chờ lời gọi thử (HALF_OPEN)
   * @param {() => Promise<boolean>} [opts.probe] kiểm tra service đích còn sống
   * @param {object} [opts.logger]
   * @param {() => number} [opts.now] đồng hồ (để unit test)
   */
  constructor({ name, failureThreshold, openMs, trialTimeoutMs, probe, logger, now } = {}) {
    const d = circuitDefaults();
    this.name = name;
    this.failureThreshold = Math.max(1, Number(failureThreshold) || d.failureThreshold);
    this.openMs = Math.max(1, Number(openMs) || d.openMs);
    this.trialTimeoutMs = Math.max(this.openMs, Number(trialTimeoutMs) || 0);
    this.probe = probe || null;
    this.logger = logger;
    this.now = now || Date.now;
    this.state = STATES.CLOSED;
    this.failures = 0;
    this.openedAt = 0;
    this.trialStartedAt = 0;
    this.probeTimer = null;
    this.rejected = 0; // số lời gọi bị từ chối ngay (tích luỹ)
    this.timesOpened = 0;
  }

  // true = được phép gọi service đích; false = từ chối ngay.
  allowRequest() {
    const now = this.now();
    if (this.state === STATES.CLOSED) return true;
    if (this.state === STATES.OPEN) {
      if (this.probe || now - this.openedAt < this.openMs) {
        this.rejected += 1;
        return false;
      }
      this.#halfOpen('hết thời gian chờ');
    }
    // HALF_OPEN: chỉ 1 lời gọi thử tại một thời điểm.
    if (this.trialStartedAt && now - this.trialStartedAt < this.trialTimeoutMs) {
      this.rejected += 1;
      return false;
    }
    this.trialStartedAt = now; // lời gọi thử trước (nếu có) không báo kết quả -> cho thử lại
    return true;
  }

  // Service đích đã trả lời (bất kể mã HTTP).
  onSuccess() {
    if (this.state !== STATES.CLOSED) {
      this.logger?.info(`[circuit] ${this.name}: CLOSED, service đích phản hồi bình thường`);
    }
    this.state = STATES.CLOSED;
    this.failures = 0;
    this.trialStartedAt = 0;
  }

  // Không kết nối được / hết thời gian chờ.
  onFailure() {
    if (this.state === STATES.HALF_OPEN) return this.#open('lời gọi thử thất bại');
    if (this.state === STATES.OPEN) return undefined; // lời gọi cũ còn treo, trả về muộn
    this.failures += 1;
    if (this.failures >= this.failureThreshold) return this.#open(`${this.failures} lỗi liên tiếp`);
    return undefined;
  }

  // Số giây nên chờ trước khi thử lại (header Retry-After).
  retryAfterSec() {
    if (this.state === STATES.CLOSED) return 0;
    return Math.max(1, Math.ceil(this.openMs / 1000));
  }

  snapshot() {
    return {
      target: this.name,
      state: this.state,
      consecutiveFailures: this.failures,
      failureThreshold: this.failureThreshold,
      openedAt: this.openedAt ? new Date(this.openedAt).toISOString() : null,
      timesOpened: this.timesOpened,
      rejected: this.rejected,
    };
  }

  #open(reason) {
    this.state = STATES.OPEN;
    this.openedAt = this.now();
    this.trialStartedAt = 0;
    this.timesOpened += 1;
    this.logger?.warn(`[circuit] ${this.name}: OPEN (${reason}), từ chối ngay các lời gọi tiếp theo`, {
      target: this.name,
      failures: this.failures,
    });
    this.#scheduleProbe();
  }

  #halfOpen(reason) {
    this.state = STATES.HALF_OPEN;
    this.trialStartedAt = 0;
    this.logger?.info(`[circuit] ${this.name}: HALF_OPEN (${reason}), cho 1 lời gọi thử`);
  }

  #scheduleProbe() {
    if (!this.probe || this.probeTimer) return;
    this.probeTimer = setTimeout(async () => {
      this.probeTimer = null;
      if (this.state !== STATES.OPEN) return;
      let alive = false;
      try {
        alive = await this.probe();
      } catch {
        alive = false;
      }
      if (this.state !== STATES.OPEN) return;
      if (alive) this.#halfOpen('/health của service đích đã trả lời');
      else this.#scheduleProbe();
    }, this.openMs);
    this.probeTimer.unref?.(); // không giữ tiến trình sống chỉ vì bộ hẹn giờ này
  }
}

// Mỗi tiến trình giữ 1 breaker cho mỗi khoá (thường là "tên service|URL"). Các client
// cùng gọi một service (vd workflow-service có 2 client tới identity-service) dùng
// chung, vì lỗi của client nào cũng cho biết service đích đang có vấn đề.
const registry = new Map();

function getCircuitBreaker(key, opts) {
  let cb = registry.get(key);
  if (!cb) {
    cb = new CircuitBreaker(opts);
    registry.set(key, cb);
  }
  return cb;
}

function listCircuitBreakers() {
  return [...registry.values()].map((cb) => cb.snapshot());
}

module.exports = {
  CircuitBreaker,
  CIRCUIT_STATES: STATES,
  circuitDefaults,
  getCircuitBreaker,
  listCircuitBreakers,
};
