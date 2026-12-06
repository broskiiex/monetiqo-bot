// Шаблоны E и F: обзор актива и данные сети биткоина.
// Всё — цифры из API с периодом рядом; нейросеть только пересказывает.
import { fmtPrice, fmtPct, fmtBig, groupInt } from './format.js';
import { ruDate } from './config.js';
import { coinName, sym, label, ch24, ch7d } from './facts.js';
import { halvingInfo } from './events.js';

const NB = ' ';
const comma = (x, d = 1) => x.toFixed(d).replace('.', ',');
const dateRu = (t) => new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Kyiv', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(t));
const shortDate = (t) => new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Kyiv', day: 'numeric', month: 'long' }).format(new Date(t));

// ——— E. Обзор актива ———
// coin — монета из CoinGecko markets, daily — [{t, p}] за год, ta — technicals(), candles — дневные свечи
export function assetFacts({ coin, daily = [], ta = null, candles = null, now = new Date() }) {
  const price = coin.current_price;
  const p30 = daily.length > 31 ? daily[daily.length - 31].p : null;
  const ch30 = coin.price_change_percentage_30d_in_currency ?? (p30 ? (price / p30 - 1) * 100 : NaN);
  const toAth = Number.isFinite(coin.ath_change_percentage) ? coin.ath_change_percentage : coin.ath ? (price / coin.ath - 1) * 100 : NaN;
  const facts = {
    монета: label(coin),
    'место по капитализации': `№${coin.market_cap_rank}`,
    'цена сейчас': fmtPrice(price),
    'изменение за 24 часа': fmtPct(ch24(coin)),
    'изменение за 7 дней': fmtPct(ch7d(coin)),
    'изменение за 30 дней': fmtPct(ch30),
  };
  if (Number.isFinite(coin.market_cap)) facts['капитализация'] = fmtBig(coin.market_cap);
  if (Number.isFinite(coin.total_volume)) facts['объём торгов за 24 часа'] = fmtBig(coin.total_volume);
  if (coin.ath) facts['исторический максимум'] = `${fmtPrice(coin.ath)}${coin.ath_date ? `, ${dateRu(coin.ath_date)}` : ''}`;
  if (Number.isFinite(toAth) && toAth < -0.5) facts['до исторического максимума'] = `цена на ${comma(Math.abs(toAth))}% ниже`;
  if (ta) facts['тех. картина (посчитано по графику)'] = ta.facts;

  const r = ta?.rsi;
  // Индикаторы для карточки — коротко и с таймфреймом в подписи
  const indicators = [];
  if (Number.isFinite(r)) indicators.push({ label: 'RSI(14) · 1D', value: String(Math.round(r)), tone: r < 30 ? 'up' : r > 70 ? 'down' : 'flat' });
  if (ta?.macd) indicators.push({ label: 'MACD · 1D', value: ta.macd.line > ta.macd.signal ? 'рост' : 'снижение', tone: ta.macd.line > ta.macd.signal ? 'up' : 'down' });
  if (Number.isFinite(ta?.ma200)) indicators.push({ label: 'Цена к MA200', value: price > ta.ma200 ? 'выше' : 'ниже', tone: price > ta.ma200 ? 'up' : 'down' });
  if (Number.isFinite(ta?.volRatio)) indicators.push({ label: 'Объём к 30 дн.', value: fmtPct((ta.volRatio - 1) * 100, 0), tone: 'flat' });

  const card = {
    type: 'asset',
    data: {
      date: ruDate(now),
      name: coinName(coin),
      symbol: sym(coin),
      rank: coin.market_cap_rank,
      priceText: fmtPrice(price),
      change24: ch24(coin),
      change24Text: fmtPct(ch24(coin)),
      change7d: ch7d(coin),
      change7dText: fmtPct(ch7d(coin)),
      change30d: ch30,
      change30dText: fmtPct(ch30),
      athText: Number.isFinite(toAth) && toAth < -0.5 ? `−${comma(Math.abs(toAth))}%` : 'на рекорде',
      capText: fmtBig(coin.market_cap),
      volText: Number.isFinite(coin.total_volume) ? fmtBig(coin.total_volume) : '',
      indicators,
      candles,
      closes: daily.slice(-90).map((x) => x.p),
    },
  };
  return { facts, card, meta: { asset: { id: coin.id, at: now.toISOString() } } };
}

