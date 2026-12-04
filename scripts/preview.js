// Рисует все виды картинок на тестовых данных в папку out/ — чтобы посмотреть, как они выглядят.
import { mkdirSync, writeFileSync } from 'node:fs';
import { renderCard } from '../src/cards.js';
import {
  marketFacts, heatmapFacts, whyFacts, trendingFacts, weekFacts, alertFacts, athFacts, topicFacts, newsFacts,
} from '../src/facts.js';
import { rankStories } from '../src/news.js';
import { marketContext, slangFacts, numberCandidates, numberFacts, ifboughtFacts, calendarFacts, answerFacts } from '../src/facts-live.js';
import { termById } from '../src/glossary.js';
import { upcomingEvents } from '../src/events.js';
import { parseRss } from '../src/data.js';
import { makeMarkets, GLOBAL, FNG, TRENDING, RSS, RSS_RU, makeChart, CHAIN } from '../test/fixtures.js';

const now = new Date('2026-12-04T06:10:00Z');
const markets = makeMarkets({ now });
const headlines = [...parseRss(RSS, 'CoinDesk'), ...parseRss(RSS_RU, 'ForkLog')];
const [story] = rankStories({ headlines, markets, now });
const newsCard = newsFacts({ story, now }).card;
newsCard.data.title = 'SEC одобрила первый спотовый ETF на Solana';
const brand = { title: 'MONETIQO', handle: '@MONETIQO' };
const sol = markets.find((c) => c.id === 'solana');
const hype = markets.find((c) => c.id === 'hyperliquid');

const mc = marketContext({ markets, global: GLOBAL, fng: FNG, headlines, chain: CHAIN, now });
const numbers = numberCandidates(mc, {}, now);
const cards = {
  slang: slangFacts({ entry: termById('liquidation'), mc, now }).card,
  slang2: slangFacts({ entry: termById('dominance'), mc, now }).card,
  slang3: slangFacts({ entry: termById('buyrumor'), mc, now }).card,
  number: numberFacts({ pick: numbers.find((n) => n.key === 'green') || numbers[0], mc, now }).card,
  number2: numberFacts({ pick: numbers.find((n) => n.key === 'supply'), now }).card,
  number3: numberFacts({ pick: numbers.find((n) => n.key === 'stables'), now }).card,
  ifbought: ifboughtFacts({ coin: sol, chart: makeChart({ now }), now }).card,
  calendar: calendarFacts({ events: upcomingEvents(new Date('2026-12-07T08:00:00Z'), 7), chain: CHAIN, now: new Date('2026-12-07T08:00:00Z') }).card,
  answer: answerFacts({ question: { id: 'q1', text: 'Почему биткоин падает, когда в США выходят данные по инфляции?' }, now }).card,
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
