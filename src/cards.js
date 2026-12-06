// Картинки к постам — единая система в духе финансовых изданий (Bloomberg, FT, биржевые терминалы).
// Формат 4:5 (1080×1350 в SVG → 2048×2560 PNG), фон #0B0E11, цвета: белый, серый, зелёный рост, красный падение.
// Без названия канала, без рамок и полос по краям, без золота, свечения и декоративных значков.
// У каждого типа карточки несколько композиций: цвета и шрифты одни, расположение меняется от поста к посту.
import sharp from 'sharp';
import { escapeXml as x } from './format.js';
import { coinIcon } from './icons.js';
import { candleChartSvg, embedSvg } from './charts.js';

export const OUT_W = 2048;
export const OUT_H = 2560;
export const OUT_SIZE = OUT_H; // для совместимости
const W = 1080;
const H = 1350;
const L = 72; // поля слева и справа
const R = W - L;

const C = {
  bg: '#0B0E11',
  surface: '#14181D',
  line: '#1F242B',
  text: '#EAECEF',
  muted: '#848E9C',
  faint: '#5E6673',
  green: '#2EBD85',
  red: '#F6465D',
  neutral: '#6B7280',
};
const FONT = "Inter, 'DejaVu Sans', sans-serif";

// Сколько композиций у каждого типа — бот чередует их, чтобы соседние посты не выглядели одинаково
export const LAYOUTS = { alert: 3, why: 3, board: 2, heatmap: 2, number: 2, ta: 2, week: 2, ifbought: 2, ath: 2, news: 2, asset: 2, onchain: 2 };

export function trendColor(v) {
  if (!Number.isFinite(v) || Math.abs(v) < 0.05) return C.neutral;
  return v > 0 ? C.green : C.red;
}

function t(xp, yp, str, { size = 32, weight = 500, color = C.text, anchor = 'start', spacing = 0, opacity = 1 } = {}) {
  return `<text x="${xp}" y="${yp}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}" letter-spacing="${spacing}" opacity="${opacity}">${x(str)}</text>`;
}

// примерная ширина строки — чтобы ставить элементы рядом без наложений
const textW = (str, size) => String(str).length * size * 0.6;

function frame(body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${OUT_W}" height="${OUT_H}" viewBox="0 0 ${W} ${H}" shape-rendering="geometricPrecision" text-rendering="geometricPrecision">
<rect width="${W}" height="${H}" fill="${C.bg}"/>
${body}
</svg>`;
}

// Рубрика и дата одной строкой, как в шапке колонки издания
function kicker(label, right = '', y = 112) {
  // заглавные с разрядкой шире обычного текста
  const lw = String(label).length * (24 * 0.7 + 2.2);
  return `${t(L, y, label, { size: 24, weight: 700, color: C.muted, spacing: 2.2 })}${right ? t(L + lw + 18, y, `·  ${right}`, { size: 24, weight: 500, color: C.faint }) : ''}`;
}

// Источник данных (CoinGecko требует подпись) — мелко внизу слева
function source(text = 'Источник: CoinGecko') {
  return text ? t(L, 1296, text, { size: 20, weight: 500, color: C.faint }) : '';
}

const hr = (y, x1 = L, x2 = R) => `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${C.line}" stroke-width="2"/>`;

// Линия цены: тонкая, с едва заметной заливкой, без свечения
function chart(values, { x0, y0, w, h, color, grid = true, dot = true, strokeW = 3.5, markMax = false }) {
  const v = values.filter(Number.isFinite);
  if (v.length < 2) return '';
  const min = Math.min(...v);
  const max = Math.max(...v);
  const span = max - min || max * 0.01 || 1;
  const pad = h * 0.06;
  const px = (i) => x0 + (i / (v.length - 1)) * w;
  const py = (val) => y0 + pad + (1 - (val - min) / span) * (h - pad * 2);
  const pts = v.map((val, i) => `${px(i).toFixed(1)},${py(val).toFixed(1)}`);
  const line = `M${pts.join(' L')}`;
  let out = '';
  if (grid) for (let k = 0; k <= 4; k++) out += `<line x1="${x0}" y1="${(y0 + (h / 4) * k).toFixed(1)}" x2="${x0 + w}" y2="${(y0 + (h / 4) * k).toFixed(1)}" stroke="${C.line}" stroke-width="1.5"/>`;
  out += `<path d="${line} L${px(v.length - 1).toFixed(1)},${y0 + h} L${x0},${y0 + h} Z" fill="${color}" fill-opacity="0.07"/>`;
  out += `<path d="${line}" fill="none" stroke="${color}" stroke-width="${strokeW}" stroke-linejoin="round" stroke-linecap="round"/>`;
  if (markMax) {
    const iMax = v.indexOf(max);
    out += `<circle cx="${px(iMax)}" cy="${py(max)}" r="7" fill="${C.bg}" stroke="${C.text}" stroke-width="3"/>`;
  }
  if (dot) out += `<circle cx="${px(v.length - 1)}" cy="${py(v[v.length - 1])}" r="7" fill="${color}"/>`;
  return out;
}

// Свечи (если есть) или линия
function priceChart(d, { x0, y0, w, h, hours, levels = [], maPeriod = 0, color }) {
  if (d.candles?.length) return embedSvg(candleChartSvg({ candles: d.candles, hours: hours || d.candleHours || 24, width: w, height: h, levels, maPeriod }), x0, y0, w, h);
  return chart(d.spark || [], { x0: x0 + 16, y0, w: w - 32, h, color });
}

const FNG = [C.red, '#B4505E', C.neutral, '#3F8F72', C.green];
export function fngColor(v) {
  return FNG[Math.min(4, Math.floor(Number(v) / 20.0001))] || C.neutral;
}
function meter(xp, yp, w, value, h = 10) {
  const gap = 4;
  const seg = (w - gap * 4) / 5;
  const active = Math.min(4, Math.floor(Number(value) / 20.0001));
  let out = '';
  FNG.forEach((col, i) => {
    out += `<rect x="${(xp + i * (seg + gap)).toFixed(1)}" y="${yp}" width="${seg.toFixed(1)}" height="${h}" fill="${col}" fill-opacity="${i === active ? 1 : 0.28}"/>`;
  });
  const mx = xp + (Math.max(0, Math.min(100, Number(value))) / 100) * w;
  out += `<rect x="${(mx - 2).toFixed(1)}" y="${yp - 8}" width="4" height="${h + 16}" fill="${C.text}"/>`;
  return out;
}

function wrap(text, maxChars) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= maxChars) cur += ' ' + w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

