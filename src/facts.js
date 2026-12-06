// Из сырых данных делаем «факты» для нейросети (уже отформатированные строки)
// и данные для картинки. Нейросеть получает только эти строки — других цифр у неё нет.
import { fmtPrice, fmtPct, fmtBig, fmtShare, groupInt } from './format.js';
import { isRegularCoin } from './data.js';
import { fngColor as fngColorHex, trendColor as trendColorHex } from './cards.js';
import { storyLines, storyMark, storySources } from './news.js';
import { KEY_COINS, MAJORS, MEMES, ALERT_RULES, ALERT_COIN_COOLDOWN_H, ATH_TOP_N, MARKET_MOVE, FOLLOW_SUPPRESS_H, ruDate, TZ, kyivNow } from './config.js';

const RU_NAMES = {
  bitcoin: 'Биткоин',
  ethereum: 'Эфир',
  solana: 'Solana',
  binancecoin: 'Binance Coin',
  ripple: 'Ripple',
  'the-open-network': 'Toncoin',
  dogecoin: 'Dogecoin',
  cardano: 'Cardano',
  tron: 'TRON',
};

export const coinName = (c) => RU_NAMES[c.id] || c.name;
export const sym = (c) => String(c.symbol || '').toUpperCase();
export const label = (c) => `${coinName(c)} (${sym(c)})`;
export const ch1h = (c) => c.price_change_percentage_1h_in_currency;
export const ch24 = (c) => c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h;
export const ch7d = (c) => c.price_change_percentage_7d_in_currency;
export const ch1y = (c) => c.price_change_percentage_1y_in_currency;
export const spark7 = (c) => c.sparkline_in_7d?.price || [];
export const spark24 = (c) => spark7(c).slice(-25);

const FNG_RU = {
  'Extreme Fear': 'сильный страх',
  Fear: 'страх',
  Neutral: 'нейтрально',
  Greed: 'жадность',
  'Extreme Greed': 'сильная жадность',
};
export const fngLabel = (f) => FNG_RU[f?.value_classification] || 'нейтрально';
export const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function regular(markets, n = 100) {
  return markets.filter(isRegularCoin).slice(0, n);
}

export function best(list, fn, dir = 1) {
  return [...list].filter((c) => Number.isFinite(fn(c))).sort((a, b) => dir * (fn(b) - fn(a)))[0];
}

