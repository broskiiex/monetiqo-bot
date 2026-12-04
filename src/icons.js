// Значки монет для плиток. Главный источник — открытый набор @web3icons/core (лицензия MIT,
// больше 1700 монет, лежит в node_modules — интернет не нужен). Нет в наборе — логотип с CoinGecko.
// Не нашлось и там — аккуратный кружок с первой буквой, чтобы у всех плиток был значок.
import sharp from 'sharp';

const SIZE = 128;
const ALIAS = { RENDER: 'RNDR', WBTC: 'BTC', WETH: 'ETH' };
const cache = new Map();
const MASK = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><circle cx="${SIZE / 2}" cy="${SIZE / 2}" r="${SIZE / 2}" fill="#fff"/></svg>`);

async function round(input, fit = 'cover') {
  const img = await sharp(input, { density: 600 })
    .resize(SIZE, SIZE, { fit, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  return sharp(img).composite([{ input: MASK, blend: 'dest-in' }]).png().toBuffer();
}

async function fromPack(symbol) {
  const name = ALIAS[symbol] || symbol;
  if (!/^[A-Z0-9]{1,12}$/.test(name)) return null;
  try {
    const mod = await import(`@web3icons/core/svgs/tokens/background/${name}.svg.js`);
    return await round(Buffer.from(mod.default));
  } catch {
    return null;
  }
}

async function fromUrl(url) {
  if (!url) return null;
  try {
    const res = await fetch(url, { headers: { 'user-agent': 'monetiqo-bot/1.0' }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    return await round(Buffer.from(await res.arrayBuffer()), 'contain');
  } catch {
    return null;
  }
}

function letterBadge(symbol) {
  const hue = [...symbol].reduce((a, c) => a + c.charCodeAt(0) * 37, 0) % 360;
  const letter = symbol.slice(0, symbol.length <= 3 ? symbol.length : 1);
  const size = letter.length > 1 ? 44 : 64;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">
<circle cx="64" cy="64" r="64" fill="hsl(${hue},62%,46%)"/>
<text x="64" y="${64 + size * 0.36}" font-family="Inter, 'DejaVu Sans', sans-serif" font-size="${size}" font-weight="800" fill="#fff" text-anchor="middle">${letter.replace(/[<>&]/g, '')}</text></svg>`);
}

export function coinIcon(symbol, url = null) {
  const key = `${symbol}|${url || ''}`;
  if (!cache.has(key)) {
    cache.set(
      key,
      (async () => {
        const png = (await fromPack(symbol)) || (await fromUrl(url)) || (await sharp(letterBadge(symbol)).png().toBuffer());
        return `data:image/png;base64,${png.toString('base64')}`;
      })(),
    );
  }
  return cache.get(key);
}
