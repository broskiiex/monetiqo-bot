// Факты для новых рубрик: словарь, цифра дня, если бы купил, что было дальше, неделя впереди,
// ответы подписчикам, итоги прогноза, лучшее за неделю, викторины и опрос «о чём написать».
// Как и в facts.js: нейросеть получает только готовые строки, других цифр у неё нет.
import { fmtPrice, fmtPct, fmtBig, fmtShare, groupInt, escapeHtml, plural } from './format.js';
import { isStableCoin } from './data.js';
import { rankStories } from './news.js';
import { upcomingEvents, halvingInfo, HALVING_BLOCK } from './events.js';
import { GLOSSARY, pickTerm, contextTerms, slangQuiz } from './glossary.js';
import { PLAIN_TOPICS, SCAM_TOPICS, pickTopic } from './topics.js';
import { ruDate, TZ } from './config.js';
import { regular, best, label, sym, coinName, ch24, ch7d, ch1y, fngLabel, tileOf } from './facts.js';

const MEME_IDS = ['dogecoin', 'shiba-inu', 'pepe', 'bonk', 'floki', 'dogwifhat', 'official-trump', 'brett', 'popcat', 'mog-coin', 'fartcoin'];
const BTC_MAX = 21_000_000;

// ——— Картина рынка: из неё мозг понимает, что сегодня важно ———
export function marketContext({ markets, global = null, fng = null, headlines = [], chain = null, now = new Date() }) {
  const top = regular(markets, 100);
  const btc = markets.find((c) => c.id === 'bitcoin');
  const alts = regular(markets, 60).filter((c) => c.id !== 'bitcoin' && c.id !== 'ethereum' && Number.isFinite(ch7d(c))).slice(0, 50);
  const altShare = btc && alts.length ? Math.round((100 * alts.filter((c) => ch7d(c) > ch7d(btc)).length) / alts.length) : null;
  const stories = headlines.length ? rankStories({ headlines, markets, now }).slice(0, 4) : [];
  const topics = [...new Set(stories.flatMap((st) => st.items.flatMap((i) => i.topics.map((t) => t.k))))];
  const fngValue = fng?.[0] ? Number(fng[0].value) : null;
  const cap24 = global?.market_cap_change_percentage_24h_usd;
  const btc24 = btc ? ch24(btc) : null;
  const btc7 = btc ? ch7d(btc) : null;
  return {
    now,
    markets,
    top,
    btc,
    global,
    fng,
    chain,
    stories,
    topics,
    events: upcomingEvents(now, 7),
    btc24,
    btc7,
    cap24,
    fng: fngValue,
    fngWord: fng?.[0] ? fngLabel(fng[0]) : null,
    athGapPct: btc?.ath_change_percentage,
    altShare,
    btc24Text: fmtPct(btc24),
    btc7Text: fmtPct(btc7),
    cap24Text: fmtPct(cap24),
  };
}

export const termContext = (mc) => contextTerms(mc);

