// Пишем пост через нейросеть с проверками и повторными попытками.
import { SYSTEM, buildUserPrompt, buildFixPrompt, buildShortenPrompt } from './prompts.js';
import { parseLlmJson, review, allowedNumbers } from './quality.js';
import { escapeHtml } from './format.js';

export async function writePost({ llm, rubric, length, facts, newsAboutCoin = [], otherNews = [], mode = 'strict', maxTries = 3 }) {
  const original = buildUserPrompt({ rubric, length, facts, newsAboutCoin, otherNews });
  const allowed = allowedNumbers(facts, newsAboutCoin);
  return runWithChecks({ llm, original, prompt: original, allowed, mode, length, maxTries });
}

export async function shortenPost({ llm, original, hook, body, allowed, mode, maxTries = 3 }) {
  const prompt = buildShortenPrompt(original, hook, body);
  const res = await runWithChecks({ llm, original: prompt, prompt, allowed, mode, length: 'short', maxTries });
  if (!res.hooks.includes(hook)) res.hooks = [hook, ...res.hooks];
  return res;
}

async function runWithChecks({ llm, original, prompt, allowed, mode, length, maxTries }) {
  let problems = [];
  for (let i = 0; i < maxTries; i++) {
    const raw = await llm(SYSTEM, prompt);
    let parsed;
    try {
      parsed = parseLlmJson(raw);
    } catch {
      problems = ['ответ не в формате JSON {"hooks": [...], "body": "..."}'];
      prompt = buildFixPrompt(original, String(raw).slice(0, 2000), problems);
      continue;
    }
    const r = review(parsed, { allowed, mode, length });
    if (r.ok) return { hooks: r.hooks.slice(0, 3), body: r.body, original, allowed };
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
      body: `Цена сейчас ${facts['цена сейчас']}, за сутки ${facts['изменение за 24 часа']}.\n\nПричину в первые минуты не знает никто — следим дальше.`,
    };
  }
  if (rubric === 'ath') {
    return {
      hooks: [`${facts['монета']}: новый рекорд — ${facts['новый исторический максимум цены']}`],
      body: `Дороже монета не стоила никогда. За неделю ${facts['за 7 дней']}, за сутки ${facts['за 24 часа']}.`,
    };
  }
  return null;
}
