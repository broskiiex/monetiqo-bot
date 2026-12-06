// Проверка перед публикацией. Два прохода: когда черновик готов и прямо перед выходом в канал.
// Критическая ошибка (неверный период у процента, расхождение источников цены, устаревшие данные,
// новость без ссылки, слова из двух алфавитов) — пост не выходит, владелец получает причину.
// Мелочи (двойные пробелы, повтор слова, голая ссылка в тексте) исправляются сами и попадают в предупреждения.
import { escapeHtml } from './format.js';
import { bannedIn, checkRepeats } from './quality.js';

// ——— Периоды ———
const PERIODS = [
  ['1ч', /за\s+(последний\s+|1\s+)?час(?![а-яё])|за\s+60\s+минут|за\s+последние\s+60/i],
  ['4ч', /(?<!\d)4\s*(час|ч(?![а-яё]))|четыре\s+час/i],
  ['24ч', /за\s+(последние\s+)?сутки|(?<!\d)24\s*(час|ч(?![а-яё]))|за\s+день(?![а-яё])|суточн/i],
  ['7д', /за\s+(эту\s+|последнюю\s+|прошлую\s+)?недел|(?<!\d)7\s*(дн|д(?![а-яё]))|за\s+семь\s+дн|недельн/i],
  ['30д', /за\s+(последний\s+)?месяц|(?<!\d)30\s*(дн|д(?![а-яё]))/i],
  ['1г', /за\s+(последний\s+)?год(?![а-яё])|(?<!\d)365\s*дн|год\s+назад|за\s+12\s+месяц/i],
];

function periodsIn(str) {
  const out = [];
  for (const [p, re] of PERIODS) {
    const g = new RegExp(re.source, 'gi');
    let m;
    while ((m = g.exec(str))) out.push({ p, at: m.index });
  }
  return out;
}

// «−7,2%», «+12%», «4.9 %» → 7.2
const PCT = /([+−-]?)\s?(\d{1,4}(?:[.,]\d{1,2})?)\s?%/g;
function percentsIn(str) {
  const out = [];
  let m;
  const g = new RegExp(PCT.source, 'g');
  while ((m = g.exec(str))) out.push({ v: Number(m[2].replace(',', '.')), at: m.index, raw: m[0].trim() });
  return out;
}

// Ближайший к проценту период в том же предложении (не дальше 60 знаков)
function nearestPeriod(sentence, at) {
  let best = null;
  for (const x of periodsIn(sentence)) {
    const dist = Math.abs(x.at - at);
    if (dist <= 60 && (!best || dist < best.dist)) best = { p: x.p, dist };
  }
  return best?.p || null;
}

// Из данных: какой процент к какому периоду относится. Период ищем рядом с числом, иначе в названии поля.
export function periodMap(x) {
  if (x instanceof Map) return x;
  if (Array.isArray(x)) return new Map(x.map(([k, v]) => [k, new Set(v)]));
  return percentPeriods(x);
}
// Компактно для черновика: [[значение×100, [периоды]], …]
export const serializePeriods = (facts) => [...percentPeriods(facts)].map(([k, v]) => [k, [...v]]);

export function percentPeriods(facts) {
  const map = new Map(); // значение → Set(периодов); пустой Set — период неизвестен
  const walk = (obj, key = '') => {
    if (obj == null) return;
    if (typeof obj === 'string' || typeof obj === 'number') {
      const str = String(obj);
      const keyP = periodsIn(key).map((x) => x.p);
      for (const pc of percentsIn(str)) {
        const near = nearestPeriod(str, pc.at);
        const k = Math.round(pc.v * 100);
        if (!map.has(k)) map.set(k, new Set());
        const set = map.get(k);
        if (near) set.add(near);
        else if (keyP.length === 1) set.add(keyP[0]);
        else set.add('?');
      }
      return;
    }
    if (Array.isArray(obj)) return obj.forEach((v) => walk(v, key));
    if (typeof obj === 'object') for (const [k, v] of Object.entries(obj)) walk(v, `${key} ${k}`);
  };
  walk(facts);
  return map;
}

const sentences = (text) => String(text).split(/(?<=[.!?…])\s+|\n+/).filter(Boolean);

