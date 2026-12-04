// Мозг, обратная связь и новые рубрики: прогон бота целиком на поддельных Telegram и нейросети.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../src/bot.js';
import { emptyState } from '../src/state.js';
import { chosen } from '../src/brain.js';
import { weightsBy } from '../src/stats.js';
import { fakeTg, ctxFor, quietState, CHANNEL_ID } from './helpers.js';

const cq = (n, data) => ({ update_id: n, callback_query: { id: `q${n}`, data, from: { id: 42 } } });
const lastDraft = (state) => Object.values(state.drafts).at(-1);

test('мозг: утренний план, замена кнопкой, свободный слот выходит по плану', async () => {
  const state = emptyState();
  state.lastAlertCheck = '2026-12-04T05:44:30Z';
  const tg = fakeTg();
  const calls = [];
  await run(ctxFor(new Date('2026-12-04T05:45:00Z'), state, tg, calls));
  assert.equal(state.plan.date, '2026-12-04');
  assert.equal(state.plan.by, 'editor', 'план выбирал редактор-нейросеть');
  assert.ok(calls.some((c) => c.includes('Варианты для 13:00')), 'редактор видел варианты');
  const planMsg = tg.log.find((l) => l.m === 'text' && l.text.includes('План на'));
  assert.ok(planMsg.text.includes('13:00') && planMsg.text.includes('18:00') && planMsg.text.includes('↳'));
  assert.equal(state.subs['2026-12-04'], 1240, 'запомнил число подписчиков');

  const first = chosen(state.plan, 'flex1');
  tg.updates.push(cq(1, 'sw:flex1'));
  state.lastAlertCheck = '2026-12-04T05:49:30Z';
  await run(ctxFor(new Date('2026-12-04T05:50:00Z'), state, tg, calls));
  const second = chosen(state.plan, 'flex1');
  assert.notEqual(second.title, first.title, 'кнопка заменила вариант');
  assert.ok(tg.log.some((l) => l.m === 'editText' && l.text.includes('План на')), 'план у владельца обновился');

  state.slots['2026-12-04:market'] = 'done';
  state.slots['2026-12-04:news'] = 'done';
  state.lastAlertCheck = '2026-12-04T11:04:30Z';
  await run(ctxFor(new Date('2026-12-04T11:05:00Z'), state, tg, calls));
  assert.equal(state.slots['2026-12-04:flex1'], 'done');
  assert.equal(lastDraft(state).rubric, second.rubric, 'вышло то, что стоит в плане');
  assert.equal(state.history.at(-1).rubric, second.rubric);
});

test('викторина: правильный ответ уходит в Telegram, голоса считаются', async () => {
  const now = new Date('2026-12-04T11:05:00Z');
  const state = quietState(emptyState(), '2026-12-04', now);
  state.queue.push({ rubric: 'quiz', source: 'manual' });
  const tg = fakeTg();
  await run(ctxFor(now, state, tg, []));
  const d = lastDraft(state);
  assert.equal(d.kind, 'quiz');
  assert.equal(d.poll.options.length, 4);
  assert.ok(d.poll.explanation.length <= 200);
  assert.ok(tg.log.some((l) => l.m === 'text' && l.text.startsWith('🧩') && l.text.includes('✅')), 'владелец видит правильный ответ');
  tg.updates.push(cq(1, `p:${d.id}`));
  await run(ctxFor(new Date('2026-12-04T11:10:00Z'), state, tg, []));
  const poll = tg.log.find((l) => l.m === 'poll');
  assert.equal(poll.chat, '@kriptafakty');
  assert.equal(poll.options[poll.quiz.correct], d.poll.options[d.poll.correct]);
  const [mid, post] = Object.entries(state.posts)[0];
  assert.equal(post.rubric, 'quiz');
  tg.updates.push({ update_id: 2, poll: { id: post.pollId, total_voter_count: 37, options: [] } });
  await run(ctxFor(new Date('2026-12-04T11:15:00Z'), state, tg, []));
  assert.equal(state.posts[mid].votes, 37);
});