// ——— Живая привязка слова к рынку: text — для нейросети, chip — коротко для картинки ———
export function liveTie(tie, mc) {
  if (!tie || !mc) return null;
  const { top, btc, global, chain } = mc;
  try {
    switch (tie) {
      case 'gainer': {
        const g = best(top, ch24, 1);
        return g && { text: `лидер роста среди топ-100 за сутки — ${label(g)} ${fmtPct(ch24(g))}`, chip: `${sym(g)} ${fmtPct(ch24(g))} за сутки` };
      }
      case 'loser': {
        const l = best(top, ch24, -1);
        return l && { text: `сильнее всех среди топ-100 за сутки упал ${label(l)}: ${fmtPct(ch24(l))}`, chip: `${sym(l)} ${fmtPct(ch24(l))} за сутки` };
      }
      case 'ath': {
        if (!btc || !Number.isFinite(btc.ath_change_percentage)) return null;
        const gap = btc.ath_change_percentage;
        if (gap > -0.5) return { text: `биткоин прямо сейчас у своего рекорда: ${fmtPrice(btc.ath)}`, chip: `BTC у рекорда ${fmtPrice(btc.ath)}` };
        return { text: `биткоин сейчас ${fmtPrice(btc.current_price)}, это на ${fmtPct(Math.abs(gap)).replace('+', '')} ниже его рекорда ${fmtPrice(btc.ath)}`, chip: `BTC ниже рекорда на ${fmtPct(Math.abs(gap)).replace('+', '')}` };
      }
      case 'altseason':
        return Number.isFinite(mc.altShare) && { text: `за неделю ${mc.altShare}% из 50 крупнейших альткоинов выросли сильнее биткоина`, chip: `${mc.altShare}% альтов обогнали BTC за неделю` };
      case 'dominance': {
        const d = global?.market_cap_percentage?.btc;
        return Number.isFinite(d) && { text: `доля биткоина во всём крипторынке — ${fmtShare(d)}`, chip: `доля BTC в рынке ${fmtShare(d)}` };
      }
      case 'mcap': {
        const m = global?.total_market_cap?.usd;
        return Number.isFinite(m) && { text: `капитализация всего крипторынка — ${fmtBig(m)}`, chip: `весь рынок стоит ${fmtBig(m)}` };
      }
      case 'volume': {
        const v = global?.total_volume?.usd;
        return Number.isFinite(v) && { text: `объём торгов на всём крипторынке за сутки — ${fmtBig(v)}`, chip: `объём торгов за сутки ${fmtBig(v)}` };
      }
      case 'fng':
        return Number.isFinite(mc.fng) && { text: `индекс страха и жадности — ${mc.fng} из 100, ${mc.fngWord}`, chip: `индекс страха и жадности ${mc.fng} из 100` };
      case 'meme': {
        const memes = mc.markets.filter((c) => MEME_IDS.includes(c.id) && Number.isFinite(ch24(c)));
        const m = best(memes, (c) => Math.abs(ch24(c)), 1);
        return m && { text: `${label(m)} за сутки ${fmtPct(ch24(m))}`, chip: `${sym(m)} ${fmtPct(ch24(m))} за сутки` };
      }
      case 'halving': {
        const h = halvingInfo(chain?.height, mc.now);
        return h && { text: `до следующего халвинга осталось ${groupInt(h.blocksLeft)} блоков, это примерно ${h.days} ${plural(h.days, 'день', 'дня', 'дней')}`, chip: `до халвинга ≈ ${h.days} ${plural(h.days, 'день', 'дня', 'дней')}` };
      }
      case 'supply': {
        const circ = btc?.circulating_supply;
        return Number.isFinite(circ) && { text: `уже добыто ${groupInt(circ)} биткоинов из 21 000 000, это ${fmtShare((100 * circ) / BTC_MAX)}`, chip: `добыто ${fmtShare((100 * circ) / BTC_MAX)} всех BTC` };
      }
      case 'fees': {
        const f = chain?.fees?.fastestFee;
        if (!Number.isFinite(f) || !btc) return null;
        const usd = (f * 140 * btc.current_price) / 1e8;
        return { text: `быстрый перевод биткоина прямо сейчас стоит около ${fmtPrice(usd)}`, chip: `быстрый перевод BTC ≈ ${fmtPrice(usd)}` };
      }
      case 'stables': {
        const sum = mc.markets.filter(isStableCoin).reduce((a, c) => a + (c.market_cap || 0), 0);
        return sum > 0 && { text: `в стейблкоинах из топ-100 сейчас ${fmtBig(sum)}`, chip: `в стейблкоинах ${fmtBig(sum)}` };
      }
      default:
        return null;
    }
  } catch {
    return null;
  }
}

// ——— Словарь криптана ———
export function slangFacts({ entry, mc, now = new Date() }) {
  const live = liveTie(entry.tie, mc) || null;
  const facts = { слово: entry.term, значение: entry.def };
  if (entry.origin) facts['откуда слово'] = entry.origin;
  facts['как говорят в чатах'] = entry.example;
  if (live) facts['прямо сейчас на рынке'] = live.text;
  return {
    facts,
    mode: 'strict',
    exempt: entry.exempt || [],
    card: { type: 'slang', data: { date: ruDate(now), term: entry.term, origin: entry.origin || '', short: entry.short, example: entry.example, live: live?.chip || '' } },
    meta: { slang: entry.id },
    title: `Словарь: «${entry.term}»`,
  };
}

