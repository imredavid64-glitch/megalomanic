/**
 * Providers offered in the wizard. `id` is the OmniRoute provider id (verified against
 * OmniRoute 3.8's registry). Nothing here is a credential — users paste their own keys.
 * `free` means the vendor advertises a free tier; limits change, so the UI says "may".
 */
export const PROVIDERS = [
  { id: 'anthropic', name: 'Anthropic (Claude)', keyUrl: 'https://console.anthropic.com/settings/keys', hint: 'sk-ant-…', prefer: [/sonnet/i, /opus/i, /haiku/i] },
  { id: 'openai', name: 'OpenAI', keyUrl: 'https://platform.openai.com/api-keys', hint: 'sk-…', prefer: [/gpt-5/i, /gpt-4\.1/i, /gpt-4o(?!-mini)/i] },
  { id: 'gemini', name: 'Google Gemini', keyUrl: 'https://aistudio.google.com/apikey', hint: 'AIza…', free: true, prefer: [/2\.5-pro/i, /pro/i, /flash/i] },
  { id: 'openrouter', name: 'OpenRouter', keyUrl: 'https://openrouter.ai/keys', hint: 'sk-or-…', free: true, prefer: [/claude.*sonnet/i, /qwen.*coder/i, /:free/i] },
  { id: 'groq', name: 'Groq', keyUrl: 'https://console.groq.com/keys', hint: 'gsk_…', free: true, prefer: [/70b/i, /qwen/i, /llama/i] },
  { id: 'deepseek', name: 'DeepSeek', keyUrl: 'https://platform.deepseek.com/api_keys', hint: 'sk-…', prefer: [/chat/i, /v3/i] },
  { id: 'xai', name: 'xAI (Grok)', keyUrl: 'https://console.x.ai', hint: 'xai-…', prefer: [/grok-4/i, /grok/i] },
  { id: 'mistral', name: 'Mistral', keyUrl: 'https://console.mistral.ai/api-keys', hint: '', prefer: [/codestral/i, /large/i] },
  { id: 'together', name: 'Together AI', keyUrl: 'https://api.together.ai/settings/api-keys', hint: '', prefer: [/qwen.*coder/i, /qwen/i] },
  { id: 'fireworks', name: 'Fireworks AI', keyUrl: 'https://fireworks.ai/account/api-keys', hint: 'fw_…', prefer: [/qwen/i] },
  { id: 'cerebras', name: 'Cerebras', keyUrl: 'https://cloud.cerebras.ai', hint: 'csk-…', free: true, prefer: [/qwen/i, /llama/i] },
  { id: 'nvidia', name: 'NVIDIA NIM', keyUrl: 'https://build.nvidia.com', hint: 'nvapi-…', free: true, prefer: [/qwen/i, /llama/i] },
  { id: 'perplexity', name: 'Perplexity', keyUrl: 'https://www.perplexity.ai/settings/api', hint: 'pplx-…', prefer: [/sonar/i] },
  { id: 'cohere', name: 'Cohere', keyUrl: 'https://dashboard.cohere.com/api-keys', hint: '', prefer: [/command-a/i, /command/i] },
  { id: 'siliconflow', name: 'SiliconFlow', keyUrl: 'https://cloud.siliconflow.com/account/ak', hint: 'sk-…', prefer: [/qwen/i, /deepseek/i] },
  { id: 'moonshot', name: 'Moonshot (Kimi)', keyUrl: 'https://platform.moonshot.ai/console/api-keys', hint: 'sk-…', prefer: [/kimi/i] },
  { id: 'zai', name: 'Z.ai (GLM)', keyUrl: 'https://z.ai/manage-apikey/apikey-list', hint: '', prefer: [/glm/i] },
  { id: 'alibaba', name: 'Alibaba Cloud (Qwen)', keyUrl: 'https://www.alibabacloud.com/help/en/model-studio/get-api-key', hint: 'sk-…', prefer: [/qwen.*coder/i, /qwen.*max/i, /qwen/i] },
];

export const PROVIDER_IDS = new Set(PROVIDERS.map((p) => p.id));

export function publicCatalog() {
  return PROVIDERS.map(({ prefer, ...rest }) => rest);
}

/** Validate what the UI sends before it is forwarded anywhere. */
export function sanitizeProviderInput(list) {
  if (!Array.isArray(list)) throw new Error('providers must be a list');
  const seen = new Set();
  const out = [];
  for (const item of list.slice(0, 40)) {
    const id = String(item?.id ?? '');
    const apiKey = String(item?.apiKey ?? '').trim();
    if (!PROVIDER_IDS.has(id)) throw new Error(`Unknown provider: ${id}`);
    if (!apiKey) continue;
    if (apiKey.length < 8 || apiKey.length > 600 || /\s/.test(apiKey)) {
      throw new Error(`The key for ${id} doesn't look right (spaces or wrong length).`);
    }
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, apiKey });
  }
  return out;
}

/** From the gateway's live model list, pick one sensible default per provider. */
export function suggestModels(allModelIds, providerIds) {
  const out = [];
  for (const pid of providerIds) {
    const def = PROVIDERS.find((p) => p.id === pid);
    const mine = allModelIds.filter((m) => m.startsWith(`${pid}/`));
    if (!mine.length) continue;
    let pick = null;
    for (const re of def?.prefer || []) {
      pick = mine.find((m) => re.test(m));
      if (pick) break;
    }
    out.push(pick || mine[0]);
  }
  return out;
}
