// Нейросеть: Gemini (бесплатный ключ из Google AI Studio) или Claude.

const GEMINI_MODELS = ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.0-flash'];
const CLAUDE_MODELS = ['claude-haiku-5-5', 'claude-haiku-4-5'];

async function post(url, headers, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90000),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json, text };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function gemini(cfg, system, user) {
  const models = cfg.geminiModel ? [cfg.geminiModel] : GEMINI_MODELS;
  let lastErr = '';
  for (const model of models) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await post(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        { 'x-goog-api-key': cfg.geminiKey },
        {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: { temperature: 0.9, maxOutputTokens: 8192, responseMimeType: 'application/json' },
        },
      );
      if (r.status === 200) {
        const parts = r.json?.candidates?.[0]?.content?.parts || [];
        const out = parts.filter((p) => !p.thought).map((p) => p.text || '').join('');
        if (out.trim()) return out;
        lastErr = `пустой ответ (${r.json?.candidates?.[0]?.finishReason || 'нет причины'})`;
        break;
      }
      lastErr = `${model}: HTTP ${r.status} ${r.json?.error?.message || r.text.slice(0, 200)}`;
      if (r.status === 404 || r.status === 400) break; // модели нет — пробуем следующую
      if (r.status === 429 || r.status >= 500) {
        await sleep(8000 * (attempt + 1));
        continue;
      }
      throw new Error(lastErr);
    }
  }
  throw new Error(`Gemini не ответил: ${lastErr}`);
}

async function claude(cfg, system, user) {
  const models = cfg.claudeModel ? [cfg.claudeModel] : CLAUDE_MODELS;
  let lastErr = '';
  for (const model of models) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await post(
        'https://api.anthropic.com/v1/messages',
        { 'x-api-key': cfg.anthropicKey, 'anthropic-version': '2023-06-01' },
        { model, max_tokens: 2000, temperature: 0.9, system, messages: [{ role: 'user', content: user }] },
      );
      if (r.status === 200) return (r.json?.content || []).map((b) => b.text || '').join('');
      lastErr = `${model}: HTTP ${r.status} ${r.json?.error?.message || r.text.slice(0, 200)}`;
      if (r.status === 404 || (r.status === 400 && /model/i.test(lastErr))) break;
      if (r.status === 429 || r.status === 529 || r.status >= 500) {
        await sleep(8000 * (attempt + 1));
        continue;
      }
      throw new Error(lastErr);
    }
  }
  throw new Error(`Claude не ответил: ${lastErr}`);
}

export function makeLlm(cfg) {
  if (cfg.llmProvider === 'claude') return (system, user) => claude(cfg, system, user);
  return (system, user) => gemini(cfg, system, user);
}
