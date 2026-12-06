import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPeriods, checkCard, fixTypos, checkSources, coinSanity, preflight, serializePeriods, PublishBlocked } from '../src/verify.js';
import { checkRepeats, checkBody } from '../src/quality.js';
import { outletTier, rankStories, storySources } from '../src/news.js';
import { parseRss } from '../src/data.js';
import { captionOf, publish } from '../src/drafts.js';
import { macd, ema } from '../src/ta.js';
import { run } from '../src/bot.js';
import { emptyState } from '../src/state.js';
import { fakeTg, ctxFor } from './helpers.js';

const ALERT_FACTS = { монета: 'Solana (SOL)', 'изменение за последний час': '−6,8%', 'изменение за 24 часа': '−9,1%', 'цена сейчас': '182 $' };

test('проверка: процент с чужим периодом — критическая ошибка', () => {
  assert.deepEqual(checkPeriods('Solana потеряла 6,8% за последний час.', ALERT_FACTS), []);
  assert.deepEqual(checkPeriods('За сутки Solana потеряла 9,1%.', ALERT_FACTS), []);
  const bad = checkPeriods('Solana потеряла 6,8% за сутки.', ALERT_FACTS);
  assert.equal(bad.length, 1);
  assert.match(bad[0], /за сутки.*за час/);
  // «за 24 часа» — это сутки, а не 4 часа
  assert.deepEqual(checkPeriods('За 24 часа цена снизилась на 9,1%.', ALERT_FACTS), []);
  // процент без периода не проверяется
  assert.deepEqual(checkPeriods('Доминация биткоина 58%.', ALERT_FACTS), []);
});

test('проверка: периоды переживают сохранение в черновик', () => {
  const pct = JSON.parse(JSON.stringify(serializePeriods(ALERT_FACTS)));
  assert.equal(checkPeriods('Минус 6,8% за неделю.', pct).length, 1);
});

test('проверка: картинка и текст из одних данных', () => {
  const card = { type: 'alert', data: { change1h: -6.8, changeText: '−6,8%', change24: -9.1, change24Text: '−9,1%' } };
  assert.deepEqual(checkCard(card, ALERT_FACTS), []);
  const wrong = { type: 'alert', data: { change24: -6.8, change24Text: '−6,8%' } };
  assert.match(checkCard(wrong, ALERT_FACTS)[0], /на картинке −6,8% за сутки/);
  const alien = { type: 'alert', data: { changeText: '−12,4%', periodText: 'за сутки' } };
  assert.match(checkCard(alien, ALERT_FACTS)[0], /такого изменения нет/);
});

test('проверка: опечатки исправляются, слова из двух алфавитов ловятся', () => {
  const r = fixTypos('Биткоинa снизился  на 4%. Цена в в зоне поддержки ,как и вчера.');
  assert.equal(r.text, 'Биткоина снизился на 4%. Цена в зоне поддержки, как и вчера.');
  assert.ok(r.fixed.length >= 3);
  assert.deepEqual(r.critical, []);
  assert.match(fixTypos('Курс Bitкоин растёт').critical[0], /двух алфавитов/);
  assert.match(fixTypos('Подробнее: https://example.com/a').fixed.join(), /голая ссылка/);
  assert.match(fixTypos('Фонд «Grayscale подал заявку').critical[0], /кавычки/);
  // ETF, Solana-ETF, Web3 — нормальные слова
  assert.deepEqual(fixTypos('Спотовый Solana-ETF и Web3-кошелёк').critical, []);
});

test('проверка: новость без ссылки или только с пересказами не выходит', () => {
  assert.match(checkSources({ rubric: 'news', sources: [] })[0], /нет ссылки/);
  assert.match(checkSources({ rubric: 'news', sources: [{ name: 'U.Today', url: 'https://u.today/x', tier: 3 }] })[0], /пересказами/);
  assert.match(checkSources({ rubric: 'news', sources: [{ name: 'канал', url: 'https://t.me/x', tier: 2 }] })[0], /нет ссылки/);
  assert.deepEqual(checkSources({ rubric: 'news', sources: [{ name: 'Reuters', url: 'https://www.reuters.com/x', tier: 1 }] }), []);
  assert.deepEqual(checkSources({ rubric: 'market', sources: null }), []);
});

test('источник — кликабельное слово в тексте, а не отдельная ссылка', () => {
  const d = { rubric: 'news', kind: 'text', hooks: ['SEC одобрила ETF на Solana'], hookIdx: 0, body: 'По данным Reuters, фонд начнёт торги на следующей неделе.', sources: [{ name: 'Reuters', url: 'https://www.reuters.com/a?x=1&y=2', tier: 1 }] };
  const html = captionOf(d);
  assert.match(html, /По данным <a href="https:\/\/www\.reuters\.com\/a\?x=1&amp;y=2">Reuters<\/a>,/);
  assert.ok(!/https?:\/\/\S+(?!")/.test(html.replace(/href="[^"]+"/g, '')), 'голого адреса в тексте нет');
  // издание не названо — строка «Источник:» со словом-ссылкой
  const html2 = captionOf({ ...d, body: 'Фонд начнёт торги на следующей неделе.' });
  assert.match(html2, /Источник: <a href="[^"]+">Reuters<\/a>$/);
});