// Процент в тексте назван не за тот период, что в данных: «−7% за сутки», а в данных −7% за час
export function checkPeriods(text, facts) {
  const map = periodMap(facts);
  const issues = [];
  for (const s of sentences(text)) {
    for (const pc of percentsIn(s)) {
      const p = nearestPeriod(s, pc.at);
      if (!p) continue;
      const known = map.get(Math.round(pc.v * 100));
      if (!known || known.has('?') || !known.size) continue;
      if (!known.has(p)) issues.push(`${pc.raw} указано ${PERIOD_RU[p]}, а в данных это изменение ${[...known].map((x) => PERIOD_RU[x]).join(' / ')}`);
    }
  }
  return issues;
}
const PERIOD_RU = { '1ч': 'за час', '4ч': 'за 4 часа', '24ч': 'за сутки', '7д': 'за неделю', '30д': 'за месяц', '1г': 'за год' };

// ——— Картинка и текст из одних данных ———
// Проценты на карточке должны совпадать с данными, по которым писался текст.
// Период поля карточки: periodText, имя поля (change24Text, change7dText) или числовой сосед (change1h).
const SIB = [
  [/1h$/i, '1ч'],
  [/4h$/i, '4ч'],
  [/24h?$/i, '24ч'],
  [/7d$/i, '7д'],
  [/30d$/i, '30д'],
];
function cardPeriod(d, key, v) {
  if (key === 'changeText' && d.periodText) return periodsIn(String(d.periodText))[0]?.p || null;
  const named = SIB.find(([re]) => re.test(key.replace(/Text$/, '')));
  if (named) return named[1];
  for (const [k, num] of Object.entries(d)) {
    if (typeof num !== 'number' || !/^change/i.test(k)) continue;
    const a = Math.abs(num);
    if (Math.abs(a - v) < 0.051 || Math.round(a) === v) {
      const p = SIB.find(([re]) => re.test(k));
      if (p) return p[1];
    }
  }
  return null;
}
export function checkCard(card, facts) {
  if (!card?.data) return [];
  const issues = [];
  const map = periodMap(facts);
  const d = card.data;
  for (const [k, v] of Object.entries(d)) {
    if (typeof v !== 'string' || !/^change.*Text$/.test(k) || !v.includes('%')) continue;
    const pc = percentsIn(v)[0];
    if (!pc) continue;
    const p = cardPeriod(d, k, pc.v);
    const known = map.get(Math.round(pc.v * 100));
    if (!known) {
      issues.push(`на картинке ${pc.raw}, а в данных такого изменения нет`);
      continue;
    }
    if (p && !known.has('?') && known.size && !known.has(p)) issues.push(`на картинке ${pc.raw} ${PERIOD_RU[p]}, а в данных это изменение ${[...known].map((x) => PERIOD_RU[x]).join(' / ')}`);
  }
  return issues;
}

// ——— Опечатки и мусор ———
const HOMO_LAT = { a: 'а', e: 'е', o: 'о', p: 'р', c: 'с', x: 'х', y: 'у', k: 'к', A: 'А', B: 'В', E: 'Е', K: 'К', M: 'М', H: 'Н', O: 'О', P: 'Р', C: 'С', T: 'Т', X: 'Х' };
export function fixTypos(text) {
  const fixed = [];
  const critical = [];
  let t = String(text);
  // слово из двух алфавитов: латинские двойники в русском слове исправляем, остальное — ошибка
  t = t.replace(/[\p{L}]+/gu, (w) => {
    if (!/[а-яё]/i.test(w) || !/[a-z]/i.test(w)) return w;
    const cyr = (w.match(/[а-яё]/gi) || []).length;
    const lat = w.match(/[a-z]/gi) || [];
    if (cyr >= lat.length && lat.every((ch) => HOMO_LAT[ch])) {
      fixed.push(`латинские буквы в слове «${w}»`);
      return w.replace(/[a-z]/gi, (ch) => HOMO_LAT[ch]);
    }
    critical.push(`слово из двух алфавитов: «${w}»`);
    return w;
  });
  // повтор слова подряд: «в в», «рынок рынок»
  t = t.replace(/(?<![\p{L}\d])([\p{L}]+)(\s+)\1(?![\p{L}\d])/giu, (m, w) => {
    if (/^(так|ну|да|нет|очень)$/i.test(w)) return m;
    fixed.push(`повтор слова «${w}»`);
    return w;
  });
  // голые ссылки в тексте не нужны: источник — кликабельным словом
  if (/https?:\/\/\S+/i.test(t)) {
    t = t.replace(/\s*\(?https?:\/\/\S+\)?/gi, '');
    fixed.push('голая ссылка в тексте');
  }
  const before = t;
  t = t
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([,.:;!?»)])/g, '$1')
    .replace(/([«(]) +/g, '$1')
    .replace(/([а-яё]),(?=[а-яё])/gi, '$1, ')
    .replace(/[ \t]+\n/g, '\n');
  if (t !== before) fixed.push('пробелы и знаки препинания');
  const open = (t.match(/«/g) || []).length;
  const close = (t.match(/»/g) || []).length;
  if (open !== close) critical.push('незакрытые кавычки «»');
  if ((t.match(/\(/g) || []).length !== (t.match(/\)/g) || []).length) critical.push('незакрытые скобки');
  return { text: t, fixed, critical };
}

