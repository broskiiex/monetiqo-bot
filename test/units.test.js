// Отдельные кусочки: словарь, календарь, викторины, цифры дня, вопросы подписчиков.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GLOSSARY, askedTerm, findTerm, slangQuiz, contextTerms, pickTerm } from '../src/glossary.js';
import { zonedToUtc, upcomingEvents, halvingInfo, allEvents } from '../src/events.js';
import { marketContext, numberCandidates, ifboughtFacts, marketQuiz, liveTie, voteContent } from '../src/facts-live.js';
import { looksLikeQuestion } from '../src/community.js';
import { parseRss } from '../src/data.js';
import { photoQueries } from '../src/content.js';
import { renderCard, newsPhotoSvg } from '../src/cards.js';
import sharp from 'sharp';
import { makeLlm } from '../src/llm.js';
import { pickHookTypes, writePost } from '../src/writer.js';
import { wantsText, pickLength } from '../src/bot.js';
import { checkBody } from '../src/quality.js';
import { emptyState, normalizeState, pruneState } from '../src/state.js';
import { makeMarkets, GLOBAL, FNG, CHAIN, makeChart, RSS, RSS_RU } from './fixtures.js';
import { findSequels } from '../src/news.js';
import { detectMarketMove, detectAlert, marketMoveFacts, detectAth, altsDigest } from '../src/facts.js';
import { technicals, rsi } from '../src/ta.js';

test('словарь: ответы короткие, id уникальные, слова находятся в живой речи', () => {
  assert.ok(GLOSSARY.length >= 120, `слов: ${GLOSSARY.length}`);
  assert.equal(new Set(GLOSSARY.map((e) => e.id)).size, GLOSSARY.length);
  for (const e of GLOSSARY) {
    assert.ok(e.short.length <= 100, `${e.id}: вариант викторины длиннее 100`);
    assert.ok(e.def.length >= 40 && e.example.length > 5, e.id);
  }
  const cases = {
    'что такое памп?': 'pump', 'Что значит ректнуло': 'rekt', 'кто такие киты': 'whale', 'объясни FOMO': 'fomo',
    'ликвидация — это что?': 'liquidation', 'шо за доминация': 'dominance', 'что такое сид фраза': 'seed',
    'а что такое капа': 'mcap', 'что значит х100': 'iksy', 'что такое мост': 'bridge', 'что значит "на хаях"': 'highs',
  };
  for (const [q, id] of Object.entries(cases)) assert.equal(askedTerm(q)?.id, id, q);
  assert.equal(askedTerm('что такое биткоин'), null, 'слова нет в словаре — молчим');
  assert.equal(findTerm('проценты капают каждый день'), null, '«капают» — не капитализация');
  assert.equal(findTerm('блокчейн хранит всё')?.id, 'blockchain', 'длинное совпадение важнее «блок»');
});

test('словарь: викторина корректна, слово подбирается к рынку', () => {
  for (let i = 0; i < 30; i++) {
    const e = GLOSSARY[i * 4 % GLOSSARY.length];
    const q = slangQuiz(e, Math.random);
    assert.equal(q.options.length, 4);
    assert.equal(new Set(q.options).size, 4, `${e.id}: варианты не повторяются`);
    assert.equal(q.options[q.correct], e.short);
    assert.ok(q.explanation.length <= 200);
  }
  const ctx = contextTerms({ btc24: -6.2, btc24Text: '−6,2%', fng: 18, topics: ['hack'], events: [] });
  const pick = pickTerm({ context: ctx, used: ['liquidation'] });
  assert.equal(pick.entry.id, 'proliv', 'первое неиспользованное слово к падению');
  assert.match(pick.why, /−6,2%/);
});