test('источники: уровни надёжности и ссылка из RSS', () => {
  assert.equal(outletTier('Reuters'), 1);
  assert.equal(outletTier('CoinDesk'), 2);
  assert.equal(outletTier('U.Today'), 3);
  assert.equal(outletTier('t.me/cryptonews'), 4);
  const items = parseRss('<rss><item><title>Bitcoin ETF sees outflows - Reuters</title><link>https://news.google.com/rss/articles/abc</link><source url="https://www.reuters.com">Reuters</source><pubDate>Fri, 04 Dec 2026 04:00:00 GMT</pubDate></item></rss>', 'Google News');
  assert.equal(items[0].source, 'Reuters');
  assert.equal(items[0].link, 'https://news.google.com/rss/articles/abc');
  const src = storySources({ items: [{ source: 'U.Today', link: 'https://u.today/a' }, { source: 'Reuters', link: 'https://r.com/a' }, { source: 'Reuters', link: 'https://r.com/b' }] });
  assert.deepEqual(src.map((s) => s.name), ['Reuters', 'U.Today']);
});

test('новости: одни пересказы не подтверждение; уже разобранная история не повторяется 3 дня', () => {
  const now = new Date('2026-12-04T10:00:00Z');
  const t = now.getTime() - 3600e3;
  const h = (title, source) => ({ title, source, summary: '', link: 'https://x.com/a', time: t });
  const onlyRetell = rankStories({ headlines: [h('Ripple wins appeal against SEC in landmark ruling', 'U.Today'), h('Ripple wins appeal against SEC ruling today', 'CryptoPotato')], markets: [], now });
  assert.equal(onlyRetell.length, 0, 'без первоисточника и профильного издания — не новость');
  const confirmed = rankStories({ headlines: [h('Ripple wins appeal against SEC in landmark ruling', 'Reuters')], markets: [], now });
  assert.equal(confirmed.length, 1);
  const posts = { 100: { at: new Date(now.getTime() - 48 * 3600e3).toISOString(), memory: { kind: 'news', tokens: [...confirmed[0].items[0].tok] } } };
  assert.equal(rankStories({ headlines: [h('Ripple wins appeal against SEC in landmark ruling', 'Reuters')], markets: [], posts, now }).length, 0, 'писали позавчера — это не новая новость');
});

test('проверка: одна и та же цифра в разных абзацах', () => {
  assert.match(checkRepeats('Биткоин снизился на 4,9% за сутки.\n\nЗа сутки минус 4,9%, это много.')[0], /4,9%/);
  assert.deepEqual(checkRepeats('Биткоин снизился на 4,9% за сутки.\n\nЭфир потерял 6%.'), []);
  assert.match(checkRepeats('Цена 42 600 $.\n\nУровень 42 600 $.\n\nСнова 42 600 $.')[0], /42600/);
  const o = { allowed: [], mode: 'free', length: 'long', ending: 'plain' };
  assert.ok(checkBody('С биткоина смыло двенадцать процентов за сутки, рынок лежит пластом и продавцы выдохлись окончательно.', o).some((x) => /драматизм/.test(x)));
});

test('проверка: данные CoinGecko согласованы между собой', () => {
  const spark = Array.from({ length: 168 }, (_, i) => 100 - i * 0.05);
  const ok = { symbol: 'btc', current_price: spark.at(-1), high_24h: 100, low_24h: 90, price_change_percentage_24h: (spark.at(-1) / spark[143] - 1) * 100, sparkline_in_7d: { price: spark } };
  assert.deepEqual(coinSanity(ok).issues, []);
  assert.match(coinSanity({ ...ok, price_change_percentage_24h: -15 }).issues[0], /не сходятся/);
  assert.match(coinSanity({ ...ok, high_24h: 80, low_24h: 70 }).issues[0], /вне дневного диапазона/);
});

test('проверка: цена сверяется со вторым источником, при расхождении — повторный запрос', async () => {
  const coin = { id: 'bitcoin', symbol: 'btc', current_price: 42600, high_24h: 44000, low_24h: 42000, price_change_percentage_24h: -3 };
  const base = { rubric: 'alert', body: 'Биткоин снизился до 42 600 $.', hooks: ['Биткоин у 42 600 $'], createdAt: '2026-12-04T10:00:00Z', track: { coinId: 'bitcoin', symbol: 'BTC', price: 42600 } };
  const ctx = (spot, fresh) => ({ now: new Date('2026-12-04T10:05:00Z'), data: { markets: async () => [coin] }, fetchers: { spot: async () => spot, cgPrice: async () => fresh } });
  assert.deepEqual((await preflight(ctx(42700, 42600), { ...base })).critical, [], 'разница 0,2% — норма');
  assert.match((await preflight(ctx(45000, 44950), { ...base })).critical.join(), /устарели/, 'CoinGecko обновился и сошёлся с Coinbase — наши цифры старые');
  assert.match((await preflight(ctx(45000, 42600), { ...base })).critical.join(), /расходятся/, 'источники так и не сошлись');
  const down = await preflight({ ...ctx(null, null), fetchers: { spot: async () => { throw new Error('нет сети'); } } }, { ...base });
  assert.deepEqual(down.critical, [], 'второй источник недоступен — не блокируем');
  assert.match(down.warnings.join(), /сверка пропущена/);
});

