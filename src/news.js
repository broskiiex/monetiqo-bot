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

// Повтором считается история, которую разбирали за 3 дня, или которая совпадает с постом канала за 3 дня.
// Развитие такой истории — уже не новая новость, а продолжение (findSequels).
// Слова, которые есть почти в каждой крипто-новости: по ним одно событие от другого не отличить
const COMMON = new Set('bitcoin bitcoins биткоин биткоина биткоине ethereum эфир эфира crypto cryptocurrency криптовалюта криптовалюты etfs fund funds фонд фонды фондов investors traders trading today week weekly falls rises drops surges record billion million млрд млн долларов dollar dollars price prices news update analysis'.split(' '));
// Одна история: заметная доля «особых» слов заголовка уже была в посте (минимум два таких слова)
export function sameStory(tok, memTok) {
  if (jaccard(tok, memTok) >= 0.4) return true;
  const spec = [...tok].filter((w) => !COMMON.has(w));
  const shared = spec.filter((w) => memTok.has(w));
  return shared.length >= 2 && shared.length / Math.max(1, spec.length) >= 0.15;
}
function wasUsed(c, used = [], now = Date.now(), posts = {}) {
  const recent = used.filter((u) => now - Date.parse(u.at) < 72 * 3600e3);
  if (recent.some((u) => (u.key === clusterKey(c) && u.key !== '') || c.items.some((i) => sameStory(i.tok, new Set(u.tokens || []))))) return true;
  const written = Object.values(posts || {}).filter((p) => p.memory?.kind === 'news' && now - Date.parse(p.at) < 72 * 3600e3);
  return written.some((p) => c.items.slice(0, 3).some((i) => sameStory(i.tok, new Set(p.memory.tokens || []))));
}

// ——— Надёжность источников ———
// 1 — первоисточники и информагентства, 2 — профильные издания, 3 — пересказы и агрегаторы, 4 — Telegram и соцсети
const TIER1 = /reuters|bloomberg|associated press|^ap$|ap news|financial times|wall street journal|^wsj|cnbc|new york times|^sec$|sec\.gov|securities and exchange commission|federal reserve|cftc|treasury|интерфакс|interfax/i;
const TIER2 = /coindesk|the block|theblock|decrypt|cointelegraph|blockworks|dl news|forklog|bits\.media|incrypted|рбк|rbc|коммерсант|kommersant|ведомости|vedomosti|forbes|fortune|axios|barron|marketwatch|the information|techcrunch|financial news/i;
const TIER4 = /t\.me|telegram|twitter|x\.com|reddit|youtube/i;
export function outletTier(name = '') {
  const n = String(name).trim();
  if (TIER4.test(n)) return 4;
  if (TIER1.test(n)) return 1;
  if (TIER2.test(n)) return 2;
  return 3;
}

// Подтверждена ли история: есть первоисточник/агентство или хотя бы одно профильное издание.
// Одни пересказы и Telegram — не подтверждение.
export function isConfirmed(c) {
  return c.items.some((i) => outletTier(i.source) <= 2);
}

// Источники истории для ссылок: по одному на издание, сначала самые надёжные
export function storySources(c, max = 3) {
  const seen = new Map();
  for (const i of c.items) {
    const tier = outletTier(i.source);
    if (tier >= 4 || seen.has(i.source)) continue;
    seen.set(i.source, { name: i.source, url: i.link || null, tier });
  }
  return [...seen.values()].sort((a, b) => a.tier - b.tier || (b.url ? 1 : 0) - (a.url ? 1 : 0)).slice(0, max);
}

export function rankStories({ headlines, markets, used = [], posts = {}, now = new Date(), maxAgeH = 18 }) {
  const fresh = headlines.filter((h) => !h.time || now.getTime() - h.time <= maxAgeH * 3600e3);
  const clusters = clusterHeadlines(tagHeadlines(fresh, markets));
  return clusters
    .filter((c) => !wasUsed(c, used, now.getTime(), posts))
    .filter(isConfirmed)
    .map((c) => ({ ...c, score: scoreCluster(c, now.getTime()), key: clusterKey(c) }))
    .sort((a, b) => b.score - a.score);
}

const TIER_NAME = { 1: 'первоисточник или информагентство', 2: 'профильное издание', 3: 'пересказ' };
export function storyLines(c, max = 5) {
  return c.items.slice(0, max).map((i) => `${i.title} (${i.source}, ${TIER_NAME[outletTier(i.source)] || 'пересказ'})${i.summary ? ` — ${i.summary.slice(0, 280)}` : ''}`);
}

