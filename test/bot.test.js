// Прогон бота целиком с поддельными Telegram и нейросетью.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../src/bot.js';
import { emptyState } from '../src/state.js';
import { loadEnv } from '../src/config.js';
import { parseRss } from '../src/data.js';
import { makeMarkets, GLOBAL, FNG, TRENDING, RSS, RSS_RU } from './fixtures.js';

function fakeTg() {
  const log = [];
  let mid = 100;
  const updates = [];
  return {
    log,
    updates,
    getUpdates: async (offset) => updates.filter((u) => u.update_id >= offset),
    sendPhotoBuffer: async (chat, buf, opts) => {
      log.push({ m: 'photo', chat, size: buf.length, caption: opts.caption, kb: opts.replyMarkup });
      return { message_id: ++mid, photo: [{ file_id: 'small' }, { file_id: `file${mid}` }] };
    },
    sendPhotoId: async (chat, fileId, opts) => {
      log.push({ m: 'photoId', chat, fileId, caption: opts.caption });
      return { message_id: ++mid };
    },
    sendText: async (chat, text, extra) => {
      log.push({ m: 'text', chat, text, kb: extra?.reply_markup });
      return { message_id: ++mid };
    },
    sendPoll: async (chat, q, options) => {
      log.push({ m: 'poll', chat, q, options });
      return { message_id: ++mid };
    },
    editCaption: async (chat, id, caption) => log.push({ m: 'editCaption', id, caption }),
    editMarkup: async (chat, id, kb) => log.push({ m: 'editMarkup', id, kb }),
    answer: async (id, text) => log.push({ m: 'answer', text }),
  };
}

// Поддельная нейросеть: собирает пост только из цифр, которые есть в ДАННЫХ, и делает нужную концовку
function endingFor(user) {
  if (user.includes('голосованием реакциями')) return '🔥 — держу, 🐳 — уже продал.';
  if (user.includes('предложением продолжить')) return 'Если тема зашла, накидай 🔥, разберу подробнее, кто за этим стоит.';
  if (user.includes('сохранить пост')) return 'Сохрани и перешли тому, кто только заходит в крипту.';
  if (user.includes('пожеланием')) return 'Спокойного вечера и ровных графиков.';
  if (user.includes('конкретным вопросом')) return 'BTC или ETH на эту неделю?';
  return 'Рынок, как обычно, никого не спрашивает.';
}

function fakeLlm(calls) {
  return async (system, user) => {
    calls.push(user);
    const end = endingFor(user);
    if (user.includes('Сократи')) {
      return JSON.stringify({ hooks: ['Короткий заголовок про рынок крипты'], body: `Коротко: рынок спокоен, крупные монеты стоят на месте.\n\n${end}` });
    }
    const pct = (user.match(/[+−]\d+,\d%/) || ['+1,0%'])[0];
    const evergreen = user.includes('Простыми словами') || user.includes('Как разводят');
    const hook = evergreen ? 'Твои монеты лежат не в телефоне, и вот где' : `${pct} за сутки: рынок снова удивил`;
    return JSON.stringify({
      hooks: [hook, 'Пока все спали, рынок не стоял на месте', 'Кто сегодня главный герой рынка?'],
      cardTitle: 'Главное за сутки на крипторынке',
      body: evergreen
        ? `Кошелёк в телефоне хранит ключ, а не сами монеты. Монеты записаны в блокчейне, приложение только открывает к ним доступ.\n\nПотерял ключ, значит потерял доступ. Поэтому секретную фразу пишут на бумаге, а не в заметках.\n\n${end}`
        : `Главное за ночь: ${pct}, и это настроение толпы, которое легко развернуть.\n\nРынок качает без паники. Следим, удержится ли движение.\n\n${end}`,
    });
  };
}