// Название актива и тикер одной строкой
function asset(name, symbol, y, size = 56, xp = L) {
  return `${t(xp, y, name, { size, weight: 700 })}${symbol ? t(xp + textW(name, size) + 18, y, symbol, { size: size * 0.6, weight: 600, color: C.muted }) : ''}`;
}

// ——— Резкое движение и «Почему двинулся»: одна структура, три композиции ———
function moveCard(d, { label, right, info, change, changeText, periodText, priceText, subText, subColor, hours, maPeriod = 0 }, variant) {
  const color = trendColor(change);
  const big = (y, size) => t(L - 4, y, changeText, { size, weight: 800, color });
  const levels = d.levels || [];
  if (variant === 1) {
    // график сверху, цифры снизу: цифра слева, цена справа столбиком
    return frame(`${kicker(label, right)}
${asset(d.name, d.symbol, 196, 40)}${info ? t(R, 196, info, { size: 22, weight: 500, color: C.faint, anchor: 'end' }) : ''}
${priceChart(d, { x0: 40, y0: 230, w: 1000, h: 640, hours, levels, maPeriod, color })}
${hr(920)}
${big(1090, 150)}
${t(L, 1150, periodText, { size: 28, weight: 500, color: C.muted })}
${t(R, 1040, priceText, { size: 56, weight: 700, anchor: 'end' })}
${t(R, 1092, subText, { size: 28, weight: 600, color: subColor, anchor: 'end' })}
${source()}`);
  }
  if (variant === 2) {
    // цифра крупно слева, справа колонка «цена / другой период», ниже широкий график
    return frame(`${kicker(label, right)}
${asset(d.name, d.symbol, 230, 52)}
${info ? t(L, 272, info, { size: 24, weight: 500, color: C.faint }) : ''}
${big(430, 140)}
${t(L, 484, periodText, { size: 28, weight: 500, color: C.muted })}
<line x1="700" y1="330" x2="700" y2="480" stroke="${C.line}" stroke-width="2"/>
${t(732, 372, 'Цена', { size: 22, weight: 600, color: C.faint })}
${t(732, 424, priceText, { size: 44, weight: 700 })}
${t(732, 470, subText, { size: 24, weight: 600, color: subColor })}
${priceChart(d, { x0: 40, y0: 540, w: 1000, h: 700, hours, levels, maPeriod, color })}
${source()}`);
  }
  // 0: классика — название, цифра, цена, под ними график
  return frame(`${kicker(label, right)}
${asset(d.name, d.symbol, 236, 60)}
${info ? t(L, 280, info, { size: 24, weight: 500, color: C.faint }) : ''}
${big(460, 176)}
${t(L, 520, periodText, { size: 30, weight: 500, color: C.muted })}
${t(L, 600, priceText, { size: 48, weight: 700 })}
${t(L + textW(priceText, 48) + 28, 600, subText, { size: 28, weight: 600, color: subColor })}
${priceChart(d, { x0: 40, y0: 640, w: 1000, h: 600, hours, levels, maPeriod, color })}
${source()}`);
}

export function alertSvg(d, brand, variant = 0) {
  return moveCard(
    { ...d, spark: d.spark24 },
    {
      label: 'РЕЗКОЕ ДВИЖЕНИЕ',
      right: d.time || '',
      change: d.change1h,
      changeText: d.changeText,
      periodText: d.periodText || 'за последний час',
      priceText: d.priceText,
      subText: d.subText || `за сутки ${d.change24Text}`,
      subColor: trendColor(d.subChange ?? d.change24),
      hours: d.candleHours || 4,
    },
    variant,
  );
}

export function whySvg(d, brand, variant = 0) {
  return moveCard(
    { ...d, spark: d.spark7d },
    {
      label: 'ПОЧЕМУ ДВИНУЛСЯ',
      right: d.date,
      info: d.rank ? `№${d.rank} по капитализации` : '',
      change: d.change24,
      changeText: d.changeText,
      periodText: 'за сутки',
      priceText: d.priceText,
      subText: `за неделю ${d.change7dText}`,
      subColor: trendColor(d.change7d),
      hours: d.candleHours || 24,
      maPeriod: 20,
    },
    variant,
  );
}

export function athSvg(d, brand, variant = 0) {
  if (variant === 1) {
    return frame(`${kicker('ИСТОРИЧЕСКИЙ МАКСИМУМ', d.date)}
${asset(d.name, d.symbol, 196, 40)}
${chart(d.spark7d || [], { x0: L, y0: 240, w: R - L, h: 620, color: C.green, markMax: true, dot: false })}
${hr(920)}
${t(L - 4, 1080, d.priceText, { size: 128, weight: 800 })}
${t(L, 1140, 'новый рекорд цены', { size: 28, weight: 500, color: C.muted })}
${t(R, 1140, `за неделю ${d.change7dText}`, { size: 28, weight: 600, color: trendColor(d.change7d), anchor: 'end' })}
${source()}`);
  }
  return frame(`${kicker('ИСТОРИЧЕСКИЙ МАКСИМУМ', d.date)}
${asset(d.name, d.symbol, 236, 60)}
${t(L - 4, 420, d.priceText, { size: 150, weight: 800 })}
${t(L, 482, 'новый рекорд цены', { size: 30, weight: 500, color: C.muted })}
${t(L + 300, 482, `за неделю ${d.change7dText}`, { size: 30, weight: 600, color: trendColor(d.change7d) })}
${chart(d.spark7d || [], { x0: L, y0: 580, w: R - L, h: 620, color: C.green, markMax: true, dot: false })}
${t(L, 1240, 'График за 7 дней', { size: 22, weight: 500, color: C.faint })}
${source()}`);
}

