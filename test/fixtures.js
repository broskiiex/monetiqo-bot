// Тестовые данные в формате CoinGecko / alternative.me — без сети.

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const COINS = [
  ['bitcoin', 'btc', 'Bitcoin', 97450],
  ['ethereum', 'eth', 'Ethereum', 3652.4],
  ['tether', 'usdt', 'Tether', 1.0],
  ['ripple', 'xrp', 'XRP', 2.31],
  ['binancecoin', 'bnb', 'BNB', 712.8],
  ['solana', 'sol', 'Solana', 231.6],
  ['usd-coin', 'usdc', 'USDC', 1.0],
  ['dogecoin', 'doge', 'Dogecoin', 0.4123],
  ['cardano', 'ada', 'Cardano', 1.08],
  ['tron', 'trx', 'TRON', 0.2841],
  ['staked-ether', 'steth', 'Lido Staked Ether', 3650.1],
  ['avalanche-2', 'avax', 'Avalanche', 48.2],
  ['wrapped-bitcoin', 'wbtc', 'Wrapped Bitcoin', 97400],
  ['chainlink', 'link', 'Chainlink', 24.9],
  ['the-open-network', 'ton', 'Toncoin', 6.42],
  ['shiba-inu', 'shib', 'Shiba Inu', 0.0000271],
  ['sui', 'sui', 'Sui', 4.12],
  ['stellar', 'xlm', 'Stellar', 0.512],
  ['polkadot', 'dot', 'Polkadot', 9.84],
  ['hyperliquid', 'hype', 'Hyperliquid', 31.7],
  ['bitcoin-cash', 'bch', 'Bitcoin Cash', 561.2],
  ['litecoin', 'ltc', 'Litecoin', 128.4],
  ['pepe', 'pepe', 'Pepe', 0.0000218],
  ['near', 'near', 'NEAR Protocol', 7.21],
  ['uniswap', 'uni', 'Uniswap', 16.9],
  ['aptos', 'apt', 'Aptos', 12.4],
  ['internet-computer', 'icp', 'Internet Computer', 13.2],
  ['ethena-usde', 'usde', 'Ethena USDe', 1.0],
  ['monero', 'xmr', 'Monero', 201.3],
  ['ethereum-classic', 'etc', 'Ethereum Classic', 36.4],
  ['render-token', 'render', 'Render', 9.12],
  ['bittensor', 'tao', 'Bittensor', 612.0],
  ['kaspa', 'kas', 'Kaspa', 0.1612],
  ['arbitrum', 'arb', 'Arbitrum', 1.12],
  ['filecoin', 'fil', 'Filecoin', 7.41],
  ['cosmos', 'atom', 'Cosmos Hub', 10.2],
  ['ondo-finance', 'ondo', 'Ondo', 1.62],
  ['aave', 'aave', 'Aave', 312.5],
  ['mantle', 'mnt', 'Mantle', 1.21],
  ['injective', 'inj', 'Injective', 27.4],
  ['optimism', 'op', 'Optimism', 2.41],
  ['immutable-x', 'imx', 'Immutable', 1.71],
  ['the-graph', 'grt', 'The Graph', 0.271],
  ['fetch-ai', 'fet', 'Artificial Superintelligence Alliance', 1.52],
  ['bonk', 'bonk', 'Bonk', 0.0000412],
  ['floki', 'floki', 'FLOKI', 0.000214],
  ['jupiter', 'jup', 'Jupiter', 1.13],
  ['sei-network', 'sei', 'Sei', 0.612],
  ['algorand', 'algo', 'Algorand', 0.421],
  ['virtual-protocol', 'virtual', 'Virtuals Protocol', 2.94],
  ['worldcoin', 'wld', 'Worldcoin', 2.81],
  ['dogwifhat', 'wif', 'dogwifhat', 3.12],
  ['celestia', 'tia', 'Celestia', 7.91],
  ['stacks', 'stx', 'Stacks', 2.12],
  ['theta-token', 'theta', 'Theta Network', 2.41],
  ['gala', 'gala', 'GALA', 0.0612],
];

