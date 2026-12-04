// Нейросеть: Gemini (бесплатный ключ из Google AI Studio) или Claude.

// Самая новая Flash пишет заметно живее. Запасные — предыдущая Flash и Flash-Lite.
// Google регулярно выключает старые модели (2.0 и 2.5 уже отвечают 404), поэтому если весь список
// не сработал, бот сам спрашивает у Google, какие Flash-модели сейчас есть, и пробует их.
// Свою модель можно задать переменной GEMINI_MODEL.
const GEMINI_MODELS = ['gemini-flash-latest', 'gemini-3.6-flash', 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite'];
let discovered = null;
// Модель, которая в этом запуске не уложилась во время, больше не ждём — сразу берём следующую
const slow = new Set();

const versionOf = (name) => (name.match(/(\d+(?:\.\d+)?)/) || [0, '0'])[1] * 1;
async function discoverModels(cfg) {
  if (discovered) return discovered;
  discovered = [];
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
      headers: { 'x-goog-api-key': cfg.geminiKey },
      signal: AbortSignal.timeout(15000),
    });
    const j = await res.json();
    discovered = (j.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => String(m.name).replace(/^models\//, ''))
      .filter((n) => /flash/.test(n) && !/(tts|image|live|audio|embed|native|robot|computer|banana|omni)/.test(n))
      .sort((a, b) => /lite/.test(a) - /lite/.test(b) || versionOf(b) - versionOf(a));
    console.log(`Gemini: доступные модели — ${discovered.slice(0, 8).join(', ') || 'нет'}`);
  } catch (e) {
    console.log(`Gemini: список моделей не получен (${e.message})`);
  }
  return discovered;
}
const CLAUDE_MODELS = ['claude-haiku-5-5', 'claude-haiku-4-5'];

async function post(url, headers, body, timeoutMs = 100000) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    // Таймаут или обрыв сети — как ошибка сервера: попробуем ещё раз или следующую модель
    return { status: 599, json: null, text: `сеть: ${e.name === 'TimeoutError' || e.name === 'AbortError' ? 'не ответил вовремя' : e.message}` };
  }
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

// Посту не нужно долгое «обдумывание»: оно только замедляет ответ (на первом запуске Gemini не уложился в 90 секунд).
// 2.5 — выключаем бюджетом 0, новые модели — уровнем low. Если модель не знает настройку, повторяем без неё.
function thinkingFor(model) {
  if (/2\.0|lite/.test(model)) return null;
  if (/2\.5/.test(model)) return { thinkingBudget: 0 };
  return { thinkingLevel: 'low' };
}

async function gemini(cfg, system, user) {
  const models = cfg.geminiModel ? [cfg.geminiModel, ...GEMINI_MODELS] : [...GEMINI_MODELS];
  const tried = new Set();
  let lastErr = '';
  let discoveredAdded = false;
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    if (tried.has(model) || (slow.has(model) && i < models.length - 1)) continue;
    tried.add(model);
    let thinking = thinkingFor(model);
    let temperature = true;
    let busy = 0;
    for (let attempt = 0; attempt < 3; attempt++) {
      const t0 = Date.now();
      const r = await post(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        { 'x-goog-api-key': cfg.geminiKey },
        {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: {
            ...(temperature ? { temperature: 0.9 } : {}),
            maxOutputTokens: 8192,
            responseMimeType: 'application/json',
            ...(thinking ? { thinkingConfig: thinking } : {}),
          },
        },
        cfg.llmTimeoutMs ?? 75000,
      );
      if (r.status === 400 && thinking && /think/i.test(r.text)) {
        thinking = null;
        attempt--;
        continue;
      }
      if (r.status === 400 && temperature && /temperature/i.test(r.text)) {
        temperature = false;
        attempt--;
        continue;
      }
      if (r.status === 599) {
        lastErr = `${model}: ${r.text}`;
        slow.add(model);
        console.log(`Gemini ${model}: ${r.text}`);
        break; // модель не уложилась во время — берём следующую
      }
      console.log(`Gemini ${model}${thinking ? ` ${JSON.stringify(thinking)}` : ''}: ответ ${r.status} за ${((Date.now() - t0) / 1000).toFixed(1)} с`);
      if (r.status === 200) {
        const parts = r.json?.candidates?.[0]?.content?.parts || [];
        const out = parts.filter((p) => !p.thought).map((p) => p.text || '').join('');
        if (out.trim()) return out;
        lastErr = `пустой ответ (${r.json?.candidates?.[0]?.finishReason || 'нет причины'})`;
        break;
      }
      lastErr = `${model}: HTTP ${r.status} ${r.json?.error?.message || r.text.slice(0, 200)}`;
      if (r.status === 404 || r.status === 400) break; // модели нет — пробуем следующую
      // Перегружена (503) или лимит (429): одна короткая пауза и повтор, потом — следующая модель
      if (r.status === 429 || r.status >= 500) {
        if (++busy >= 2) break;
        await sleep(cfg.retryDelayMs ?? 6000);
        continue;
      }
      throw new Error(lastErr);
    }
    // Список кончился — спрашиваем у Google, какие модели есть сейчас
    if (i === models.length - 1 && !discoveredAdded && !cfg.geminiModelOnly) {
      discoveredAdded = true;
      for (const m of await discoverModels(cfg)) if (!tried.has(m)) models.push(m);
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
