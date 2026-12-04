// Новости: группируем заголовки из разных источников в истории и выбираем главную.
import { isRegularCoin } from './data.js';

const TOPICS = [
  ['etf', /\bETFs?\b|биржев\S* фонд/i, 2],
  ['sec', /\bSEC\b|КЦББ|Комисси\S* по ценным бумагам/i, 2],
  ['fed', /\bFed\b|\bFOMC\b|ФРС|Federal Reserve|процентн\S* ставк|rate (cut|hike)/i, 2],
  ['hack', /\bhack|exploit|stolen|drain|взлом|украл|похитил|эксплойт/i, 3],
  ['regulation', /regulat|\blaw\b|\bbill\b|ban\b|регулир|закон|запрет/i, 2],
  ['liquidations', /liquidat|ликвидац/i, 2],
  ['trump', /\bTrump\b|Трамп/i, 1],
  ['blackrock', /BlackRock/i, 1],
  ['binance', /Binance|Бинанс/i, 1],
  ['coinbase', /Coinbase/i, 1],
  ['tether', /Tether|\bUSDT\b/i, 1],
  ['telegram', /Telegram|Дуров|Durov/i, 2],
  ['strategy', /MicroStrategy|\bSaylor\b|Сэйлор|Strategy \(MSTR\)|\bMSTR\b/i, 1],
  ['record', /all-time high|\bATH\b|record high|исторический максимум|рекорд/i, 2],
];

const RU_COIN = {
  bitcoin: /биткоин|биткойн/i,
  // \b в JS не видит границу кириллического слова — используем (?!\p{L})
  ethereum: /эфир(иум|иума|а|у|ом)?(?!\p{L})/iu,
  solana: /солан/i,
  ripple: /(?<!\p{L})рипл|\bXRP\b/iu,
  dogecoin: /догикоин|dogecoin/i,
  'the-open-network': /\bTON\b|тонкоин|toncoin/i,
  cardano: /кардано/i,
  binancecoin: /\bBNB\b/,
};

const STOP = new Set(
  'that this with from after over into says will have been their about more than what when which while amid could would should first price prices market crypto token tokens coin coins новости после может будет более этот этой года году также через which where there они было были стал стала рынок рынка крипто монета монеты'.split(' '),
);

function tokens(title) {
  return new Set(
    title
      .toLowerCase()
      .replace(/[^\p{L}\d ]+/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !STOP.has(w)),
  );
}

function jaccard(a, b) {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter || 1);
}

function coinMatchers(markets) {
  return markets.filter(isRegularCoin).slice(0, 100).map((c) => {
    const sym = String(c.symbol).toUpperCase();
    const parts = [];
    if (sym.length >= 3) parts.push(`\\b${sym}\\b`);
    if (c.name && c.name.length >= 4) parts.push(c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const reEn = parts.length ? new RegExp(parts.join('|'), sym.length >= 3 ? '' : 'i') : null;
    const reName = c.name && c.name.length >= 4 ? new RegExp(c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : null;
    return { coin: c, test: (t) => Boolean((reEn && reEn.test(t)) || (reName && reName.test(t)) || (RU_COIN[c.id] && RU_COIN[c.id].test(t))) };
  });
}

export function tagHeadlines(headlines, markets) {
  const matchers = coinMatchers(markets);
  return headlines.map((h) => {
    const text = `${h.title} ${h.summary || ''}`;
    const coins = matchers.filter((m) => m.test(h.title)).map((m) => m.coin);
    const topics = TOPICS.filter(([, re]) => re.test(text)).map(([k, , w]) => ({ k, w }));
    return { ...h, coins, topics, entities: new Set([...coins.map((c) => c.id), ...topics.map((t) => t.k)]), tok: tokens(h.title) };
  });
}

export function clusterHeadlines(tagged) {
  const clusters = [];
  for (const h of tagged) {
    let target = null;
    for (const c of clusters) {
      const shared = [...h.entities].filter((e) => c.entities.has(e)).length;
      const sim = Math.max(...c.items.map((i) => jaccard(i.tok, h.tok)));
      if ((shared >= 1 && sim >= 0.2) || shared >= 2 || sim >= 0.45) {
        target = c;
        break;
      }
    }
    if (target) {
      target.items.push(h);
      for (const e of h.entities) target.entities.add(e);
    } else clusters.push({ items: [h], entities: new Set(h.entities) });
  }
  return clusters;
}

export function scoreCluster(c, now = Date.now()) {
  const sources = new Set(c.items.map((i) => i.source)).size;
  const newest = Math.max(...c.items.map((i) => i.time || 0));
  const ageH = newest ? (now - newest) / 3600e3 : 12;
  const topicBonus = Math.max(0, ...c.items.flatMap((i) => i.topics.map((t) => t.w)));
  const topCoin = c.items.some((i) => i.coins.some((x) => x.market_cap_rank <= 10)) ? 1 : 0;
  const recency = ageH <= 3 ? 2 : ageH <= 6 ? 1 : 0;
  return sources * 3 + topicBonus + topCoin + recency;
}

function clusterKey(c) {
  return [...c.entities].sort().join('+') || [...c.items[0].tok].slice(0, 4).sort().join('+');
}

function wasUsed(c, used = [], now = Date.now()) {
  const recent = used.filter((u) => now - Date.parse(u.at) < 24 * 3600e3);
  return recent.some((u) => u.key === clusterKey(c) && u.key !== '' || c.items.some((i) => jaccard(i.tok, new Set(u.tokens || [])) >= 0.4));
}

export function rankStories({ headlines, markets, used = [], now = new Date(), maxAgeH = 18 }) {
  const fresh = headlines.filter((h) => !h.time || now.getTime() - h.time <= maxAgeH * 3600e3);
  const clusters = clusterHeadlines(tagHeadlines(fresh, markets));
  return clusters
    .filter((c) => !wasUsed(c, used, now.getTime()))
    .map((c) => ({ ...c, score: scoreCluster(c, now.getTime()), key: clusterKey(c) }))
    .sort((a, b) => b.score - a.score);
}

export function storyLines(c, max = 5) {
  return c.items.slice(0, max).map((i) => `${i.title} (${i.source})${i.summary ? ` — ${i.summary.slice(0, 280)}` : ''}`);
}

export function storyMark(c, now = new Date()) {
  return { key: c.key, tokens: [...c.items[0].tok], at: now.toISOString() };
}