test('реакции в канале записываются к посту', async () => {
  const now = new Date('2026-12-04T11:05:00Z');
  const state = quietState(emptyState(), '2026-12-04', now);
  state.queue.push({ rubric: 'plain', source: 'manual' });
  const tg = fakeTg();
  await run(ctxFor(now, state, tg, []));
  tg.updates.push(cq(1, `p:${lastDraft(state).id}`));
  await run(ctxFor(new Date('2026-12-04T11:10:00Z'), state, tg, []));
  assert.equal(state.channelId, CHANNEL_ID);
  const mid = Number(Object.keys(state.posts)[0]);
  assert.ok(state.posts[mid].hookType, 'запомнили тип заголовка');
  assert.ok(state.posts[mid].ending, 'запомнили концовку');
  tg.updates.push({
    update_id: 2,
    message_reaction_count: { chat: { id: CHANNEL_ID, type: 'channel' }, message_id: mid, date: 1, reactions: [{ type: { type: 'emoji', emoji: '🔥' }, total_count: 12 }, { type: { type: 'emoji', emoji: '👍' }, total_count: 5 }] },
  });
  tg.updates.push({ update_id: 3, message_reaction_count: { chat: { id: -999, type: 'channel' }, message_id: mid, date: 1, reactions: [{ type: { type: 'emoji', emoji: '🔥' }, total_count: 99 }] } });
  await run(ctxFor(new Date('2026-12-04T11:15:00Z'), state, tg, []));
  assert.equal(state.posts[mid].reactions, 17, 'реакции чужого канала не считаются');
});

test('обучение: рубрики с реакциями получают вес выше, слабые — ниже', () => {
  const state = emptyState();
  const now = new Date('2026-12-10T12:00:00Z');
  for (let i = 0; i < 6; i++) {
    state.posts[200 + i] = { rubric: 'slang', at: new Date(now.getTime() - (2 + i) * 864e5).toISOString(), reactions: 60, votes: 0, ending: 'share' };
    state.posts[300 + i] = { rubric: 'week', at: new Date(now.getTime() - (2 + i) * 864e5).toISOString(), reactions: 6, votes: 0, ending: 'punch' };
  }
  state.posts[400] = { rubric: 'slang', at: new Date(now.getTime() - 3600e3).toISOString(), reactions: 0, votes: 0 }; // слишком свежий — не учитываем
  const w = weightsBy(state, 'rubric', now);
  assert.ok(w.slang > 1.2, `словарь выше среднего: ${w.slang}`);
  assert.ok(w.week < 0.8, `неделя ниже среднего: ${w.week}`);
  assert.ok(w.slang <= 1.45 && w.week >= 0.7, 'перекос ограничен');
  assert.deepEqual(weightsBy(emptyState(), 'rubric', now), {}, 'без данных — без перекосов');
});

test('опрос «о чём написать»: через двое суток победитель встаёт в план и выходит с пометкой', async () => {
  const now = new Date('2026-12-04T11:05:00Z');
  const state = quietState(emptyState(), '2026-12-04', now);
  state.queue.push({ rubric: 'vote', source: 'manual' });
  const tg = fakeTg();
  await run(ctxFor(now, state, tg, []));
  const d = lastDraft(state);
  assert.equal(d.kind, 'poll');
  assert.equal(d.poll.options.length, 4);
  assert.ok(d.poll.options.every((o) => o.length <= 100));
  tg.updates.push(cq(1, `p:${d.id}`));
  await run(ctxFor(new Date('2026-12-04T11:10:00Z'), state, tg, []));
  const mid = Number(Object.keys(state.polls)[0]);
  assert.equal(state.polls[mid].kind, 'vote');
  tg.pollResults[mid] = [3, 10, 2, 1];

  // Воскресенье 07:45 — утренний план: опрос закрывается, победитель — обязательный вариант на 13:00
  state.lastAlertCheck = '2026-12-06T05:44:30Z';
  const calls = [];
  await run(ctxFor(new Date('2026-12-06T05:45:00Z'), state, tg, calls, { llmOpts: { editor: { flex1: 'L3', flex2: 'M1' } } }));
  assert.ok(tg.log.some((l) => l.m === 'stopPoll' && l.id === mid));
  assert.equal(state.polls[mid].winner, 1);
  const pick = chosen(state.plan, 'flex1');
  assert.ok(pick.title.startsWith('Выбор подписчиков'), 'редактор не может убрать выбор подписчиков');
  assert.equal(pick.job.chosen, true);

  for (const k of ['market', 'news', 'week']) state.slots[`2026-12-06:${k}`] = 'done';
  state.lastAlertCheck = '2026-12-06T11:04:30Z';
  await run(ctxFor(new Date('2026-12-06T11:05:00Z'), state, tg, calls));
  assert.ok(calls.at(-1).includes('выбрали подписчики'), 'нейросеть знает, что тему выбрали подписчики');
  assert.equal(state.ideas.find((i) => i.type === 'vote').status, 'used');
});