// ——— Цифра дня: несколько кандидатов, мозг берёт самый цепляющий ———
export function numberCandidates(mc, used = {}, now = new Date()) {
  const out = [];
  const { btc, top, global, chain } = mc;
  const add = (c) => out.push(c);
  if (btc && Number.isFinite(btc.circulating_supply)) {
    const pct = (100 * btc.circulating_supply) / BTC_MAX;
    add({
      key: 'supply', big: fmtShare(pct), caption: 'всех биткоинов уже добыто', bar: pct / 100, score: 0.5,
      line: `${groupInt(btc.circulating_supply)} из 21 000 000`,
      facts: { 'добыто биткоинов': `${groupInt(btc.circulating_supply)} из 21 000 000`, 'доля добытых': fmtShare(pct), 'когда добудут последний': 'примерно в 2140 году, потому что награда майнерам делится пополам раз в четыре года' },
    });
  }
  const h = halvingInfo(chain?.height, now);
  if (h) {
    add({
      key: 'halving', big: `≈${h.days}`, caption: `${plural(h.days, 'день', 'дня', 'дней')} до следующего халвинга биткоина`, bar: 1 - h.blocksLeft / 210000, score: h.days < 365 ? 0.9 : 0.55,
      line: `осталось ${groupInt(h.blocksLeft)} блоков до блока ${groupInt(HALVING_BLOCK)}`,
      facts: { 'до халвинга': `${groupInt(h.blocksLeft)} блоков, примерно ${h.days} ${plural(h.days, 'день', 'дня', 'дней')}`, 'номер блока халвинга': groupInt(HALVING_BLOCK), 'что произойдёт': 'награда майнерам за блок уменьшится вдвое' },
    });
  }
  if (btc && Number.isFinite(btc.ath_change_percentage)) {
    const gap = btc.ath_change_percentage;
    const near = gap > -3;
    add({
      key: near ? 'athnear' : 'athgap', big: near ? fmtPct(gap) : fmtPct(gap), caption: near ? 'отделяет биткоин от рекорда' : 'биткоин ниже своего рекорда', bar: null, score: near ? 1.1 : Math.min(0.8, Math.abs(gap) / 50),
      line: `рекорд ${fmtPrice(btc.ath)}, сейчас ${fmtPrice(btc.current_price)}`,
      facts: { 'цена биткоина сейчас': fmtPrice(btc.current_price), 'исторический рекорд': fmtPrice(btc.ath), 'дата рекорда': btc.ath_date ? ruDate(new Date(btc.ath_date)) : 'нет данных', 'насколько ниже рекорда': fmtPct(gap) },
    });
  }
  const withAth = top.filter((c) => Number.isFinite(c.ath_change_percentage));
  if (withAth.length >= 50) {
    const deep = withAth.filter((c) => c.ath_change_percentage <= -90).length;
    if (deep >= 5) {
      add({
        key: 'deep', big: `${deep} из ${withAth.length}`, caption: 'крупнейших монет дешевле своего рекорда в 10 раз и больше', bar: deep / withAth.length, score: Math.min(1, 0.3 + deep / 50),
        line: 'то есть упали от пика на 90% и больше',
        facts: { 'монет из топ-100 упали от своего рекорда на 90% и больше': `${deep} из ${withAth.length}` },
      });
    }
  }
  const with24 = top.filter((c) => Number.isFinite(ch24(c)));
  if (with24.length >= 50) {
    const up = with24.filter((c) => ch24(c) > 0).length;
    const down = with24.length - up;
    const majority = Math.max(up, down);
    add({
      key: 'green', big: `${majority} из ${with24.length}`, caption: up >= down ? 'крупнейших монет выросли за сутки' : 'крупнейших монет упали за сутки', bar: majority / with24.length,
      score: Math.min(1.2, (Math.abs(up - down) / with24.length) * 1.6),
      line: `биткоин за сутки ${fmtPct(ch24(btc))}`,
      facts: { 'монет из топ-100 выросли за сутки': `${up} из ${with24.length}`, 'монет из топ-100 упали за сутки': `${down} из ${with24.length}`, 'биткоин за сутки': fmtPct(ch24(btc)) },
    });
  }
  const dom = global?.market_cap_percentage?.btc;
  if (Number.isFinite(dom)) {
    add({
      key: 'dominance', big: fmtShare(dom), caption: 'всего крипторынка — это один биткоин', bar: dom / 100, score: 0.45,
      line: `весь рынок ${fmtBig(global.total_market_cap?.usd)}`,
      facts: { 'доля биткоина во всём рынке': fmtShare(dom), 'капитализация всего рынка': fmtBig(global.total_market_cap?.usd) },
    });
  }
  const stables = mc.markets.filter(isStableCoin).reduce((a, c) => a + (c.market_cap || 0), 0);
  if (stables > 1e9) {
    add({
      key: 'stables', big: fmtBig(stables), caption: 'лежит в стейблкоинах — криптодолларах', bar: null, score: 0.5,
      line: 'монеты, привязанные к доллару',
      facts: { 'капитализация стейблкоинов из топ-100': fmtBig(stables) },
    });
  }
  const vol = global?.total_volume?.usd;
  if (Number.isFinite(vol)) {
    add({
      key: 'volume', big: fmtBig(vol), caption: 'наторговали на крипторынке за сутки', bar: null, score: 0.4,
      line: `весь рынок ${fmtBig(global.total_market_cap?.usd)}`,
      facts: { 'объём торгов за сутки': fmtBig(vol), 'капитализация всего рынка': fmtBig(global.total_market_cap?.usd) },
    });
  }
  if (btc && Number.isFinite(ch1y(btc))) {
    add({
      key: 'btcyear', big: fmtPct(ch1y(btc)), caption: 'изменение цены биткоина за год', bar: null, score: Math.min(1, Math.abs(ch1y(btc)) / 80),
      line: `сейчас ${fmtPrice(btc.current_price)}`,
      facts: { 'биткоин за год': fmtPct(ch1y(btc)), 'цена биткоина сейчас': fmtPrice(btc.current_price) },
    });
  }
  const cooldown = 14 * 864e5;
  return out
    .filter((c) => !used[c.key] || now.getTime() - Date.parse(used[c.key]) > cooldown)
    .sort((a, b) => b.score - a.score);
}