test('календарь: время по Киеву с учётом перехода на летнее время', () => {
  const kyiv = (d) => new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Kyiv', hour: '2-digit', minute: '2-digit' }).format(d);
  assert.equal(kyiv(zonedToUtc('2026-12-09', '14:00', 'America/New_York')), '21:00');
  // 17 марта 2027: в США уже летнее время, в Украине ещё нет
  assert.equal(kyiv(zonedToUtc('2027-03-17', '14:00', 'America/New_York')), '20:00');
  assert.equal(kyiv(zonedToUtc('2027-04-13', '08:30', 'America/New_York')), '15:30');
  const ev = upcomingEvents(new Date('2026-12-07T08:00:00Z'), 7);
  assert.deepEqual(ev.map((e) => e.kind), ['fomc', 'cpi']);
  assert.match(ev[0].whenText, /9 декабря в 21:00/);
  assert.equal(ev[0].allText, 'среда, 9 декабря: 21:00 по Киеву, 22:00 по Москве, 00:00 по Астане (в ночь на четверг)', 'время для всего СНГ');
  const today = upcomingEvents(new Date('2026-12-09T08:00:00Z'), 7)[0];
  assert.equal(today.whenText, 'сегодня в 21:00');
  assert.ok(allEvents().some((e) => e.kind === 'fomc-strategy' && e.date === '2027-10-27'), 'октябрьское заседание 2027 — без решения');
  const h = halvingInfo(976_800, new Date('2026-12-04T00:00:00Z'));
  assert.equal(h.blocksLeft, 73_200);
  assert.equal(h.days, 508);
});

test('цифра дня, если бы купил и живые привязки берут цифры только из данных', () => {
  const now = new Date('2026-12-04T06:10:00Z');
  const markets = makeMarkets({ now });
  const mc = marketContext({ markets, global: GLOBAL, fng: FNG, chain: CHAIN, now });
  const list = numberCandidates(mc, {}, now);
  assert.ok(list.length >= 6);
  assert.ok(list.every((c, i) => i === 0 || list[i - 1].score >= c.score));
  const used = numberCandidates(mc, { [list[0].key]: now.toISOString() }, now);
  assert.ok(!used.some((c) => c.key === list[0].key), 'недавно использованную цифру не повторяем');
  const sol = markets.find((c) => c.id === 'solana');
  const f = ifboughtFacts({ coin: sol, chart: makeChart({ now }), now });
  assert.match(f.facts['самая глубокая просадка по пути'], /^−\d/);
  assert.equal(f.facts['вложение год назад'], '100 $');
  assert.match(liveTie('dominance', mc).text, /57,3%/);
  assert.match(liveTie('halving', mc).text, /73\u00a0200 блоков/);
  assert.equal(liveTie('unknown', mc), null);
  const q = marketQuiz(mc, () => 0.1);
  assert.equal(q.options.length, 4);
  assert.ok(q.options[q.correct]);
});

test('опрос «о чём написать»: четыре разные темы, у каждой своя задача', () => {
  const state = emptyState();
  state.questions.push({ id: 'q1', text: 'Можно ли потерять крипту, если биржа закроется?', status: 'new', at: new Date().toISOString() });
  const v = voteContent({ state, rnd: () => 0.3 });
  assert.equal(new Set(v.poll.options).size, 4);
  assert.deepEqual(v.pollMeta.jobs.map((j) => j.rubric), ['plain', 'scam', 'plain', 'answer']);
  assert.ok(!v.pollMeta.jobs.some((j) => j.rubric === 'slang'), 'словаря сленга больше нет');
});

test('Google News: издание берётся из <source>, хвост убирается из заголовка', () => {
  const xml = `<rss><channel><item><title>SEC delays decision on Solana ETF - Reuters</title>
<pubDate>Fri, 04 Dec 2026 09:00:00 GMT</pubDate><description>&lt;a href="x"&gt;SEC delays decision on Solana ETF&lt;/a&gt;</description>
<source url="https://www.reuters.com">Reuters</source></item></channel></rss>`;
  const [it] = parseRss(xml, 'Google News');
  assert.equal(it.title, 'SEC delays decision on Solana ETF');
  assert.equal(it.source, 'Reuters');
  assert.equal(it.summary, '');
});

test('фото к новости: запросы по теме, без имён людей; карточка с фото рисуется', async () => {
  const story = { items: [{ title: 'x', topics: [{ k: 'hack' }], coins: [{ id: 'ethereum' }] }] };
  const qs = photoQueries(story);
  assert.equal(qs[0], 'hacker computer');
  assert.ok(qs.includes('ethereum'));
  const photo = { buffer: await sharp({ create: { width: 1600, height: 1000, channels: 3, background: '#335577' } }).jpeg().toBuffer(), creator: 'Jane Doe', license: 'cc0', provider: 'flickr' };
  const card = { type: 'news', data: { title: 'Хакеры вывели 40 млн долларов из моста', date: '4 декабря', sources: ['Reuters'] }, photo };
  const out = await renderCard(card, { title: 'MONETIQO', handle: '@MONETIQO' });
  assert.equal(out[0], 0xff, 'фото-карточка уходит как JPEG');
  const meta = await sharp(out).metadata();
  assert.equal(meta.width, 2048);
  assert.equal(meta.height, 2560, 'формат 4:5');
  assert.match(newsPhotoSvg(card.data, { title: 'MONETIQO', handle: '@MONETIQO' }, photo), /Фото: Jane Doe, CC0/);
});