test('публикация: старая молния и уехавшая цена блокируют выход', async () => {
  const coin = { id: 'solana', symbol: 'sol', current_price: 170, high_24h: 200, low_24h: 160 };
  const ctx = { now: new Date('2026-12-04T13:00:00Z'), data: { markets: async () => [coin] }, fetchers: {} };
  const draft = { rubric: 'alert', kind: 'text', body: 'Solana снизилась до 182 $.', hooks: ['Solana у 182 $'], hookIdx: 0, createdAt: '2026-12-04T10:00:00Z', track: { coinId: 'solana', symbol: 'SOL', price: 182 } };
  await assert.rejects(publish(ctx, draft), (e) => e instanceof PublishBlocked && /не свежее/.test(e.message) && /сдвинулась на 6,6|сдвинулась на 6.6/.test(e.message));
});

test('владелец: ошибка проверки — причина и кнопка «опубликовать всё равно»', async () => {
  const state = emptyState();
  state.lastAlertCheck = new Date('2026-12-04T13:00:00Z').toISOString();
  state.drafts['9'] = { id: '9', rubric: 'news', kind: 'text', status: 'pending', hooks: ['SEC одобрила ETF'], hookIdx: 0, body: 'Фонд начнёт торги на следующей неделе.', sources: [], createdAt: '2026-12-04T12:50:00Z', ownerMessageId: 500 };
  const tg = fakeTg();
  tg.updates.push({ update_id: 1, callback_query: { id: 'q1', data: 'p:9', from: { id: 42 }, message: { message_id: 500 } } });
  await run(ctxFor(new Date('2026-12-04T13:05:00Z'), state, tg, []));
  assert.equal(state.drafts['9'].status, 'pending', 'не опубликовано');
  const note = tg.log.find((l) => l.m === 'text' && l.chat === 42 && /Проверка не пройдена/.test(l.text));
  assert.ok(note && /нет ссылки на источник/.test(note.text));
  assert.equal(note.kb.inline_keyboard[0][0].callback_data, 'f:9');
  tg.updates.push({ update_id: 2, callback_query: { id: 'q2', data: 'f:9', from: { id: 42 }, message: { message_id: 501 } } });
  await run(ctxFor(new Date('2026-12-04T13:06:00Z'), state, tg, []));
  assert.equal(state.drafts['9'].status, 'published', 'владелец опубликовал под свою ответственность');
});

test('теханализ: EMA и MACD считаются по классике', () => {
  assert.deepEqual(ema([1, 2, 3, 4, 5], 3).map((x) => +x.toFixed(4)), [2, 3, 4]);
  const up = Array.from({ length: 80 }, (_, i) => 100 + i);
  const m = macd(up);
  assert.ok(m.line > 0, 'в ровном росте MACD выше нуля');
  assert.ok(Math.abs(m.hist) < 1e-6, 'в ровном тренде гистограмма около нуля');
  assert.equal(macd(up.slice(0, 20)), null);
});

test('пустышки «буквально», «по сути» убираются сами, предложение остаётся с заглавной', async () => {
  const { stripFillers } = await import('../src/writer.js');
  assert.equal(stripFillers('По сути, комиссия выросла вдвое. Это буквально рекорд года.'), 'Комиссия выросла вдвое. Это рекорд года.');
});

test('новости: то же событие другими словами — повтор (живой случай с квантовой защитой)', async () => {
  const { sameStory } = await import('../src/news.js');
  const tok = (t) => new Set(t.toLowerCase().replace(/[^\p{L}\d ]+/gu, ' ').split(/\s+/).filter((w) => w.length >= 4));
  const mem = new Set(['bitcoin', 'attempts', 'recovery', 'toward', 'quantum', 'scare', 'selloff', 'espresso', 'move', 'holdings', 'safe', 'addresses', 'days', 'elon', 'musk']);
  assert.ok(sameStory(tok('a16z-Backed Espresso Unveils Tool to Shield Bitcoin From Quantum Attacks Without a Fork'), mem));
  assert.ok(!sameStory(tok('Bitcoin ETFs see record outflows as price falls'), mem));
  assert.ok(!sameStory(tok('Espresso Systems raises funding round'), mem));
});
