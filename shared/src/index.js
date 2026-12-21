// Điểm xuất của thư viện dùng chung @qlda/shared.
module.exports = {
  ...require('./errors'),
  ...require('./auth'),
  ...require('./validate'),
  ...require('./requestContext'),
  ...require('./logger'),
  ...require('./httpClient'),
  ...require('./circuitBreaker'),
  ...require('./db'),
  ...require('./createApp'),
  ...require('./idempotency'),
  ...require('./network'),
  asyncHandler: (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next),
  datePlanner: require('./datePlanner'),
  pic: require('./pic'),
};