// ——— Рынок за ночь ———
export function boardSvg(d, brand, variant = 0) {
  const coins = d.coins.slice(0, 6);
  const capColor = trendColor(d.capChange);
  const bottom = (y) => `${hr(y - 52)}
${t(L, y, 'Весь рынок за сутки', { size: 22, weight: 600, color: C.faint })}
<text x="${L}" y="${y + 46}" font-family="${FONT}" font-size="34" font-weight="700" fill="${C.text}">${x(d.capText)}<tspan fill="${capColor}" dx="16" font-size="28">${x(d.capChangeText)}</tspan></text>
${t(560, y, 'Страх и жадность', { size: 22, weight: 600, color: C.faint })}
${t(560, y + 46, `${d.fngValue} · ${d.fngWord}`, { size: 34, weight: 700, color: fngColor(d.fngValue) })}
${meter(560, y + 72, R - 560, d.fngValue)}`;
  if (variant === 1 && coins.length) {
    // герой — биткоин, остальные компактным списком
    const [hero, ...rest] = coins;
    const hc = trendColor(hero.change24);
    let rows = '';
    rest.slice(0, 5).forEach((c, i) => {
      const y = 760 + i * 84;
      rows += hr(y - 50);
      rows += t(L, y, c.symbol, { size: 32, weight: 700 });
      rows += t(L + 110, y, c.name, { size: 22, weight: 500, color: C.faint });
      rows += t(760, y, c.priceText, { size: 32, weight: 600, anchor: 'end' });
      rows += t(R, y, c.changeText, { size: 30, weight: 700, color: trendColor(c.change24), anchor: 'end' });
    });
    return frame(`${kicker('РЫНОК ЗА НОЧЬ', d.date)}
${asset(hero.name, hero.symbol, 220, 44)}
${t(L - 4, 340, hero.priceText, { size: 104, weight: 800 })}
${t(L, 392, `${hero.changeText} за 24 часа`, { size: 30, weight: 700, color: hc })}
${chart(hero.spark || [], { x0: L, y0: 430, w: R - L, h: 220, color: hc, grid: false })}
${rows}
${bottom(1196)}
${source()}`);
  }
  // 0: таблица как в терминале
  let rows = '';
  coins.forEach((c, i) => {
    const y = 160 + i * 150;
    const color = trendColor(c.change24);
    if (i) rows += hr(y);
    rows += t(L, y + 66, c.symbol, { size: 44, weight: 700 });
    rows += t(L, y + 104, c.name, { size: 22, weight: 500, color: C.faint });
    rows += chart(c.spark || [], { x0: 360, y0: y + 30, w: 260, h: 84, color, grid: false, dot: false, strokeW: 3 });
    rows += t(R, y + 66, c.priceText, { size: 44, weight: 700, anchor: 'end' });
    rows += t(R, y + 104, c.changeText, { size: 28, weight: 700, color, anchor: 'end' });
  });
  return frame(`${kicker('РЫНОК ЗА НОЧЬ', d.date)}
${rows}
${bottom(1150)}
${source()}`);
}

// ——— Тепловая карта как у Coin360: площадь плитки — капитализация, цвет — изменение за сутки ———
// Squarified treemap: раскладываем плитки так, чтобы они были как можно ближе к квадрату
export function squarify(items, x, y, w, h) {
  const total = items.reduce((a, i) => a + i.value, 0);
  if (!total) return [];
  const scale = (w * h) / total;
  const nodes = items.map((i) => ({ ...i, area: i.value * scale }));
  const out = [];
  let rect = { x, y, w, h };
  const sum = (row) => row.reduce((a, n) => a + n.area, 0);
  const worst = (row, side) => {
    const s2 = sum(row) ** 2;
    const areas = row.map((n) => n.area);
    return Math.max((side * side * Math.max(...areas)) / s2, s2 / (side * side * Math.min(...areas)));
  };
  const layoutRow = (row) => {
    const s = sum(row);
    if (rect.w >= rect.h) {
      const colW = s / rect.h;
      let cy = rect.y;
      for (const n of row) {
        const nh = n.area / colW;
        out.push({ ...n, x: rect.x, y: cy, w: colW, h: nh });
        cy += nh;
      }
      rect = { x: rect.x + colW, y: rect.y, w: rect.w - colW, h: rect.h };
    } else {
      const rowH = s / rect.w;
      let cx = rect.x;
      for (const n of row) {
        const nw = n.area / rowH;
        out.push({ ...n, x: cx, y: rect.y, w: nw, h: rowH });
        cx += nw;
      }
      rect = { x: rect.x, y: rect.y + rowH, w: rect.w, h: rect.h - rowH };
    }
  };
  let row = [];
  let i = 0;
  while (i < nodes.length) {
    const side = Math.min(rect.w, rect.h);
    if (!row.length || worst([...row, nodes[i]], side) <= worst(row, side)) {
      row.push(nodes[i]);
      i++;
    } else {
      layoutRow(row);
      row = [];
    }
  }
  if (row.length) layoutRow(row);
  return out;
}