test('вопросы подписчиков: отличаем вопрос про крипту от болтовни', () => {
  assert.ok(looksLikeQuestion('Как купить биткоин без паспорта?'));
  assert.ok(looksLikeQuestion('стоит ли держать usdt на бирже'));
  assert.ok(!looksLikeQuestion('огонь пост 🔥'));
  assert.ok(!looksLikeQuestion('Как дела у всех?'));
  assert.ok(!looksLikeQuestion('Что за ссылка https://t.me/scam?'));
});

test('проверка текста: исключение для слова, которое объясняем', () => {
  const body = 'Иксы — это во сколько раз выросла монета. Сказал «сделал два икса» — значит, вложение удвоилось.\n\nСохрани и перешли тому, кто верит в обещания.';
  const opts = { allowed: [], mode: 'strict', length: 'normal', ending: 'share' };
  assert.ok(checkBody(body, opts).some((p) => p.includes('иксы')));
  assert.deepEqual(checkBody(body, { ...opts, exempt: ['«иксы»'] }), []);
});

test('состояние: старые записи чистятся, новые поля появляются у старого файла', () => {
  const old = normalizeState({ offset: 5, used: { plain: [1] } });
  assert.deepEqual(old.used.slang, []);
  assert.deepEqual(old.posts, {});
  const now = new Date('2026-12-20T00:00:00Z');
  const s = emptyState();
  s.posts[1] = { at: '2026-10-01T00:00:00Z' };
  s.posts[2] = { at: '2026-12-19T00:00:00Z' };
  s.questions.push({ at: '2026-11-01T00:00:00Z' }, { at: '2026-12-19T00:00:00Z' });
  s.history.push({ at: '2026-11-01T00:00:00Z' }, { at: '2026-12-19T00:00:00Z' });
  pruneState(s, now);
  assert.deepEqual(Object.keys(s.posts), ['2']);
  assert.equal(s.questions.length, 1);
  assert.equal(s.history.length, 1);
});

test('новости: пересказ проходит, кусок из источника — нет', async () => {
  const { copiedFrom } = await import('../src/quality.js');
  const src = ['SEC одобрила первый спотовый биржевой фонд на Solana, торги начнутся на следующей неделе (ForkLog)'];
  assert.equal(copiedFrom('Комиссия по ценным бумагам США дала зелёный свет фонду на Solana. Торговать им можно будет уже скоро.', src), null);
  assert.ok(copiedFrom('Новость дня: SEC одобрила первый спотовый биржевой фонд на Solana, и рынок зевнул.', src));
});

test('мораль и вопросы читателю не проходят проверку', async () => {
  const { checkBody } = await import('../src/quality.js');
  const opts = { allowed: [61, 77, 4.9], mode: 'strict', length: 'normal', ending: 'punch' };
  const bad = '61 из 77 крупнейших монет пошли вниз за сутки. Сам биткоин потерял 4,9%.\n\nВ такие дни главное без суеты. Что делаешь при таком минусе: докупаешь, продаешь или закрываешь биржу?';
  const p = checkBody(bad, opts);
  assert.ok(p.some((x) => x.includes('без суеты')));
  assert.ok(p.some((x) => x.includes('вопрос')));
  const good = '61 из 77 крупнейших монет ушли в минус за сутки, биткоин потерял 4,9%.\n\nКрасный день, и красный он почти у всех.';
  assert.deepEqual(checkBody(good, opts), []);
});

