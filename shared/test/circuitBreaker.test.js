// Unit test Circuit Breaker: chuyển trạng thái CLOSED -> OPEN -> HALF_OPEN -> CLOSED/OPEN.
// Dùng đồng hồ giả (now) để kiểm tra thời gian, không phải chờ thật.
const test = require('node:test');
const assert = require('node:assert/strict');
const { CircuitBreaker, CIRCUIT_STATES: S } = require('../src/circuitBreaker');

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms) => (t += ms) };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('CBR-U01 đủ ngưỡng lỗi LIÊN TIẾP mới ngắt mạch; 1 lần thành công xoá bộ đếm', () => {
  const c = clock();
  const cb = new CircuitBreaker({ name: 'svc', failureThreshold: 3, openMs: 1000, now: c.now });
  cb.onFailure();
  cb.onFailure();
  cb.onSuccess(); // chưa đủ 3 lỗi liên tiếp
  cb.onFailure();
  cb.onFailure();
  assert.equal(cb.state, S.CLOSED);
  assert.equal(cb.allowRequest(), true);
  cb.onFailure(); // lỗi thứ 3 liên tiếp
  assert.equal(cb.state, S.OPEN);
  assert.equal(cb.snapshot().timesOpened, 1);
});

test('CBR-U02 OPEN từ chối ngay; hết openMs -> HALF_OPEN cho đúng 1 lời gọi thử; thử thành công -> CLOSED', () => {
  const c = clock();
  const cb = new CircuitBreaker({ name: 'svc', failureThreshold: 1, openMs: 1000, trialTimeoutMs: 5000, now: c.now });
  cb.onFailure();
  assert.equal(cb.allowRequest(), false);
  c.advance(999);
  assert.equal(cb.allowRequest(), false);
  assert.equal(cb.snapshot().rejected, 2);
  c.advance(1);
  assert.equal(cb.allowRequest(), true, 'lời gọi thử được đi qua');
  assert.equal(cb.state, S.HALF_OPEN);
  assert.equal(cb.allowRequest(), false, 'lời gọi thứ 2 trong lúc đang thử bị từ chối');
  cb.onSuccess();
  assert.equal(cb.state, S.CLOSED);
  assert.equal(cb.allowRequest(), true);
});

test('CBR-U03 HALF_OPEN: lời gọi thử thất bại -> OPEN lại; lời gọi thử bị "mất" quá trialTimeoutMs -> cho thử lại', () => {
  const c = clock();
  const cb = new CircuitBreaker({ name: 'svc', failureThreshold: 1, openMs: 1000, trialTimeoutMs: 3000, now: c.now });
  cb.onFailure();
  c.advance(1000);
  assert.equal(cb.allowRequest(), true);
  cb.onFailure();
  assert.equal(cb.state, S.OPEN);
  assert.equal(cb.snapshot().timesOpened, 2);
  c.advance(1000);
  assert.equal(cb.allowRequest(), true); // thử lần 2, không bao giờ báo kết quả
  c.advance(2999);
  assert.equal(cb.allowRequest(), false);
  c.advance(1);
  assert.equal(cb.allowRequest(), true, 'quá trialTimeoutMs -> cho lời gọi thử mới');
});

test('CBR-U04 có probe: OPEN giữ nguyên khi /health chưa trả lời; probe thành công -> HALF_OPEN', async () => {
  let alive = false;
  let probes = 0;
  const cb = new CircuitBreaker({
    name: 'svc',
    failureThreshold: 1,
    openMs: 30,
    probe: async () => {
      probes += 1;
      if (!alive) throw new Error('ECONNREFUSED');
      return true;
    },
  });
  cb.onFailure();
  await sleep(120);
  assert.equal(cb.state, S.OPEN, 'service chưa sống -> vẫn OPEN');
  assert.ok(probes >= 2, `phải kiểm tra lại định kỳ (đã kiểm tra ${probes} lần)`);
  assert.equal(cb.allowRequest(), false, 'có probe thì không cho lời gọi thật đi thử');
  alive = true;
  await sleep(80);
  assert.equal(cb.state, S.HALF_OPEN);
  assert.equal(cb.allowRequest(), true);
  cb.onSuccess();
  assert.equal(cb.state, S.CLOSED);
});

test('CBR-U05 lời gọi cũ còn treo trả lỗi muộn khi mạch đã OPEN: không làm sai trạng thái', () => {
  const c = clock();
  const cb = new CircuitBreaker({ name: 'svc', failureThreshold: 2, openMs: 1000, now: c.now });
  cb.onFailure();
  cb.onFailure();
  const openedAt = cb.openedAt;
  c.advance(500);
  cb.onFailure(); // lỗi muộn
  assert.equal(cb.state, S.OPEN);
  assert.equal(cb.openedAt, openedAt, 'không kéo dài thời gian mở mạch');
});
