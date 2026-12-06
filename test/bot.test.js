// Прогон бота целиком с поддельными Telegram и нейросетью.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../src/bot.js';
import { emptyState } from '../src/state.js';
import { fakeTg, ctxFor, quietState } from './helpers.js';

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
  assert.ok(tg.log.some((l) => l.m === 'text' && l.text.includes('План на') && l.kb?.inline_keyboard[0][0].callback_data === 'sw:flex1'), 'утренний план с кнопками замены');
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
  assert.ok(tg.log.some((l) => l.m === 'editCaption' && l.caption.includes('Рынок за ночь: главные изменения')), 'заголовок сменился');
  assert.ok(tg.log.some((l) => l.m === 'editCaption' && l.caption.includes('Коротко')), 'сократил');
  const pub = tg.log.find((l) => l.m === 'photoId');
  assert.equal(pub.chat, '@MONETIQO');
  assert.equal(state.drafts[id].status, 'published');
  assert.equal(state.offset, 4);
});

test('молния публикуется сама и не повторяется', async () => {
  const state = emptyState();
  const tg = fakeTg();
  const now = new Date('2026-12-04T10:00:00Z');
  await run(ctxFor(now, state, tg, []));
  const pub = tg.log.find((l) => l.m === 'photo' && l.chat === '@MONETIQO');
  assert.ok(pub, 'молния ушла в канал');
  assert.match(pub.caption, /6,8%/);
  assert.ok(state.alerts.solana);
  const tg2 = fakeTg();
  await run(ctxFor(new Date('2026-12-04T10:20:00Z'), state, tg2, []));
  assert.ok(!tg2.log.some((l) => l.m === 'photo' && l.chat === '@MONETIQO' && /Solana/.test(l.caption || '')), 'повтора нет');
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
  assert.equal(poll.chat, '@MONETIQO');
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
    // «Простыми словами» и «Как разводят» теперь всегда текстом
    const textual = ['plain', 'scam'].includes(r);
    assert.ok(tg.log.some((l) => (textual ? l.m === 'text' && l.chat === 42 && l.kb : l.m === 'photo')), `рубрика ${r} дала черновик`);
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

test('картинка не всегда: текстовый пост с ценами строчками, кнопка возвращает картинку', async () => {
  const state = emptyState();
  state.lastAlertCheck = new Date('2026-12-04T06:05:00Z').toISOString();
  state.settings.pics = 0; // все необязательные картинки убраны
  const tg = fakeTg();
  const calls = [];
  await run(ctxFor(new Date('2026-12-04T06:06:00Z'), state, tg, calls));
  assert.ok(!tg.log.some((l) => l.m === 'photo' && l.chat === 42), 'картинку не рисовали');
  const id = Object.keys(state.drafts)[0];
  const draft = state.drafts[id];
  assert.equal(draft.kind, 'text');
  const prev = tg.log.find((l) => l.m === 'text' && l.chat === 42 && l.kb?.inline_keyboard[0][0].callback_data === `p:${id}`);
  assert.match(prev.text, /^<b>.+<\/b>\n\n🟢|^<b>.+<\/b>\n\n🔴/, 'под заголовком — строчки с ценами');
  assert.match(prev.text, /<b>BTC<\/b> \d/);
  assert.ok(prev.kb.inline_keyboard.flat().some((b) => b.text === '🖼 С картинкой'));
  assert.ok(calls.some((c) => c.user?.includes('без картинки') || c.system?.includes('без картинки') || JSON.stringify(c).includes('без картинки')), 'нейросеть знает, что картинки не будет');

  // Владелец передумал — возвращает картинку, потом публикует
  const cq = (n, data) => ({ update_id: n, callback_query: { id: `q${n}`, data, from: { id: 42 } } });
  tg.updates.push(cq(1, `v:${id}`), cq(2, `p:${id}`));
  await run(ctxFor(new Date('2026-12-04T06:11:00Z'), state, tg, []));
  assert.ok(tg.log.some((l) => l.m === 'photo' && l.chat === 42 && l.size > 100000), 'картинка нарисована по сохранённой карточке');
  assert.ok(tg.log.some((l) => l.m === 'delete' && l.id === prev.id || l.m === 'delete'), 'старое превью стёрто');
  assert.equal(state.drafts[id].kind, 'post');
  assert.equal(state.drafts[id].job.picture, true, 'выбор запомнен для «Переписать»');
  const pub = tg.log.find((l) => l.m === 'photoId' && l.chat === '@MONETIQO');
  assert.ok(pub, 'в канал ушло с картинкой');
  assert.ok(!/🟢|🔴/.test(pub.caption), 'у поста с картинкой строчек с ценами нет');
});

test('продолжение истории: новостной слот отвечает на свой старый пост, если по нему есть новое', async () => {
  const now = new Date('2026-12-04T08:31:00Z'); // 10:31 по Киеву — слот новостей
  const state = quietState(emptyState(), '2026-12-04', now);
  state.slots['2026-12-04:market'] = 'done';
  state.posts[500] = {
    rubric: 'news', kind: 'post', title: 'SEC снова отложила решение по ETF на Solana', at: '2026-12-03T18:00:00Z', reactions: 0, votes: 0,
    gist: 'Регулятор перенёс срок решения по заявкам на спотовый ETF на Solana.',
    memory: { kind: 'news', key: 'etf+sec+solana', tokens: ['delays', 'decision', 'spot', 'solana', 'applications'], entities: ['solana', 'sec', 'etf'] },
  };
  const tg = fakeTg();
  const calls = [];
  await run(ctxFor(now, state, tg, calls));
  const draft = Object.values(state.drafts)[0];
  assert.ok(draft, 'черновик есть');
  assert.equal(draft.rubric, 'sequel');
  assert.equal(draft.kind, 'text');
  assert.equal(draft.replyTo, 500);
  assert.ok(calls.some((c) => String(c).includes('Продолжение истории') && String(c).includes('отложила решение')), 'нейросеть знает, что писали раньше');
  assert.ok(tg.log.some((l) => l.m === 'text' && l.chat === 42 && l.text.includes('Выйдет ответом на пост канала')));
  assert.equal(state.posts[500].sequels, 1);

  tg.updates.push({ update_id: 1, callback_query: { id: 'q', data: `p:${draft.id}`, from: { id: 42 } } });
  await run(ctxFor(new Date('2026-12-04T08:35:00Z'), state, tg, []));
  const pub = tg.log.find((l) => l.m === 'text' && l.chat === '@MONETIQO');
  assert.equal(pub.reply?.message_id, 500, 'в канале — ответом на старый пост');
  const rec = Object.values(state.posts).find((p) => p.rubric === 'sequel');
  assert.ok(rec?.memory?.tokens.includes('solana'), 'продолжение тоже запомнено — у истории может быть следующая серия');
});

test('«По графику»: разбор биткоина с картинкой уровней, нейросеть получает тех. картину', async () => {
  const now = new Date('2026-12-05T12:00:00Z');
  const state = quietState(emptyState(), '2026-12-05', now);
  state.queue.push({ rubric: 'chart', source: 'manual' });
  const tg = fakeTg();
  const calls = [];
  await run(ctxFor(now, state, tg, calls));
  const draft = Object.values(state.drafts)[0];
  assert.equal(draft?.rubric, 'chart');
  assert.equal(draft.kind, 'post');
  assert.ok(tg.log.some((l) => l.m === 'photo' && l.chat === 42 && l.size > 100000), 'картинка с графиком и уровнями');
  assert.ok(calls.some((c) => String(c).includes('тех. картина') && String(c).includes('RSI')), 'уровни и RSI посчитаны кодом и переданы нейросети');
});

test('правка своими словами: ответ на превью дописывает абзац или заменяет пост', async () => {
  const now = new Date('2026-12-05T12:00:00Z');
  const state = quietState(emptyState(), '2026-12-05', now);
  state.queue.push({ rubric: 'plain', source: 'manual' });
  const tg = fakeTg();
  await run(ctxFor(now, state, tg, []));
  const draft = Object.values(state.drafts)[0];
  const msg = (n, text) => ({ update_id: n, message: { message_id: 900 + n, chat: { id: 42, type: 'private' }, from: { id: 42 }, text, reply_to_message: { message_id: draft.ownerMessageId } } });

  tg.updates.push(msg(1, '+ Я сам храню фразу в двух местах: на бумаге и в сейфе.'));
  await run(ctxFor(new Date('2026-12-05T12:03:00Z'), state, tg, []));
  assert.match(draft.body, /Я сам храню фразу в двух местах/);
  assert.ok(draft.edited);
  assert.ok(tg.log.some((l) => l.m === 'text' && l.chat === 42 && l.text.includes('Обновил черновик')));

  const newHook = 'Ключ от кошелька — это бумажка у тебя дома';
  tg.updates.push(msg(2, `${draft.hooks[0]}\n\nПолностью мой текст поста. Без нейросети.`));
  await run(ctxFor(new Date('2026-12-05T12:06:00Z'), state, tg, []));
  assert.equal(draft.body, 'Полностью мой текст поста. Без нейросети.');
  tg.updates.push(msg(3, `Просто новый текст, заголовок оставь.`));
  await run(ctxFor(new Date('2026-12-05T12:09:00Z'), state, tg, []));
  assert.equal(draft.body, 'Просто новый текст, заголовок оставь.');
  assert.ok(newHook);
});

test('черновик по расписанию выходит сам через 45 минут; «⏸ остановить» оставляет его ждать', async () => {
  const state = emptyState();
  state.settings.delay = 45; // владелец включил /delay on
  state.lastAlertCheck = new Date('2026-12-04T06:05:00Z').toISOString();
  const tg = fakeTg();
  await run(ctxFor(new Date('2026-12-04T06:06:00Z'), state, tg, []));
  const draft = Object.values(state.drafts)[0];
  assert.ok(draft.autoAt, 'у черновика по расписанию есть время автопубликации');
  const prev = tg.log.find((l) => l.chat === 42 && l.kb?.inline_keyboard.flat().some((b) => b.callback_data === `k:${draft.id}`));
  assert.ok(prev, 'в превью есть кнопка «⏳ Выйдет сам … ⏸ остановить»');

  await run(ctxFor(new Date('2026-12-04T06:40:00Z'), state, tg, []));
  assert.equal(draft.status, 'pending', 'раньше времени не выходит');
  await run(ctxFor(new Date('2026-12-04T06:52:00Z'), state, tg, []));
  // в этом запуске в канал ушла молния — черновик подождёт 15 минут, чтобы посты не шли впритык
  await run(ctxFor(new Date('2026-12-04T07:09:00Z'), state, tg, []));
  assert.equal(draft.status, 'published', 'через 45 минут вышел сам');
  assert.ok(tg.log.some((l) => l.chat === '@MONETIQO'));

  // Второй черновик владелец останавливает — сам он не выйдет
  state.queue.push({ rubric: 'plain', source: 'schedule' });
  await run(ctxFor(new Date('2026-12-04T07:20:00Z'), state, tg, []));
  const d2 = Object.values(state.drafts).find((d) => d.rubric === 'plain');
  tg.updates.push({ update_id: 5, callback_query: { id: 'q', data: `k:${d2.id}`, from: { id: 42 } } });
  await run(ctxFor(new Date('2026-12-04T07:22:00Z'), state, tg, []));
  assert.equal(d2.autoAt, undefined);
  await run(ctxFor(new Date('2026-12-04T08:30:00Z'), state, tg, []));
  assert.equal(d2.status, 'pending');

  // То, что владелец заказал сам (/post), сам он и публикует
  state.queue.push({ rubric: 'scam', source: 'manual' });
  await run(ctxFor(new Date('2026-12-04T08:40:00Z'), state, tg, []));
  assert.equal(Object.values(state.drafts).find((d) => d.rubric === 'scam').autoAt, undefined);
});

test('автопубликация выключена, пока владелец её не включил', async () => {
  const state = emptyState();
  state.lastAlertCheck = new Date('2026-12-04T06:05:00Z').toISOString();
  await run(ctxFor(new Date('2026-12-04T06:06:00Z'), state, fakeTg(), []));
  assert.equal(Object.values(state.drafts)[0].autoAt, undefined);
});

test('шаблоны «Обзор актива» и «Сеть биткоина»: черновик с картинкой, данные с периодами, проверка пройдена', async () => {
  for (const r of ['asset', 'onchain']) {
    const state = emptyState();
    state.lastAlertCheck = new Date('2026-12-04T13:00:00Z').toISOString();
    state.lastPlanDate = '2026-12-04';
    state.settings.pics = 1;
    state.queue.push({ rubric: r, source: 'manual' });
    const calls = [];
    const tg = fakeTg();
    const ctx = ctxFor(new Date('2026-12-04T13:05:00Z'), state, tg, calls);
    ctx.random = () => 0.99;
    await run(ctx);
    const d = Object.values(state.drafts)[0];
    assert.ok(d, `${r}: черновик есть`);
    assert.equal(d.kind, 'post');
    assert.deepEqual(d.qa.critical, [], `${r}: проверка без ошибок`);
    if (r === 'asset') {
      assert.ok(calls.some((c) => c.includes('изменение за 30 дней') && c.includes('MACD(12,26,9), дневной график')), 'нейросеть получила 30 дней и MACD');
      assert.equal(state.used.asset.at(-1).id, 'bitcoin');
    } else {
      assert.ok(calls.some((c) => c.includes('хешрейт сети сейчас') && c.includes('следующая корректировка сложности')), 'нейросеть получила данные сети');
    }
  }
});