export function storyMark(c, now = new Date()) {
  return { key: c.key, tokens: [...c.items[0].tok], at: now.toISOString() };
}

// ——— Память канала ———
// О каждой опубликованной новости бот запоминает, о чём она: слова заголовков, монеты и темы.
// Если позже появляются свежие новости про ту же историю — это повод ответить на свой пост продолжением.
const BROAD = new Set(['bitcoin', 'ethereum']);

export function storyMemory(c, prev = null) {
  const tok = new Set(prev?.tokens || []);
  for (const i of c.items.slice(0, 6)) for (const w of i.tok) tok.add(w);
  const ent = new Set([...(prev?.entities || []), ...c.entities]);
  return { kind: 'news', key: c.key, tokens: [...tok].slice(0, 60), entities: [...ent].slice(0, 16) };
}

export function coinMemory(coinId, title = '') {
  return { kind: 'coin', key: coinId, tokens: [...tokens(title)].slice(0, 20), entities: [coinId] };
}

export function findSequels({ headlines, markets, posts, used = [], now = new Date() }) {
  const nowMs = now.getTime();
  const mem = Object.entries(posts || {})
    .filter(([, p]) => p.memory && (p.sequels || 0) < 3)
    .map(([mid, p]) => ({ mid, p, at: Date.parse(p.at), tok: new Set(p.memory.tokens || []), ent: new Set(p.memory.entities || []) }))
    .filter((m) => nowMs - m.at > 2 * 3600e3 && nowMs - m.at < (m.p.memory.kind === 'coin' ? 1.5 : 7) * 864e5)
    .filter((m) => !m.p.lastSequelAt || nowMs - Date.parse(m.p.lastSequelAt) > 12 * 3600e3);
  if (!mem.length) return [];
  // всё, о чём канал уже писал (с памятью), — чтобы не выдавать одну и ту же новость продолжением дважды
  const written = Object.values(posts || {})
    .filter((p) => p.memory?.tokens?.length)
    .map((p) => ({ at: Date.parse(p.at), tok: new Set(p.memory.tokens) }));
  const usedTok = used.map((u) => new Set(u.tokens || []));
  const fresh = headlines.filter((h) => h.time && nowMs - h.time <= 24 * 3600e3);
  // Заголовки, которые мы уже разбирали, не считаются «новым»
  const tagged = tagHeadlines(fresh, markets).filter((h) => !usedTok.some((u) => jaccard(h.tok, u) >= 0.55));
  const stories = clusterHeadlines(tagged).map((c) => ({ ...c, score: scoreCluster(c, nowMs), key: clusterKey(c) }));
  const out = [];
  for (const st of stories) {
    for (const m of mem) {
      const later = written.filter((w) => w.at > m.at + 60e3);
      // новое — только то, чего нет ни в этом посте, ни в постах после него
      const newer = st.items.filter((i) => i.time > m.at + 30 * 60e3 && !later.some((w) => jaccard(i.tok, w.tok) >= 0.4));
      if (!newer.length) continue;
      const sim = Math.max(...newer.map((i) => jaccard(i.tok, m.tok)));
      const shared = [...st.entities].filter((e) => m.ent.has(e));
      const specific = shared.filter((e) => !BROAD.has(e));
      let related;
      if (m.p.memory.kind === 'coin') {
        // Пост про движение монеты: продолжение — если в заголовке есть эта монета и какое-то событие (тема)
        const inTitle = newer.some((i) => i.coins.some((c) => m.ent.has(c.id)) && (i.topics.length || !BROAD.has([...m.ent][0])));
        related = inTitle && nowMs - m.at < 36 * 3600e3;
      } else {
        related = (specific.length >= 1 && sim >= 0.18) || sim >= 0.34 || specific.length >= 2;
        // почти дословно то же самое — это не развитие, а повтор
        if (newer.every((i) => jaccard(i.tok, m.tok) >= 0.7)) related = false;
      }
      if (!related) continue;
      const story = { ...st, items: [...newer, ...st.items.filter((i) => !newer.includes(i))] };
      out.push({ mid: m.mid, post: { ...m.p, mid: m.mid }, story, sim, score: st.score + sim * 6 + specific.length * 1.5 + newer.length });
    }
  }
  const seen = new Set();
  return out.sort((a, b) => b.score - a.score).filter((x) => (seen.has(x.mid) ? false : seen.add(x.mid)));
}