test('Gemini: перегруженная модель и выключенные модели — бот сам находит рабочую', async () => {
  const seen = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/models?')) {
      return new Response(JSON.stringify({ models: [
        { name: 'models/gemini-9.1-flash-tts', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-9.1-flash', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/text-embedding-9', supportedGenerationMethods: ['embedContent'] },
      ] }));
    }
    const model = u.match(/models\/([^:]+):/)[1];
    seen.push(model);
    if (model === 'gemini-flash-latest') return new Response(JSON.stringify({ error: { message: 'overloaded' } }), { status: 503 });
    if (model === 'gemini-9.1-flash') return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":1}' }] } }] }));
    return new Response(JSON.stringify({ error: { message: 'no longer available' } }), { status: 404 });
  };
  try {
    const llm = makeLlm({ geminiKey: 'k', retryDelayMs: 1 });
    assert.equal(await llm('s', 'u'), '{"ok":1}');
    assert.deepEqual(seen.slice(0, 2), ['gemini-flash-latest', 'gemini-flash-latest'], 'перегруженную пробуем дважды');
    assert.equal(seen.at(-1), 'gemini-9.1-flash');
    assert.ok(!seen.includes('gemini-9.1-flash-tts'));
  } finally {
    globalThis.fetch = orig;
  }
});

test('картинка или текст: ритм ленты и настройка /pics', () => {
  const state = emptyState();
  const post = (kind, i) => ({ kind, at: `2026-12-04T0${i}:00:00Z` });
  assert.equal(wantsText(state, 'heatmap', {}, () => 0), false, 'карта рынка всегда с картинкой');
  assert.equal(wantsText(state, 'news', { picture: true }, () => 0), false, 'выбор владельца важнее');
  assert.equal(wantsText(state, 'news', {}, () => 0.1), true);
  assert.equal(wantsText(state, 'news', {}, () => 0.9), false);
  state.posts = { 1: post('post', 1), 2: post('post', 2), 3: post('post', 3) };
  assert.equal(wantsText(state, 'news', {}, () => 0.99), true, 'после трёх картинок подряд — текст');
  state.posts = { 1: post('post', 1), 2: post('text', 2), 3: post('text', 3) };
  assert.equal(wantsText(state, 'news', {}, () => 0), false, 'после двух текстов подряд — картинка');
  state.posts = {};
  state.settings.pics = 100;
  assert.equal(wantsText(state, 'market', {}, () => 0), false);
  state.settings.pics = 0;
  assert.equal(wantsText(state, 'market', {}, () => 0.99), true);
});

test('память канала: новые новости по нашей старой истории — повод для продолжения', () => {
  const now = new Date('2026-12-04T09:00:00Z');
  const headlines = [...parseRss(RSS, 'CoinDesk'), ...parseRss(RSS_RU, 'ForkLog')];
  const markets = makeMarkets({ now });
  const posts = {
    500: { rubric: 'news', title: 'SEC снова отложила решение по ETF на Solana', at: '2026-12-03T18:00:00Z', gist: 'Регулятор перенёс срок', memory: { kind: 'news', key: 'etf+sec+solana', tokens: ['delays', 'decision', 'spot', 'solana', 'applications'], entities: ['solana', 'sec', 'etf'] } },
    501: { rubric: 'news', title: 'Суд над Дуровым', at: '2026-12-03T18:00:00Z', memory: { kind: 'news', key: 'telegram', tokens: ['durov', 'telegram', 'court'], entities: ['telegram'] } },
  };
  const list = findSequels({ headlines, markets, posts, used: [], now });
  assert.equal(list[0]?.mid, '500', 'Solana ETF одобрили — продолжение истории про перенос решения');
  assert.match(list[0].story.items[0].title, /Solana/);
  assert.ok(!list.some((x) => x.mid === '501'), 'несвязанная история не трогается');

  // Пост вышел уже после этих новостей — продолжать нечего
  posts[500].at = '2026-12-04T06:30:00Z';
  assert.ok(!findSequels({ headlines, markets, posts, used: [], now }).some((x) => x.mid === '500'));
  // Больше трёх продолжений на один пост не бывает
  posts[500].at = '2026-12-03T18:00:00Z';
  posts[500].sequels = 3;
  assert.ok(!findSequels({ headlines, markets, posts, used: [], now }).some((x) => x.mid === '500'));
});

