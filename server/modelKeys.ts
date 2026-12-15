// Bind environment credentials to explicit service URLs, including their API prefix.
const providers = new Map([
  ["https://api.siliconflow.cn/v1", "SILICONFLOW_API_KEY"],
  ["https://dashscope.aliyuncs.com/compatible-mode/v1", "DASHSCOPE_API_KEY"],
  ["https://ark.cn-beijing.volces.com/api/v3", "ARK_API_KEY"],
  ["https://openrouter.ai/api/v1", "OPENROUTER_API_KEY"],
  ["https://generativelanguage.googleapis.com/v1beta/openai", "GEMINI_API_KEY"],
  ["https://api.openai.com/v1", "OPENAI_API_KEY"],
]);

export function resolveEnvApiKey(base: string, env: Record<string, string>) {
  const key = providers.get(base);
  if (!key) return "";
  if (env[key]) return env[key];
  return env.ALTERA_API_BASE_URL?.replace(/\/+$/, "") === base ? env.ALTERA_API_KEY || "" : "";
}
