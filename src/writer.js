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
  slang: { share: 30, punch: 25, vote: 15, more: 15, question: 15 },
  number: { punch: 35, vote: 25, more: 20, question: 20 },
  ifbought: { punch: 35, vote: 30, question: 20, share: 15 },
  followup: { punch: 60, vote: 40 },
  calendar: { wish: 35, share: 35, punch: 30 },
  answer: { share: 35, punch: 30, more: 20, wish: 15 },
  idea: { punch: 30, more: 25, share: 25, question: 20 },
  result: { punch: 50, wish: 30, vote: 20 },
};

function weightedPick(weights, rnd) {
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  let r = rnd() * total;
  for (const [k, w] of Object.entries(weights)) {
    r -= w;
    if (r <= 0) return k;
  }
  return Object.keys(weights)[0];
}

// learned — множители по реакциям подписчиков (stats.weightsBy(state, 'ending'))
export function pickEnding(rubric, recent = [], rnd = Math.random, learned = {}) {
  const weights = { ...(ENDING_WEIGHTS[rubric] || ENDING_WEIGHTS.default) };
  // Не повторяем концовку двух последних постов
  for (const e of recent.slice(-2)) if (Object.keys(weights).length > 2) delete weights[e];
  for (const k of Object.keys(weights)) weights[k] *= learned[k] || 1;
  return weightedPick(weights, rnd);
}

// Три разных захода для заголовков. В постах с цифрами первый всегда «цифрой».
export function pickHookTypes(mode, rnd = Math.random, learned = {}) {
  const pool = Object.fromEntries(Object.keys(HOOK_TYPES).filter((h) => h !== 'number').map((h) => [h, learned[h] || 1]));
  const out = mode === 'evergreen' ? [] : ['number'];
  while (out.length < 3) {
    const k = weightedPick(pool, rnd);
    out.push(k);
    delete pool[k];
  }
  return out;
}

export async function writePost({ llm, rubric, length, facts, newsAboutCoin = [], otherNews = [], news = [], mode = 'strict', ending = 'punch', hookTypes, timeHint, note = '', exempt = [], maxTries = 3, rnd = Math.random, learnedHooks = {} }) {
  const types = hookTypes || pickHookTypes(mode, rnd, learnedHooks);
  const original = buildUserPrompt({ rubric, length, facts, newsAboutCoin, otherNews, news, ending, hookTypes: types, timeHint, note });
  const allowed = allowedNumbers(facts, newsAboutCoin, news);
  const sources = [...newsAboutCoin, ...otherNews, ...news].map((x) => (typeof x === 'string' ? x : x.title || ''));
  const res = await runWithChecks({ llm, original, prompt: original, allowed, mode, length, ending, exempt, maxTries, sources });
  return { ...res, hookTypes: res.hookIdx.map((i) => types[i] || null), ending, exempt };
}

export async function shortenPost({ llm, original, hook, body, allowed, mode, ending, exempt = [], maxTries = 3 }) {
  const prompt = buildShortenPrompt(original, hook, body);
  const res = await runWithChecks({ llm, original: prompt, prompt, allowed, mode, length: 'short', ending, exempt, maxTries });
  if (!res.hooks.includes(hook)) res.hooks = [hook, ...res.hooks];
  return res;
}

async function runWithChecks({ llm, original, prompt, allowed, mode, length, ending, exempt, maxTries, sources = [] }) {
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
    const r = review(parsed, { allowed, mode, length, ending, exempt, sources });
    if (r.ok) return { hooks: r.hooks.slice(0, 3), hookIdx: r.hookIdx.slice(0, 3), body: r.body, cardTitle: r.cardTitle, original, allowed };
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