// Чья очередь: главные монеты по кругу, давно не было — раньше
export const ASSET_ROTATION = ['bitcoin', 'ethereum', 'solana', 'ripple', 'binancecoin', 'the-open-network'];
export function nextAsset(used = []) {
  const last = new Map(used.map((u) => [u.id, Date.parse(u.at)]));
  return [...ASSET_ROTATION].sort((a, b) => (last.get(a) || 0) - (last.get(b) || 0))[0];
}

// ——— F. Сеть биткоина ———
// onchain — fetchOnchain(): высота, комиссии, мемпул, сложность, хешрейт за месяц
export function onchainFacts({ onchain, btc = null, now = new Date() }) {
  if (!onchain?.fees && !onchain?.difficulty && !onchain?.hashrate) throw new Error('нет данных сети биткоина');
  const facts = { дата: ruDate(now) };
  const f = onchain.fees;
  if (f) {
    facts['комиссия за быструю транзакцию (следующий блок)'] = `${f.fastestFee} сат/vB`;
    facts['комиссия, если подождать около часа'] = `${f.hourFee} сат/vB`;
  }
  const m = onchain.mempool;
  if (m?.count) facts['очередь неподтверждённых транзакций (мемпул)'] = `${groupInt(m.count)} транзакций, ${comma(m.vsize / 1e6)} vMB`;
  const hr = onchain.hashrate;
  let hrSeries = [];
  let hrChange = NaN;
  if (hr?.current) {
    facts['хешрейт сети сейчас'] = `${groupInt(hr.current / 1e18)} EH/s`;
    hrSeries = (hr.series || []).map((x) => x.v / 1e18);
    if (hrSeries.length > 7) {
      hrChange = (hrSeries.at(-1) / hrSeries[0] - 1) * 100;
      facts['изменение хешрейта за месяц'] = fmtPct(hrChange);
    }
  }
  const dif = onchain.difficulty;
  if (dif) {
    facts['следующая корректировка сложности'] = `${fmtPct(dif.difficultyChange)} (оценка), через ${groupInt(dif.remainingBlocks)} блоков, ориентировочно ${shortDate(dif.estimatedRetargetDate)}`;
    if (Number.isFinite(dif.previousRetarget)) facts['прошлая корректировка сложности'] = fmtPct(dif.previousRetarget);
  }
  const h = halvingInfo(onchain.height, now);
  if (h) facts['до халвинга'] = `${groupInt(h.blocksLeft)} блоков, примерно ${h.days} дней (около ${shortDate(h.eta)} ${h.eta.getUTCFullYear()} года)`;
  if (onchain.height) facts['высота последнего блока'] = groupInt(onchain.height);
  if (btc) facts['биткоин за 24 часа'] = `${fmtPrice(btc.current_price)}, ${fmtPct(ch24(btc))}`;

  const card = {
    type: 'onchain',
    data: {
      date: ruDate(now),
      fee: f ? { fast: f.fastestFee, hour: f.hourFee } : null,
      mempool: m?.count ? { countText: groupInt(m.count), vsizeText: `${comma(m.vsize / 1e6)}${NB}vMB` } : null,
      hashrate: hr?.current ? { valueText: `${groupInt(hr.current / 1e18)}${NB}EH/s`, changeText: Number.isFinite(hrChange) ? fmtPct(hrChange) : '', change: hrChange, series: hrSeries } : null,
      difficulty: dif ? { changeText: fmtPct(dif.difficultyChange), change: dif.difficultyChange, blocksText: groupInt(dif.remainingBlocks), dateText: shortDate(dif.estimatedRetargetDate), progress: dif.progressPercent } : null,
      halving: h ? { blocksText: groupInt(h.blocksLeft), days: h.days } : null,
    },
  };
  return { facts, card, meta: { onchain: now.toISOString() } };
}