// Фон рынка: чтобы пост был не про одну голую цифру, а с контекстом
export function marketBackground(mc) {
  if (!mc?.top?.length) return {};
  const with24 = mc.top.filter((c) => Number.isFinite(ch24(c)));
  const gainers = [...with24].sort((a, b) => ch24(b) - ch24(a)).slice(0, 3);
  const losers = [...with24].sort((a, b) => ch24(a) - ch24(b)).slice(0, 3);
  const eth = mc.markets.find((c) => c.id === 'ethereum');
  const bg = {};
  if (mc.btc) bg['биткоин'] = `${fmtPrice(mc.btc.current_price)}, за сутки ${fmtPct(ch24(mc.btc))}, за неделю ${fmtPct(ch7d(mc.btc))}`;
  if (eth) bg['эфир'] = `${fmtPrice(eth.current_price)}, за сутки ${fmtPct(ch24(eth))}, за неделю ${fmtPct(ch7d(eth))}`;
  if (Number.isFinite(mc.cap24)) bg['весь рынок за сутки'] = `${fmtPct(mc.cap24)}, капитализация ${fmtBig(mc.global?.total_market_cap?.usd)}`;
  if (Number.isFinite(mc.fng)) bg['индекс страха и жадности'] = `${mc.fng} из 100, ${mc.fngWord}`;
  bg['сильнее всех выросли за сутки (топ-100)'] = gainers.map((c) => `${label(c)} ${fmtPct(ch24(c))}`).join('; ');
  bg['сильнее всех упали за сутки (топ-100)'] = losers.map((c) => `${label(c)} ${fmtPct(ch24(c))}`).join('; ');
  return bg;
}