// Монета для проверки молний: почасовой график за неделю идёт от start к цене сейчас
function coinAt(id, symbol, rank, price, h1, h24, start) {
  const spark = Array.from({ length: 168 }, (_, i) => start + ((price - start) * i) / 167);
  return {
    id, symbol, name: id, market_cap_rank: rank, market_cap: 1e12 / rank, current_price: price,
    price_change_percentage_1h_in_currency: h1, price_change_percentage_24h_in_currency: h24, price_change_percentage_7d_in_currency: h24,
    sparkline_in_7d: { price: spark },
  };
}

test('молния: обвал биткоина важнее альтов, альты вслед за ним не спамят', () => {
  const now = new Date('2026-12-04T23:06:00Z');
  const markets = [
    coinAt('bitcoin', 'btc', 1, 46014, -4.3, -11.2, 56000),
    coinAt('ethereum', 'eth', 2, 2950, -8.1, -14, 3600),
    coinAt('dogecoin', 'doge', 8, 0.31, -15, -20, 0.4),
    coinAt('bitcoin-cash', 'bch', 12, 480, -9, -15, 600),
    coinAt('litecoin', 'ltc', 15, 98, -8, -14, 120),
    coinAt('ripple', 'xrp', 4, 2.1, -1, -6, 2.3),
  ];
  const mv = detectMarketMove(markets, {}, now);
  assert.equal(mv.coin.id, 'bitcoin', 'первым — биткоин, даже если альты упали сильнее');
  assert.equal(mv.period, 'h24');
  const facts = marketMoveFacts({ move: mv, markets, now }).facts;
  assert.match(facts['движение'], /за сутки/);
  assert.match(facts['остальной топ-20 за сутки'], /упали 5 из 5/);

  const moves = { bitcoin: { id: 'bitcoin', at: now.toISOString(), price: 46014, change: mv.change } };
  const later = new Date('2026-12-04T23:21:00Z');
  assert.equal(detectMarketMove(markets, moves, later), null, 'эфир вслед за биткоином и повтор по биткоину — не новость');
  assert.equal(detectAlert(markets, {}, later, moves), null, 'альты, которые просто падают вместе с рынком, не дают молний');

  // Через час биткоин пробил 45 000 и ушёл ещё на 9% ниже — это новая молния
  markets[0] = coinAt('bitcoin', 'btc', 1, 41800, -6, -18, 56000);
  const again = detectMarketMove(markets, moves, new Date('2026-12-05T00:10:00Z'));
  assert.equal(again?.coin.id, 'bitcoin');
  assert.equal(again.level, 45000);
});

test('молния: медленное сползание биткоина за сутки тоже ловится', () => {
  const now = new Date('2026-12-05T05:00:00Z');
  const markets = [coinAt('bitcoin', 'btc', 1, 44500, -0.8, -13.6, 60000), coinAt('ethereum', 'eth', 2, 3000, -0.5, -4, 3100)];
  const mv = detectMarketMove(markets, {}, now);
  assert.equal(mv?.coin.id, 'bitcoin');
  assert.equal(mv.period, 'h24');
  assert.equal(detectMarketMove([coinAt('bitcoin', 'btc', 1, 50000, -0.3, -1.2, 50500)], {}, now), null, 'обычный день — тишина');
});

test('отдельные посты — только главные монеты: мемы и мелкие альты молний и рекордов не дают', () => {
  const now = new Date('2026-12-05T10:00:00Z');
  const doge = coinAt('dogecoin', 'doge', 8, 0.31, -15, -20, 0.4);
  const sol = coinAt('solana', 'sol', 5, 150, -5.2, -9, 170);
  assert.equal(detectAlert([doge], {}, now, {}), null, 'DOGE −15% за час — не отдельный пост');
  assert.equal(detectAlert([doge, sol], {}, now, {})?.id, 'solana', 'Solana — главная монета, молния есть');
  const meme = { ...coinAt('bitway', 'btw', 40, 1.2, 2, 30, 0.8), ath_date: now.toISOString(), ath_change_percentage: 0 };
  assert.equal(detectAth([meme], {}, now), null, 'рекорд мелкой монеты — только в итогах дня');
  const digest = altsDigest([meme, doge, sol, coinAt('pepe', 'pepe', 30, 0.00001, 1, 12, 0.00001)], now);
  assert.match(digest['мемкоины за сутки'], /DOGE −20,0%.*PEPE \+12,0%|DOGE −20%.*PEPE \+12%/);
  assert.match(digest['новый рекорд цены за сутки'], /BTW/);
});

