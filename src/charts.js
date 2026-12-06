// Свечные графики как на биржах: свечи, объём, скользящая средняя, уровни и метка текущей цены.
// Рисует Apache ECharts на сервере в SVG (браузер не нужен), карточка вставляет SVG к себе.
// Растущие свечи — полые зелёные, падающие — залитые красные: так их различают и те, кто путает красный с зелёным.
import * as echarts from 'echarts';

const FONT = "Inter, 'DejaVu Sans', sans-serif";
const INK = '#E8ECF2';
const MUTED = '#8A93A6';
const GRID = 'rgba(255,255,255,0.07)';
const UP = '#16C784';
const DOWN = '#EA3943';
const BG = '#0B0F17';

// ——— свечи из почасовых цен CoinGecko ———
// prices: [[t, p]], volumes: [[t, v]] → [{t, o, h, l, c, v}] свечами по hours часов
export function candlesFrom(prices = [], volumes = [], hours = 24, tz = 'Europe/Kyiv') {
  const bucketMs = hours * 3600e3;
  // дневные свечи режем по киевской полуночи, 4-часовые — по UTC
  const offset = hours === 24 ? tzOffsetMs(tz, prices[0]?.[0]) : 0;
  const map = new Map();
  for (const [t, p] of prices) {
    if (!Number.isFinite(p)) continue;
    const k = Math.floor((t + offset) / bucketMs);
    const c = map.get(k);
    if (!c) map.set(k, { t: k * bucketMs - offset, o: p, h: p, l: p, c: p, v: 0 });
    else {
      c.h = Math.max(c.h, p);
      c.l = Math.min(c.l, p);
      c.c = p;
    }
  }
  // объём у CoinGecko — суточный скользящий; для свечи берём среднее за её часы
  const vSum = new Map();
  for (const [t, v] of volumes) {
    const k = Math.floor((t + offset) / bucketMs);
    const s = vSum.get(k) || { s: 0, n: 0 };
    s.s += v;
    s.n += 1;
    vSum.set(k, s);
  }
  for (const [k, c] of map) {
    const s = vSum.get(k);
    if (s) c.v = s.s / s.n;
  }
  return [...map.values()].sort((a, b) => a.t - b.t);
}

function tzOffsetMs(tz, at = Date.now()) {
  const d = new Date(at);
  const local = new Date(d.toLocaleString('en-US', { timeZone: tz }));
  const utc = new Date(d.toLocaleString('en-US', { timeZone: 'UTC' }));
  return local.getTime() - utc.getTime();
}

const fmtAxis = (v) => {
  const a = Math.abs(v);
  const digits = a >= 1000 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 4;
  return v.toLocaleString('ru-RU', { maximumFractionDigits: digits, minimumFractionDigits: 0 }).replace(/ /g, ' ');
};
// подпись под свечой — только дата («4 дек»); у 4-часовых повторы одной даты прячем
const fmtDay = (t) => new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Kyiv', day: 'numeric', month: 'short' }).format(new Date(t)).replace('.', '');

function sma(values, n) {
  return values.map((_, i) => (i + 1 < n ? null : values.slice(i + 1 - n, i + 1).reduce((a, b) => a + b, 0) / n));
}

