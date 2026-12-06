// Получение данных: CoinGecko (цены), alternative.me (индекс страха и жадности), mempool.space (сеть биткоина),
// RSS (заголовки новостей).

const CG = 'https://api.coingecko.com/api/v3';

export const RSS_FEEDS = [
  { name: 'ForkLog', url: 'https://forklog.com/feed', lang: 'ru' },
  { name: 'Bits.media', url: 'https://bits.media/rss2/', lang: 'ru' },
  { name: 'Incrypted', url: 'https://incrypted.com/feed/', lang: 'ru' },
  { name: 'Cointelegraph', url: 'https://cointelegraph.com/rss', lang: 'en' },
  { name: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/', lang: 'en' },
  { name: 'Decrypt', url: 'https://decrypt.co/feed', lang: 'en' },
  { name: 'The Block', url: 'https://www.theblock.co/rss.xml', lang: 'en' },
  // Поиск по всему интернету через Google News: Reuters, Bloomberg, CNBC и сотни других изданий.
  // Название издания берётся из самой новости (тег <source>).
  { name: 'Google News', url: 'https://news.google.com/rss/search?q=bitcoin+OR+crypto+OR+ethereum+when:1d&hl=en-US&gl=US&ceid=US:en', lang: 'en', limit: 40 },
  { name: 'Google News', url: 'https://news.google.com/rss/search?q=(crypto+OR+bitcoin)+(SEC+OR+ETF+OR+regulation+OR+hack+OR+Fed)+when:1d&hl=en-US&gl=US&ceid=US:en', lang: 'en', limit: 40 },
];

// Платные пресс-релизы и перепечатки — не новости
const JUNK_OUTLETS = /globenewswire|pr newswire|business wire|accesswire|newsbtc|zycrypto|coinpedia|the crypto basic|crypto daily|financefeeds|openpr/i;

async function getJson(url, headers = {}, tries = 3) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { accept: 'application/json', ...headers }, signal: AbortSignal.timeout(20000) });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      return await res.json();
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 4000 * (i + 1)));
    }
  }
  throw new Error(`Не удалось получить ${url}: ${lastErr?.message}`);
}

function cgHeaders(key) {
  return key ? { 'x-cg-demo-api-key': key } : {};
}

export async function fetchMarkets(key) {
  const url = `${CG}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=150&page=1&sparkline=true&price_change_percentage=1h,24h,7d,30d,1y`;
  return getJson(url, cgHeaders(key));
}

// Главные монеты, которых может не оказаться в топ-100 (например, TON)
export async function fetchCoinsByIds(ids, key) {
  if (!ids.length) return [];
  const url = `${CG}/coins/markets?vs_currency=usd&ids=${ids.join(',')}&sparkline=true&price_change_percentage=1h,24h,7d,30d,1y`;
  return getJson(url, cgHeaders(key));
}

// Монеты, которые сейчас чаще всего ищут на CoinGecko
export async function fetchTrending(key) {
  const j = await getJson(`${CG}/search/trending`, cgHeaders(key));
  return (j.coins || []).map((c) => c.item);
}

export async function fetchGlobal(key) {
  const j = await getJson(`${CG}/global`, cgHeaders(key));
  return j.data;
}

// Цена монеты по дням за год — для рубрики «Если бы купил год назад»
export async function fetchChart(id, key, days = 365) {
  const j = await getJson(`${CG}/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}&interval=daily`, cgHeaders(key));
  return (j.prices || []).map(([t, p]) => ({ t, p })).filter((x) => Number.isFinite(x.p));
}

// Второй источник цены для сверки: Coinbase, запасной — Kraken. Только BTC, ETH, SOL, XRP.
const KRAKEN = { BTC: 'XBTUSD', ETH: 'ETHUSD', SOL: 'SOLUSD', XRP: 'XRPUSD' };
export async function fetchSpot(sym) {
  try {
    const j = await getJson(`https://api.coinbase.com/v2/prices/${sym}-USD/spot`, {}, 2);
    const v = Number(j?.data?.amount);
    if (Number.isFinite(v) && v > 0) return v;
  } catch {
    // ниже — запасной источник
  }
  const j = await getJson(`https://api.kraken.com/0/public/Ticker?pair=${KRAKEN[sym]}`, {}, 2);
  const r = Object.values(j?.result || {})[0];
  const v = Number(r?.c?.[0]);
  if (!Number.isFinite(v) || v <= 0) throw new Error(`нет цены ${sym}`);
  return v;
}

