// report-service KHÔNG đọc DB của service khác: dữ liệu dự án lấy từ project-service
// (đã ghép các bước từ workflow-service), danh bạ PIC lấy từ identity-service.
const { createServiceClient, createLogger } = require('@qlda/shared');
const config = require('./config');

const logger = createLogger(config.serviceName);

const project = createServiceClient({
  name: 'project-service',
  baseUrl: config.projectServiceUrl,
  timeoutMs: config.serviceTimeoutMs,
  retries: config.serviceRetries,
  internalToken: config.internalToken,
  logger,
});

const identity = createServiceClient({
  name: 'identity-service',
  baseUrl: config.identityServiceUrl,
  timeoutMs: config.serviceTimeoutMs,
  retries: config.serviceRetries,
  internalToken: config.internalToken,
  logger,
});

// [{ project, nodes }] — đầy đủ (không ẩn ghi chú) cho nhắc việc/báo cáo.
const listProjectsWithNodes = () => project.get('/internal/projects/with-nodes');
const getProjectDetail = (projectId) => project.get(`/internal/projects/${projectId}/detail`);
const listAllMembers = () => identity.get('/internal/members');
const getDeptLeaderMap = () => identity.get('/internal/members/dept-leaders');

module.exports = { project, identity, listProjectsWithNodes, getProjectDetail, listAllMembers, getDeptLeaderMap };
