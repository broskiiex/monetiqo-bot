// Картинки к постам. Рисуем вектором (SVG) в поле 1080×1080 и растеризуем в 2560×2560,
// чтобы после сжатия Telegram текст и графики оставались резкими.
import sharp from 'sharp';
import { escapeXml as x } from './format.js';
import { coinIcon } from './icons.js';
import { candleChartSvg, embedSvg } from './charts.js';

export const OUT_SIZE = 2560; // максимум, который Telegram хранит у фото в HD
const W = 1080;
const H = 1080;

const C = {
  bg1: '#0C1017',
  bg2: '#0C1017',
  panel: '#141B28',
  panel2: '#1A2233',
  stroke: '#243049',
  text: '#F4F6FA',
  muted: '#8D97AB',
  gold: '#F5B300',
  green: '#16C784',
  red: '#EA3943',
  grey: '#5B6578',
};
const FONT = "Inter, 'DejaVu Sans', sans-serif";

export function trendColor(v) {
  if (!Number.isFinite(v) || Math.abs(v) < 0.05) return C.grey;
  return v > 0 ? C.green : C.red;
}

function t(xp, yp, str, { size = 32, weight = 400, color = C.text, anchor = 'start', spacing = 0, opacity = 1 } = {}) {
  return `<text x="${xp}" y="${yp}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}" letter-spacing="${spacing}" opacity="${opacity}">${x(str)}</text>`;
}