export function makeMarkets({ now = new Date('2026-12-04T06:10:00Z'), seed = 7, alertCoin = 'solana', alert1h = -6.8, athCoin = 'hyperliquid' } = {}) {
  const r = rng(seed);
  const r2 = rng(seed + 100); // отдельный генератор для полей, добавленных позже: старые значения не сдвигаются
  const list = [];
  for (let i = 0; i < 100; i++) {
    const base = COINS[i] || [`coin-${i}`, `c${i}`, `Coin ${i}`, 0.5 + r() * 40];
    const [id, symbol, name, price] = base;
    const stable = ['usdt', 'usdc', 'usde'].includes(symbol);
    const ch24 = stable ? (r() - 0.5) * 0.1 : (r() - 0.45) * (i < 10 ? 8 : 22);
    const ch7 = stable ? (r() - 0.5) * 0.2 : (r() - 0.4) * (i < 10 ? 14 : 40);
    let ch1 = stable ? 0 : (r() - 0.5) * (i < 10 ? 1.2 : 3);
    if (id === alertCoin) ch1 = alert1h;
    // Правдоподобный график за 7 дней: неделю назад → сутки назад → час назад → сейчас
    const p7 = price / (1 + ch7 / 100);
    const p24 = price / (1 + ch24 / 100);
    const p1 = price / (1 + ch1 / 100);
    const vol = stable ? 0.0004 : 0.01;
    const bridge = (a, b, n) => {
      const pts = [];
      let noise = 0;
      for (let k = 0; k < n; k++) {
        const f = k / n;
        noise = noise * 0.85 + (r() - 0.5) * vol * 2;
        pts.push((a + (b - a) * f) * (1 + noise * Math.sin(Math.PI * f)));
      }
      return pts;
    };
    const spark = [...bridge(p7, p24, 144), ...bridge(p24, p1, 23), p1, price];
    const ath = id === athCoin ? price * 1.001 : price * (1.2 + r());
    const gap = id === athCoin ? -0.1 : id === 'bitcoin' ? -8.4 : stable ? -0.5 : i < 10 ? -10 - r2() * 30 : -25 - r2() * 72;
    const ch1y = stable ? 0.1 : id === 'bitcoin' ? 41.3 : (r2() - 0.35) * 160;
    const supply = id === 'bitcoin' ? 19_958_312 : Math.round((5e9 / price) * (1 + r2() * 4));
    list.push({
      id,
      symbol,
      name,
      current_price: price,
      market_cap_rank: i + 1,
      price_change_percentage_1h_in_currency: ch1,
      price_change_percentage_24h_in_currency: ch24,
      price_change_percentage_24h: ch24,
      price_change_percentage_7d_in_currency: ch7,
      ath: id === athCoin ? ath : price / (1 + gap / 100),
      ath_change_percentage: gap,
      price_change_percentage_1y_in_currency: ch1y,
      circulating_supply: supply,
      max_supply: id === 'bitcoin' ? 21_000_000 : null,
      market_cap: stable ? (symbol === 'usdt' ? 186e9 : symbol === 'usdc' ? 78e9 : 12e9) : supply * price,
      ath_date: id === athCoin ? new Date(now.getTime() - 40 * 60e3).toISOString() : '2024-12-17T00:00:00.000Z',
      sparkline_in_7d: { price: spark },
    });
  }
  return list;
}

export const GLOBAL = {
  total_market_cap: { usd: 3.214e12 },
  total_volume: { usd: 142.6e9 },
  market_cap_change_percentage_24h_usd: 1.23,
  market_cap_percentage: { btc: 57.31 },
};

export const FNG = [
  { value: '72', value_classification: 'Greed' },
  { value: '70', value_classification: 'Greed' },
  { value: '65', value_classification: 'Greed' },
  { value: '58', value_classification: 'Greed' },
  { value: '52', value_classification: 'Neutral' },
  { value: '49', value_classification: 'Neutral' },
  { value: '44', value_classification: 'Fear' },
  { value: '41', value_classification: 'Fear' },
];

export const TRENDING = [
  { name: 'Hyperliquid', symbol: 'HYPE', market_cap_rank: 20, data: { price_change_percentage_24h: { usd: 14.2 } } },
  { name: 'Sui', symbol: 'SUI', market_cap_rank: 17, data: { price_change_percentage_24h: { usd: 8.7 } } },
  { name: 'Pepe', symbol: 'PEPE', market_cap_rank: 23, data: { price_change_percentage_24h: { usd: -4.1 } } },
  { name: 'Bittensor', symbol: 'TAO', market_cap_rank: 32, data: { price_change_percentage_24h: { usd: 21.5 } } },
  { name: 'Kaspa', symbol: 'KAS', market_cap_rank: 33, data: { price_change_percentage_24h: { usd: -2.3 } } },
  { name: 'Virtuals Protocol', symbol: 'VIRTUAL', market_cap_rank: 61, data: { price_change_percentage_24h: { usd: 33.9 } } },
  { name: 'Solana', symbol: 'SOL', market_cap_rank: 6, data: { price_change_percentage_24h: { usd: 1.1 } } },
];

