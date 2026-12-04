// Пишем пост через нейросеть с проверками и повторными попытками.
import { SYSTEM, buildUserPrompt, buildFixPrompt, buildShortenPrompt, HOOK_TYPES } from './prompts.js';
import { parseLlmJson, review, allowedNumbers } from './quality.js';
import { escapeHtml } from './format.js';

// Веса концовок по рубрикам: чередуем, чтобы посты не звучали одинаково
const ENDING_WEIGHTS = {
  default: { punch: 30, vote: 18, more: 14, share: 10, wish: 14, question: 14 },
  market: { punch: 25, wish: 25, vote: 20, question: 15, more: 15 },
  heatmap: { wish: 35, punch: 30, vote: 20, more: 15 },
  news: { punch: 30, more: 25, vote: 20, question: 15, share: 10 },
  plain: { share: 35, punch: 25, more: 15, question: 10, wish: 10, vote: 5 },
  scam: { share: 45, punch: 30, question: 15, more: 10 },
  alert: { punch: 65, vote: 25, more: 10 },
  ath: { punch: 55, vote: 30, more: 15 },
};

export function pickEnding(rubric, recent = [], rnd = Math.random) {
  const weights = { ...(ENDING_WEIGHTS[rubric] || ENDING_WEIGHTS.default) };
  // Не повторяем концовку двух последних постов
  for (const e of recent.slice(-2)) if (Object.keys(weights).length > 2) delete weights[e];
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  let r = rnd() * total;
  for (const [k, w] of Object.entries(weights)) {
    r -= w;
    if (r <= 0) return k;
  }
  return Object.keys(weights)[0];
}

export function pickHookTypes(mode, rnd = Math.random) {
  const pool = Object.keys(HOOK_TYPES).filter((h) => h !== 'number');
  const shuffled = pool.sort(() => rnd() - 0.5);
  return mode === 'evergreen' ? shuffled.slice(0, 3) : ['number', ...shuffled.slice(0, 2)];
}

export async function writePost({ llm, rubric, length, facts, newsAboutCoin = [], otherNews = [], news = [], mode = 'strict', ending = 'punch', hookTypes, timeHint, maxTries = 3 }) {
  const original = buildUserPrompt({ rubric, length, facts, newsAboutCoin, otherNews, news, ending, hookTypes: hookTypes || pickHookTypes(mode), timeHint });
  const allowed = allowedNumbers(facts, newsAboutCoin, news);
  const res = await runWithChecks({ llm, original, prompt: original, allowed, mode, length, ending, maxTries });
  return { ...res, ending };
}

export async function shortenPost({ llm, original, hook, body, allowed, mode, ending, maxTries = 3 }) {
  const prompt = buildShortenPrompt(original, hook, body);
  const res = await runWithChecks({ llm, original: prompt, prompt, allowed, mode, length: 'short', ending, maxTries });
  if (!res.hooks.includes(hook)) res.hooks = [hook, ...res.hooks];
  return res;
}

async function runWithChecks({ llm, original, prompt, allowed, mode, length, ending, maxTries }) {
  let problems = [];
  for (let i = 0; i < maxTries; i++) {
    const raw = await llm(SYSTEM, prompt);
    let parsed;
    try {
      parsed = parseLlmJson(raw);
    } catch {
      problems = ['ответ не в формате JSON {"hooks": [...], "cardTitle": "...", "body": "..."}'];
      prompt = buildFixPrompt(original, String(raw).slice(0, 2000), problems);
      continue;
    }
    const r = review(parsed, { allowed, mode, length, ending });
    if (r.ok) return { hooks: r.hooks.slice(0, 3), body: r.body, cardTitle: r.cardTitle, original, allowed };
    problems = r.problems;
    prompt = buildFixPrompt(original, JSON.stringify(parsed, null, 1), problems);
  }
  throw new Error(`текст не прошёл проверку: ${problems.slice(0, 3).join('; ')}`);
}

export function toCaption(hook, body) {
  return `<b>${escapeHtml(hook)}</b>\n\n${escapeHtml(body)}`;
}

// Запасной текст для молний и рекордов, если нейросеть недоступна: только цифры из данных.
export function fallbackText(rubric, facts) {
  if (rubric === 'alert') {
    const up = !String(facts['изменение за последний час']).startsWith('−');
    return {
      hooks: [`${facts['изменение за последний час']} за час: ${facts['монета']} ${up ? 'рванул вверх' : 'резко просел'}`],
      body: `Цена сейчас ${facts['цена сейчас']}, за сутки ${facts['изменение за 24 часа']}.\n\nПричину в первые минуты не знает никто. Следим дальше.`,
    };
  }
  if (rubric === 'ath') {
    return {
      hooks: [`${facts['монета']}: новый рекорд, ${facts['новый исторический максимум цены']}`],
      body: `Дороже монета не стоила никогда. За неделю ${facts['за 7 дней']}, за сутки ${facts['за 24 часа']}.`,
    };
  }
  return null;
}