export function numberFacts({ pick, mc = null, now = new Date() }) {
  const bg = marketBackground(mc);
  return {
    facts: { 'цифра дня': `${pick.big} — ${pick.caption}`, ...pick.facts, ...(Object.keys(bg).length ? { 'фон рынка': bg } : {}) },
    mode: 'strict',
    card: { type: 'number', data: { date: ruDate(now), big: pick.big, caption: pick.caption, line: pick.line, bar: pick.bar, tiles: mc ? regular(mc.markets, 24).map(tileOf) : null } },
    meta: { number: pick.key },
    title: `Цифра дня: ${pick.big} ${pick.caption}`,
  };
}

// ——— Если бы купил год назад ———
export function pickIfBought(mc, used = {}, now = new Date()) {
  const fresh = (c) => !used[c.id] || now.getTime() - Date.parse(used[c.id]) > 30 * 864e5;
  const list = regular(mc.markets, 30).filter((c) => Number.isFinite(ch1y(c)) && fresh(c));
  if (!list.length) return null;
  return [...list].sort((a, b) => Math.abs(ch1y(b)) - Math.abs(ch1y(a)))[0];
}

function downsample(arr, n) {
  if (arr.length <= n) return arr;
  const out = [];
  for (let i = 0; i < n; i++) out.push(arr[Math.round((i * (arr.length - 1)) / (n - 1))]);
  return out;
}

export function ifboughtFacts({ coin, chart, now = new Date() }) {
  if (!chart?.length || chart.length < 30) throw new Error('нет истории цены за год');
  const p0 = chart[0].p;
  const p1 = coin.current_price;
  const value = (100 * p1) / p0;
  let peak = chart[0].p;
  let dd = 0;
  for (const { p } of [...chart, { p: p1 }]) {
    peak = Math.max(peak, p);
    dd = Math.min(dd, p / peak - 1);
  }
  const prices = chart.map((x) => x.p);
  const t0 = new Date(chart[0].t);
  const facts = {
    монета: label(coin),
    'вложение год назад': '100 $',
    'дата покупки': `${ruDate(t0)} ${t0.getUTCFullYear()}`,
    'стало бы сейчас': fmtPrice(value),
    'цена тогда': fmtPrice(p0),
    'цена сейчас': fmtPrice(p1),
    'изменение за год': fmtPct((value / 100 - 1) * 100),
    'самая глубокая просадка по пути': fmtPct(dd * 100),
    'максимум за год': fmtPrice(Math.max(...prices, p1)),
    'минимум за год': fmtPrice(Math.min(...prices, p1)),
  };
  return {
    facts,
    mode: 'strict',
    card: {
      type: 'ifbought',
      data: {
        date: ruDate(now),
        name: coinName(coin),
        symbol: sym(coin),
        toText: fmtPrice(value),
        change: value - 100,
        changeText: fmtPct(value - 100),
        ddText: fmtPct(dd * 100),
        series: downsample([...prices, p1], 160),
        periodText: `${ruDate(t0)} ${t0.getUTCFullYear()} — ${ruDate(now)} ${new Date(now).getUTCFullYear()}`,
      },
    },
    meta: { ifbought: coin.id },
    title: `Если бы купил ${coinName(coin)} год назад`,
    track: { coinId: coin.id, symbol: sym(coin), price: p1 },
  };
}

// ——— Что было дальше: ответ на старый пост, если цена с тех пор заметно ушла ———
export function followupThreshold(coinId, rank) {
  if (coinId === 'bitcoin' || coinId === 'ethereum') return 4;
  if (rank && rank <= 20) return 7;
  return 12;
}

export function followupCandidates(state, markets, now = new Date()) {
  const byId = new Map(markets.map((c) => [c.id, c]));
  const out = [];
  for (const [mid, p] of Object.entries(state.posts || {})) {
    if (!p.coin || !p.price || state.followed?.[mid]) continue;
    if (!['news', 'why', 'alert', 'ath', 'trending', 'ifbought'].includes(p.rubric)) continue;
    const age = (now.getTime() - Date.parse(p.at)) / 3600e3;
    if (age < 20 || age > 80) continue;
    const c = byId.get(p.coin);
    if (!c) continue;
    const change = (100 * (c.current_price - p.price)) / p.price;
    if (Math.abs(change) < followupThreshold(c.id, c.market_cap_rank)) continue;
    out.push({ mid: Number(mid), post: p, coin: c, change, score: Math.abs(change) / followupThreshold(c.id, c.market_cap_rank) });
  }
  return out.sort((a, b) => b.score - a.score);
}

