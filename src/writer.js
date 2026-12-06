// Пишем пост через нейросеть с проверками и повторными попытками.
import { SYSTEM, buildUserPrompt, buildFixPrompt, buildShortenPrompt, HOOK_TYPES } from './prompts.js';
import { parseLlmJson, review, allowedNumbers } from './quality.js';
import { escapeHtml } from './format.js';

// Веса концовок по рубрикам: чередуем, чтобы посты не звучали одинаково
// Концовки. «Пожелание» убрано: оно давало «заваривай кофе» — сразу видно нейросеть.
// Чаще всего пост просто заканчивается фактом (plain); голосование реакциями — примерно в каждом пятом посте.
const ENDING_WEIGHTS = {
  default: { plain: 40, punch: 25, vote: 15, more: 10, share: 10 },
  market: { plain: 40, punch: 25, vote: 20, more: 15 },
  heatmap: { plain: 45, punch: 30, vote: 15, more: 10 },
  news: { plain: 35, punch: 30, more: 20, vote: 10, share: 5 },
  plain: { share: 35, plain: 30, punch: 25, more: 10 },
  scam: { share: 45, plain: 30, punch: 25 },
  alert: { plain: 55, punch: 35, vote: 10 },
  ath: { plain: 45, punch: 35, vote: 20 },
  slang: { share: 35, plain: 30, punch: 20, more: 15 },
  number: { plain: 35, punch: 35, vote: 20, more: 10 },
  ifbought: { plain: 30, punch: 30, vote: 25, share: 15 },
  followup: { plain: 50, punch: 35, vote: 15 },
  sequel: { plain: 50, punch: 30, more: 20 },
  chart: { plain: 55, punch: 25, more: 20 },
  calendar: { share: 45, plain: 35, punch: 20 },
  answer: { share: 35, plain: 35, punch: 20, more: 10 },
  idea: { plain: 35, punch: 30, more: 20, share: 15 },
  result: { plain: 50, punch: 35, vote: 15 },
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
  // последняя концовка не повторяется никогда, предпоследняя — если есть из чего выбрать
  const [prev2, prev1] = [recent.at(-2), recent.at(-1)];
  if (prev1 && Object.keys(weights).length > 1) delete weights[prev1];
  if (prev2 && Object.keys(weights).length > 2) delete weights[prev2];
  for (const k of Object.keys(weights)) weights[k] *= learned[k] || 1;
  return weightedPick(weights, rnd);
}

// Три разных захода для заголовков. В постах с цифрами первый всегда «цифрой».
// allowNumber=false — последние заголовки канала уже начинались с цифры, нужен другой заход
export function pickHookTypes(mode, rnd = Math.random, learned = {}, { allowNumber = true } = {}) {
  const pool = Object.fromEntries(Object.keys(HOOK_TYPES).filter((h) => h !== 'number').map((h) => [h, learned[h] || 1]));
  // «Цифра первым словом» — не всегда первым вариантом, иначе вся лента начинается с процентов
  const out = [];
  if (mode !== 'evergreen' && allowNumber && rnd() < 0.4) out.push('number');
  while (out.length < 3) {
    const k = weightedPick(pool, rnd);
    out.push(k);
    delete pool[k];
  }
  return out;
}

export async function writePost({ llm, rubric, length, facts, newsAboutCoin = [], otherNews = [], news = [], mode = 'strict', ending = 'punch', hookTypes, timeHint, note = '', exempt = [], maxTries = 3, rnd = Math.random, learnedHooks = {}, recentHooks = [] }) {
  const numericRecent = recentHooks.slice(-2).filter((h) => /^\s*[+−\-]?\d/.test(h)).length;
  const types = hookTypes || pickHookTypes(mode, rnd, learnedHooks, { allowNumber: numericRecent < 2 });
  if (recentHooks.length) {
    note = `${note ? `${note}\n\n` : ''}Последние заголовки канала (не повторяй их начало, построение и глаголы):\n${recentHooks.map((h) => `— ${h}`).join('\n')}${numericRecent >= 2 ? '\nНи один заголовок не начинай с цифры.' : ''}`;
  }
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

// Слова-пустышки, которые можно просто убрать без потери смысла
export function stripFillers(text) {
  return String(text)
    .replace(/(?<![а-яё])(буквально|на самом деле|по сути(?: дела)?)(?![а-яё]),?\s*/gi, '')
    .replace(/(^|[.!?]\s+|\n)([а-яё])/g, (m, a, ch) => a + ch.toUpperCase())
    .replace(/ {2,}/g, ' ');
}
// Мелочи, из-за которых не стоит терять пост, если нейросеть не справилась за все попытки
const SOFT = /слово-пустышка|слишком много тире/;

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
    if (parsed.body) parsed.body = stripFillers(parsed.body);
    const r = review(parsed, { allowed, mode, length, ending, exempt, sources });
    if (r.ok) return { hooks: r.hooks.slice(0, 3), hookIdx: r.hookIdx.slice(0, 3), body: r.body, cardTitle: r.cardTitle, original, allowed };
    // последняя попытка и остались только мелочи — берём текст, хуки проверены отдельно
    if (i === maxTries - 1 && r.problems.length && r.problems.every((p) => SOFT.test(p)) && r.hooks?.length) {
      return { hooks: r.hooks.slice(0, 3), hookIdx: r.hookIdx.slice(0, 3), body: parsed.body, cardTitle: r.cardTitle, original, allowed };
    }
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
      hooks: [`${facts['изменение за последний час']} за час: ${facts['монета']} ${up ? 'вырос' : 'снизился'}`],
      body: `Цена сейчас ${facts['цена сейчас']}, за сутки ${facts['изменение за 24 часа']}.\n\nОфициальной причины движения пока нет.`,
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
