// Cấu hình chatbot-service (bot Lark + AI agent + góp ý/feedback).
require('dotenv').config({ quiet: true });

const jwtSecret = (process.env.JWT_SECRET || '').trim();
if (!jwtSecret) throw new Error('Thiếu JWT_SECRET');

module.exports = {
  serviceName: 'chatbot-service',
  port: Number(process.env.PORT || 4005),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret,
  internalToken: (process.env.INTERNAL_SERVICE_TOKEN || '').trim(),

  projectServiceUrl: (process.env.PROJECT_SERVICE_URL || 'http://localhost:4002').trim(),
  workflowServiceUrl: (process.env.WORKFLOW_SERVICE_URL || 'http://localhost:4003').trim(),
  identityServiceUrl: (process.env.IDENTITY_SERVICE_URL || 'http://localhost:4001').trim(),
  serviceTimeoutMs: Number(process.env.SERVICE_TIMEOUT_MS || 8000),
  serviceRetries: Number(process.env.SERVICE_RETRIES ?? 1),
  appUrl: (process.env.APP_URL || 'http://localhost:5173').trim(),
  // Tên hệ thống / công ty hiển thị trong tin nhắn (đổi thương hiệu demo: APP_NAME, COMPANY_NAME).
  appName: (process.env.APP_NAME || 'Miora QLDA').trim(),
  companyName: (process.env.COMPANY_NAME || 'Miora Beauty').trim(),

  // Lark webhook
  larkEncryptKey: (process.env.LARK_ENCRYPT_KEY || '').trim(),
  larkVerifyToken: (process.env.LARK_VERIFY_TOKEN || '').trim(),

  // LLM: groq | gemini | anthropic
  llmProvider: (process.env.LLM_PROVIDER || 'groq').trim().toLowerCase(),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),
  groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
  groqModel: (process.env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim(),
  anthropicApiKey: (process.env.ANTHROPIC_API_KEY || '').trim(),
  anthropicModel: (process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-6').trim(),
};