// Фон однотонный, без градиентов: Telegram пережимает плавные градиенты в заметные «ступеньки».
function frame(body, { glow = C.gold } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${OUT_SIZE}" height="${OUT_SIZE}" viewBox="0 0 ${W} ${H}" shape-rendering="geometricPrecision" text-rendering="geometricPrecision">
<rect width="${W}" height="${H}" fill="${C.bg1}"/>
<rect x="0" y="0" width="${W}" height="10" fill="${glow}"/>
${body}
</svg>`;
}

function header(label, right = '', color = C.gold, icon = false) {
  const iconW = icon ? 34 : 0;
  const w = Math.round(label.length * 20.7 + 64 + iconW);
  const textX = 60 + iconW + (w - iconW) / 2;
  return `<rect x="60" y="56" width="${w}" height="56" rx="28" fill="${color}" fill-opacity="0.14" stroke="${color}" stroke-opacity="0.55" stroke-width="2"/>
${icon ? bolt(88, 64, 0.92, color) : ''}
${t(textX, 94, label, { size: 26, weight: 800, color, anchor: 'middle', spacing: 3 })}
${right ? t(1020, 94, right, { size: 28, weight: 600, color: C.muted, anchor: 'end' }) : ''}`;
}

// Бесплатный план CoinGecko требует указывать источник данных — пишем его на каждой карточке с ценами
function footer(brand, source = 'Данные: CoinGecko') {
  const bare = (x) => String(x || '').replace(/^@/, '').toLowerCase();
  // Название канала совпадает с юзернеймом (MONETIQO / @MONETIQO) — слева юзернейм, справа источник данных
  if (bare(brand.title) === bare(brand.handle)) {
    return `<line x1="60" y1="990" x2="1020" y2="990" stroke="${C.stroke}" stroke-width="2"/>
${t(60, 1040, brand.handle, { size: 30, weight: 800 })}
${source ? t(1020, 1040, source, { size: 24, weight: 600, color: C.muted, anchor: 'end' }) : ''}`;
  }
  return `<line x1="60" y1="990" x2="1020" y2="990" stroke="${C.stroke}" stroke-width="2"/>
${t(60, 1040, brand.title, { size: 30, weight: 800 })}
${source ? t(540, 1040, source, { size: 22, weight: 600, color: C.muted, anchor: 'middle' }) : ''}
${t(1020, 1040, brand.handle, { size: 28, weight: 600, color: C.muted, anchor: 'end' })}`;
}

// Линия с заливкой. values — массив цен.
function chart(values, { x0, y0, w, h, color, id, dot = true, grid = true, markMax = false, strokeW = 6 }) {
  const v = values.filter(Number.isFinite);
  if (v.length < 2) return '';
  const min = Math.min(...v);
  const max = Math.max(...v);
  const span = max - min || max * 0.01 || 1;
  const pad = h * 0.08;
  const px = (i) => x0 + (i / (v.length - 1)) * w;
  const py = (val) => y0 + pad + (1 - (val - min) / span) * (h - pad * 2);
  const pts = v.map((val, i) => `${px(i).toFixed(1)},${py(val).toFixed(1)}`);
  const line = `M${pts.join(' L')}`;
  const area = `${line} L${px(v.length - 1).toFixed(1)},${y0 + h} L${x0},${y0 + h} Z`;
  let out = '';
  if (grid) {
    for (let k = 0; k <= 3; k++) {
      const gy = y0 + (h / 3) * k;
      out += `<line x1="${x0}" y1="${gy}" x2="${x0 + w}" y2="${gy}" stroke="${C.stroke}" stroke-width="1.5" stroke-dasharray="6 10" opacity="0.7"/>`;
    }
  }
  out += `<path d="${area}" fill="${color}" fill-opacity="0.13"/>`;
  out += `<path d="${line}" fill="none" stroke="${color}" stroke-width="${strokeW}" stroke-linejoin="round" stroke-linecap="round"/>`;
  if (markMax) {
    const iMax = v.indexOf(max);
    out += `<circle cx="${px(iMax)}" cy="${py(max)}" r="20" fill="${C.gold}" opacity="0.25"/><circle cx="${px(iMax)}" cy="${py(max)}" r="10" fill="${C.gold}"/>`;
  }
  if (dot) {
    const lx = px(v.length - 1);
    const ly = py(v[v.length - 1]);
    out += `<circle cx="${lx}" cy="${ly}" r="22" fill="${color}" opacity="0.22"/><circle cx="${lx}" cy="${ly}" r="11" fill="${color}" stroke="${C.bg1}" stroke-width="4"/>`;
  }
  return out;
}

function pill(xp, yp, str, color, size = 30) {
  const w = Math.round(str.length * size * 0.6 + 36);
  const h = Math.round(size * 1.6);
  return `<rect x="${xp}" y="${yp}" width="${w}" height="${h}" rx="${h / 2}" fill="${color}" fill-opacity="0.16"/>
${t(xp + w / 2, yp + h / 2 + size * 0.36, str, { size, weight: 800, color, anchor: 'middle' })}`;
}

// Шкала «страх — жадность» с отметкой текущего значения
const FNG_COLORS = ['#EA3943', '#F0883E', '#F5B300', '#9BCB3C', '#16C784'];
export function fngColor(v) {
  return FNG_COLORS[Math.min(4, Math.floor(Number(v) / 20.0001))] || C.grey;
}
function meter(xp, yp, w, value, h = 16) {
  const gap = 6;
  const seg = (w - gap * 4) / 5;
  let out = '';
  FNG_COLORS.forEach((col, i) => {
    out += `<rect x="${xp + i * (seg + gap)}" y="${yp}" width="${seg}" height="${h}" rx="${h / 2}" fill="${col}" fill-opacity="${Math.floor(Number(value) / 20.0001) === i ? 1 : 0.35}"/>`;
  });
  const mx = xp + Math.max(0, Math.min(100, Number(value))) / 100 * w;
  out += `<circle cx="${mx}" cy="${yp + h / 2}" r="${h * 0.85}" fill="${C.text}" stroke="${C.bg1}" stroke-width="5"/>`;
  return out;
}

function bolt(xp, yp, s = 1, color = C.gold) {
  const p = [[14, 0], [0, 26], [11, 26], [6, 44], [24, 16], [13, 16], [18, 0]]
    .map(([a, b]) => `${xp + a * s},${yp + b * s}`)
    .join(' ');
  return `<polygon points="${p}" fill="${color}"/>`;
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

// ——— Карточки ———

export function boardSvg(d, brand) {
  const tw = 468;
  const th = 218;
  const gap = 24;
  let tiles = '';
  d.coins.slice(0, 6).forEach((c, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const tx = 60 + col * (tw + gap);
    const ty = 140 + row * (th + gap);
    const color = trendColor(c.change24);
    tiles += `<rect x="${tx}" y="${ty}" width="${tw}" height="${th}" rx="28" fill="${C.panel}" stroke="${C.stroke}" stroke-width="2"/>`;
    tiles += t(tx + 28, ty + 58, c.symbol, { size: 38, weight: 800 });
    tiles += t(tx + 28, ty + 92, c.name, { size: 24, weight: 600, color: C.muted });
    tiles += chart(c.spark || [], { x0: tx + 280, y0: ty + 26, w: 160, h: 78, color, id: `s${i}`, grid: false, dot: false, strokeW: 4 });
    tiles += t(tx + 28, ty + 154, c.priceText, { size: 50, weight: 800 });
    tiles += t(tx + 28, ty + 198, c.changeText, { size: 30, weight: 800, color });
    tiles += t(tx + tw - 28, ty + 198, 'за 24 ч', { size: 22, weight: 600, color: C.muted, anchor: 'end' });
  });
  const capColor = trendColor(d.capChange);
  const fc = fngColor(d.fngValue);
  const stats = `<rect x="60" y="856" width="468" height="112" rx="24" fill="${C.panel2}"/>
${t(88, 898, 'Весь рынок за сутки', { size: 24, weight: 600, color: C.muted })}
<text x="88" y="944" font-family="${FONT}" font-size="32" font-weight="800" fill="${C.text}">${x(d.capText)}<tspan fill="${capColor}" dx="14">${x(d.capChangeText)}</tspan></text>
<rect x="552" y="856" width="468" height="112" rx="24" fill="${C.panel2}"/>
<text x="580" y="898" font-family="${FONT}" font-size="24" font-weight="600" fill="${C.muted}">Настроение рынка: <tspan fill="${fc}" font-weight="800" font-size="28">${x(d.fngWord)}</tspan></text>
${meter(580, 924, 412, d.fngValue)}
${t(580, 960, 'страх', { size: 18, weight: 600, color: C.muted })}
${t(992, 960, 'жадность', { size: 18, weight: 600, color: C.muted, anchor: 'end' })}`;
  return frame(`${header('РЫНОК ЗА НОЧЬ', d.date)}${tiles}${stats}${footer(brand)}`);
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
  zero: [62, 68, 82],
  red: [[0.6, [178, 40, 54]], [3.5, [255, 56, 76]]],
  green: [[0.6, [12, 138, 96]], [3.5, [0, 210, 140]]],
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
  let out = `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#05070B"/>`;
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

// Шкала цвета под картой: от −5% до +5%
function heatScale(x0, y, w) {
  const steps = 11;
  const sw = w / steps;
  let out = '';
  for (let i = 0; i < steps; i++) {
    const v = -5 + i;
    out += `<rect x="${(x0 + i * sw).toFixed(1)}" y="${y}" width="${(sw - 2).toFixed(1)}" height="26" fill="${heatFill(v)}"/>`;
  }
  out += t(x0, y + 54, '−5%', { size: 20, weight: 600, color: C.muted });
  out += t(x0 + w / 2, y + 54, '0', { size: 20, weight: 600, color: C.muted, anchor: 'middle' });
  out += t(x0 + w - 2, y + 54, '+5%', { size: 20, weight: 600, color: C.muted, anchor: 'end' });
  return out;
}

export function heatmapSvg(d, brand) {
  const map = treemapSvg(d.tiles.slice(0, 30), 40, 128, 1000, 790);
  const y = 950;
  const legend = `${t(40, y, `Выросли ${d.up}`, { size: 28, weight: 800, color: C.green })}
${t(222, y, `Упали ${d.down}`, { size: 28, weight: 800, color: C.red })}
${t(380, y, 'за сутки · топ-30', { size: 22, weight: 600, color: C.muted })}
${heatScale(740, y - 30, 300)}`;
  return frame(`${header('ИТОГИ ДНЯ', d.date)}${map}${legend}${footer(brand)}`);
}

export function alertSvg(d, brand) {
  const color = trendColor(d.change1h);
  const body = `${header('МОЛНИЯ', d.time || '', C.gold, true)}
${t(60, 230, d.name, { size: 52, weight: 800 })}
${t(60 + d.name.length * 31 + 20, 230, d.symbol, { size: 34, weight: 700, color: C.muted })}
${d.candles ? `${t(60, 345, d.changeText, { size: 110, weight: 800, color })}
${t(64, 392, d.periodText || 'за последний час', { size: 28, weight: 600, color: C.muted })}
${t(1020, 300, d.priceText, { size: 52, weight: 800, anchor: 'end' })}
${t(1020, 346, d.subText || `за сутки ${d.change24Text}`, { size: 28, weight: 700, color: trendColor(d.subChange ?? d.change24), anchor: 'end' })}
${embedSvg(candleChartSvg({ candles: d.candles, hours: d.candleHours || 4, width: 1000, height: 520, levels: d.levels || [] }), 40, 418, 1000, 520)}` : `${t(60, 390, d.changeText, { size: 150, weight: 800, color })}
${t(66, 478, d.periodText || 'за последний час', { size: 32, weight: 600, color: C.muted })}
${t(1020, 330, d.priceText, { size: 56, weight: 800, anchor: 'end' })}
${t(1020, 380, `за сутки ${d.change24Text}`, { size: 30, weight: 700, color: trendColor(d.change24), anchor: 'end' })}
${chart(d.spark24 || [], { x0: 60, y0: 540, w: 960, h: 380, color, id: 'a1' })}
${t(60, 950, 'График за 24 часа', { size: 24, weight: 600, color: C.muted })}`}`;
  return frame(body + footer(brand), { glow: color });
}

export function athSvg(d, brand) {
  const body = `${header('НОВЫЙ РЕКОРД', d.date, C.gold)}
${t(60, 230, `${d.name} · ${d.symbol}`, { size: 48, weight: 800 })}
${t(60, 370, d.priceText, { size: 130, weight: 800, color: C.gold })}
${t(64, 428, 'исторический максимум цены', { size: 32, weight: 600, color: C.muted })}
${t(1020, 428, `за неделю ${d.change7dText}`, { size: 32, weight: 800, color: trendColor(d.change7d), anchor: 'end' })}
${chart(d.spark7d || [], { x0: 60, y0: 490, w: 960, h: 420, color: C.green, id: 'h1', markMax: true, dot: false })}
${t(60, 950, 'График за 7 дней', { size: 24, weight: 600, color: C.muted })}`;
  return frame(body + footer(brand));
}

export function whySvg(d, brand) {
  const color = trendColor(d.change24);
  const body = `${header('ПОЧЕМУ ЭТО СЛУЧИЛОСЬ', d.date)}
${t(60, 230, d.name, { size: 56, weight: 800 })}
${t(60, 280, `${d.symbol} · №${d.rank} по капитализации`, { size: 30, weight: 600, color: C.muted })}
${d.candles ? `${t(60, 395, d.changeText, { size: 110, weight: 800, color })}
${t(64, 440, 'за сутки', { size: 28, weight: 600, color: C.muted })}
${t(1020, 360, d.priceText, { size: 52, weight: 800, anchor: 'end' })}
${t(1020, 406, `за неделю ${d.change7dText}`, { size: 28, weight: 700, color: trendColor(d.change7d), anchor: 'end' })}
${embedSvg(candleChartSvg({ candles: d.candles, hours: d.candleHours || 24, width: 1000, height: 470, maPeriod: 20 }), 40, 462, 1000, 470)}` : `${t(60, 440, d.changeText, { size: 150, weight: 800, color })}
${t(66, 528, 'за сутки', { size: 32, weight: 600, color: C.muted })}
${t(1020, 420, d.priceText, { size: 54, weight: 800, anchor: 'end' })}
${t(1020, 470, `за неделю ${d.change7dText}`, { size: 30, weight: 700, color: trendColor(d.change7d), anchor: 'end' })}
${chart(d.spark7d || [], { x0: 60, y0: 575, w: 960, h: 345, color, id: 'w1' })}
${t(60, 958, 'График за 7 дней', { size: 24, weight: 600, color: C.muted })}`}`;
  return frame(body + footer(brand), { glow: color });
}

export function trendingSvg(d, brand) {
  let rows = '';
  d.items.slice(0, 7).forEach((it, i) => {
    const y = 236 + i * 104;
    const color = trendColor(it.change24);
    rows += `<rect x="60" y="${y - 62}" width="960" height="88" rx="22" fill="${i % 2 ? C.panel : C.panel2}"/>`;
    rows += `<circle cx="112" cy="${y - 18}" r="28" fill="${C.gold}" fill-opacity="${i < 3 ? 0.95 : 0.18}"/>`;
    rows += t(112, y - 6, String(i + 1), { size: 30, weight: 800, color: i < 3 ? C.bg1 : C.gold, anchor: 'middle' });
    rows += t(166, y - 6, it.symbol, { size: 36, weight: 800 });
    rows += t(166 + Math.max(it.symbol.length, 3) * 24 + 24, y - 6, it.name.length > 20 ? it.name.slice(0, 19) + '…' : it.name, { size: 28, weight: 600, color: C.muted });
    rows += t(1000, y - 6, it.changeText, { size: 34, weight: 800, color, anchor: 'end' });
  });
  const body = `${header('ЧТО СЕЙЧАС ИЩУТ', d.date, C.gold)}
${t(60, 160, 'Самые популярные монеты в поиске CoinGecko', { size: 26, weight: 600, color: C.muted })}
${rows}
${t(1020, 960, 'Изменение цены за 24 часа', { size: 24, weight: 600, color: C.muted, anchor: 'end' })}`;
  return frame(body + footer(brand));
}

export function weekSvg(d, brand) {
  const color = trendColor(d.btcChange7);
  let stats = '';
  d.stats.slice(0, 3).forEach((s, i) => {
    const sx = 60 + i * 328;
    stats += `<rect x="${sx}" y="796" width="304" height="160" rx="24" fill="${C.panel}" stroke="${C.stroke}" stroke-width="2"/>`;
    stats += t(sx + 26, 846, s.label, { size: 26, weight: 600, color: C.muted });
    stats += t(sx + 26, 906, s.value, { size: s.value.length > 9 ? 34 : 42, weight: 800, color: s.color || C.text });
    if (s.sub) stats += t(sx + 26, 940, s.sub, { size: 22, weight: 600, color: C.muted });
  });
  const body = `${header('НЕДЕЛЯ В ЦИФРАХ', d.range)}
${t(60, 220, 'Биткоин за 7 дней', { size: 34, weight: 700, color: C.muted })}
${t(60, 350, d.btcChange7Text, { size: 130, weight: 800, color })}
${t(1020, 330, d.btcPriceText, { size: 54, weight: 800, anchor: 'end' })}
${chart(d.spark7d || [], { x0: 60, y0: 400, w: 960, h: 360, color, id: 'k1' })}
${stats}`;
  return frame(body + footer(brand), { glow: color });
}

export function textSvg(d, brand) {
  const accent = d.accent === 'red' ? C.red : C.gold;
  let size = 78;
  let lines = wrap(d.title, 19);
  if (lines.length > 6) {
    size = 64;
    lines = wrap(d.title, 23);
  }
  const lh = Math.round(size * 1.18);
  const blockH = lines.length * lh;
  const startY = Math.max(380 + size * 0.85, 600 - blockH / 2 + size * 0.8);
  const text = lines.map((l, i) => t(110, startY + i * lh, l, { size, weight: 800 })).join('');
  const glyph = d.accent === 'red' ? '!' : '?';
  const body = `${header(d.label, d.date || '', accent)}
<circle cx="925" cy="245" r="92" fill="${accent}" fill-opacity="0.12" stroke="${accent}" stroke-opacity="0.45" stroke-width="4"/>
${t(925, 290, glyph, { size: 128, weight: 800, color: accent, anchor: 'middle', opacity: 0.9 })}
<rect x="60" y="${startY - size * 0.85}" width="12" height="${blockH}" rx="6" fill="${accent}"/>
${text}
${d.sub ? t(110, 900, d.sub, { size: 30, weight: 600, color: C.muted }) : ''}`;
  return frame(body + footer(brand, null), { glow: accent });
}

export function newsSvg(d, brand) {
  let size = 74;
  let lines = wrap(d.title, 20);
  if (lines.length > 5) {
    size = 62;
    lines = wrap(d.title, 24);
  }
  const lh = Math.round(size * 1.16);
  const blockH = lines.length * lh;
  const areaBottom = d.coin ? 730 : 900;
  const top = Math.round(160 + (areaBottom - 160 - blockH) / 2);
  const text = lines.map((l, i) => t(110, top + size * 0.85 + i * lh, l, { size, weight: 800 })).join('');
  let chip = '';
  if (d.coin) {
    const color = trendColor(d.coin.change24);
    chip = `<rect x="60" y="760" width="960" height="130" rx="28" fill="${C.panel2}" stroke="${C.stroke}" stroke-width="2"/>
${t(96, 818, d.coin.symbol, { size: 44, weight: 800 })}
${t(96, 858, d.coin.name, { size: 24, weight: 600, color: C.muted })}
${t(700, 838, d.coin.priceText, { size: 44, weight: 800, anchor: 'end' })}
${t(984, 838, d.coin.changeText, { size: 40, weight: 800, color, anchor: 'end' })}
${t(984, 870, 'за 24 ч', { size: 20, weight: 600, color: C.muted, anchor: 'end' })}`;
  }
  const src = d.sources?.length ? `Источники: ${d.sources.slice(0, 3).join(', ')}` : '';
  const body = `${header('НОВОСТЬ', d.date)}
<rect x="60" y="${top}" width="12" height="${blockH}" rx="6" fill="${C.gold}"/>
${text}
${chip}
${src ? t(60, 950, src, { size: 26, weight: 600, color: C.muted }) : ''}`;
  return frame(body + footer(brand));
}


// Раскладка «стопкой»: блоки по очереди сверху вниз, вся стопка по центру свободной области
function stack(blocks, top, bottom) {
  const total = blocks.reduce((a, bl) => a + bl.h, 0);
  let y = top + Math.max(0, (bottom - top - total) / 2);
  let out = '';
  for (const bl of blocks) {
    out += bl.draw(y);
    y += bl.h;
  }
  return out;
}

// ——— Словарь криптана ———
export function slangSvg(d, brand) {
  const term = d.term;
  const size = term.length <= 7 ? 132 : term.length <= 11 ? 104 : term.length <= 16 ? 84 : 68;
  const termLines = term.length > 16 ? wrap(term, 18) : [term];
  const origin = d.origin ? wrap(d.origin, 52).slice(0, 2) : [];
  const defLines = wrap(d.short, 30).slice(0, 3);
  const ex = wrap(d.example, 50).slice(0, 2);
  const exH = 52 + ex.length * 42;
  const blocks = [
    { h: termLines.length * size * 1.05, draw: (y) => termLines.map((l, i) => t(60, y + size * 0.8 + i * size * 1.05, l, { size, weight: 800, color: C.gold })).join('') },
  ];
  if (origin.length) blocks.push({ h: 16 + origin.length * 40, draw: (y) => origin.map((l, i) => t(62, y + 30 + i * 40, l, { size: 30, weight: 600, color: C.muted })).join('') });
  blocks.push({ h: 70, draw: (y) => `<rect x="60" y="${y + 30}" width="120" height="6" rx="3" fill="${C.gold}"/>` });
  blocks.push({ h: defLines.length * 64 + 44, draw: (y) => defLines.map((l, i) => t(60, y + 44 + i * 64, l, { size: 50, weight: 800 })).join('') });
  blocks.push({
    h: exH,
    draw: (y) =>
      `<rect x="60" y="${y}" width="960" height="${exH}" rx="24" fill="${C.panel2}"/><rect x="60" y="${y}" width="10" height="${exH}" rx="5" fill="${C.gold}" fill-opacity="0.7"/>` +
      ex.map((l, i) => t(100, y + 58 + i * 42, l, { size: 32, weight: 600, opacity: 0.92 })).join(''),
  });
  let out = header('СЛОВАРЬ КРИПТАНА', d.date) + stack(blocks, 150, d.live ? 860 : 960);
  if (d.live) {
    out += `<rect x="60" y="884" width="960" height="76" rx="22" fill="${C.green}" fill-opacity="0.1"/>`;
    out += `<circle cx="96" cy="922" r="10" fill="${C.green}"/>`;
    out += t(122, 933, `Сейчас: ${d.live}`, { size: 30, weight: 700 });
  }
  return frame(out + footer(brand));
}

// ——— Цифра дня ———
// Сверху — цифра и что она значит, ниже — карта главных монет с ценами
export function numberSvg(d, brand) {
  if (!d.tiles?.length) return numberBigSvg(d, brand);
  const big = d.big;
  const size = big.length <= 6 ? 120 : big.length <= 9 ? 96 : 78;
  const bigW = big.length * size * 0.6;
  const capX = Math.min(60 + bigW + 36, 560);
  const cap = wrap(d.caption, Math.max(16, Math.floor((1020 - capX) / 22))).slice(0, 3);
  let out = header('ЦИФРА ДНЯ', d.date);
  out += t(60, 150 + size * 0.82, big, { size, weight: 800, color: C.gold });
  const capTop = 150 + size * 0.45 - ((cap.length - 1) * 42) / 2;
  cap.forEach((l, i) => {
    out += t(capX, capTop + i * 42 + 14, l, { size: 36, weight: 800 });
  });
  out += treemapSvg(d.tiles.slice(0, 24), 60, 312, 960, 618);
  out += t(1020, 962, 'Топ-24 · размер = капитализация · 24 ч', { size: 22, weight: 600, color: C.muted, anchor: 'end' });
  return frame(out + footer(brand));
}

function numberBigSvg(d, brand) {
  const big = d.big;
  const size = big.length <= 5 ? 250 : big.length <= 7 ? 200 : big.length <= 10 ? 150 : 118;
  const cap = wrap(d.caption, 26).slice(0, 3);
  const blocks = [
    { h: size * 0.95, draw: (y) => t(540, y + size * 0.78, big, { size, weight: 800, color: C.gold, anchor: 'middle' }) },
    { h: 40 + cap.length * 66, draw: (y) => cap.map((l, i) => t(540, y + 70 + i * 66, l, { size: 54, weight: 800, anchor: 'middle' })).join('') },
  ];
  if (Number.isFinite(d.bar)) {
    const fill = Math.max(0.01, Math.min(1, d.bar));
    blocks.push({ h: 100, draw: (y) => `<rect x="160" y="${y + 50}" width="760" height="30" rx="15" fill="${C.panel2}"/><rect x="160" y="${y + 50}" width="${(760 * fill).toFixed(1)}" height="30" rx="15" fill="${C.gold}"/>` });
  }
  if (d.line) blocks.push({ h: 80, draw: (y) => t(540, y + 62, d.line, { size: 32, weight: 600, color: C.muted, anchor: 'middle' }) });
  return frame(header('ЦИФРА ДНЯ', d.date) + stack(blocks, 140, 970) + footer(brand));
}

// ——— Если бы купил год назад ———
export function ifboughtSvg(d, brand) {
  const color = trendColor(d.change);
  const body = `${header('ЕСЛИ БЫ КУПИЛ ГОД НАЗАД', '', C.gold)}
${t(1020, 94, d.date, { size: 28, weight: 600, color: C.muted, anchor: 'end' })}
${t(60, 205, `${d.name} · ${d.symbol}`, { size: 44, weight: 800 })}
${t(60, 270, 'Вложил 100 $ — сейчас было бы', { size: 32, weight: 600, color: C.muted })}
${t(60, 405, d.toText, { size: 132, weight: 800, color })}
${t(1020, 405, d.changeText, { size: 56, weight: 800, color, anchor: 'end' })}
${chart(d.series || [], { x0: 60, y0: 450, w: 960, h: 390, color, id: 'y1', markMax: true })}
${t(60, 890, `Самая глубокая просадка по пути: ${d.ddText}`, { size: 30, weight: 700, color: C.red })}
${t(60, 945, d.periodText, { size: 24, weight: 600, color: C.muted })}`;
  return frame(body + footer(brand), { glow: color });
}

// ——— Неделя впереди ———
export function calendarSvg(d, brand) {
  let out = `${header('НЕДЕЛЯ ВПЕРЕДИ', d.date)}
${t(60, 170, 'События, которые могут качнуть рынок', { size: 26, weight: 600, color: C.muted })}`;
  const rows = d.rows.slice(0, 4);
  const rh = 150;
  rows.forEach((r, i) => {
    const y = 200 + i * (rh + 16);
    out += `<rect x="60" y="${y}" width="960" height="${rh}" rx="26" fill="${r.today ? C.panel2 : C.panel}" stroke="${r.today ? C.gold : C.stroke}" stroke-width="${r.today ? 3 : 2}"/>`;
    const [wd, ...rest] = String(r.day).split(', ');
    out += t(100, y + 62, r.today ? 'СЕГОДНЯ' : wd, { size: r.today ? 26 : 40, weight: 800, color: C.gold, spacing: 1 });
    if (!r.today) out += t(100, y + 106, rest.join(', '), { size: 28, weight: 700, color: C.muted });
    const title = r.title.length > 30 ? `${wrap(r.title, 30)[0]}…` : r.title;
    out += t(290, y + 56, title, { size: 36, weight: 800 });
    // Время сразу для трёх городов; если там уже следующий день — помечаем
    let x = 290;
    for (const z of r.times || []) {
      out += t(x, y + 108, z.time, { size: 34, weight: 800, color: z.nextDay ? C.muted : C.text });
      out += t(x + 112, y + 108, `${z.name}${z.nextDay ? '*' : ''}`, { size: 24, weight: 600, color: C.muted });
      x += 112 + z.name.length * 14 + 40;
    }
  });
  const nightNote = rows.some((r) => (r.times || []).some((z) => z.nextDay));
  if (!rows.length) out += t(60, 300, 'Крупных событий по ставке и инфляции нет', { size: 40, weight: 800 });
  else if (nightNote) out += t(60, 200 + rows.length * (rh + 16) + 34, '* уже следующий день', { size: 24, weight: 600, color: C.muted });
  if (d.halving) {
    const top = 838;
    out += t(60, top + 40, d.halving.text, { size: 34, weight: 800 });
    out += `<rect x="60" y="${top + 66}" width="960" height="24" rx="12" fill="${C.panel2}"/>`;
    out += `<rect x="60" y="${top + 66}" width="${(960 * Math.max(0.01, Math.min(1, d.halving.progress))).toFixed(1)}" height="24" rx="12" fill="${C.gold}"/>`;
  }
  return frame(out + footer(brand, 'Источники: ФРС, BLS, mempool.space'));
}

// «По графику»: дневной график за 60 дней, уровни Фибоначчи, поддержка и сопротивление, RSI
export function taSvg(d, brand) {
  const color = d.change7 >= 0 ? C.green : C.red;
  const kindColor = { fib: C.gold, support: C.green, resistance: C.red };
  const levels = (d.levels || []).map((l) => ({ price: l.price, label: `${l.label} · ${l.priceText}`, color: kindColor[l.kind] || C.muted }));
  const chartSvg = d.candles ? candleChartSvg({ candles: d.candles, hours: 24, width: 1000, height: 640, levels, maPeriod: 50 }) : null;
  const body = `${header(d.title, d.date)}
${t(60, 200, d.priceText, { size: 76, weight: 800 })}
${t(60 + d.priceText.length * 44 + 24, 200, `за неделю ${d.change7Text}`, { size: 32, weight: 700, color })}
${t(60, 252, d.subtitle || '', { size: 26, weight: 600, color: C.muted })}
${chartSvg ? embedSvg(chartSvg, 40, 270, 1000, 640) : chart(d.closes || [], { x0: 60, y0: 300, w: 960, h: 560, color, id: 'ta1' })}
${t(60, 935, d.candles ? 'Дневные свечи · жёлтая линия — средняя за 50 дней' : 'Дневной график', { size: 22, weight: 600, color: C.muted })}
${d.rsiText ? t(1020, 935, d.rsiText, { size: 24, weight: 800, color: d.rsi < 30 ? C.green : d.rsi > 70 ? C.red : C.muted, anchor: 'end' }) : ''}`;
  return frame(body + footer(brand));
}

const RENDER = {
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
  return fn(card.data, brand);
}

// Новость с фото: снимок на весь кадр, снизу тёмная плашка с заголовком, внизу — автор фото и лицензия
const LICENSE_RU = { cc0: 'CC0', pdm: 'общественное достояние', by: 'CC BY' };
export function newsPhotoSvg(d, brand, photo) {
  let size = 62;
  let lines = wrap(d.title, 25);
  if (lines.length > 4) {
    size = 52;
    lines = wrap(d.title, 30).slice(0, 5);
  }
  const lh = Math.round(size * 1.15);
  const coinH = d.coin ? 64 : 0;
  const blockTop = 905 - coinH - lines.length * lh;
  const panelTop = blockTop - 90;
  let body = `<defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="${C.bg1}" stop-opacity="0"/><stop offset="1" stop-color="${C.bg1}" stop-opacity="0.92"/></linearGradient></defs>
<rect x="0" y="${panelTop - 180}" width="${W}" height="180" fill="url(#fade)"/>
<rect x="0" y="${panelTop}" width="${W}" height="${H - panelTop}" fill="${C.bg1}" fill-opacity="0.92"/>
<rect x="0" y="0" width="${W}" height="10" fill="${C.gold}"/>
<rect x="60" y="56" width="214" height="56" rx="28" fill="${C.bg1}" fill-opacity="0.82" stroke="${C.gold}" stroke-opacity="0.8" stroke-width="2"/>
${t(167, 94, 'НОВОСТЬ', { size: 26, weight: 800, color: C.gold, anchor: 'middle', spacing: 3 })}
<rect x="${1020 - d.date.length * 17 - 40}" y="56" width="${d.date.length * 17 + 40}" height="56" rx="28" fill="${C.bg1}" fill-opacity="0.82"/>
${t(1000, 94, d.date, { size: 28, weight: 600, color: C.text, anchor: 'end' })}
<rect x="60" y="${blockTop}" width="10" height="${lines.length * lh - 14}" rx="5" fill="${C.gold}"/>`;
  lines.forEach((l, i) => {
    body += t(96, blockTop + size * 0.82 + i * lh, l, { size, weight: 800 });
  });
  if (d.coin) {
    const color = trendColor(d.coin.change24);
    const y = blockTop + lines.length * lh + 36;
    body += t(96, y, `${d.coin.symbol} ${d.coin.priceText}`, { size: 34, weight: 800 });
    body += t(96 + (d.coin.symbol.length + d.coin.priceText.length + 1) * 20 + 24, y, `${d.coin.changeText} за 24 ч`, { size: 34, weight: 800, color });
  }
  if (d.sources?.length) body += t(60, 955, `Источники: ${d.sources.slice(0, 3).join(', ')}`, { size: 22, weight: 600, color: C.muted });
  const lic = LICENSE_RU[photo.license] || String(photo.license || '').toUpperCase();
  const who = String(photo.creator || '').replace(/[<>&]/g, '').slice(0, 28);
  const credit = `Фото: ${who ? `${who}, ` : ''}${lic}${photo.provider ? ` · ${photo.provider}` : ''}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${OUT_SIZE}" height="${OUT_SIZE}" viewBox="0 0 ${W} ${H}" shape-rendering="geometricPrecision" text-rendering="geometricPrecision">
${body}
${footer(brand, credit.slice(0, 56))}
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
      const overlay = Buffer.from(newsPhotoSvg(card.data, brand, card.photo));
      return await sharp(card.photo.buffer)
        .rotate()
        .resize(OUT_SIZE, OUT_SIZE, { fit: 'cover', position: sharp.strategy.attention })
        .modulate({ brightness: 0.82 })
        .composite([{ input: overlay }])
        .jpeg({ quality: 90, mozjpeg: true })
        .toBuffer();
    } catch {
      // фото битое — рисуем обычную карточку
    }
  }
  const svg = cardSvg(await withLogos(card), brand);
  return sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
}