// ——— Источники ———
const NEWS_RUBRICS = new Set(['news', 'sequel']);
export function checkSources(draft) {
  if (!NEWS_RUBRICS.has(draft.rubric)) return [];
  const good = (draft.sources || []).filter((s) => {
    try {
      const u = new URL(s.url);
      return /^https?:$/.test(u.protocol) && !/(^|\.)t\.me$|telegram/i.test(u.hostname) && (s.tier || 3) <= 3;
    } catch {
      return false;
    }
  });
  if (!good.length) return ['у новости нет ссылки на источник'];
  if (!good.some((s) => (s.tier || 3) <= 2)) return ['новость подтверждена только пересказами — нужен первоисточник или профильное издание'];
  return [];
}

// ——— Цены: второй источник и согласованность данных CoinGecko ———
const SPOT = { bitcoin: 'BTC', ethereum: 'ETH', solana: 'SOL', ripple: 'XRP' };
export const PRICE_RUBRICS = new Set(['alert', 'market', 'number', 'why', 'chart', 'ath', 'heatmap', 'asset', 'news']);

// Внутренняя согласованность монеты из CoinGecko: цена внутри дневного диапазона, 24ч сходится с графиком
export function coinSanity(coin) {
  const issues = [];
  const warn = [];
  if (!coin) return { issues, warn };
  const p = coin.current_price;
  if (Number.isFinite(coin.high_24h) && Number.isFinite(coin.low_24h) && Number.isFinite(p)) {
    if (p > coin.high_24h * 1.01 || p < coin.low_24h * 0.99) issues.push(`${coin.symbol?.toUpperCase()}: цена ${p} вне дневного диапазона ${coin.low_24h}–${coin.high_24h} — данные CoinGecko несогласованы`);
  }
  const spark = coin.sparkline_in_7d?.price || [];
  const ch = coin.price_change_percentage_24h_in_currency ?? coin.price_change_percentage_24h;
  if (spark.length >= 30 && Number.isFinite(ch) && Number.isFinite(p)) {
    const ref = spark[spark.length - 25];
    const derived = (p / ref - 1) * 100;
    const gap = Math.abs(derived - ch);
    if (gap > Math.max(3, Math.abs(ch) * 0.5)) issues.push(`${coin.symbol?.toUpperCase()}: изменение за сутки ${ch.toFixed(1)}%, а по графику ${derived.toFixed(1)}% — данные не сходятся`);
    else if (gap > Math.max(1.5, Math.abs(ch) * 0.3)) warn.push(`${coin.symbol?.toUpperCase()}: суточное изменение ${ch.toFixed(1)}% против ${derived.toFixed(1)}% по графику`);
  }
  return { issues, warn };
}

async function crossCheck(ctx, coinId, price) {
  const sym = SPOT[coinId];
  const f = ctx.fetchers || {};
  if (!sym || !f.spot || !Number.isFinite(price)) return { issues: [], warn: [] };
  const other = await f.spot(sym).catch(() => null);
  if (!Number.isFinite(other)) return { issues: [], warn: [`${sym}: второй источник цены недоступен, сверка пропущена`] };
  const diff = Math.abs(other / price - 1) * 100;
  if (diff <= 1) return { issues: [], warn: [] };
  // Расхождение — дополнительная проверка: свежая цена CoinGecko
  const fresh = f.cgPrice ? await f.cgPrice(coinId).catch(() => null) : null;
  if (Number.isFinite(fresh) && Math.abs(fresh / other - 1) * 100 <= 1) {
    return { issues: [`${sym}: цена в посте ${price}, сейчас ${fresh} (CoinGecko) и ${other} (Coinbase) — данные устарели, нажми «♻️ Переписать»`], warn: [] };
  }
  return { issues: [`${sym}: источники расходятся на ${diff.toFixed(1)}% (CoinGecko ${price}, Coinbase ${other}) — не публикую непроверенную цену`], warn: [] };
}

