// Точка входа: запускается GitHub Actions каждые 5 минут.
import { loadEnv, validateEnv } from './config.js';
import { loadState, saveState } from './state.js';
import { makeTelegram } from './telegram.js';
import { makeLlm } from './llm.js';
import { fetchMarkets, fetchCoinsByIds, fetchGlobal, fetchFearGreed, fetchHeadlines, fetchTrending, fetchChart, fetchChain, fetchPhoto, fetchHourly } from './data.js';
import { run } from './bot.js';

const cfg = loadEnv();
const missing = validateEnv(cfg);
if (missing.length) {
  // Пока секретов нет, выходим спокойно: иначе GitHub каждые 5 минут шлёт письма об упавшем запуске
  console.log(`::warning::Не заданы секреты: ${missing.join(', ')}. Добавь их в Settings → Secrets and variables → Actions — бот запустится сам.`);
  process.exit(0);
}

const state = loadState(cfg.statePath);
try {
  await run({
    cfg,
    state,
    now: new Date(),
    tg: makeTelegram(cfg.token),
    llm: makeLlm(cfg),
    fetchers: {
      markets: () => fetchMarkets(cfg.coingeckoKey),
      coinsByIds: (ids) => fetchCoinsByIds(ids, cfg.coingeckoKey),
      global: () => fetchGlobal(cfg.coingeckoKey),
      fng: () => fetchFearGreed(),
      headlines: () => fetchHeadlines(),
      trending: () => fetchTrending(cfg.coingeckoKey),
      chart: (id) => fetchChart(id, cfg.coingeckoKey),
      hourly: (id) => fetchHourly(id, cfg.coingeckoKey),
      chain: () => fetchChain(),
      photo: (queries, used) => fetchPhoto(queries, used),
    },
  });
} catch (e) {
  console.error('Запуск упал:', e);
  process.exitCode = 1;
} finally {
  saveState(cfg.statePath, state);
}