function ctxFor(now, state, tg, llmCalls) {
  const markets = makeMarkets({ now });
  return {
    cfg: { ...loadEnv({ TG_BOT_TOKEN: 'x', TG_OWNER_ID: '42', GEMINI_API_KEY: 'k' }) },
    state,
    now,
    tg,
    llm: fakeLlm(llmCalls),
    log: () => {},
    random: () => 0.99,
    fetchers: {
      markets: async () => markets,
      coinsByIds: async () => [],
      global: async () => GLOBAL,
      fng: async () => FNG,
      headlines: async () => [...parseRss(RSS, 'CoinDesk'), ...parseRss(RSS_RU, 'ForkLog')],
      trending: async () => TRENDING.map((t) => ({ ...t })),
    },
  };
}

test('утренний слот: черновик приходит владельцу с кнопками', async () => {
  const state = emptyState();
  state.lastAlertCheck = new Date('2026-12-04T06:05:00Z').toISOString(); // молнии не проверяем в этом тесте
  const tg = fakeTg();
  await run(ctxFor(new Date('2026-12-04T06:06:00Z'), state, tg, []));
  const photo = tg.log.find((l) => l.m === 'photo');
  assert.ok(photo, 'черновик отправлен');
  assert.equal(photo.chat, 42);
  assert.ok(photo.size > 100000, 'картинка в высоком качестве');
  assert.match(photo.caption, /^<b>.+<\/b>\n\n/);
  assert.equal(photo.kb.inline_keyboard[0][0].text, '✅ Опубликовать');
  assert.equal(state.slots['2026-12-04:market'], 'done');
  assert.equal(Object.keys(state.drafts).length, 1);
  assert.ok(tg.log.some((l) => l.m === 'text' && l.text.includes('План на сегодня')), 'утренний план');
});

test('кнопки: другой заголовок, короче, опубликовать', async () => {
  const state = emptyState();
  state.lastAlertCheck = new Date('2026-12-04T06:05:00Z').toISOString();
  const tg = fakeTg();
  await run(ctxFor(new Date('2026-12-04T06:06:00Z'), state, tg, []));
  const id = Object.keys(state.drafts)[0];
  const cq = (n, data) => ({ update_id: n, callback_query: { id: `q${n}`, data, from: { id: 42 } } });
  tg.updates.push(cq(1, `h:${id}`), cq(2, `s:${id}`), cq(3, `p:${id}`));
  await run(ctxFor(new Date('2026-12-04T06:11:00Z'), state, tg, []));
  assert.ok(tg.log.some((l) => l.m === 'editCaption' && l.caption.includes('Пока все спали')), 'заголовок сменился');
  assert.ok(tg.log.some((l) => l.m === 'editCaption' && l.caption.includes('Коротко')), 'сократил');
  const pub = tg.log.find((l) => l.m === 'photoId');
  assert.equal(pub.chat, '@kriptafakty');
  assert.equal(state.drafts[id].status, 'published');
  assert.equal(state.offset, 4);
});

test('молния публикуется сама и не повторяется', async () => {
  const state = emptyState();
  const tg = fakeTg();
  const now = new Date('2026-12-04T10:00:00Z');
  await run(ctxFor(now, state, tg, []));
  const pub = tg.log.find((l) => l.m === 'photo' && l.chat === '@kriptafakty');
  assert.ok(pub, 'молния ушла в канал');
  assert.match(pub.caption, /6,8%/);
  assert.ok(state.alerts.solana);
  const tg2 = fakeTg();
  await run(ctxFor(new Date('2026-12-04T10:20:00Z'), state, tg2, []));
  assert.ok(!tg2.log.some((l) => l.m === 'photo' && l.chat === '@kriptafakty' && /Solana/.test(l.caption || '')), 'повтора нет');
});

test('команды владельца и чужие сообщения', async () => {
  const state = emptyState();
  state.lastAlertCheck = new Date('2026-12-04T13:00:00Z').toISOString();
  const tg = fakeTg();
  tg.updates.push(
    { update_id: 1, message: { text: '/post scam', from: { id: 42 }, chat: { type: 'private' } } },
    { update_id: 2, message: { text: '/pause', from: { id: 7 }, chat: { type: 'private' } } },
  );
  await run(ctxFor(new Date('2026-12-04T13:05:00Z'), state, tg, []));
  assert.equal(state.settings.paused, false, 'чужой не может управлять');
  const draft = Object.values(state.drafts)[0];
  assert.equal(draft.rubric, 'scam');
  assert.equal(state.used.scam.length, 1);
});