// Свежая цена из CoinGecko — для повторной проверки при расхождении источников
export async function fetchCgPrice(id, key) {
  const j = await getJson(`${CG}/simple/price?ids=${encodeURIComponent(id)}&vs_currencies=usd`, cgHeaders(key), 2);
  const v = Number(j?.[id]?.usd);
  if (!Number.isFinite(v)) throw new Error(`нет цены ${id}`);
  return v;
}

// Почасовые цены и объёмы за 90 дней — из них собираются свечи (дневные и 4-часовые)
export async function fetchHourly(id, key, days = 90) {
  const j = await getJson(`${CG}/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}`, cgHeaders(key));
  return { prices: j.prices || [], volumes: j.total_volumes || [] };
}

// Сеть биткоина: высота блока (для отсчёта до халвинга) и комиссии
export async function fetchChain() {
  const [heightRes, fees] = await Promise.all([
    fetch('https://mempool.space/api/blocks/tip/height', { signal: AbortSignal.timeout(15000) }).then((r) => (r.ok ? r.text() : null)),
    getJson('https://mempool.space/api/v1/fees/recommended', {}, 2).catch(() => null),
  ]);
  return { height: Number(heightRes), fees };
}

// Ончейн-данные биткоина для рубрики «Сеть биткоина»: всё с mempool.space, каждое поле может не прийти
export async function fetchOnchain() {
  const MS = 'https://mempool.space/api';
  const [height, fees, mempool, difficulty, hr] = await Promise.all([
    fetch(`${MS}/blocks/tip/height`, { signal: AbortSignal.timeout(15000) }).then((r) => (r.ok ? r.text() : null)).catch(() => null),
    getJson(`${MS}/v1/fees/recommended`, {}, 2).catch(() => null),
    getJson(`${MS}/mempool`, {}, 2).catch(() => null),
    getJson(`${MS}/v1/difficulty-adjustment`, {}, 2).catch(() => null),
    getJson(`${MS}/v1/mining/hashrate/1m`, {}, 2).catch(() => null),
  ]);
  return {
    height: Number(height) || null,
    fees,
    mempool: mempool ? { count: mempool.count, vsize: mempool.vsize } : null,
    difficulty,
    hashrate: hr ? { current: hr.currentHashrate, series: (hr.hashrates || []).map((x) => ({ t: x.timestamp * 1000, v: x.avgHashrate })) } : null,
  };
}

// Фото к новости из открытых лицензий (Openverse: Flickr, Wikimedia и др.). Ключ не нужен.
// Сначала ищем общественное достояние (CC0/PD), потом CC BY — у него на картинке пишем автора и лицензию.
const UA = { 'user-agent': 'monetiqo-bot/1.0 (+https://github.com/broskiiex/monetiqo-bot)' };
export async function fetchPhoto(queries, usedIds = []) {
  for (const license of ['cc0,pdm', 'by']) {
    for (const q of queries) {
      const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&license=${license}&category=photograph&mature=false&page_size=20`;
      const j = await getJson(url, UA, 1).catch(() => null);
      const list = (j?.results || []).filter((r) => r.url && (r.width || 0) >= 1200 && (r.height || 0) >= 900 && !usedIds.includes(r.id));
      for (const pick of list.slice(0, 6).sort(() => Math.random() - 0.5)) {
        try {
          const res = await fetch(pick.url, { headers: UA, signal: AbortSignal.timeout(20000) });
          if (!res.ok) continue;
          const buffer = Buffer.from(await res.arrayBuffer());
          if (buffer.length < 60_000) continue;
          return { id: pick.id, buffer, creator: pick.creator || '', license: pick.license || license, provider: pick.source || pick.provider || '' };
        } catch {
          // следующее фото
        }
      }
    }
  }
  return null;
}

export async function fetchFearGreed() {
  const j = await getJson('https://api.alternative.me/fng/?limit=8');
  return j.data; // [0] — сегодня, [7] — неделю назад
}

export function parseRss(xml, source) {
  const items = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/g) || [];
  for (const block of blocks) {
    const pick = (tag) => {
      const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`));
      if (!m) return '';
      return m[1]
        .replace(/^<!\[CDATA\[/, '')
        .replace(/\]\]>$/, '')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#039;|&#39;|&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&nbsp;/g, ' ')
        .replace(/<[^>]+>/g, ' ') // описания бывают с закодированным HTML (&lt;a&gt;…)
        .replace(/\s+/g, ' ')
        .trim();
    };
    let title = pick('title');
    const date = Date.parse(pick('pubDate') || pick('dc:date'));
    // У агрегаторов (Google News) настоящее издание — в теге <source>, а в заголовке хвост « - Reuters»
    const outlet = pick('source');
    let src = source;
    let summary = pick('description').slice(0, 400);
    if (outlet) {
      src = outlet;
      const tail = ` - ${outlet}`;
      if (title.endsWith(tail)) title = title.slice(0, -tail.length).trim();
      if (summary.startsWith(title)) summary = '';
    }
    // Ссылка на оригинал: <link>, иначе <guid>, если это адрес. У Google News — переадресация на статью издания.
    const rawLink = pick('link') || pick('guid');
    const link = /^https?:\/\/\S+$/i.test(rawLink) ? rawLink : null;
    if (title) items.push({ title, summary, source: src, link, time: Number.isFinite(date) ? date : null });
  }
  return items;
}

