// Chọn nhà cung cấp LLM cho chatbot theo env LLM_PROVIDER (groq | gemini | anthropic).
const { llmProvider } = require('../config');
const groq = require('./groqAgent');
const gemini = require('./geminiAgent');
const anthropic = require('./anthropicAgent');

const provider =
  llmProvider === 'gemini' ? gemini : llmProvider === 'anthropic' ? anthropic : groq;

const { getTemplateNodes } = require('../clients');

// Nạp quy trình mẫu từ workflow-service vào ctx (system prompt cần bảng các bước).
// workflow-service lỗi -> vẫn trả lời được, chỉ thiếu bảng quy trình trong prompt.
async function runAgent(userText, history, ctx) {
  let workflowNodes = [];
  try {
    workflowNodes = await getTemplateNodes();
  } catch (err) {
    console.warn('[agent] không lấy được quy trình mẫu:', err.message);
  }
  return provider.runAgent(userText, history, { ...ctx, workflowNodes });
}
const isLlmConfigured =
  llmProvider === 'gemini'
    ? gemini.isGeminiConfigured
    : llmProvider === 'anthropic'
      ? anthropic.isAnthropicConfigured
      : groq.isGroqConfigured;

module.exports = { runAgent, isLlmConfigured, provider: llmProvider };