// levels: [{price, label, color}] — горизонтальные уровни с подписью справа
export function candleChartSvg({ candles, width = 960, height = 600, hours = 24, levels = [], maPeriod = 0, volume = true }) {
  const data = candles.filter((c) => [c.o, c.h, c.l, c.c].every(Number.isFinite));
  if (data.length < 5) return null;
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width, height });
  const last = data.at(-1);
  const lastColor = last.c >= last.o ? UP : DOWN;
  const closes = data.map((c) => c.c);
  const lows = data.map((c) => c.l);
  const highs = data.map((c) => c.h);
  // уровни, которые далеко от цен на графике, не тянут шкалу — их не показываем
  const lo = Math.min(...lows);
  const hi = Math.max(...highs);
  const span = hi - lo;
  const shownLevels = levels.filter((l) => Number.isFinite(l.price) && l.price > lo - span * 0.35 && l.price < hi + span * 0.35);
  const yMin = Math.min(lo, ...shownLevels.map((l) => l.price));
  const yMax = Math.max(hi, ...shownLevels.map((l) => l.price));
  const pad = (yMax - yMin) * 0.06;
  const priceH = volume ? 0.74 : 0.86;
  const grids = [{ left: 30, right: 112, top: 18, height: `${Math.round(priceH * 100)}%` }];
  if (volume) grids.push({ left: 30, right: 112, top: `${Math.round((priceH + 0.04) * 100)}%`, bottom: 40 });
  const cats = data.map((c) => fmtDay(c.t));
  const step = Math.max(1, Math.ceil(data.length / 6));
  // показываем каждую step-ю подпись, но не две одинаковые даты подряд
  let lastShown = '';
  const showLabel = cats.map((c, i) => {
    if (i % step !== 0 || c === lastShown) return false;
    lastShown = c;
    return true;
  });
  const axisLabel = { color: MUTED, fontFamily: FONT, fontSize: 17, fontWeight: 600 };

  const series = [
    {
      type: 'candlestick',
      data: data.map((c) => [c.o, c.c, c.l, c.h]),
      barMaxWidth: 22,
      itemStyle: { color: BG, color0: DOWN, borderColor: UP, borderColor0: DOWN, borderWidth: 2 },
      markLine: {
        symbol: 'none',
        silent: true,
        animation: false,
        data: [
          ...shownLevels.map((l) => ({
            yAxis: l.price,
            lineStyle: { color: l.color || MUTED, type: [8, 6], width: 2, opacity: 0.9 },
            label: { show: true, position: 'insideStartTop', formatter: l.label, color: l.color || MUTED, fontFamily: FONT, fontSize: 16, fontWeight: 700 },
          })),
          {
            yAxis: last.c,
            lineStyle: { color: lastColor, type: [2, 4], width: 1.5, opacity: 0.8 },
            label: { show: true, position: 'end', formatter: fmtAxis(last.c), color: '#fff', backgroundColor: lastColor, padding: [5, 8], borderRadius: 4, fontFamily: FONT, fontSize: 17, fontWeight: 800 },
          },
        ],
      },
    },
  ];
  if (maPeriod && closes.length > maPeriod + 2) {
    series.push({
      type: 'line',
      data: sma(closes, maPeriod),
      showSymbol: false,
      smooth: true,
      lineStyle: { color: '#F5B700', width: 2, opacity: 0.85 },
      z: 3,
    });
  }
  if (volume) {
    series.push({
      type: 'bar',
      xAxisIndex: 1,
      yAxisIndex: 1,
      data: data.map((c) => ({ value: c.v, itemStyle: { color: c.c >= c.o ? 'rgba(22,199,132,0.35)' : 'rgba(234,57,67,0.35)' } })),
      barMaxWidth: 22,
    });
  }

  chart.setOption({
    animation: false,
    backgroundColor: 'transparent',
    textStyle: { fontFamily: FONT },
    grid: grids,
    xAxis: grids.map((_, i) => ({
      type: 'category',
      gridIndex: i,
      data: cats,
      boundaryGap: true,
      axisLine: { lineStyle: { color: GRID } },
      axisTick: { show: false },
      axisLabel: i === grids.length - 1 ? { ...axisLabel, interval: (idx) => showLabel[idx] } : { show: false },
      splitLine: { show: false },
    })),
    yAxis: [
      {
        type: 'value',
        gridIndex: 0,
        position: 'right',
        scale: true,
        min: yMin - pad,
        max: yMax + pad,
        splitNumber: 5,
        axisLabel: { ...axisLabel, formatter: fmtAxis, margin: 12, showMinLabel: false, showMaxLabel: false },
        splitLine: { lineStyle: { color: GRID } },
        axisLine: { show: false },
      },
      ...(volume ? [{ type: 'value', gridIndex: 1, position: 'right', axisLabel: { show: false }, splitLine: { show: false }, axisLine: { show: false } }] : []),
    ],
    series,
  });
  let svg = chart.renderToSVGString();
  chart.dispose();
  svg = svg.replace(/^<\?xml[^>]*>\s*/, '');
  return svg;
}

// Вставить SVG графика внутрь карточки на место x, y, w, h (в единицах карточки)
export function embedSvg(svg, x, y, w, h) {
  if (!svg) return '';
  return svg.replace(/^<svg /, `<svg x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet" `).replace(/ width="\d+" height="\d+"(?= xmlns)/, '');
}

export { INK, MUTED, UP, DOWN };