// ——— Быстрая проверка без сети: опечатки, периоды, картинка, источники ———
export function quickCheck(draft, { facts = null, card = null } = {}) {
  const critical = [];
  const warnings = [];
  const fixed = [];
  if (!draft.body) return { critical, warnings, fixed };
  const hook = draft.hooks?.[draft.hookIdx || 0] || '';

  const ty = fixTypos(draft.body);
  if (ty.text !== draft.body) draft.body = ty.text;
  fixed.push(...ty.fixed);
  critical.push(...ty.critical);
  const th = fixTypos(hook);
  critical.push(...th.critical.map((x) => `в заголовке: ${x}`));

  const f = facts || draft.pct;
  if (f) {
    critical.push(...checkPeriods(`${hook}. ${draft.body}`, f));
    if (card || draft.cardSpec) critical.push(...checkCard(card || draft.cardSpec, f));
  }
  critical.push(...checkSources(draft));
  // Редакционный стандарт и для правок владельца: драматизм — ошибка, остальные штампы и повторы — предупреждение
  for (const msg of bannedIn(`${hook}\n${draft.body}`, draft.exempt || [])) (/драматизм/.test(msg) ? critical : warnings).push(msg);
  warnings.push(...checkRepeats(draft.body.split('\n').filter((l) => !/^\s*(🎯|📐)/u.test(l)).join('\n')));
  return { critical: [...new Set(critical)], warnings: [...new Set(warnings)], fixed: [...new Set(fixed)] };
}

// ——— Главная функция ———
// stage: 'draft' — черновик только что собран; 'publish' — перед выходом в канал
export async function preflight(ctx, draft, { stage = 'draft', facts = null, card = null } = {}) {
  if (!draft.body) return { critical: [], warnings: [], fixed: [] };
  const { critical, warnings, fixed } = quickCheck(draft, { facts, card });
  const now = ctx.now;
  const ageMin = (now.getTime() - Date.parse(draft.createdAt)) / 60e3;
  if (stage === 'publish') {
    if (draft.rubric === 'alert' && ageMin > 120) critical.push(`молния подготовлена ${Math.round(ageMin)} мин назад — движение уже не свежее`);
    if (draft.newsAt && now.getTime() - draft.newsAt > 36 * 3600e3) critical.push('новости больше 36 часов — уже не новость');
  }

  // Цена: сдвиг с момента подготовки, второй источник, согласованность CoinGecko
  const track = draft.track || draft.priceCheck;
  if (track?.coinId && PRICE_RUBRICS.has(draft.rubric) && ctx.data) {
    const markets = await ctx.data.markets().catch(() => null);
    const coin = markets?.find((c) => c.id === track.coinId);
    if (coin) {
      const s = coinSanity(coin);
      critical.push(...s.issues);
      warnings.push(...s.warn);
      if (stage === 'publish' && Number.isFinite(track.price) && Number.isFinite(coin.current_price)) {
        const drift = Math.abs(coin.current_price / track.price - 1) * 100;
        const limit = draft.rubric === 'alert' ? 2 : 3;
        if (drift > limit) critical.push(`${track.symbol || track.coinId}: цена сдвинулась на ${drift.toFixed(1)}% с момента подготовки — цифры в посте устарели, нажми «♻️ Переписать»`);
      }
      const cc = await crossCheck(ctx, track.coinId, coin.current_price);
      critical.push(...cc.issues);
      warnings.push(...cc.warn);
    }
  }
  return { critical: [...new Set(critical)], warnings: [...new Set(warnings)], fixed: [...new Set(fixed)] };
}

// Что видит владелец над черновиком
export function qaNote(qa) {
  if (!qa) return '';
  const lines = [];
  if (qa.critical?.length) lines.push(`⛔ <b>Проверка не пройдена</b>\n${qa.critical.map((x) => `• ${escapeHtml(x)}`).join('\n')}`);
  if (qa.warnings?.length) lines.push(`<i>⚠️ ${qa.warnings.map(escapeHtml).join('; ')}</i>`);
  if (qa.fixed?.length) lines.push(`<i>🔧 Исправлено: ${qa.fixed.map(escapeHtml).join(', ')}</i>`);
  return lines.length ? `${lines.join('\n')}\n\n` : '';
}

// Кнопка под сообщением о блокировке: владелец берёт ответственность на себя
export const forceKeyboard = (id) => ({ inline_keyboard: [[{ text: '⚠️ Опубликовать всё равно', callback_data: `f:${id}` }]] });

export class PublishBlocked extends Error {
  constructor(qa) {
    super(qa.critical.join('; '));
    this.qa = qa;
  }
}