export function followupFacts({ post, coin, change, now = new Date() }) {
  const when = new Date(post.at);
  const timeText = new Intl.DateTimeFormat('ru-RU', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(when);
  return {
    facts: {
      'о чём был пост': post.title,
      'когда вышел': `${ruDate(when)} в ${timeText}`,
      монета: label(coin),
      'цена в момент поста': fmtPrice(post.price),
      'цена сейчас': fmtPrice(coin.current_price),
      'изменение с момента поста': fmtPct(change),
      'за последние 24 часа': fmtPct(ch24(coin)),
    },
    mode: 'strict',
    card: null,
    meta: { followed: String(post.mid ?? '') },
    title: `Что было дальше: ${post.title}`,
    track: { coinId: coin.id, symbol: sym(coin), price: coin.current_price },
  };
}

// ——— Неделя впереди ———
const EVENT_WHY = {
  fomc: 'от ставки зависит, сколько стоят деньги',
  'fomc-strategy': 'без решения, но слова ФРС двигают рынок',
  cpi: 'инфляция решает, когда снизят ставку',
};

export function calendarFacts({ events, chain, now = new Date() }) {
  const h = halvingInfo(chain?.height, now);
  if (!events.length && !h) throw new Error('на неделе нет событий');
  const facts = {
    сегодня: ruDate(now),
    'события на ближайшие 7 дней (время для Киева, Москвы и Астаны)': events.map((e) => ({ событие: e.title, когда: e.allText, 'почему важно': EVENT_WHY[e.kind] })),
  };
  if (!events.length) facts['события на ближайшие 7 дней (время для Киева, Москвы и Астаны)'] = 'крупных событий по ставке и инфляции нет';
  if (h) facts['до халвинга биткоина'] = `${groupInt(h.blocksLeft)} блоков, примерно ${h.days} ${plural(h.days, 'день', 'дня', 'дней')}`;
  const short = (d) => new Intl.DateTimeFormat('ru-RU', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(d).replace('.', '').toUpperCase();
  const today = events.find((e) => e.isToday);
  return {
    facts,
    mode: 'strict',
    card: {
      type: 'calendar',
      data: {
        date: ruDate(now),
        rows: events.slice(0, 4).map((e) => ({ day: short(e.at), times: e.times, title: e.card, sub: EVENT_WHY[e.kind], today: e.isToday })),
        halving: h ? { days: h.days, progress: 1 - h.blocksLeft / 210000, text: `До халвинга биткоина ≈ ${h.days} ${plural(h.days, 'день', 'дня', 'дней')}` } : null,
      },
    },
    meta: {},
    title: today ? `Сегодня: ${today.title.toLowerCase()}` : 'Неделя впереди: события, которые качнут рынок',
  };
}

// ——— Ответ подписчику и разбор идеи редактора ———
export function answerFacts({ question, now = new Date() }) {
  const q = String(question.text).replace(/\s+/g, ' ').trim();
  return {
    facts: { 'вопрос подписчика': q },
    mode: 'evergreen',
    card: { type: 'text', data: { label: 'ВОПРОС ПОДПИСЧИКА', title: q.length > 110 ? `${q.slice(0, 108)}…` : q, accent: 'gold', date: ruDate(now), sub: 'Отвечаем на вопросы из комментариев' } },
    meta: { answered: question.id },
    title: `Ответ подписчику: ${q.slice(0, 80)}`,
  };
}

export function ideaFacts({ idea, now = new Date() }) {
  return {
    facts: { тема: idea.title },
    mode: 'evergreen',
    card: { type: 'text', data: { label: 'РАЗБОР', title: idea.title, accent: 'gold', date: ruDate(now), sub: 'Разбираем без сложных слов' } },
    meta: { ideaUsed: idea.id },
    title: idea.title,
  };
}

// ——— Итоги прогноза ———
export function resultFacts({ poll, counts, btc, now = new Date() }) {
  const price = btc.current_price;
  const idx = price < poll.lo ? 0 : price <= poll.hi ? 1 : 2;
  const real = counts.slice(0, 3);
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total) throw new Error('в опросе никто не голосовал');
  const guessers = real[idx] || 0;
  const majority = real.indexOf(Math.max(...real));
  return {
    facts: {
      'вопрос опроса': poll.question,
      'цена биткоина в день опроса': fmtPrice(poll.price),
      'цена биткоина сейчас': fmtPrice(price),
      'изменение за это время': fmtPct((100 * (price - poll.price)) / poll.price),
      'как голосовали': poll.options.map((o, i) => ({ вариант: o, голосов: `${counts[i] || 0}`, доля: fmtShare((100 * (counts[i] || 0)) / total, 0) })),
      'верный вариант': poll.options[idx],
      'угадали': `${fmtShare((100 * guessers) / total, 0)} проголосовавших`,
      'большинство выбрало': poll.options[majority],
      'большинство угадало': majority === idx ? 'да' : 'нет',
    },
    mode: 'strict',
    card: null,
    meta: { resultDone: String(poll.mid) },
    title: 'Итоги прогноза по биткоину',
  };
}

// ——— Лучшее за неделю (без нейросети: ссылки на посты канала) ———
const BEST_CLOSERS = [
  'Пропустил что-то — самое время наверстать.',
  'По вашим реакциям бот решает, о чём писать дальше, так что они правда работают.',
  'Какие рубрики хотите чаще — голосуйте реакциями, бот их считает.',
];

export function bestPost({ top, channel, rnd = Math.random }) {
  if (top.length < 3) throw new Error('за неделю мало постов с реакциями');
  const handle = String(channel || '').startsWith('@') ? channel.slice(1) : null;
  const medals = ['🥇', '🥈', '🥉'];
  const lines = top.slice(0, 3).map((p, i) => {
    const title = escapeHtml(p.title || 'пост');
    const link = handle ? `<a href="https://t.me/${handle}/${p.mid}">${title}</a>` : title;
    const n = p.reactions || 0;
    return `${medals[i]} ${link} — ${n} ${plural(n, 'реакция', 'реакции', 'реакций')}`;
  });
  const hook = 'Неделя на канале: что вы оценили больше всего';
  const closer = BEST_CLOSERS[Math.floor(rnd() * BEST_CLOSERS.length)];
  return { hook, html: `<b>${hook}</b>\n\n${lines.join('\n')}\n\n${closer}`, title: hook };
}

// ——— Викторины ———
const clip = (s, n) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);