test('теханализ: после обвала — Фибо от падения, поддержки ниже, оба сценария и перепроданность', () => {
  const closes = [...Array.from({ length: 330 }, (_, i) => 50000 + (i / 329) * 10000), ...Array.from({ length: 20 }, () => 60000), ...Array.from({ length: 15 }, (_, i) => 60000 - (i + 1) * 1200)];
  const price = closes.at(-1); // 42 000
  const ta = technicals({ id: 'bitcoin', daily: closes.map((p, i) => ({ t: i, p })), hourly: [], price });
  assert.ok(ta.swing.down, 'последнее движение — падение');
  assert.equal(Math.round(ta.swing.H), 60000);
  const f382 = ta.fib.find((x) => x.f === 0.382).price;
  assert.ok(Math.abs(f382 - (42000 + 18000 * 0.382)) < 300, `0,382 ≈ 48 876, а не ${f382}`);
  assert.ok(ta.supports.every((x) => x.price < price) && ta.resistances.every((x) => x.price > price));
  assert.ok(ta.supports.some((x) => x.price === 40000), 'круглый уровень 40 000 — поддержка');
  assert.ok(ta.rsi < 30, 'после 15 красных дней подряд RSI в перепроданности');
  const sc = ta.facts['сценарии (условные, не прогноз)'];
  assert.match(sc['если поддержка удержится'], /отскок/);
  assert.match(sc['если поддержка будет пробита'], /40\s000/u);
  assert.match(ta.facts['факты']['RSI(14), дневной график'], /^\d+$/);
  assert.match(ta.facts['интерпретация индикаторов']['RSI'], /перепроданност/);
  assert.ok(ta.macd && Number.isFinite(ta.macd.hist), 'MACD посчитан');
  assert.ok(!JSON.stringify(ta.facts).includes('цель'), 'без ценовых целей');
  assert.match(ta.today, /поддержка .* сопротивление/);
  assert.equal(Math.round(rsi([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])), 100);
});

test('длина: обычные новости и молнии — коротко, длинно — только разборы', () => {
  const lens = (rubric, opts) => new Set(Array.from({ length: 50 }, (_, i) => pickLength(rubric, () => i / 50, opts)));
  assert.ok(!lens('news').has('long'), 'новость никогда не длинная');
  assert.ok(lens('news').has('short'));
  assert.deepEqual([...lens('alert')], ['short']);
  assert.deepEqual([...lens('alert', { withTa: true })], ['normal'], 'молния с блоком «По графику» — на ступень длиннее, но не длинная');
  assert.deepEqual([...lens('chart', { withTa: true })], ['long']);
});

test('заголовки: после двух «цифровых» подряд — без цифры в начале, и бот видит свои последние заголовки', async () => {
  for (let i = 0; i < 20; i++) assert.ok(!pickHookTypes('strict', () => i / 20, {}, { allowNumber: false }).includes('number'));
  let prompt = '';
  await writePost({
    llm: async (s, u) => {
      prompt = u;
      return JSON.stringify({ hooks: ['Биткоин снова у сорока тысяч'], body: 'Цена 42 000 долларов, рынок ждёт.' });
    },
    rubric: 'news',
    length: 'short',
    facts: { цена: '42 000 $' },
    ending: 'plain',
    recentHooks: ['14,1% за сутки потерял биткоин', '10,8% за сутки прибавил биткоин'],
  }).catch(() => null);
  assert.match(prompt, /Последние заголовки канала/);
  assert.match(prompt, /Ни один заголовок не начинай с цифры/);
});

test('молнии: повтор по биткоину через пару часов и альты вслед за ним — тишина', () => {
  const now = new Date('2026-12-06T12:46:00Z');
  const btc = coinAt('bitcoin', 'btc', 1, 47113, 3.5, 10.8, 42000);
  const moves = { bitcoin: { id: 'bitcoin', at: '2026-12-06T11:31:00Z', price: 45047, change: 2.6 } };
  assert.equal(detectMarketMove([btc], moves, now), null, 'через час после молнии и +4,6% от неё — не новая молния');
  const xrp = coinAt('ripple', 'xrp', 4, 0.776, 4.0, 9.1, 0.7);
  assert.equal(detectAlert([btc, xrp], {}, now, moves), null, 'XRP растёт вместе с биткоином — не отдельная новость');
});
