// Gọi các service khác thay cho truy cập DB trực tiếp của backend cũ.
const { createServiceClient, createLogger } = require('@qlda/shared');
const config = require('./config');

const logger = createLogger(config.serviceName);
const common = {
  timeoutMs: config.serviceTimeoutMs,
  retries: config.serviceRetries,
  internalToken: config.internalToken,
  logger,
};

const project = createServiceClient({ name: 'project-service', baseUrl: config.projectServiceUrl, ...common });
const workflow = createServiceClient({ name: 'workflow-service', baseUrl: config.workflowServiceUrl, ...common });
const identity = createServiceClient({ name: 'identity-service', baseUrl: config.identityServiceUrl, ...common });

const notFoundToNull = (err) => {
  if (err.status === 404) return null;
  throw err;
};

// ----- project-service -----
const listProjects = () => project.get('/internal/projects');
const listProjectsWithNodes = () => project.get('/internal/projects/with-nodes');
const getProjectDetail = (projectId) => project.get(`/internal/projects/${projectId}/detail`);

// ----- workflow-service -----
const getProjectNode = (projectId, nodeId) =>
  workflow.get(`/internal/projects/${projectId}/nodes/${encodeURIComponent(nodeId)}`).catch(notFoundToNull);
// PATCH không idempotent (có hệ quả mở khoá bước sau) -> KHÔNG retry tự động.
const patchNodeAsChatbot = (projectId, nodeId, payload) =>
  workflow.patch(`/internal/projects/${projectId}/nodes/${encodeURIComponent(nodeId)}`, payload, {
    headers: { 'X-Change-Source': 'chatbot' },
  });

let templateCache = { at: 0, nodes: null };
async function getTemplateNodes() {
  if (templateCache.nodes && Date.now() - templateCache.at < 10 * 60 * 1000) return templateCache.nodes;
  const t = await workflow.get('/internal/workflow/template');
  templateCache = { at: Date.now(), nodes: t.nodes || [] };
  return templateCache.nodes;
}

// ----- identity-service -----
const getMemberByOpenId = (openId) =>
  identity.get('/internal/members/lookup', { query: { open_id: openId } }).catch(notFoundToNull);
const getMemberByEmail = (email) =>
  identity.get('/internal/members/lookup', { query: { email } }).catch(notFoundToNull);
const findMemberByName = (name) =>
  identity.get('/internal/members/lookup', { query: { name } }).catch(notFoundToNull);
const listAllMembers = () => identity.get('/internal/members');
const syncMember = (row) => identity.post('/internal/members/sync', row, { idempotent: true });
const issueLoginCodeForOpenId = (openId) => identity.post('/internal/login-codes/lark', { open_id: openId });

module.exports = {
  project,
  workflow,
  identity,
  listProjects,
  listProjectsWithNodes,
  getProjectDetail,
  getProjectNode,
  patchNodeAsChatbot,
  getTemplateNodes,
  getMemberByOpenId,
  getMemberByEmail,
  findMemberByName,
  listAllMembers,
  syncMember,
  issueLoginCodeForOpenId,
};
