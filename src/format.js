// Форматирование чисел по-русски: 97 450 $, +2,3%, 3,21 трлн $.
const NB = ' ';

export function groupInt(n) {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, NB);
}

function comma(s) {
  return s.replace('.', ',');
}

export function fmtPrice(p) {
  if (!Number.isFinite(p)) return '—';
  if (p >= 1000) return `${groupInt(p)}${NB}$`;
  if (p >= 1) return `${comma(p.toFixed(2))}${NB}$`;
  if (p <= 0) return `0${NB}$`;
  // Меньше доллара: три значащие цифры
  const decimals = Math.min(10, 2 - Math.floor(Math.log10(p)));
  return `${comma(p.toFixed(decimals))}${NB}$`;
}

export function fmtPct(x, digits = 1) {
  if (!Number.isFinite(x)) return '—';
  const rounded = Number(Math.abs(x).toFixed(digits));
  const sign = rounded === 0 ? '' : x >= 0 ? '+' : '−';
  return `${sign}${comma(rounded.toFixed(digits))}%`;
}

export function fmtBig(n) {
  if (!Number.isFinite(n)) return '—';
  if (n >= 1e12) return `${comma((n / 1e12).toFixed(2))}${NB}трлн${NB}$`;
  if (n >= 1e9) return `${comma((n / 1e9).toFixed(1))}${NB}млрд${NB}$`;
  if (n >= 1e6) return `${comma((n / 1e6).toFixed(1))}${NB}млн${NB}$`;
  return `${groupInt(n)}${NB}$`;
}

export function fmtShare(x, digits = 1) {
  if (!Number.isFinite(x)) return '—';
  return `${comma(x.toFixed(digits))}%`;
}

export function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function escapeXml(s) {
  return escapeHtml(s).replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

// Склонение: 1 монета, 2 монеты, 5 монет
export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