function timeKyiv(date) {
  return new Intl.DateTimeFormat('ru-RU', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(date);
}

// ——— Рынок за ночь ———
export function marketFacts({ markets, extra = [], global, fng, now = new Date() }) {
  const byId = new Map([...markets, ...extra].map((c) => [c.id, c]));
  const coins = KEY_COINS.map((id) => byId.get(id)).filter(Boolean);
  for (const c of regular(markets)) {
    if (coins.length >= 6) break;
    if (!coins.includes(c)) coins.push(c);
  }
  const top = regular(markets);
  const up = top.filter((c) => ch24(c) > 0).length;
  const gainer = best(top, ch24, 1);
  const loser = best(top, ch24, -1);
  const capText = fmtBig(global.total_market_cap.usd);
  const capCh = global.market_cap_change_percentage_24h_usd;
  const fngNow = fng[0];

  const facts = {
    дата: ruDate(now),
    'главные монеты': coins.map((c) => ({
      монета: label(c),
      цена: fmtPrice(c.current_price),
      'за 24 часа': fmtPct(ch24(c)),
      'за 7 дней': fmtPct(ch7d(c)),
    })),
    'весь крипторынок': { капитализация: capText, 'за 24 часа': fmtPct(capCh) },
    'доля биткоина в рынке': fmtShare(global.market_cap_percentage.btc),
    'индекс страха и жадности': `${fngNow.value} из 100 — ${fngLabel(fngNow)}`,
    'монет из топ-100, которые выросли за сутки': `${up} из ${top.length}`,
    'лидер роста топ-100': `${label(gainer)} ${fmtPct(ch24(gainer))} за 24 часа`,
    'лидер падения топ-100': `${label(loser)} ${fmtPct(ch24(loser))} за 24 часа`,
  };
  const card = {
    type: 'board',
    data: {
      date: ruDate(now),
      coins: coins.map((c) => ({
        symbol: sym(c),
        name: coinName(c),
        priceText: fmtPrice(c.current_price),
        changeText: fmtPct(ch24(c)),
        change24: ch24(c),
        spark: spark24(c),
      })),
      capText,
      capChangeText: fmtPct(capCh),
      capChange: capCh,
      fngValue: Number(fngNow.value),
      fngWord: capitalize(fngLabel(fngNow)),
    },
  };
  return { facts, card, meta: {} };
}

// ——— Карта рынка ———
// Плитка для тепловой карты: символ, цена, изменение, капитализация (от неё размер)
export const tileOf = (c) => ({ symbol: sym(c), change24: ch24(c), changeText: fmtPct(ch24(c)), priceText: fmtPrice(c.current_price), mcap: c.market_cap || 0, image: c.image || null });

// Итог дня по альтам и мемам: отдельных постов про них нет, всё — здесь
export function altsDigest(markets, now = new Date()) {
  const alts = regular(markets, 100).filter((c) => !MAJORS.includes(c.id) && Number.isFinite(ch24(c)));
  const line = (list) => list.map((c) => `${sym(c)} ${fmtPct(ch24(c))}`).join(', ');
  const up = [...alts].sort((a, b) => ch24(b) - ch24(a)).slice(0, 4);
  const down = [...alts].sort((a, b) => ch24(a) - ch24(b)).slice(0, 4);
  const memes = markets.filter((c) => MEMES.includes(c.id) && Number.isFinite(ch24(c))).slice(0, 6);
  const records = regular(markets, 100).filter((c) => !MAJORS.includes(c.id) && c.ath_date && now.getTime() - Date.parse(c.ath_date) < 24 * 3600e3 && c.ath_change_percentage >= -3);
  const out = {
    'альты дня (топ-100 без главных монет): сильнее всех выросли': line(up),
    'альты дня: сильнее всех упали': line(down),
  };
  if (memes.length) out['мемкоины за сутки'] = line(memes);
  if (records.length) out['новый рекорд цены за сутки'] = records.slice(0, 3).map((c) => `${label(c)} ${fmtPrice(c.current_price)}`).join(', ');
  return out;
}

export function heatmapFacts({ markets, now = new Date() }) {
  const top = regular(markets, 30);
  const up = top.filter((c) => ch24(c) > 0).length;
  const gainer = best(top, ch24, 1);
  const loser = best(top, ch24, -1);
  const btc = markets.find((c) => c.id === 'bitcoin');
  const facts = {
    дата: ruDate(now),
    'монет из топ-30, которые выросли за сутки': `${up} из ${top.length}`,
    'монет из топ-30, которые упали за сутки': `${top.length - up} из ${top.length}`,
    'биткоин за 24 часа': btc ? fmtPct(ch24(btc)) : '—',
    'лучшая из топ-30': `${label(gainer)} ${fmtPct(ch24(gainer))}`,
    'худшая из топ-30': `${label(loser)} ${fmtPct(ch24(loser))}`,
    ...altsDigest(markets, now),
  };
  const card = {
    type: 'heatmap',
    data: {
      date: ruDate(now),
      tiles: top.map(tileOf),
      up,
      down: top.length - up,
    },
  };
  return { facts, card, meta: {} };
}

// ——— Почему это случилось ———
export function matchHeadlines(coin, headlines) {
  const s = sym(coin);
  const names = [coin.name, coinName(coin)].filter((n) => n && n.length > 2);
  const re = new RegExp(`(^|[^\\p{L}\\d])(${[s, ...names].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})([^\\p{L}\\d]|$)`, 'iu');
  return headlines.filter((h) => re.test(h.title));
}

export function whyFacts({ markets, headlines = [], recentMovers = [], now = new Date() }) {
  const recent = new Set(recentMovers.map((r) => r.id));
  // «Почему вырос/упал» — только про главные монеты
  const candidates = markets
    .filter((c) => MAJORS.includes(c.id) && Number.isFinite(ch24(c)) && Math.abs(ch24(c)) >= 3 && !recent.has(c.id))
    .sort((a, b) => Math.abs(ch24(b)) - Math.abs(ch24(a)))
    .slice(0, 8);
  if (!candidates.length) throw new Error('Нет монет для разбора');
  let coin = candidates[0];
  let matched = matchHeadlines(coin, headlines);
  for (const c of candidates) {
    const m = matchHeadlines(c, headlines);
    if (m.length) {
      coin = c;
      matched = m;
      break;
    }
  }
  const btc = markets.find((c) => c.id === 'bitcoin');
  const facts = {
    монета: label(coin),
    'место по капитализации': `№${coin.market_cap_rank}`,
    'цена сейчас': fmtPrice(coin.current_price),
    'за 24 часа': fmtPct(ch24(coin)),
    'за 7 дней': fmtPct(ch7d(coin)),
    'биткоин за 24 часа': btc ? fmtPct(ch24(btc)) : '—',
  };
  const card = {
    type: 'why',
    data: {
      date: ruDate(now),
      name: coinName(coin),
      symbol: sym(coin),
      rank: coin.market_cap_rank,
      changeText: fmtPct(ch24(coin)),
      change24: ch24(coin),
      priceText: fmtPrice(coin.current_price),
      change7dText: fmtPct(ch7d(coin)),
      change7d: ch7d(coin),
      spark7d: spark7(coin),
    },
  };
  return {
    facts,
    card,
    newsAboutCoin: matched.slice(0, 6).map((h) => `${h.title} (${h.source})`),
    sources: storySources({ items: matched.slice(0, 6) }),
    otherNews: headlines.filter((h) => !matched.includes(h)).slice(0, 8).map((h) => `${h.title} (${h.source})`),
    meta: { mover: { id: coin.id, at: now.toISOString() } },
  };
}

// ——— Что сейчас ищут ———
export function trendingFacts({ trending, headlines = [], now = new Date() }) {
  const items = trending.slice(0, 7).map((it) => {
    const change = it.data?.price_change_percentage_24h?.usd;
    return {
      symbol: String(it.symbol || '').toUpperCase(),
      name: it.name,
      rank: it.market_cap_rank,
      change24: change,
      changeText: fmtPct(change),
    };
  });
  if (!items.length) throw new Error('Пустой список трендов');
  const facts = {
    дата: ruDate(now),
    'самые популярные монеты в поиске CoinGecko за сутки': items.map((it, i) => ({
      место: `${i + 1}`,
      монета: `${it.name} (${it.symbol})`,
      'место по капитализации': it.rank ? `№${it.rank}` : 'нет данных',
      'цена за 24 часа': it.changeText,
    })),
  };
  const news = headlines
    .filter((h) => items.some((it) => matchHeadlines({ symbol: it.symbol, name: it.name, id: '' }, [h]).length))
    .slice(0, 6)
    .map((h) => `${h.title} (${h.source})`);
  return { facts, card: { type: 'trending', data: { date: ruDate(now), items } }, newsAboutCoin: news, meta: {} };
}

// ——— Неделя в цифрах ———
export function weekFacts({ markets, fng, now = new Date() }) {
  const top = regular(markets);
  const btc = markets.find((c) => c.id === 'bitcoin');
  const eth = markets.find((c) => c.id === 'ethereum');
  const gainer = best(top, ch7d, 1);
  const loser = best(top, ch7d, -1);
  const up = top.filter((c) => ch7d(c) > 0).length;
  const fNow = fng[0];
  const fWeek = fng[Math.min(7, fng.length - 1)];
  const weekAgo = new Date(now.getTime() - 6 * 864e5);
  const range = `${ruDate(weekAgo)} — ${ruDate(now)}`;
  const facts = {
    период: range,
    'биткоин за 7 дней': fmtPct(ch7d(btc)),
    'цена биткоина сейчас': fmtPrice(btc.current_price),
    'эфир за 7 дней': fmtPct(ch7d(eth)),
    'лидер роста недели в топ-100': `${label(gainer)} ${fmtPct(ch7d(gainer))}`,
    'лидер падения недели в топ-100': `${label(loser)} ${fmtPct(ch7d(loser))}`,
    'монет из топ-100, которые выросли за неделю': `${up} из ${top.length}`,
    'индекс страха и жадности неделю назад': `${fWeek.value} из 100 — ${fngLabel(fWeek)}`,
    'индекс страха и жадности сейчас': `${fNow.value} из 100 — ${fngLabel(fNow)}`,
  };
  const card = {
    type: 'week',
    data: {
      range,
      btcChange7: ch7d(btc),
      btcChange7Text: fmtPct(ch7d(btc)),
      btcPriceText: fmtPrice(btc.current_price),
      spark7d: spark7(btc),
      stats: [
        { label: 'Эфир за неделю', value: fmtPct(ch7d(eth)), color: trendColorHex(ch7d(eth)) },
        { label: 'Лидер недели', value: fmtPct(ch7d(gainer)), color: trendColorHex(ch7d(gainer)), sub: coinName(gainer).length <= 12 ? `${coinName(gainer)} (${sym(gainer)})` : sym(gainer) },
        { label: 'Настроение рынка', value: capitalize(fngLabel(fNow)), color: fngColorHex(fNow.value), sub: `неделю назад: ${fngLabel(fWeek)}` },
      ],
    },
  };
  return { facts, card, meta: {} };
}

// Изменение цены за последние h часов по почасовому графику CoinGecko
export function changeOver(c, h) {
  const sp = spark7(c);
  const old = sp[sp.length - 1 - h];
  if (!Number.isFinite(old) || !old || !c.current_price) return NaN;
  return (c.current_price / old - 1) * 100;
}

// ——— Большое движение биткоина или эфира: за час, за 4 часа, за сутки или пробой круглого уровня ———
export function detectMarketMove(markets, moves = {}, now = new Date()) {
  for (const id of Object.keys(MARKET_MOVE)) {
    const c = markets.find((m) => m.id === id);
    if (!c?.current_price) continue;
    const r = MARKET_MOVE[id];
    // Эфир вслед за биткоином в ту же сторону — уже есть в посте про биткоин
    const btcMove = moves.bitcoin;
    if (id !== 'bitcoin' && btcMove && now.getTime() - Date.parse(btcMove.at) < FOLLOW_SUPPRESS_H * 3600e3 && Math.sign(ch24(c) || ch1h(c)) === Math.sign(btcMove.change)) continue;
    const ch = { h1: ch1h(c), h4: changeOver(c, 4), h24: ch24(c) };
    const last = moves[id];
    const price = c.current_price;
    const lvl = (p) => Math.floor(p / r.step);
    const crossed = last?.price ? lvl(price) !== lvl(last.price) : false;
    // какой период самый громкий
    const hits = ['h24', 'h4', 'h1'].filter((k) => Number.isFinite(ch[k]) && Math.abs(ch[k]) >= r[k]);
    if (!hits.length && !crossed) continue;
    if (last) {
      const since = now.getTime() - Date.parse(last.at);
      const further = Math.abs(price / last.price - 1) * 100;
      // уже писали: повторяем, только если цена ушла сильно дальше или пробит новый уровень
      if (since < 4 * 3600e3 && further < 7) continue;
      if (since < 12 * 3600e3 && further < 5 && !crossed) continue;
      if (since < 24 * 3600e3 && further < 3) continue;
    }
    const period = hits[0] || (Math.abs(ch.h4) >= Math.abs(ch.h1) ? 'h4' : 'h1');
    return { coin: c, period, change: ch[period], changes: ch, crossed, level: crossed ? (price > last.price ? lvl(price) : lvl(last.price)) * r.step : null };
  }
  return null;
}

// ——— Молния: резкое движение альткоина за час ———
export function detectAlert(markets, alertsState = {}, now = new Date(), moves = {}) {
  // только главные монеты (без биткоина и эфира — у них своя проверка); альты и мемы — в итогах дня
  const top = markets.filter((c) => c.id in ALERT_RULES);
  const cooldown = ALERT_COIN_COOLDOWN_H * 3600e3;
  const btc = markets.find((c) => c.id === 'bitcoin');
  const btcMove = moves.bitcoin && now.getTime() - Date.parse(moves.bitcoin.at) < FOLLOW_SUPPRESS_H * 3600e3 ? moves.bitcoin : null;
  let bestHit = null;
  for (const c of top) {
    const ch = ch1h(c);
    if (!Number.isFinite(ch)) continue;
    const limit = ALERT_RULES[c.id];
    if (Math.abs(ch) < limit) continue;
    const last = alertsState[c.id];
    if (last && now.getTime() - Date.parse(last) < cooldown) continue;
    // Альт просто идёт за биткоином (тот же знак, после молнии по биткоину) — не отдельная новость
    if (btcMove && Math.sign(ch) === Math.sign(btcMove.change) && Math.abs(ch) < 2 * limit) continue;
    const score = Math.abs(ch) / limit;
    if (!bestHit || score > bestHit.score) bestHit = { coin: c, score };
  }
  return bestHit?.coin || null;
}

export function alertFacts({ coin, markets, now = new Date() }) {
  const btc = markets.find((c) => c.id === 'bitcoin');
  const facts = {
    монета: label(coin),
    'изменение за последний час': fmtPct(ch1h(coin)),
    'изменение за 24 часа': fmtPct(ch24(coin)),
    'цена сейчас': fmtPrice(coin.current_price),
    'место по капитализации': `№${coin.market_cap_rank}`,
  };
  if (coin.id !== 'bitcoin' && btc) facts['биткоин за этот час'] = fmtPct(ch1h(btc));
  const card = {
    type: 'alert',
    data: {
      name: coinName(coin),
      symbol: sym(coin),
      change1h: ch1h(coin),
      changeText: fmtPct(ch1h(coin)),
      change24: ch24(coin),
      change24Text: fmtPct(ch24(coin)),
      priceText: fmtPrice(coin.current_price),
      spark24: [...spark24(coin).slice(0, -1), coin.current_price],
      time: timeKyiv(now),
    },
  };
  return { facts, card, meta: { alert: { id: coin.id, at: now.toISOString() } } };
}

const PERIOD_RU = { h1: 'за последний час', h4: 'за 4 часа', h24: 'за сутки' };
export function marketMoveFacts({ move, markets, now = new Date() }) {
  const c = move.coin;
  const sp = [...spark24(c).slice(0, -1), c.current_price];
  const lo = Math.min(...sp);
  const hi = Math.max(...sp);
  const top20 = regular(markets, 20).filter((m) => m.id !== c.id);
  const down = top20.filter((m) => ch24(m) < 0).length;
  const losers = [...top20].sort((a, b) => ch24(a) - ch24(b)).slice(0, 3);
  const gainers = [...top20].sort((a, b) => ch24(b) - ch24(a)).slice(0, 3);
  const facts = {
    монета: label(c),
    'цена сейчас': fmtPrice(c.current_price),
    'движение': `${fmtPct(move.change)} ${PERIOD_RU[move.period]}`,
    'за час': fmtPct(move.changes.h1),
    'за 4 часа': fmtPct(move.changes.h4),
    'за 24 часа': fmtPct(move.changes.h24),
    'минимум за сутки (по часовому графику)': fmtPrice(lo),
    'максимум за сутки (по часовому графику)': fmtPrice(hi),
    'остальной топ-20 за сутки': `упали ${down} из ${top20.length}`,
    [move.change < 0 ? 'сильнее всех упали' : 'сильнее всех выросли']: (move.change < 0 ? losers : gainers).map((m) => `${sym(m)} ${fmtPct(ch24(m))}`).join(', '),
  };
  if (move.level) facts['пробит круглый уровень'] = fmtPrice(move.level);
  const card = {
    type: 'alert',
    data: {
      name: coinName(c),
      symbol: sym(c),
      change1h: move.change,
      changeText: fmtPct(move.change),
      periodText: PERIOD_RU[move.period],
      // справа — другой период, чтобы не повторять большую цифру
      subText: move.period === 'h24' ? `за 4 часа ${fmtPct(move.changes.h4)}` : `за сутки ${fmtPct(ch24(c))}`,
      subChange: move.period === 'h24' ? move.changes.h4 : ch24(c),
      change24: ch24(c),
      change24Text: fmtPct(ch24(c)),
      priceText: fmtPrice(c.current_price),
      spark24: sp,
      time: timeKyiv(now),
    },
  };
  return { facts, card, meta: { alert: { id: c.id, at: now.toISOString() }, move: { id: c.id, at: now.toISOString(), price: c.current_price, change: move.change } } };
}

// ——— Новый рекорд (исторический максимум) ———
export function detectAth(markets, athState = {}, now = new Date()) {
  // отдельный пост о рекорде — только для главных монет; рекорды остальных попадают в итоги дня
  for (const c of markets.filter((m) => MAJORS.includes(m.id))) {
    if (!c.ath_date || !Number.isFinite(c.ath_change_percentage)) continue;
    const age = now.getTime() - Date.parse(c.ath_date);
    if (age < 0 || age > 3 * 3600e3) continue;
    if (c.ath_change_percentage < -1) continue;
    const last = athState[c.id];
    if (last && now.getTime() - Date.parse(last) < 24 * 3600e3) continue;
    return c;
  }
  return null;
}

export function athFacts({ coin, now = new Date() }) {
  const facts = {
    монета: label(coin),
    'новый исторический максимум цены': fmtPrice(coin.ath),
    'цена сейчас': fmtPrice(coin.current_price),
    'за 24 часа': fmtPct(ch24(coin)),
    'за 7 дней': fmtPct(ch7d(coin)),
    'место по капитализации': `№${coin.market_cap_rank}`,
  };
  const card = {
    type: 'ath',
    data: {
      date: ruDate(now),
      name: coinName(coin),
      symbol: sym(coin),
      priceText: fmtPrice(coin.ath),
      change7d: ch7d(coin),
      change7dText: fmtPct(ch7d(coin)),
      spark7d: [...spark7(coin), coin.current_price],
    },
  };
  return { facts, card, meta: { ath: { id: coin.id, at: now.toISOString() } } };
}

// ——— Вечные темы ———
export function topicFacts({ topic, rubric, now = new Date() }) {
  const isScam = rubric === 'scam';
  return {
    facts: { тема: topic },
    card: {
      type: 'text',
      data: {
        label: isScam ? 'КАК РАЗВОДЯТ' : 'ПРОСТЫМИ СЛОВАМИ',
        title: topic,
        accent: isScam ? 'red' : 'gold',
        date: ruDate(now),
        sub: isScam ? 'Сохрани, чтобы не попасться' : 'Объясняем без сложных слов',
      },
    },
    meta: {},
  };
}

// ——— Опрос недели ———
function roundStep(p) {
  if (p >= 20000) return 1000;
  if (p >= 2000) return 100;
  if (p >= 200) return 10;
  return 1;
}

// Прогноз на неделю вперёд: итоги бот подведёт сам, ответом на этот опрос
export function pollFacts({ markets, now = new Date() }) {
  const btc = markets.find((c) => c.id === 'bitcoin');
  const p = btc.current_price;
  const step = roundStep(p);
  const lo = Math.round((p * 0.95) / step) * step;
  const hi = Math.round((p * 1.05) / step) * step;
  // Суббота → итоги в воскресенье через 8 дней, в другие дни — ровно через неделю
  const sat = kyivNow(now).weekday === 6;
  const resolve = new Date(now.getTime() + (sat ? 8 : 7) * 864e5);
  const question = `Где будет биткоин ${sat ? 'в воскресенье' : 'через неделю'}, ${ruDate(resolve)}? Сейчас ${fmtPrice(p)}`;
  const options = [`Ниже ${groupInt(lo)} $`, `От ${groupInt(lo)} до ${groupInt(hi)} $`, `Выше ${groupInt(hi)} $`, 'Не угадываю, смотрю результаты 👀'];
  return {
    poll: { question, options },
    pollMeta: { kind: 'predict', question, options, lo, hi, price: p, resolveDate: new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(resolve) },
    meta: {},
  };
}

// ——— Разбор новости ———
export function newsFacts({ story, now = new Date() }) {
  const coin = story.items.flatMap((i) => i.coins)[0];
  const sources = [...new Set(story.items.map((i) => i.source))];
  const cite = storySources(story);
  const facts = {
    дата: ruDate(now),
    'кто сообщил': cite.map((s) => s.name).join(', '),
    'сколько изданий написали об этом': `${sources.length}`,
  };
  if (sources.length === 1) facts['подтверждение'] = `пока сообщает только ${sources[0]}`;
  if (coin) {
    Object.assign(facts, {
      'монета в новости': label(coin),
      'цена сейчас': fmtPrice(coin.current_price),
      'за 24 часа': fmtPct(ch24(coin)),
      'за 7 дней': fmtPct(ch7d(coin)),
    });
  }
  const card = {
    type: 'news',
    needsTitle: true,
    data: {
      date: ruDate(now),
      title: '',
      sources,
      coin: coin ? { symbol: sym(coin), name: coinName(coin), priceText: fmtPrice(coin.current_price), changeText: fmtPct(ch24(coin)), change24: ch24(coin) } : null,
    },
  };
  const newsAt = Math.max(...story.items.map((i) => i.time || 0)) || null;
  return { facts, card, news: storyLines(story), sources: cite, newsAt, meta: { story: storyMark(story, now) } };
}