export const RSS = `<?xml version="1.0"?><rss><channel>
<item><title><![CDATA[SEC approves first spot Solana ETF, trading starts next week]]></title><description><![CDATA[<p>The U.S. Securities and Exchange Commission approved the first spot Solana exchange-traded fund on Thursday. Trading is expected to begin next week.</p>]]></description><pubDate>Fri, 04 Dec 2026 04:00:00 GMT</pubDate><link>https://www.coindesk.com/policy/2026/12/04/sec-approves-solana-etf</link></item>
<item><title>Bitcoin holds above $97K as ETF inflows continue</title><description>Spot bitcoin ETFs recorded a fifth day of inflows.</description><pubDate>Fri, 04 Dec 2026 03:00:00 GMT</pubDate><link>https://www.coindesk.com/markets/2026/12/04/bitcoin-holds-97k</link></item>
<item><title>DeFi protocol drained in exploit, attacker moves funds through mixer</title><description>An attacker drained a lending protocol on Ethereum; the team paused contracts.</description><pubDate>Fri, 04 Dec 2026 05:30:00 GMT</pubDate><link>https://www.coindesk.com/tech/2026/12/04/defi-exploit</link></item>
<item><title>Hyperliquid hits record as trading volume surges</title><description>HYPE token reached a new all-time high.</description><pubDate>Fri, 04 Dec 2026 05:00:00 GMT</pubDate><link>https://www.coindesk.com/markets/2026/12/04/hyperliquid-record</link></item>
<item><title>Old news</title><pubDate>Mon, 01 Dec 2025 03:00:00 GMT</pubDate></item>
</channel></rss>`;

export const RSS_RU = `<?xml version="1.0"?><rss><channel>
<item><title>SEC одобрила первый спотовый Solana-ETF</title><description>Комиссия по ценным бумагам США одобрила спотовый биржевой фонд на Solana. Торги начнутся на следующей неделе.</description><pubDate>Fri, 04 Dec 2026 04:20:00 GMT</pubDate><link>https://forklog.com/news/sec-odobrila-solana-etf</link></item>
<item><title>Хакеры вывели средства из DeFi-протокола на Ethereum</title><description>Злоумышленник воспользовался уязвимостью в протоколе кредитования.</description><pubDate>Fri, 04 Dec 2026 05:45:00 GMT</pubDate><link>https://forklog.com/news/hakery-defi</link></item>
</channel></rss>`;

// Цена по дням за год (для «Если бы купил год назад»)
export function makeChart({ now = new Date('2026-12-04T06:10:00Z'), from = 160, to = 231.6, seed = 3 } = {}) {
  const r = rng(seed);
  const out = [];
  let noise = 0;
  for (let i = 0; i <= 365; i++) {
    const f = i / 365;
    noise = noise * 0.93 + (r() - 0.5) * 0.06;
    const dip = -0.38 * Math.exp(-((f - 0.45) ** 2) / 0.01);
    out.push({ t: now.getTime() - (365 - i) * 864e5, p: (from + (to - from) * f) * (1 + noise + dip) });
  }
  return out;
}

export const CHAIN = { height: 976_800, fees: { fastestFee: 6, halfHourFee: 4, hourFee: 3 } };

// Сеть биткоина за месяц (mempool.space)
export const ONCHAIN = {
  height: 976_800,
  fees: { fastestFee: 6, halfHourFee: 4, hourFee: 3, economyFee: 2, minimumFee: 1 },
  mempool: { count: 48_213, vsize: 31_400_000 },
  difficulty: { progressPercent: 62.4, difficultyChange: 2.31, estimatedRetargetDate: Date.parse('2026-12-09T14:00:00Z'), remainingBlocks: 758, previousRetarget: -1.12 },
  hashrate: { current: 1.012e21, series: Array.from({ length: 30 }, (_, i) => ({ t: Date.parse('2026-11-04T00:00:00Z') + i * 864e5, v: (0.95 + 0.06 * (i / 29) + 0.01 * Math.sin(i)) * 1e21 })) },
};

// Почасовые цены и объёмы за 90 дней (для свечей)
export function makeHourly({ now = new Date('2026-12-04T06:10:00Z'), from = 60000, to = 97450, seed = 5 } = {}) {
  const r = rng(seed);
  const prices = [];
  const volumes = [];
  let noise = 0;
  const n = 90 * 24;
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    noise = noise * 0.97 + (r() - 0.5) * 0.012;
    const t = now.getTime() - (n - i) * 3600e3;
    prices.push([t, (from + (to - from) * f) * (1 + noise)]);
    volumes.push([t, 3e10 * (0.7 + r() * 0.6)]);
  }
  return { prices, volumes };
}