test('опрос недели приходит на утверждение и публикуется', async () => {
  const state = emptyState();
  state.lastAlertCheck = new Date('2026-12-05T09:00:00Z').toISOString();
  state.lastPlanDate = '2026-12-05';
  state.slots['2026-12-05:market'] = 'done';
  state.slots['2026-12-05:news'] = 'done';
  const tg = fakeTg();
  // Суббота 11:05 по Киеву
  await run(ctxFor(new Date('2026-12-05T09:05:00Z'), state, tg, []));
  const id = Object.keys(state.drafts)[0];
  assert.equal(state.drafts[id].kind, 'poll');
  tg.updates.push({ update_id: 1, callback_query: { id: 'q', data: `p:${id}`, from: { id: 42 } } });
  await run(ctxFor(new Date('2026-12-05T09:10:00Z'), state, tg, []));
  const poll = tg.log.find((l) => l.m === 'poll');
  assert.equal(poll.chat, '@kriptafakty');
  assert.equal(poll.options.length, 4);
});

test('все рубрики собираются без ошибок', async () => {
  for (const r of ['market', 'heatmap', 'why', 'trending', 'plain', 'scam', 'week']) {
    const state = emptyState();
    state.lastAlertCheck = new Date('2026-12-04T13:00:00Z').toISOString();
    state.lastPlanDate = '2026-12-04';
    state.queue.push({ rubric: r, source: 'manual' });
    const tg = fakeTg();
    await run(ctxFor(new Date('2026-12-04T13:05:00Z'), state, tg, []));
    assert.ok(tg.log.some((l) => l.m === 'photo'), `рубрика ${r} дала черновик`);
    assert.ok(!tg.log.some((l) => l.m === 'text' && l.text.includes('⚠️')), `рубрика ${r} без ошибок`);
  }
});

test('разбор новости: берёт историю из нескольких источников и не повторяет её', async () => {
  const state = emptyState();
  state.lastAlertCheck = new Date('2026-12-04T13:00:00Z').toISOString();
  state.lastPlanDate = '2026-12-04';
  state.queue.push({ rubric: 'news', source: 'manual' });
  const calls = [];
  const tg = fakeTg();
  await run(ctxFor(new Date('2026-12-04T06:20:00Z'), state, tg, calls));
  assert.ok(calls[0].includes('Solana'), 'главная история — Solana ETF из двух источников');
  assert.ok(calls[0].includes('ForkLog') && calls[0].includes('CoinDesk'));
  assert.equal(state.newsUsed.length, 1);
  state.queue.push({ rubric: 'news', source: 'manual' });
  await run(ctxFor(new Date('2026-12-04T06:30:00Z'), state, tg, calls));
  assert.ok(!calls.at(-1).includes('SEC одобрила'), 'вторая новость — другая история');
});

test('концовки чередуются и не повторяются подряд', async () => {
  const state = emptyState();
  state.lastAlertCheck = new Date('2026-12-04T13:00:00Z').toISOString();
  state.lastPlanDate = '2026-12-04';
  const seq = [0.05, 0.4, 0.75, 0.95, 0.2, 0.6];
  let i = 0;
  for (const r of ['market', 'plain', 'why', 'trending', 'week', 'scam']) {
    state.queue.push({ rubric: r, source: 'manual' });
    const ctx = ctxFor(new Date('2026-12-04T13:05:00Z'), state, fakeTg(), []);
    ctx.random = () => seq[i++ % seq.length];
    await run(ctx);
  }
  const e = state.lastEndings;
  for (let k = 1; k < e.length; k++) assert.notEqual(e[k], e[k - 1]);
});