// Цвет плитки как у TradingView: около нуля — графит, дальше темнее-ярче по мере роста или падения
const HEAT = {
  zero: [52, 58, 66],
  red: [[0.6, [140, 42, 56]], [3.5, [246, 70, 93]]],
  green: [[0.6, [22, 112, 84]], [3.5, [46, 189, 133]]],
};
const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
const hex = (rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
export function heatFill(ch) {
  if (!Number.isFinite(ch)) return hex(HEAT.zero);
  const stops = ch >= 0 ? HEAT.green : HEAT.red;
  const a = Math.abs(ch);
  if (a <= stops[0][0]) return hex(mix(HEAT.zero, stops[0][1], a / stops[0][0]));
  if (a >= stops[1][0]) return hex(stops[1][1]);
  return hex(mix(stops[0][1], stops[1][1], (a - stops[0][0]) / (stops[1][0] - stops[0][0])));
}

// Плитки монет в стиле Coin360/TradingView: прямые углы, тонкие швы, логотип, символ, изменение и цена.
// Чем больше плитка — тем крупнее всё внутри; в мелких остаётся только символ.
function treemapSvg(tiles, x0, y0, w, h, { power = 0.7, gap = 3 } = {}) {
  const items = tiles.filter((tl) => tl.mcap > 0).map((tl) => ({ ...tl, value: tl.mcap ** power }));
  // одна монета (обычно биткоин) занимает не больше 30% карты — иначе остальные плитки нечитаемо мелкие
  const total = items.reduce((a, b) => a + b.value, 0);
  const rest = total - Math.max(...items.map((x) => x.value));
  for (const it of items) if (it.value > rest * 0.43) it.value = rest * 0.43;
  items.sort((a, b) => b.value - a.value);
  let out = `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="${C.bg}"/>`;
  for (const tl of squarify(items, x0, y0, w, h)) {
    const x = tl.x + gap / 2;
    const y = tl.y + gap / 2;
    const tw = tl.w - gap;
    const th = tl.h - gap;
    if (tw < 6 || th < 6) continue;
    out += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${tw.toFixed(1)}" height="${th.toFixed(1)}" fill="${heatFill(tl.change24)}"/>`;
    if (tw < 30 || th < 22) continue;
    const sym = tl.symbol.length > 6 ? tl.symbol.slice(0, 6) : tl.symbol;
    let symSize = Math.max(11, Math.min(96, (tw * 0.86) / (sym.length * 0.64 + 0.2), th * 0.26));
    const small = Math.max(10, symSize * 0.5);
    const fits = (txt, size) => txt.length * size * 0.58 <= tw - 12;
    const blocks = [];
    // Логотип: в крупной плитке — над символом, в средней — слева от символа, в мелкой — без него
    const symW = sym.length * symSize * 0.68;
    let logoSize = Math.min(symSize * 1.15, 120);
    let stacked = Boolean(tl.logo && tw >= 200 && th >= symSize * 3.6);
    let inline = !stacked && tl.logo && symSize >= 18 ? symSize * 0.82 : 0;
    if (inline && symW + inline * 1.25 > tw - 14) {
      // символ чуть мельче, чтобы логотип влез рядом
      const k = (tw - 14) / (symW + inline * 1.25);
      if (k >= 0.72) {
        symSize *= k;
        inline *= k;
      } else inline = 0;
    }
    // узкая высокая плитка: значок над символом
    if (tl.logo && !stacked && !inline && th >= symSize * 3.2 && tw >= 40) {
      stacked = true;
      logoSize = Math.min(symSize * 1.1, tw * 0.55, 120);
    }
    if (stacked) blocks.push({ kind: 'logo', h: logoSize, gapAfter: symSize * 0.28 });
    blocks.push({ kind: 'text', text: sym, size: symSize, weight: 800, gapAfter: symSize * 0.12, logo: inline });
    const pct = tl.changeText || '';
    if (th >= symSize * 1.9 && fits(pct, small * 1.15)) blocks.push({ kind: 'text', text: pct, size: small * 1.15, weight: 800, gapAfter: small * 0.18 });
    const price = tl.priceText || '';
    if (th >= symSize * 2.6 && price && fits(price, small * 0.9)) blocks.push({ kind: 'text', text: price, size: small * 0.9, weight: 600, opacity: 0.78, gapAfter: 0 });
    // если лого не помещается вместе с текстом — убираем лого
    const totalOf = (bl) => bl.reduce((acc, b, i) => acc + b.h + (i < bl.length - 1 ? b.gapAfter : 0), 0);
    for (const b of blocks) if (b.kind === 'text') b.h = b.size;
    let list = blocks;
    if (totalOf(list) > th - 14) list = list.filter((b) => b.kind !== 'logo');
    while (list.length > 1 && totalOf(list) > th - 10) list = list.slice(0, -1);
    let cy = y + th / 2 - totalOf(list) / 2;
    const cx = x + tw / 2;
    for (const b of list) {
      if (b.kind === 'logo') {
        out += `<image x="${(cx - b.h / 2).toFixed(1)}" y="${cy.toFixed(1)}" width="${b.h.toFixed(1)}" height="${b.h.toFixed(1)}" href="${tl.logo}" xlink:href="${tl.logo}"/>`;
      } else if (b.logo) {
        // логотип и символ одной строкой, вместе по центру
        const lw = b.logo;
        const textW = b.text.length * b.size * 0.66;
        const left = cx - (lw + lw * 0.25 + textW) / 2;
        out += `<image x="${left.toFixed(1)}" y="${(cy + (b.size - lw) / 2).toFixed(1)}" width="${lw.toFixed(1)}" height="${lw.toFixed(1)}" href="${tl.logo}" xlink:href="${tl.logo}"/>`;
        out += t(left + lw * 1.25, cy + b.size * 0.8, b.text, { size: Number(b.size.toFixed(1)), weight: b.weight, opacity: b.opacity ?? 1 });
      } else {
        out += t(cx, cy + b.size * 0.8, b.text, { size: Number(b.size.toFixed(1)), weight: b.weight, anchor: 'middle', opacity: b.opacity ?? 1 });
      }
      cy += b.h + b.gapAfter;
    }
  }
  return out;
}


// Шкала цвета: от −5% до +5%
function heatScale(x0, y, w) {
  const steps = 11;
  const sw = w / steps;
  let out = '';
  for (let i = 0; i < steps; i++) out += `<rect x="${(x0 + i * sw).toFixed(1)}" y="${y}" width="${(sw - 2).toFixed(1)}" height="14" fill="${heatFill(-5 + i)}"/>`;
  out += t(x0, y + 40, '−5%', { size: 18, weight: 600, color: C.faint });
  out += t(x0 + w / 2, y + 40, '0', { size: 18, weight: 600, color: C.faint, anchor: 'middle' });
  out += t(x0 + w - 2, y + 40, '+5%', { size: 18, weight: 600, color: C.faint, anchor: 'end' });
  return out;
}

export function heatmapSvg(d, brand, variant = 0) {
  const total = d.up + d.down;
  if (variant === 1) {
    const upMore = d.up >= d.down;
    return frame(`${kicker('ИТОГИ ДНЯ', d.date)}
<text x="${L - 2}" y="226" font-family="${FONT}" font-size="76" font-weight="800" fill="${upMore ? C.green : C.red}">${upMore ? d.up : d.down}<tspan fill="${C.text}" font-size="44" font-weight="700" dx="16">из ${total} ${upMore ? 'выросли' : 'упали'} за сутки</tspan></text>
${treemapSvg(d.tiles.slice(0, 30), 40, 270, 1000, 930)}
${heatScale(R - 300, 1230, 300)}
${source()}`);
  }
  return frame(`${kicker('ИТОГИ ДНЯ', d.date)}
${treemapSvg(d.tiles.slice(0, 30), 40, 150, 1000, 1010)}
${t(L, 1220, `Выросли ${d.up}`, { size: 28, weight: 700, color: C.green })}
${t(L + 190, 1220, `Упали ${d.down}`, { size: 28, weight: 700, color: C.red })}
${t(L + 360, 1220, 'за сутки · топ-30', { size: 22, weight: 500, color: C.faint })}
${heatScale(R - 300, 1196, 300)}
${source()}`);
}

export function trendingSvg(d) {
  let rows = '';
  d.items.slice(0, 7).forEach((it, i) => {
    const y = 250 + i * 136;
    if (i) rows += hr(y - 86);
    rows += t(L, y, String(i + 1).padStart(2, '0'), { size: 30, weight: 700, color: C.faint });
    rows += t(L + 80, y, it.symbol, { size: 44, weight: 700 });
    rows += t(L + 80, y + 38, it.name.length > 26 ? it.name.slice(0, 25) + '…' : it.name, { size: 24, weight: 500, color: C.faint });
    rows += t(R, y, it.changeText, { size: 40, weight: 700, color: trendColor(it.change24), anchor: 'end' });
  });
  return frame(`${kicker('ЧТО ИЩУТ НА COINGECKO', d.date)}
${rows}
${t(R, 1240, 'изменение цены за 24 часа', { size: 22, weight: 500, color: C.faint, anchor: 'end' })}
${source()}`);
}

export function weekSvg(d, brand, variant = 0) {
  const color = trendColor(d.btcChange7);
  const statCols = (y) => {
    let out = hr(y - 70);
    d.stats.slice(0, 3).forEach((s, i) => {
      const sx = L + i * 316;
      if (i) out += `<line x1="${sx - 24}" y1="${y - 40}" x2="${sx - 24}" y2="${y + 90}" stroke="${C.line}" stroke-width="2"/>`;
      out += t(sx, y - 8, s.label, { size: 22, weight: 600, color: C.faint });
      out += t(sx, y + 44, s.value, { size: s.value.length > 9 ? 32 : 40, weight: 700, color: s.color || C.text });
      if (s.sub) out += t(sx, y + 80, s.sub, { size: 20, weight: 500, color: C.faint });
    });
    return out;
  };
  if (variant === 1) {
    return frame(`${kicker('НЕДЕЛЯ В ЦИФРАХ', d.range)}
${statCols(250)}
${hr(400)}
${t(L, 480, 'Биткоин за 7 дней', { size: 30, weight: 600, color: C.muted })}
${t(L - 4, 610, d.btcChange7Text, { size: 140, weight: 800, color })}
${t(R, 610, d.btcPriceText, { size: 48, weight: 700, anchor: 'end' })}
${chart(d.spark7d || [], { x0: L, y0: 680, w: R - L, h: 540, color })}
${source()}`);
  }
  return frame(`${kicker('НЕДЕЛЯ В ЦИФРАХ', d.range)}
${t(L, 220, 'Биткоин за 7 дней', { size: 30, weight: 600, color: C.muted })}
${t(L - 4, 370, d.btcChange7Text, { size: 150, weight: 800, color })}
${t(L, 440, d.btcPriceText, { size: 44, weight: 700 })}
${chart(d.spark7d || [], { x0: L, y0: 500, w: R - L, h: 520, color })}
${statCols(1140)}
${source()}`);
}

export function textSvg(d) {
  const lines = wrap(d.title, 22).slice(0, 7);
  const size = lines.length > 5 ? 60 : 72;
  const lh = Math.round(size * 1.16);
  const top = 360;
  return frame(`${kicker(String(d.label || '').toUpperCase(), d.date || '')}
${lines.map((l, i) => t(L, top + i * lh, l, { size, weight: 700 })).join('')}
${d.sub ? t(L, top + lines.length * lh + 60, d.sub, { size: 28, weight: 500, color: C.muted }) : ''}`);
}

export function newsSvg(d) {
  const lines = wrap(d.title, 24).slice(0, 6);
  const size = lines.length > 4 ? 60 : 68;
  const lh = Math.round(size * 1.16);
  let coin = '';
  if (d.coin) {
    const color = trendColor(d.coin.change24);
    coin = `${hr(1080)}${t(L, 1150, d.coin.symbol, { size: 40, weight: 700 })}${t(L + 140, 1150, d.coin.priceText, { size: 40, weight: 600 })}${t(R, 1150, `${d.coin.changeText} за 24 ч`, { size: 32, weight: 700, color, anchor: 'end' })}`;
  }
  return frame(`${kicker('НОВОСТЬ', d.date)}
${lines.map((l, i) => t(L, 300 + i * lh, l, { size, weight: 700 })).join('')}
${coin}
${source(d.sources?.length ? `Источники: ${d.sources.slice(0, 3).join(', ')}` : '')}`);
}

export function slangSvg(d) {
  const size = d.term.length <= 8 ? 120 : d.term.length <= 14 ? 92 : 70;
  const def = wrap(d.short, 32).slice(0, 3);
  const ex = wrap(d.example, 48).slice(0, 3);
  return frame(`${kicker('СЛОВАРЬ', d.date)}
${t(L - 4, 330, d.term, { size, weight: 800 })}
${d.origin ? t(L, 400, wrap(d.origin, 60)[0], { size: 26, weight: 500, color: C.faint }) : ''}
${def.map((l, i) => t(L, 540 + i * 62, l, { size: 46, weight: 600 })).join('')}
${hr(800)}
${ex.map((l, i) => t(L, 870 + i * 46, l, { size: 32, weight: 500, color: C.muted })).join('')}
${d.live ? t(L, 1180, `Сейчас: ${d.live}`, { size: 30, weight: 600, color: C.green }) : ''}`);
}

// ——— Цифра дня ———
export function numberSvg(d, brand, variant = 0) {
  if (!d.tiles?.length) return numberBigSvg(d);
  const big = d.big;
  if (variant === 1) {
    const size = big.length <= 6 ? 200 : big.length <= 9 ? 150 : 112;
    const cap = wrap(d.caption, 30).slice(0, 3);
    return frame(`${kicker('ЦИФРА ДНЯ', d.date)}
${t(L - 6, 200 + size * 0.8, big, { size, weight: 800 })}
${cap.map((l, i) => t(L, 260 + size * 0.8 + i * 50, l, { size: 38, weight: 600, color: C.muted })).join('')}
${treemapSvg(d.tiles.slice(0, 24), 40, 640, 1000, 590)}
${source()}`);
  }
  const size = big.length <= 6 ? 140 : big.length <= 9 ? 110 : 88;
  const capX = Math.min(L + textW(big, size) * 1.05 + 48, 640);
  const cap = wrap(d.caption, Math.max(16, Math.floor((R - capX) / 21))).slice(0, 3);
  return frame(`${kicker('ЦИФРА ДНЯ', d.date)}
${t(L - 6, 180 + size * 0.8, big, { size, weight: 800 })}
${cap.map((l, i) => t(capX, 180 + size * 0.45 - ((cap.length - 1) * 44) / 2 + i * 44 + 12, l, { size: 34, weight: 600, color: C.muted })).join('')}
${treemapSvg(d.tiles.slice(0, 24), 40, 400, 1000, 820)}
${t(R, 1250, 'топ-24 · размер — капитализация · за 24 часа', { size: 20, weight: 500, color: C.faint, anchor: 'end' })}
${source()}`);
}

function numberBigSvg(d) {
  const big = d.big;
  const size = big.length <= 5 ? 260 : big.length <= 7 ? 210 : big.length <= 10 ? 156 : 120;
  const cap = wrap(d.caption, 26).slice(0, 4);
  let out = `${kicker('ЦИФРА ДНЯ', d.date)}
${t(L - 8, 560, big, { size, weight: 800 })}
${cap.map((l, i) => t(L, 680 + i * 62, l, { size: 48, weight: 600 })).join('')}`;
  if (Number.isFinite(d.bar)) {
    const fill = Math.max(0.01, Math.min(1, d.bar));
    out += `<rect x="${L}" y="1010" width="${R - L}" height="10" fill="${C.line}"/><rect x="${L}" y="1010" width="${((R - L) * fill).toFixed(1)}" height="10" fill="${C.text}"/>`;
  }
  if (d.line) out += t(L, 1100, d.line, { size: 28, weight: 500, color: C.muted });
  return frame(out);
}

// ——— Если бы купил год назад ———
export function ifboughtSvg(d, brand, variant = 0) {
  const color = trendColor(d.change);
  const ch = chart(d.series || [], { x0: L, y0: variant === 1 ? 240 : 560, w: R - L, h: variant === 1 ? 600 : 560, color, markMax: true });
  if (variant === 1) {
    return frame(`${kicker('ЕСЛИ БЫ КУПИЛ ГОД НАЗАД', d.date)}
${asset(d.name, d.symbol, 196, 40)}
${ch}
${hr(900)}
${t(L, 960, '100 $ год назад — сейчас', { size: 28, weight: 500, color: C.muted })}
${t(L - 4, 1100, d.toText, { size: 130, weight: 800, color })}
${t(R, 1100, d.changeText, { size: 52, weight: 700, color, anchor: 'end' })}
${t(L, 1170, `Глубже всего по пути: ${d.ddText}`, { size: 26, weight: 600, color: C.muted })}
${source()}`);
  }
  return frame(`${kicker('ЕСЛИ БЫ КУПИЛ ГОД НАЗАД', d.date)}
${asset(d.name, d.symbol, 230, 52)}
${t(L, 300, 'Вложил 100 $ — сейчас было бы', { size: 30, weight: 500, color: C.muted })}
${t(L - 4, 460, d.toText, { size: 150, weight: 800, color })}
${t(L, 528, d.changeText, { size: 40, weight: 700, color })}
${ch}
${t(L, 1190, `Самая глубокая просадка по пути: ${d.ddText}`, { size: 26, weight: 600, color: C.muted })}
${t(L, 1236, d.periodText, { size: 22, weight: 500, color: C.faint })}
${source()}`);
}

// ——— Неделя впереди ———
export function calendarSvg(d) {
  let out = `${kicker('НЕДЕЛЯ ВПЕРЕДИ', d.date)}
${t(L, 190, 'События, которые могут качнуть рынок', { size: 28, weight: 500, color: C.muted })}`;
  const rows = d.rows.slice(0, 5);
  const rh = 176;
  rows.forEach((r, i) => {
    const y = 250 + i * rh;
    out += hr(y);
    const [wd, ...rest] = String(r.day).split(', ');
    out += t(L, y + 70, r.today ? 'СЕГОДНЯ' : wd, { size: r.today ? 26 : 40, weight: 700, color: r.today ? C.text : C.muted, spacing: 1 });
    if (!r.today) out += t(L, y + 112, rest.join(', '), { size: 24, weight: 500, color: C.faint });
    const title = r.title.length > 32 ? `${wrap(r.title, 32)[0]}…` : r.title;
    out += t(280, y + 64, title, { size: 36, weight: 700 });
    let xp = 280;
    for (const z of r.times || []) {
      out += t(xp, y + 120, z.time, { size: 32, weight: 700, color: z.nextDay ? C.muted : C.text });
      out += t(xp + 100, y + 120, `${z.name}${z.nextDay ? '*' : ''}`, { size: 22, weight: 500, color: C.faint });
      xp += 100 + z.name.length * 13 + 44;
    }
  });
  if (!rows.length) out += t(L, 400, 'Крупных событий по ставке и инфляции нет', { size: 40, weight: 700 });
  else if (rows.some((r) => (r.times || []).some((z) => z.nextDay))) out += t(L, 250 + rows.length * rh + 44, '* уже следующий день', { size: 22, weight: 500, color: C.faint });
  if (d.halving) {
    out += t(L, 1180, d.halving.text, { size: 30, weight: 600 });
    out += `<rect x="${L}" y="1206" width="${R - L}" height="8" fill="${C.line}"/><rect x="${L}" y="1206" width="${((R - L) * Math.max(0.01, Math.min(1, d.halving.progress))).toFixed(1)}" height="8" fill="${C.text}"/>`;
  }
  return frame(out + source('Источники: ФРС, BLS, mempool.space'));
}

// ——— По графику: дневные свечи, уровни, RSI ———
export function taSvg(d, brand, variant = 0) {
  const color = d.change7 >= 0 ? C.green : C.red;
  const kindColor = { fib: '#B7BDC6', support: C.green, resistance: C.red };
  const levels = (d.levels || []).map((l) => ({ price: l.price, label: `${l.label} · ${l.priceText}`, color: kindColor[l.kind] || C.muted }));
  const chartAt = (y, h) =>
    d.candles ? embedSvg(candleChartSvg({ candles: d.candles, hours: 24, width: 1000, height: h, levels, maPeriod: 50 }), 40, y, 1000, h) : chart(d.closes || [], { x0: L, y0: y, w: R - L, h, color });
  const rsi = d.rsiText ? t(R, variant === 1 ? 1000 : 1236, d.rsiText, { size: 24, weight: 700, color: d.rsi < 30 ? C.green : d.rsi > 70 ? C.red : C.muted, anchor: 'end' }) : '';
  if (variant === 1) {
    let list = '';
    (d.levels || []).slice(0, 4).forEach((l, i) => {
      list += t(560, 1080 + i * 46, l.label, { size: 26, weight: 600, color: kindColor[l.kind] || C.muted });
      list += t(R, 1080 + i * 46, l.priceText, { size: 26, weight: 700, anchor: 'end' });
    });
    return frame(`${kicker(d.title, d.date)}
${chartAt(150, 760)}
${hr(950)}
${rsi}
${t(L - 4, 1110, d.priceText, { size: 84, weight: 800 })}
${t(L, 1166, `за неделю ${d.change7Text}`, { size: 30, weight: 700, color })}
${t(L, 1210, d.subtitle || '', { size: 22, weight: 500, color: C.faint })}
${list}
${source()}`);
  }
  return frame(`${kicker(d.title, d.date)}
${t(L - 4, 260, d.priceText, { size: 100, weight: 800 })}
${t(L + textW(d.priceText, 100) + 24, 260, `за неделю ${d.change7Text}`, { size: 30, weight: 700, color })}
${t(L, 312, d.subtitle || '', { size: 24, weight: 500, color: C.faint })}
${chartAt(350, 840)}
${t(L, 1236, d.candles ? 'Дневные свечи · серая линия — средняя за 50 дней' : 'Дневной график', { size: 22, weight: 500, color: C.faint })}
${rsi}
${source()}`);
}


// ——— E. Обзор актива: цена, периоды, свечи, индикаторы ———
const TONE = { up: C.green, down: C.red, flat: C.muted };
function statCells(items, x0, y, w, { valueSize = 40 } = {}) {
  const cw = w / items.length;
  let out = '';
  items.forEach((it, i) => {
    const xp = x0 + i * cw;
    out += t(xp, y, it.label, { size: 22, weight: 600, color: C.muted });
    out += t(xp, y + valueSize + 16, it.value, { size: valueSize, weight: 700, color: it.color || C.text });
  });
  return out;
}
// Индикаторы — ячейками: подпись с таймфреймом сверху, значение под ней
function indicatorRow(list, y) {
  const items = (list || []).slice(0, 4);
  if (!items.length) return '';
  const cw = (R - L) / items.length;
  let out = '';
  items.forEach((it, i) => {
    const xp = L + i * cw;
    out += t(xp, y, it.label, { size: 20, weight: 600, color: C.faint });
    out += t(xp, y + 38, it.value, { size: 30, weight: 700, color: TONE[it.tone] || C.text });
  });
  return out;
}
export function assetSvg(d, brand, variant = 0) {
  const stats = [
    { label: '24 часа', value: d.change24Text, color: trendColor(d.change24) },
    { label: '7 дней', value: d.change7dText, color: trendColor(d.change7d) },
    { label: '30 дней', value: d.change30dText, color: trendColor(d.change30d) },
    { label: 'до рекорда', value: d.athText, color: C.text },
  ];
  const color = d.change30d >= 0 ? C.green : C.red;
  const chartAt = (y, h) => (d.candles?.length ? embedSvg(candleChartSvg({ candles: d.candles, hours: 24, width: 1000, height: h, maPeriod: 50 }), 40, y, 1000, h) : chart(d.closes || [], { x0: L, y0: y, w: R - L, h, color }));
  const info = `№${d.rank} по капитализации · капитализация ${d.capText}`;
  if (variant === 1) {
    // график сверху, цифры внизу двумя колонками
    let rows = '';
    stats.forEach((s, i) => {
      const yy = 1000 + i * 52;
      rows += t(600, yy, s.label, { size: 26, weight: 500, color: C.muted });
      rows += t(R, yy, s.value, { size: 28, weight: 700, color: s.color, anchor: 'end' });
    });
    return frame(`${kicker('ОБЗОР АКТИВА', d.date)}
${chartAt(150, 700)}
${hr(890)}
${asset(d.name, d.symbol, 980, 44)}
${t(L - 4, 1090, d.priceText, { size: 88, weight: 800 })}
${d.volText ? t(L, 1140, `объём за 24 часа ${d.volText}`, { size: 24, weight: 500, color: C.muted }) : ''}
${rows}
${indicatorRow(d.indicators, 1206)}
${source('Источник: CoinGecko · дневные свечи, серая линия — MA50')}`);
  }
  return frame(`${kicker('ОБЗОР АКТИВА', d.date)}
${asset(d.name, d.symbol, 206, 52)}
${t(L - 4, 336, d.priceText, { size: 112, weight: 800 })}
${t(L, 386, info, { size: 24, weight: 500, color: C.faint })}
${hr(424)}
${statCells(stats, L, 474, R - L)}
${chartAt(580, 560)}
${hr(1160)}
${indicatorRow(d.indicators, 1200)}
${source('Источник: CoinGecko · дневные свечи, серая линия — MA50')}`);
}

// ——— F. Сеть биткоина: комиссии, мемпул, хешрейт, сложность, халвинг ———
function tile(x0, y0, w, h, label, value, sub = '', subColor = C.muted, spark = null) {
  return `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="${C.surface}"/>
${t(x0 + 32, y0 + 56, label, { size: 22, weight: 700, color: C.muted, spacing: 1.6 })}
${t(x0 + 32, y0 + 140, value, { size: 52, weight: 800 })}
${sub ? t(x0 + 32, y0 + 190, sub, { size: 24, weight: 600, color: subColor }) : ''}
${spark?.length > 2 ? chart(spark, { x0: x0 + 32, y0: y0 + 214, w: w - 64, h: h - 240, color: C.muted, grid: false, dot: false, strokeW: 2.5 }) : ''}`;
}
export function onchainSvg(d, brand, variant = 0) {
  const fee = d.fee ? `${d.fee.fast} сат/vB` : '—';
  const cells = [
    d.mempool && ['МЕМПУЛ', `${d.mempool.countText}`, `транзакций · ${d.mempool.vsizeText}`, C.muted],
    d.hashrate && ['ХЕШРЕЙТ', d.hashrate.valueText, d.hashrate.changeText ? `за месяц ${d.hashrate.changeText}` : '', trendColor(d.hashrate.change), d.hashrate.series],
    d.difficulty && ['СЛОЖНОСТЬ', d.difficulty.changeText, `оценка · ${d.difficulty.dateText}`, C.muted],
    d.halving && ['ДО ХАЛВИНГА', `${d.halving.blocksText}`, `блоков · ~${d.halving.days} дн.`, C.muted],
  ].filter(Boolean);
  const rowList = [
    d.fee && ['Комиссия, следующий блок', `${d.fee.fast} сат/vB`],
    d.fee && ['Комиссия, около часа', `${d.fee.hour} сат/vB`],
    d.mempool && ['Мемпул', `${d.mempool.countText} транзакций · ${d.mempool.vsizeText}`],
    d.difficulty && ['Сложность, оценка', `${d.difficulty.changeText} · ${d.difficulty.dateText}`],
    d.halving && ['До халвинга', `${d.halving.blocksText} блоков · ~${d.halving.days} дн.`],
  ].filter(Boolean);
  const src = source('Источник: mempool.space');
  if (variant === 1) {
    // график хешрейта сверху, ниже таблица строк
    const hrc = d.hashrate?.series?.length > 2 ? chart(d.hashrate.series, { x0: L, y0: 200, w: R - L, h: 420, color: C.muted, dot: true }) : '';
    let rows = '';
    rowList.slice(0, 6).forEach((r, i) => {
      const yy = 790 + i * 82;
      rows += t(L, yy, r[0], { size: 28, weight: 500, color: C.muted });
      rows += t(R, yy, r[1], { size: 28, weight: 700, anchor: 'end' });
      rows += hr(yy + 30);
    });
    return frame(`${kicker('СЕТЬ БИТКОИНА', d.date)}
${t(L, 176, d.hashrate ? `Хешрейт за месяц · ${d.hashrate.valueText}${d.hashrate.changeText ? ` · ${d.hashrate.changeText}` : ''}` : 'Сеть биткоина', { size: 26, weight: 600, color: C.text })}
${hrc}
${hr(690)}
${rows}
${src}`);
  }
  const tw = (R - L - 24) / 2;
  let grid = '';
  cells.slice(0, 4).forEach((c, i) => {
    grid += tile(L + (i % 2) * (tw + 24), 540 + Math.floor(i / 2) * 324, tw, 300, ...c);
  });
  return frame(`${kicker('СЕТЬ БИТКОИНА', d.date)}
${t(L, 210, 'Комиссия за транзакцию в следующем блоке', { size: 28, weight: 500, color: C.muted })}
${t(L - 4, 360, fee, { size: 128, weight: 800 })}
${d.fee ? t(L, 426, `если подождать около часа — ${d.fee.hour} сат/vB`, { size: 28, weight: 500, color: C.muted }) : ''}
${hr(486)}
${grid}
${src}`);
}

const RENDER = {
  asset: assetSvg,
  onchain: onchainSvg,
  ta: taSvg,
  slang: slangSvg,
  number: numberSvg,
  ifbought: ifboughtSvg,
  calendar: calendarSvg,
  news: newsSvg,
  board: boardSvg,
  heatmap: heatmapSvg,
  alert: alertSvg,
  ath: athSvg,
  why: whySvg,
  trending: trendingSvg,
  week: weekSvg,
  text: textSvg,
};

export function cardSvg(card, brand) {
  const fn = RENDER[card.type];
  if (!fn) throw new Error(`Неизвестный тип картинки: ${card.type}`);
  const n = LAYOUTS[card.type] || 1;
  const variant = Number.isInteger(card.variant) ? ((card.variant % n) + n) % n : 0;
  return fn(card.data, brand, variant);
}

// ——— Новость с фото: снимок и текст не перекрывают друг друга ———
const LICENSE_RU = { cc0: 'CC0', pdm: 'общественное достояние', by: 'CC BY' };
const PHOTO_H = 760; // высота фото в композиции 0 (в единицах карточки)
function photoCredit(photo) {
  const lic = LICENSE_RU[photo.license] || String(photo.license || '').toUpperCase();
  const who = String(photo.creator || '').replace(/[<>&]/g, '').slice(0, 28);
  return `Фото: ${who ? `${who}, ` : ''}${lic}${photo.provider ? ` · ${photo.provider}` : ''}`.slice(0, 60);
}
export function newsPhotoSvg(d, brand, photo, variant = 0) {
  const credit = photoCredit(photo);
  const srcLine = d.sources?.length ? `Источники: ${d.sources.slice(0, 3).join(', ')}` : '';
  const coinLine = (y) => {
    if (!d.coin) return '';
    const color = trendColor(d.coin.change24);
    return `${t(L, y, d.coin.symbol, { size: 32, weight: 700 })}${t(L + textW(d.coin.symbol, 32) + 20, y, d.coin.priceText, { size: 32, weight: 600 })}${t(L + textW(`${d.coin.symbol} ${d.coin.priceText}`, 32) + 44, y, `${d.coin.changeText} за 24 ч`, { size: 30, weight: 700, color })}`;
  };
  if (variant === 1) {
    // фото на весь кадр, снизу сплошная плашка с текстом
    const lines = wrap(d.title, 26).slice(0, 4);
    const size = lines.length > 3 ? 52 : 58;
    const lh = Math.round(size * 1.16);
    const top = H - 150 - lines.length * lh - (d.coin ? 70 : 0) - 70;
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${OUT_W}" height="${OUT_H}" viewBox="0 0 ${W} ${H}">
<rect x="0" y="${top}" width="${W}" height="${H - top}" fill="${C.bg}"/>
${kicker('НОВОСТЬ', d.date, top + 64)}
${lines.map((l, i) => t(L, top + 64 + 34 + size * 0.85 + i * lh, l, { size, weight: 700 })).join('')}
${coinLine(top + 64 + 34 + lines.length * lh + 50)}
${t(L, 1262, srcLine, { size: 20, weight: 500, color: C.faint })}
${t(L, 1296, credit, { size: 20, weight: 500, color: C.faint })}
</svg>`;
  }
  const lines = wrap(d.title, 24).slice(0, 5);
  const size = lines.length > 3 ? 52 : 58;
  const lh = Math.round(size * 1.16);
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${OUT_W}" height="${OUT_H}" viewBox="0 0 ${W} ${H}">
<rect x="0" y="${PHOTO_H}" width="${W}" height="${H - PHOTO_H}" fill="${C.bg}"/>
${t(R, PHOTO_H - 22, credit, { size: 18, weight: 500, color: '#FFFFFF', anchor: 'end', opacity: 0.75 })}
${kicker('НОВОСТЬ', d.date, PHOTO_H + 70)}
${lines.map((l, i) => t(L, PHOTO_H + 100 + size * 0.85 + i * lh, l, { size, weight: 700 })).join('')}
${coinLine(PHOTO_H + 100 + lines.length * lh + 56)}
${t(L, 1296, srcLine, { size: 20, weight: 500, color: C.faint })}
</svg>`;
}

export async function withLogos(card) {
  const tiles = card.data?.tiles;
  if (!tiles?.length || tiles.every((tl) => tl.logo)) return card;
  const logos = await Promise.all(tiles.map((tl) => tl.logo || coinIcon(tl.symbol, tl.image).catch(() => null)));
  return { ...card, data: { ...card.data, tiles: tiles.map((tl, i) => ({ ...tl, logo: logos[i] })) } };
}

export async function renderCard(card, brand) {
  if (card.photo?.buffer) {
    try {
      const variant = ((card.variant || 0) % LAYOUTS.news + LAYOUTS.news) % LAYOUTS.news;
      const overlay = Buffer.from(newsPhotoSvg(card.data, brand, card.photo, variant));
      if (variant === 1) {
        return await sharp(card.photo.buffer)
          .rotate()
          .resize(OUT_W, OUT_H, { fit: 'cover', position: sharp.strategy.attention })
          .composite([{ input: overlay }])
          .jpeg({ quality: 90, mozjpeg: true })
          .toBuffer();
      }
      const photoH = Math.round((PHOTO_H / H) * OUT_H);
      const photo = await sharp(card.photo.buffer).rotate().resize(OUT_W, photoH, { fit: 'cover', position: sharp.strategy.attention }).toBuffer();
      return await sharp({ create: { width: OUT_W, height: OUT_H, channels: 3, background: C.bg } })
        .composite([{ input: photo, top: 0, left: 0 }, { input: overlay }])
        .jpeg({ quality: 90, mozjpeg: true })
        .toBuffer();
    } catch {
      // фото битое — рисуем обычную карточку
    }
  }
  const svg = cardSvg(await withLogos(card), brand);
  return sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
}