test('прогноз по биткоину: через неделю бот сам подводит итоги ответом на опрос', async () => {
  const sat = new Date('2026-12-05T09:05:00Z');
  const state = quietState(emptyState(), '2026-12-05', sat);
  state.slots['2026-12-05:market'] = 'done';
  state.slots['2026-12-05:news'] = 'done';
  const tg = fakeTg();
  await run(ctxFor(sat, state, tg, []));
  const d = lastDraft(state);
  assert.equal(d.rubric, 'poll');
  assert.match(d.poll.question, /воскресенье, 13 декабря/);
  tg.updates.push(cq(1, `p:${d.id}`));
  await run(ctxFor(new Date('2026-12-05T09:10:00Z'), state, tg, []));
  const mid = Number(Object.keys(state.polls)[0]);
  assert.equal(state.polls[mid].resolveDate, '2026-12-13');
  tg.pollResults[mid] = [5, 20, 9, 4];

  state.lastAlertCheck = '2026-12-13T05:44:30Z';
  await run(ctxFor(new Date('2026-12-13T05:45:00Z'), state, tg, []));
  assert.equal(state.polls[mid].ready, true);
  assert.equal(chosen(state.plan, 'flex1').rubric, 'result');

  for (const k of ['market', 'news', 'week']) state.slots[`2026-12-13:${k}`] = 'done';
  state.lastAlertCheck = '2026-12-13T11:04:30Z';
  const calls = [];
  await run(ctxFor(new Date('2026-12-13T11:05:00Z'), state, tg, calls));
  const r = lastDraft(state);
  assert.equal(r.rubric, 'result');
  assert.equal(r.kind, 'text');
  assert.equal(r.replyTo, mid);
  assert.ok(calls.at(-1).includes('верный вариант'));
  tg.updates.push(cq(2, `p:${r.id}`));
  await run(ctxFor(new Date('2026-12-13T11:10:00Z'), state, tg, []));
  const sent = tg.log.filter((l) => l.m === 'text' && l.chat === '@kriptafakty').at(-1);
  assert.equal(sent.reply.message_id, mid, 'итоги вышли ответом на опрос');
  assert.ok(state.polls[mid].posted);
});

test('что было дальше: ответ на старый пост, если цена заметно ушла', async () => {
  const now = new Date('2026-12-04T11:05:00Z');
  const state = quietState(emptyState(), '2026-12-04', now);
  state.posts[150] = { rubric: 'news', kind: 'post', title: 'SEC одобрила ETF на Solana', at: new Date(now.getTime() - 30 * 3600e3).toISOString(), coin: 'solana', coinSymbol: 'SOL', price: 200, reactions: 4, votes: 0 };
  state.queue.push({ rubric: 'followup', source: 'manual' });
  const tg = fakeTg();
  const calls = [];
  await run(ctxFor(now, state, tg, calls));
  const d = lastDraft(state);
  assert.equal(d.kind, 'text');
  assert.equal(d.replyTo, 150);
  assert.ok(calls[0].includes('+15,8%'), 'цена с момента поста');
  assert.ok(tg.log.some((l) => l.m === 'text' && l.text.includes('↩️ Выйдет ответом')));
  assert.ok(state.followed['150']);
});

