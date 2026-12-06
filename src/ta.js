// Технический анализ «за кадром»: всё считается кодом по графику, нейросеть только пересказывает.
// Три отдельных блока: факты (цифры с таймфреймом), интерпретация индикаторов, сценарии с оговоркой.
// Уровни — только посчитанные (Фибоначчи, экстремумы, круглые, средние). Целей и вероятностей нет.
import { fmtPrice } from './format.js';

const FIBS = [0.236, 0.382, 0.5, 0.618, 0.786];
const ru = (f) => String(f).replace('.', ',');
const daysRu = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'день' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'дня' : 'дней');
// «52 479–55 294 $» вместо «52 479 $–55 294 $»
const zone = (a, b) => `${fmtPrice(a).replace(/\s*\$$/, '')}–${fmtPrice(b)}`;

export function sma(values, n) {
  if (values.length < n) return NaN;
  return values.slice(-n).reduce((a, b) => a + b, 0) / n;
}

// RSI по Уайлдеру
export function rsi(values, n = 14) {
  if (values.length <= n) return NaN;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= n;
  loss /= n;
  for (let i = n + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
  }
  if (loss === 0) return 100;
  return 100 - 100 / (1 + gain / loss);
}

// Экспоненциальная средняя по всему ряду
export function ema(values, n) {
  if (values.length < n) return [];
  const k = 2 / (n + 1);
  let prev = values.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const out = [prev];
  for (let i = n; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

// MACD(12, 26, 9): линия, сигнальная, гистограмма — последние два значения гистограммы
export function macd(values, fast = 12, slow = 26, sig = 9) {
  if (values.length < slow + sig + 1) return null;
  const ef = ema(values, fast).slice(slow - fast);
  const es = ema(values, slow);
  const line = es.map((v, i) => ef[i] - v);
  const signal = ema(line, sig);
  const l = line.slice(sig - 1);
  const hist = l.map((v, i) => v - signal[i]);
  return { line: l.at(-1), signal: signal.at(-1), hist: hist.at(-1), prevHist: hist.at(-2) };
}

const pct = (x) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(0)}%`;

const STEP = { bitcoin: 5000, ethereum: 250, solana: 10, binancecoin: 50, ripple: 0.25, 'the-open-network': 0.5 };
function roundStep(price, id) {
  if (STEP[id]) return STEP[id];
  const mag = 10 ** Math.floor(Math.log10(price));
  return mag / 2;
}

// daily — [{t, p}] за год (последняя точка — сегодня), hourly — почасовые цены за 7 дней, price — цена сейчас,
// volume24 — объём за 24 часа, volumes — почасовые значения 24-часового объёма (для среднего за 30 дней)
export function technicals({ id = 'bitcoin', daily = [], hourly = [], price, volume24, volumes = [] }) {
  const closes = [...daily.map((d) => d.p).slice(0, -1), price].filter(Number.isFinite);
  if (closes.length < 60 || !price) return null;
  const step = roundStep(price, id);

  // Последнее крупное движение — экстремумы за 45 дней, уточнённые почасовым графиком (там видны ночные проливы)
  const win = closes.slice(-45);
  let hiIdx = win.indexOf(Math.max(...win));
  let loIdx = win.indexOf(Math.min(...win));
  let H = win[hiIdx];
  let L = win[loIdx];
  const hv = hourly.filter(Number.isFinite);
  if (hv.length) {
    const hMin = Math.min(...hv);
    const hMax = Math.max(...hv);
    if (hMin < L) {
      L = hMin;
      loIdx = win.length - 1 - Math.round((hv.length - 1 - hv.indexOf(hMin)) / 24);
    }
    if (hMax > H) {
      H = hMax;
      hiIdx = win.length - 1 - Math.round((hv.length - 1 - hv.indexOf(hMax)) / 24);
    }
  }
  const range = H - L;
  const down = hiIdx < loIdx || (hiIdx === loIdx && price < (H + L) / 2);
  const swingPct = (range / H) * 100;
  const days = Math.max(1, Math.abs(loIdx - hiIdx));
  const hasSwing = swingPct >= 8;
  const fib = hasSwing ? FIBS.map((f) => ({ f, price: down ? L + range * f : H - range * f })) : [];

  const r = rsi(closes);
  const ma50 = sma(closes, 50);
  const ma200 = sma(closes, 200);

  // Поддержки ниже цены и сопротивления выше: Фибо, экстремумы движения, круглые уровни
  const cands = [
    ...fib.map((x) => ({ price: x.price, label: `${ru(x.f)} Фибо` })),
    { price: L, label: down ? 'минимум падения' : 'начало роста' },
    { price: H, label: down ? 'начало падения' : 'максимум роста' },
  ];
  for (let k = -2; k <= 2; k++) {
    const lvl = (Math.floor(price / step) + k) * step;
    if (lvl > 0) cands.push({ price: lvl, label: 'круглый уровень' });
  }
  if (Number.isFinite(ma200)) cands.push({ price: ma200, label: '200-дневная средняя' });
  const dedupe = (list) => list.filter((x, i) => !list.slice(0, i).some((y) => Math.abs(y.price / x.price - 1) < 0.008));
  const supports = dedupe(cands.filter((x) => x.price < price * 0.995).sort((a, b) => b.price - a.price)).slice(0, 2);
  const resistances = dedupe(cands.filter((x) => x.price > price * 1.005).sort((a, b) => a.price - b.price)).slice(0, 2);
  const lvlText = (list) => list.map((x) => `${fmtPrice(x.price)} (${x.label})`).join(' · ') || '—';

  // ——— 1. Факты: цифры с таймфреймом ———
  const fact = {};
  if (hasSwing) {
    fact['последнее крупное движение (дневной и часовой график, 45 дней)'] = `${down ? 'падение' : 'рост'} с ${fmtPrice(down ? H : L)} до ${fmtPrice(down ? L : H)} (${down ? '−' : '+'}${Math.round(down ? swingPct : (range / L) * 100)}%) примерно за ${days} ${daysRu(days)}`;
    fact['уровни Фибоначчи от этого движения'] = fib
      .filter((x) => [0.382, 0.5, 0.618].includes(x.f))
      .map((x) => `${ru(x.f)} — ${fmtPrice(x.price)}`)
      .join(' · ');
  }
  fact['ближайшие поддержки'] = lvlText(supports);
  fact['ближайшие сопротивления'] = lvlText(resistances);
  if (Number.isFinite(r)) fact['RSI(14), дневной график'] = String(Math.round(r));
  if (Number.isFinite(ma50)) fact['50-дневная средняя (MA50)'] = `${fmtPrice(ma50)}, цена ${price > ma50 ? 'выше' : 'ниже'} неё`;
  if (Number.isFinite(ma200)) fact['200-дневная средняя (MA200)'] = `${fmtPrice(ma200)}, цена ${price > ma200 ? 'выше' : 'ниже'} неё`;
  const m = macd(closes);
  if (m) fact['MACD(12,26,9), дневной график'] = `линия ${m.line > m.signal ? 'выше' : 'ниже'} сигнальной, ${m.line > 0 ? 'выше' : 'ниже'} нуля`;
  const vols = volumes.map((v) => (Array.isArray(v) ? v[1] : v)).filter(Number.isFinite);
  const vol = Number.isFinite(volume24) ? volume24 : vols.at(-1);
  const avg30 = vols.length >= 24 * 20 ? vols.slice(-30 * 24).reduce((a, b) => a + b, 0) / Math.min(vols.length, 30 * 24) : NaN;
  const volRatio = Number.isFinite(vol) && avg30 > 0 ? vol / avg30 : NaN;
  if (Number.isFinite(volRatio)) fact['объём за 24 часа против среднего за 30 дней'] = pct((volRatio - 1) * 100);

  // ——— 2. Интерпретация индикаторов: что это значит по классике ———
  const read = {};
  if (Number.isFinite(r)) read['RSI'] = r < 30 ? 'ниже 30 — зона перепроданности: продажи были интенсивными, после таких значений часто бывает технический отскок' : r > 70 ? 'выше 70 — зона перекупленности: рост был быстрым, после таких значений часто бывает откат' : 'между 30 и 70 — нейтральная зона';
  if (m) {
    const shrinking = Math.abs(m.hist) < Math.abs(m.prevHist);
    read['MACD'] = m.line > m.signal
      ? `импульс к росту${shrinking ? ', но ослабевает' : ''}`
      : `импульс к снижению${shrinking ? ', но ослабевает' : ''}`;
  }
  if (Number.isFinite(ma200)) read['тренд по MA200'] = price > ma200 ? 'цена выше 200-дневной средней — долгосрочный тренд считается восходящим' : 'цена ниже 200-дневной средней — долгосрочный тренд считается нисходящим';
  if (Number.isFinite(volRatio)) read['объём'] = volRatio > 1.3 ? 'выше среднего — движение подтверждено объёмом' : volRatio < 0.7 ? 'ниже среднего — движение без поддержки объёма' : 'около среднего';

  // ——— 3. Сценарии: условные, не прогноз ———
  const scen = {};
  const f = (k) => fib.find((x) => x.f === k)?.price;
  const s1 = supports[0];
  const s2 = supports[1];
  const r1 = resistances[0];
  if (hasSwing && down) {
    const zoneLo = price < f(0.382) ? f(0.382) : f(0.5);
    const zoneHi = price < f(0.382) ? f(0.5) : f(0.618);
    scen['если поддержка удержится'] = `по классике после такого падения возможен технический отскок к зоне ${zone(zoneLo, zoneHi)}; пока цена ниже ${fmtPrice(f(0.618))} (0,618), это считается откатом внутри снижения`;
    if (s1) scen['если поддержка будет пробита'] = `уход ниже ${fmtPrice(s1.price)} открывает следующий уровень — ${fmtPrice(s2 ? s2.price : L - range * 0.272)}${s2 ? '' : ' (расширение 1,272)'}`;
  } else if (hasSwing) {
    scen['если поддержка удержится'] = `пока цена выше ${fmtPrice(f(0.382))} (0,382), рост считается устойчивым; ближайшее сопротивление — ${fmtPrice(r1 ? r1.price : H)}`;
    scen['если поддержка будет пробита'] = `уход ниже зоны ${zone(f(0.618), f(0.5))} (0,5–0,618) по классике означает, что рост потерял силу`;
  } else if (s1 && r1) {
    scen['если поддержка удержится'] = `цена остаётся в диапазоне ${zone(s1.price, r1.price)}`;
    scen['если поддержка будет пробита'] = `уход ниже ${fmtPrice(s1.price)} открывает следующий уровень — ${fmtPrice(s2 ? s2.price : s1.price - roundStep(price, id))}`;
  }

  const facts = { 'факты': fact, 'интерпретация индикаторов': read, 'сценарии (условные, не прогноз)': scen };

  // Короткая строка «уровни на сегодня» для утреннего обзора
  const today = `поддержка ${supports.map((x) => fmtPrice(x.price)).join(' и ') || '—'}, сопротивление ${resistances.map((x) => fmtPrice(x.price)).join(' и ') || '—'}`;

  return {
    facts,
    today,
    swing: hasSwing ? { down, H, L, pct: swingPct, days } : null,
    fib,
    supports,
    resistances,
    rsi: r,
    macd: m,
    volRatio,
    ma50,
    ma200,
    closes: closes.slice(-60),
  };
}