export async function fetchHeadlines(maxAgeHours = 36, now = Date.now()) {
  const all = [];
  await Promise.all(
    RSS_FEEDS.map(async (f) => {
      try {
        const res = await fetch(f.url, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'monetiqo-bot/1.0' } });
        if (!res.ok) return;
        const items = parseRss(await res.text(), f.name).filter((h) => !JUNK_OUTLETS.test(h.source));
        all.push(...(f.limit ? items.slice(0, f.limit) : items));
      } catch {
        // Одна лента не открылась — не страшно, берём остальные
      }
    }),
  );
  return all
    .filter((h) => !h.time || now - h.time <= maxAgeHours * 3600e3)
    .sort((a, b) => (b.time || 0) - (a.time || 0));
}

const STABLE_SYMBOLS = new Set([
  'usdt', 'usdc', 'dai', 'fdusd', 'tusd', 'usde', 'usds', 'pyusd', 'usdd', 'frax', 'busd', 'usd1', 'rlusd',
  'usdtb', 'eurc', 'eurt', 'gusd', 'usdp', 'lusd', 'susd', 'bsc-usd', 'usdx', 'usd0', 'usdg', 'xaut', 'paxg',
  // рублёвый и прочие «стейблы» с тонким рынком: их скачки в сотни процентов — шум, а не новость
  'a7a5', 'usd0++', 'eurs', 'xsgd', 'brz',
]);
const WRAPPED_SYMBOLS = new Set([
  'wbtc', 'weth', 'steth', 'wsteth', 'weeth', 'cbbtc', 'reth', 'wbeth', 'lbtc', 'solvbtc', 'jitosol', 'msol',
  'bnsol', 'cbeth', 'ezeth', 'rseth', 'meth', 'wbnb', 'btcb', 'tbtc', 'susde', 'sdai', 'jupsol', 'hbtc',
]);

export const isStableCoin = (c) => STABLE_SYMBOLS.has(String(c.symbol || '').toLowerCase()) && !['xaut', 'paxg'].includes(String(c.symbol || '').toLowerCase());

// Убираем стейблкоины и «обёрнутые» копии — они не интересны как движения рынка.
export function isRegularCoin(c) {
  const sym = String(c.symbol || '').toLowerCase();
  const name = String(c.name || '');
  if (STABLE_SYMBOLS.has(sym) || WRAPPED_SYMBOLS.has(sym)) return false;
  if (/wrapped|staked|bridged|restaked|liquid staking/i.test(name)) return false;
  const ch = c.price_change_percentage_24h;
  if (Math.abs((c.current_price ?? 0) - 1) < 0.02 && Number.isFinite(ch) && Math.abs(ch) < 1) return false;
  return true;
}
