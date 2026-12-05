// Технический анализ «за кадром»: всё считается кодом по графику, нейросеть только пересказывает.
// Уровни Фибоначчи от последнего крупного движения, поддержки и сопротивления, RSI и скользящие средние,
// два сценария — «если удержит» и «если пробьёт». Это картина, на которую смотрят трейдеры, а не прогноз.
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

const STEP = { bitcoin: 5000, ethereum: 250, solana: 10, binancecoin: 50, ripple: 0.25, 'the-open-network': 0.5 };
function roundStep(price, id) {
  if (STEP[id]) return STEP[id];
  const mag = 10 ** Math.floor(Math.log10(price));
  return mag / 2;
}

// daily — [{t, p}] за год (последняя точка — сегодня), hourly — почасовые цены за 7 дней, price — цена сейчас
export function technicals({ id = 'bitcoin', daily = [], hourly = [], price }) {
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

  const facts = {};
  if (hasSwing) {
    facts['последнее крупное движение'] = `${down ? 'падение' : 'рост'} с ${fmtPrice(down ? H : L)} до ${fmtPrice(down ? L : H)} (${down ? '−' : '+'}${Math.round(down ? swingPct : (range / L) * 100)}%) примерно за ${days} ${daysRu(days)}`;
    facts['уровни Фибоначчи от этого движения'] = fib
      .filter((x) => [0.382, 0.5, 0.618].includes(x.f))
      .map((x) => `${ru(x.f)} — ${fmtPrice(x.price)}`)
      .join(' · ');
  }
  facts['ближайшие поддержки'] = lvlText(supports);
  facts['ближайшие сопротивления'] = lvlText(resistances);
  if (Number.isFinite(r)) facts['RSI(14) на дневном графике'] = `${Math.round(r)}${r < 30 ? ' — перепроданность' : r > 70 ? ' — перекупленность' : ' — нейтрально'}`;
  if (Number.isFinite(ma200)) facts['200-дневная средняя'] = `${fmtPrice(ma200)}, цена ${price > ma200 ? 'выше' : 'ниже'} неё`;
  if (Number.isFinite(ma50)) facts['50-дневная средняя'] = `${fmtPrice(ma50)}, цена ${price > ma50 ? 'выше' : 'ниже'} неё`;

  // Сценарии — по классике теханализа
  const f = (k) => fib.find((x) => x.f === k)?.price;
  const s1 = supports[0];
  const s2 = supports[1];
  if (hasSwing && down) {
    const zoneLo = price < f(0.382) ? f(0.382) : f(0.5);
    const zoneHi = price < f(0.382) ? f(0.5) : f(0.618);
    facts['сценарий, если удержит поддержку'] = `по классике после резкого падения часто бывает технический отскок — к зоне ${zone(zoneLo, zoneHi)}; пока цена ниже ${fmtPrice(f(0.618))} (0,618), это считается откатом внутри падения, а не разворотом`;
    if (s1) facts['сценарий, если пробьёт поддержку'] = `уход ниже ${fmtPrice(s1.price)} открывает путь к ${fmtPrice(s2 ? s2.price : L - range * 0.272)}${s2 ? '' : ' (расширение 1,272)'}`;
  } else if (hasSwing) {
    facts['сценарий, если удержит поддержку'] = `пока цена выше ${fmtPrice(f(0.382))} (0,382), рост считается здоровым; следующая цель — ${fmtPrice(H)} и выше, ${fmtPrice(H + range * 0.272)} (расширение 1,272)`;
    facts['сценарий, если пробьёт поддержку'] = `уход ниже ${zone(f(0.618), f(0.5))} (0,5–0,618) обычно значит, что рост выдохся`;
  }
  if (Number.isFinite(r) && r < 30) facts['что говорит RSI'] = 'перепроданность: продавцы выдохлись — после такого чаще бывает отскок, но это не гарантия';
  if (Number.isFinite(r) && r > 70) facts['что говорит RSI'] = 'перекупленность: рынок перегрет — после такого чаще бывает откат, но это не гарантия';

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
    ma50,
    ma200,
    closes: closes.slice(-60),
  };
}
