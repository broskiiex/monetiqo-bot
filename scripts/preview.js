// Рисует все виды картинок на тестовых данных в папку out/ — чтобы посмотреть, как они выглядят.
import { mkdirSync, writeFileSync } from 'node:fs';
import { renderCard } from '../src/cards.js';
import {
  marketFacts, heatmapFacts, whyFacts, trendingFacts, weekFacts, alertFacts, athFacts, topicFacts, newsFacts,
} from '../src/facts.js';
import { rankStories } from '../src/news.js';
import { parseRss } from '../src/data.js';
import { makeMarkets, GLOBAL, FNG, TRENDING, RSS, RSS_RU } from '../test/fixtures.js';

const now = new Date('2026-12-04T06:10:00Z');
const markets = makeMarkets({ now });
const headlines = [...parseRss(RSS, 'CoinDesk'), ...parseRss(RSS_RU, 'ForkLog')];
const [story] = rankStories({ headlines, markets, now });
const newsCard = newsFacts({ story, now }).card;
newsCard.data.title = 'SEC одобрила первый спотовый ETF на Solana';
const brand = { title: 'Крипто Факты', handle: '@kriptafakty' };
const sol = markets.find((c) => c.id === 'solana');
const hype = markets.find((c) => c.id === 'hyperliquid');

const cards = {
  news: newsCard,
  market: marketFacts({ markets, global: GLOBAL, fng: FNG, now }).card,
  heatmap: heatmapFacts({ markets, now }).card,
  why: whyFacts({ markets, headlines, now }).card,
  trending: trendingFacts({ trending: TRENDING, headlines, now }).card,
  week: weekFacts({ markets, fng: FNG, now }).card,
  alert: alertFacts({ coin: sol, markets, now }).card,
  ath: athFacts({ coin: hype, now }).card,
  plain: topicFacts({ topic: 'Секретная фраза от кошелька: почему её нельзя показывать никому', rubric: 'plain', now }).card,
  scam: topicFacts({ topic: 'Фейковая поддержка биржи пишет первой в Telegram', rubric: 'scam', now }).card,
};

mkdirSync('out', { recursive: true });
for (const [name, card] of Object.entries(cards)) {
  const png = await renderCard(card, brand);
  writeFileSync(`out/${name}.png`, png);
  console.log(`out/${name}.png  ${(png.length / 1024).toFixed(0)} КБ`);
}