function shuffle(arr, rnd) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function marketQuiz(mc, rnd = Math.random) {
  const kinds = ['leader', 'supply', 'dominance'];
  for (const kind of shuffle(kinds, rnd)) {
    if (kind === 'leader') {
      const top20 = regular(mc.markets, 20).filter((c) => Number.isFinite(ch7d(c)));
      if (top20.length < 8) continue;
      const leader = best(top20, ch7d, 1);
      const others = shuffle(top20.filter((c) => c !== leader), rnd).slice(0, 3);
      const opts = shuffle([leader, ...others], rnd);
      return {
        kind: 'leader',
        question: 'Какая монета из топ-20 сильнее всех выросла за последнюю неделю?',
        options: opts.map((c) => clip(`${coinName(c)} (${sym(c)})`, 100)),
        correct: opts.indexOf(leader),
        explanation: clip(`${label(leader)} ${fmtPct(ch7d(leader))} за 7 дней. Биткоин за то же время ${fmtPct(ch7d(mc.btc))}.`, 200),
      };
    }
    if (kind === 'supply') {
      const circ = mc.btc?.circulating_supply;
      if (!Number.isFinite(circ)) continue;
      const c = Math.round((100 * circ) / BTC_MAX);
      const pool = [50, 65, 80, 99].filter((d) => Math.abs(d - c) >= 4).slice(0, 3);
      const opts = shuffle([c, ...pool], rnd);
      return {
        kind: 'supply',
        question: 'Какая доля всех биткоинов, которые вообще будут существовать, уже добыта?',
        options: opts.map((v) => `Около ${v}%`),
        correct: opts.indexOf(c),
        explanation: clip(`Добыто ${groupInt(circ)} из 21 млн. Награда майнерам делится пополам раз в четыре года, поэтому последние монеты добудут только около 2140 года.`, 200),
      };
    }
    if (kind === 'dominance') {
      const d = mc.global?.market_cap_percentage?.btc;
      if (!Number.isFinite(d)) continue;
      const c = Math.round(d / 5) * 5;
      const pool = [c - 25, c - 15, c + 15, c - 35].filter((v) => v >= 5 && v <= 95 && v !== c).slice(0, 3);
      if (pool.length < 3) continue;
      const opts = shuffle([c, ...pool], rnd);
      return {
        kind: 'dominance',
        question: 'Какая доля всего крипторынка сейчас приходится на один биткоин?',
        options: opts.map((v) => `Около ${v}%`),
        correct: opts.indexOf(c),
        explanation: clip(`Сейчас ${fmtShare(d)}. Остальное делят эфир, стейблкоины и тысячи альткоинов.`, 200),
      };
    }
  }
  return null;
}