test('комментарии: ответ на «что такое …», без повторов, вопросы уходят владельцу', async () => {
  const now = new Date('2026-12-04T11:05:00Z');
  const state = quietState(emptyState(), '2026-12-04', now);
  state.channelId = CHANNEL_ID;
  state.slots['2026-12-04:market'] = 'done';
  state.slots['2026-12-04:news'] = 'done';
  state.slots['2026-12-04:flex1'] = 'done';
  const tg = fakeTg();
  const group = { id: -200, type: 'supergroup' };
  const fwd = { message_id: 500, chat: group, is_automatic_forward: true, sender_chat: { id: CHANNEL_ID, type: 'channel' }, forward_origin: { type: 'channel', chat: { id: CHANNEL_ID }, message_id: 150 } };
  const comment = (id, text) => ({ message_id: id, chat: group, from: { id: 7, first_name: 'Аня' }, text, reply_to_message: { message_id: 500, forward_origin: { type: 'channel', message_id: 150 } } });
  tg.updates.push(
    { update_id: 1, message: fwd },
    { update_id: 2, message: comment(501, 'а что такое памп?') },
    { update_id: 3, message: comment(502, 'Как купить биткоин без паспорта?') },
    { update_id: 4, message: comment(503, 'что такое памп') },
    { update_id: 5, message: comment(504, 'огонь пост 🔥') },
    { update_id: 6, message: { message_id: 9, chat: { id: -777, type: 'supergroup' }, from: { id: 8 }, text: 'что такое рект' } },
  );
  await run(ctxFor(now, state, tg, []));
  assert.equal(state.groupId, -200, 'группа найдена по автопересылке');
  const replies = tg.log.filter((l) => l.m === 'text' && l.chat === -200);
  assert.equal(replies.length, 1, 'одно и то же слово не объясняет дважды за час');
  assert.equal(replies[0].reply.message_id, 501);
  assert.match(replies[0].text, /<b>Памп<\/b>/);
  assert.ok(!tg.log.some((l) => l.chat === -777), 'в чужих группах молчит');
  assert.equal(state.questions.length, 1);
  assert.equal(state.questions[0].postMid, 150);

  // Утро: вопросы приходят владельцу, кнопка ставит ответ в план
  state.lastAlertCheck = '2026-12-05T05:44:30Z';
  await run(ctxFor(new Date('2026-12-05T05:45:00Z'), state, tg, []));
  const dig = tg.log.find((l) => l.m === 'text' && l.chat === 42 && l.text.includes('Вопросы из комментариев'));
  assert.ok(dig);
  const qid = state.questions[0].id;
  assert.equal(dig.kb.inline_keyboard[0][0].callback_data, `qa:${qid}`);
  tg.updates.push(cq(10, `qa:${qid}`));
  state.lastAlertCheck = '2026-12-05T05:49:30Z';
  await run(ctxFor(new Date('2026-12-05T05:50:00Z'), state, tg, []));
  assert.equal(state.ideas[0].type, 'answer');
  state.queue.push({ rubric: 'answer', source: 'manual' });
  await run(ctxFor(new Date('2026-12-05T05:55:00Z'), state, tg, []));
  assert.equal(lastDraft(state).rubric, 'answer');
  assert.equal(state.questions[0].status, 'answered');
});

test('личка бота: слово из словаря или подсказка', async () => {
  const now = new Date('2026-12-04T11:05:00Z');
  const state = quietState(emptyState(), '2026-12-04', now);
  for (const k of ['market', 'news', 'flex1']) state.slots[`2026-12-04:${k}`] = 'done';
  const tg = fakeTg();
  tg.updates.push(
    { update_id: 1, message: { message_id: 1, chat: { id: 7, type: 'private' }, from: { id: 7 }, text: 'рект' } },
    { update_id: 2, message: { message_id: 2, chat: { id: 7, type: 'private' }, from: { id: 7 }, text: 'привет' } },
    { update_id: 3, message: { message_id: 3, chat: { id: 7, type: 'private' }, from: { id: 7 }, text: '/pause' } },
  );
  await run(ctxFor(now, state, tg, []));
  const toUser = tg.log.filter((l) => l.chat === 7);
  assert.match(toUser[0].text, /<b>Рект<\/b>/);
  assert.match(toUser[1].text, /что такое памп/);
  assert.equal(state.settings.paused, false, 'чужой не управляет ботом');
});