export function quizContent({ mc, used = [], rnd = Math.random, preferMarket = true }) {
  // Викторины — по рынку (кто вырос сильнее, доля биткоина, сколько добыто). Сленг — только если рынок не дал вопроса.
  if (preferMarket) {
    const q = marketQuiz(mc, rnd);
    if (q) return { quiz: q, meta: {}, title: `Викторина: ${q.question}` };
  }
  const { entry, reset } = pickTerm({ used, rnd });
  const q = slangQuiz(entry, rnd);
  return { quiz: { ...q, kind: 'slang' }, meta: { quiz: entry.id, quizReset: reset }, title: `Викторина: что значит «${entry.term}»` };
}

// ——— Опрос «О чём написать» ———
export function voteContent({ state, rnd = Math.random }) {
  const opts = [];
  const plain = pickTopic(PLAIN_TOPICS, state.used.plain, rnd);
  opts.push({ title: plain.topic, job: { rubric: 'plain', topicIdx: plain.idx } });
  const scam = pickTopic(SCAM_TOPICS, state.used.scam, rnd);
  opts.push({ title: `Как разводят: ${scam.topic.charAt(0).toLowerCase()}${scam.topic.slice(1)}`, job: { rubric: 'scam', topicIdx: scam.idx } });
  let extra = pickTopic(PLAIN_TOPICS, [...state.used.plain, plain.idx], rnd);
  if (extra.idx === plain.idx) extra = pickTopic(PLAIN_TOPICS, [plain.idx], rnd);
  opts.push({ title: extra.topic, job: { rubric: 'plain', topicIdx: extra.idx } });
  const q = (state.questions || []).find((x) => x.status === 'new' || x.status === 'notified');
  if (q) opts.push({ title: q.text, job: { rubric: 'answer', questionId: q.id } });
  else {
    let alt = pickTopic(SCAM_TOPICS, [...state.used.scam, scam.idx], rnd);
    if (alt.idx === scam.idx) alt = pickTopic(SCAM_TOPICS, [scam.idx], rnd);
    opts.push({ title: `Как разводят: ${alt.topic.charAt(0).toLowerCase()}${alt.topic.slice(1)}`, job: { rubric: 'scam', topicIdx: alt.idx } });
  }
  const options = opts.map((o) => clip(o.title.replace(/\s+/g, ' '), 100));
  const question = 'О чём сделать разбор на этой неделе? Победитель выйдет в ближайшие дни';
  return {
    poll: { question, options },
    pollMeta: { kind: 'vote', question, options, jobs: opts.map((o) => o.job) },
    meta: {},
    title: 'Опрос: о чём написать',
  };
}

export const glossarySize = () => GLOSSARY.length;