test('недельный разбор: цифры, мысли редактора и кнопки с идеями', async () => {
  const now = new Date('2026-12-06T18:35:00Z'); // воскресенье 20:35 Киев
  const state = quietState(emptyState(), '2026-12-06', now);
  for (const k of ['market', 'news', 'week', 'flex1', 'news2', 'flex2']) state.slots[`2026-12-06:${k}`] = 'done';
  state.subs = { '2026-11-29': 1154, '2026-12-06': 1240 };
  const rub = ['slang', 'slang', 'market', 'week', 'why', 'news', 'quiz'];
  rub.forEach((r, i) => {
    state.posts[300 + i] = { rubric: r, title: `Пост ${i}`, at: new Date(now.getTime() - (i + 1) * 20 * 3600e3).toISOString(), reactions: [50, 40, 20, 5, 30, 25, 10][i], votes: r === 'quiz' ? 80 : 0, ending: i % 2 ? 'share' : 'punch' };
  });
  const tg = fakeTg();
  const calls = [];
  await run(ctxFor(now, state, tg, calls));
  const rep = tg.log.find((l) => l.m === 'text' && l.text.includes('Неделя канала'));
  assert.ok(rep, 'разбор пришёл');
  assert.match(rep.text, /1\u00a0240 \(\+86 за неделю\)/);
  assert.match(rep.text, /Мысли редактора/);
  assert.match(rep.text, /t\.me\/kriptafakty\/300/);
  assert.equal(state.reportIdeas.length, 2, 'идея с суммой в долларах отсеяна');
  assert.equal(rep.kb.inline_keyboard[0].length, 2);
  tg.updates.push(cq(1, 'ia:0'));
  await run(ctxFor(new Date('2026-12-06T18:40:00Z'), state, tg, calls));
  assert.equal(state.ideas[0].type, 'idea');
  assert.equal(state.lastReport, '2026-12-06');
  // Второй раз в тот же день не присылает
  assert.equal(tg.log.filter((l) => l.m === 'text' && l.text.includes('Неделя канала')).length, 1);
});

test('лучшее за неделю: ссылки на посты канала без нейросети', async () => {
  const now = new Date('2026-12-06T16:05:00Z');
  const state = quietState(emptyState(), '2026-12-06', now);
  [40, 25, 12].forEach((r, i) => {
    state.posts[600 + i] = { rubric: 'slang', kind: 'post', title: `Пост <${i}>`, at: new Date(now.getTime() - (i + 2) * 864e5).toISOString(), reactions: r, votes: 0 };
  });
  state.queue.push({ rubric: 'best', source: 'manual' });
  const tg = fakeTg();
  const calls = [];
  await run(ctxFor(now, state, tg, calls));
  const d = lastDraft(state);
  assert.equal(d.kind, 'text');
  assert.equal(calls.length, 0, 'без нейросети');
  assert.match(d.html, /🥇 <a href="https:\/\/t\.me\/kriptafakty\/600">Пост &lt;0&gt;<\/a> — 40 реакций/);
});

test('все новые рубрики собираются без ошибок', async () => {
  for (const r of ['slang', 'number', 'ifbought', 'calendar', 'quiz', 'vote', 'idea', 'answer', 'why', 'trending']) {
    const now = new Date('2026-12-07T11:05:00Z');
    const state = quietState(emptyState(), '2026-12-07', now);
    for (const k of ['market', 'news', 'flex1']) state.slots[`2026-12-07:${k}`] = 'done';
    state.ideas.push({ id: 'i1', type: 'idea', title: 'Почему мемкоины живут дольше, чем все ждали', status: 'new', at: now.toISOString() });
    state.questions.push({ id: 'q1', text: 'Можно ли держать крипту на бирже годами?', at: now.toISOString(), status: 'queued' });
    state.queue.push({ rubric: r, source: 'manual' });
    const tg = fakeTg();
    const calls = [];
    await run(ctxFor(now, state, tg, calls));
    assert.ok(!tg.log.some((l) => l.m === 'text' && /⚠️|ℹ️/.test(l.text)), `рубрика ${r} без ошибок: ${tg.log.map((l) => l.text).join(' | ')}`);
    assert.ok(Object.keys(state.drafts).length === 1, `рубрика ${r} дала черновик`);
    if (r === 'calendar') assert.ok(calls[0].includes('Решение ФРС по ставке') && calls[0].includes('21:00'));
    if (r === 'ifbought') assert.ok(calls[0].includes('самая глубокая просадка'));
  }
});

test('переписать словарь: то же слово, новый текст', async () => {
  const now = new Date('2026-12-04T11:05:00Z');
  const state = quietState(emptyState(), '2026-12-04', now);
  state.queue.push({ rubric: 'slang', source: 'manual' });
  const tg = fakeTg();
  await run(ctxFor(now, state, tg, []));
  const d = lastDraft(state);
  tg.updates.push(cq(1, `r:${d.id}`));
  await run(ctxFor(new Date('2026-12-04T11:10:00Z'), state, tg, []));
  const d2 = lastDraft(state);
  assert.notEqual(d2.id, d.id);
  assert.equal(d2.job.termId, d.job.termId);
});
