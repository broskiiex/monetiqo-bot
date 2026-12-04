// Один запуск бота: обработать кнопки и команды, проверить молнии, сделать пост по расписанию.
import {
  dueSlot, kyivNow, todaySlots, toMinutes, isQuiet, PLAN_TIME, MAX_SLOT_ATTEMPTS, DRAFT_TTL_HOURS,
  ALERT_CHECK_EVERY_MIN, ALERTS_PER_DAY, ATH_PER_DAY, KEY_COINS, RUBRIC_NAMES,
} from './config.js';
import {
  marketFacts, heatmapFacts, whyFacts, trendingFacts, weekFacts, detectAlert, alertFacts,
  detectAth, athFacts, topicFacts, pollFacts, newsFacts,
} from './facts.js';
import { rankStories, storyLines } from './news.js';
import { timeOfDayHint } from './prompts.js';
import { PLAIN_TOPICS, SCAM_TOPICS, pickTopic } from './topics.js';
import { writePost, shortenPost, toCaption, fallbackText, pickEnding } from './writer.js';
import { renderCard } from './cards.js';
import { escapeHtml } from './format.js';
import { pruneState } from './state.js';

const MANUAL_RUBRICS = ['market', 'news', 'heatmap', 'why', 'trending', 'plain', 'scam', 'week', 'poll'];
const SHORT_ALWAYS = new Set(['alert', 'ath']);
const SHORT_SOMETIMES = new Set(['market', 'plain', 'why', 'trending']);

export function draftKeyboard(id) {
  return {
    inline_keyboard: [
      [{ text: '✅ Опубликовать', callback_data: `p:${id}` }],
      [
        { text: '🔄 Другой заголовок', callback_data: `h:${id}` },
        { text: '✂️ Короче', callback_data: `s:${id}` },
      ],
      [
        { text: '♻️ Переписать', callback_data: `r:${id}` },
        { text: '🗑 Удалить', callback_data: `d:${id}` },
      ],
    ],
  };
}

const pollKeyboard = (id) => ({
  inline_keyboard: [[{ text: '✅ Опубликовать опрос', callback_data: `p:${id}` }], [{ text: '🗑 Удалить', callback_data: `d:${id}` }]],
});

const doneKeyboard = (text) => ({ inline_keyboard: [[{ text, callback_data: 'noop' }]] });

function autoList(ctx) {
  return ctx.state.settings.auto ?? ctx.cfg.autoPublish;
}

function pickLength(rubric, rnd = Math.random) {
  if (SHORT_ALWAYS.has(rubric)) return 'short';
  if (rubric === 'news') return rnd() < 0.6 ? 'long' : 'normal';
  if (SHORT_SOMETIMES.has(rubric) && rnd() < 0.3) return 'short';
  return 'normal';
}

function counterKey(ctx, name) {
  return `${kyivNow(ctx.now).date}:${name}`;
}

// ——— Данные с кешем на один запуск ———
function makeData(ctx) {
  const memo = {};
  const once = (k, fn) => (memo[k] ??= fn());
  const f = ctx.fetchers;
  return {
    markets: () => once('markets', () => f.markets()),
    extra: () =>
      once('extra', async () => {
        const m = await f.markets();
        const missing = KEY_COINS.filter((id) => !m.some((c) => c.id === id));
        return missing.length ? f.coinsByIds(missing).catch(() => []) : [];
      }),
    global: () => once('global', () => f.global()),
    fng: () => once('fng', () => f.fng()),
    headlines: () => once('headlines', () => f.headlines().catch(() => [])),
    trending: () => once('trending', () => f.trending()),
  };
}

// ——— Сборка контента для рубрики ———
async function buildContent(ctx, rubric, extra = {}) {
  const d = ctx.data;
  const now = ctx.now;
  switch (rubric) {
    case 'market':
      return { ...marketFacts({ markets: await d.markets(), extra: await d.extra(), global: await d.global(), fng: await d.fng(), now }), mode: 'strict' };
    case 'heatmap': {
      const markets = await d.markets();
      const stories = rankStories({ headlines: await d.headlines(), markets, now }).slice(0, 3);
      return { ...heatmapFacts({ markets, now }), news: stories.flatMap((st) => storyLines(st, 2)), mode: 'strict' };
    }
    case 'news': {
      const markets = await d.markets();
      const [story] = rankStories({ headlines: await d.headlines(), markets, used: ctx.state.newsUsed, now });
      if (!story) throw new Error('нет свежих новостей, которые ещё не разбирали');
      return { ...newsFacts({ story, now }), mode: 'strict' };
    }
    case 'why':
      return { ...whyFacts({ markets: await d.markets(), headlines: await d.headlines(), recentMovers: ctx.state.recentMovers, now }), mode: 'strict' };
    case 'trending':
      return { ...trendingFacts({ trending: await d.trending(), headlines: await d.headlines(), now }), mode: 'strict' };
    case 'week':
      return { ...weekFacts({ markets: await d.markets(), fng: await d.fng(), now }), mode: 'strict' };
    case 'plain':
    case 'scam': {
      const list = rubric === 'plain' ? PLAIN_TOPICS : SCAM_TOPICS;
      const pick = pickTopic(list, ctx.state.used[rubric]);
      const built = topicFacts({ topic: pick.topic, rubric, now });
      return { ...built, mode: 'evergreen', meta: { topic: { rubric, idx: pick.idx, reset: pick.reset } } };
    }
    case 'alert':
      return { ...alertFacts({ coin: extra.coin, markets: await d.markets(), now }), mode: 'strict' };
    case 'ath':
      return { ...athFacts({ coin: extra.coin, now }), mode: 'strict' };
    case 'poll':
      return { ...pollFacts({ markets: await d.markets() }), kind: 'poll' };
    default:
      throw new Error(`Неизвестная рубрика: ${rubric}`);
  }
}

function applyMeta(state, meta = {}) {
  if (meta.mover) state.recentMovers.push(meta.mover);
  if (meta.topic) {
    const { rubric, idx, reset } = meta.topic;
    if (reset) state.used[rubric] = [];
    state.used[rubric].push(idx);
  }
  if (meta.alert) state.alerts[meta.alert.id] = meta.alert.at;
  if (meta.ath) state.ath[meta.ath.id] = meta.ath.at;
  if (meta.story) state.newsUsed = [...(state.newsUsed || []), meta.story];
}

function markSlot(state, job, status) {
  if (job.slotKey) state.slots[job.slotKey] = status;
}

const brand = (cfg) => ({ title: cfg.channelTitle, handle: cfg.channelHandle });

// ——— Создать пост: черновик владельцу или сразу в канал ———
export async function produce(ctx, job) {
  const { state, cfg, tg, log } = ctx;
  const rubric = job.rubric;
  const name = RUBRIC_NAMES[rubric] || rubric;
  try {
    const built = await buildContent(ctx, rubric, job);
    const auto = autoList(ctx).includes(rubric) && job.source !== 'manual' && job.source !== 'redo';
    const silent = isQuiet(ctx.now);

    if (built.kind === 'poll') {
      const id = String(state.nextId++);
      const { question, options } = built.poll;
      if (auto) {
        await tg.sendPoll(cfg.channel, question, options, { silent });
        await tg.sendText(cfg.ownerId, `🗳 Опубликовал опрос: ${escapeHtml(question)}`);
      } else {
        const msg = await tg.sendText(
          cfg.ownerId,
          `🗳 <b>${escapeHtml(name)}</b>\n\n${escapeHtml(question)}\n${options.map((o) => `• ${escapeHtml(o)}`).join('\n')}`,
          { reply_markup: pollKeyboard(id) },
        );
        state.drafts[id] = { id, rubric, kind: 'poll', poll: built.poll, ownerMessageId: msg.message_id, status: 'pending', createdAt: ctx.now.toISOString() };
      }
      markSlot(state, job, 'done');
      return true;
    }

    const length = job.length || pickLength(rubric, ctx.random);
    const ending = pickEnding(rubric, state.lastEndings, ctx.random);
    const k = kyivNow(ctx.now);
    let text;
    try {
      text = await writePost({
        llm: ctx.llm, rubric, length, ending, facts: built.facts, mode: built.mode,
        newsAboutCoin: built.newsAboutCoin, otherNews: built.otherNews, news: built.news,
        timeHint: timeOfDayHint(k.hour, k.weekday),
      });
    } catch (e) {
      const fb = fallbackText(rubric, built.facts);
      if (!fb) throw e;
      log(`Нейросеть не справилась (${e.message}), беру запасной текст`);
      text = { ...fb, original: '', allowed: [], ending: 'punch' };
    }
    if (built.card.needsTitle) built.card.data.title = text.cardTitle || text.hooks[0];
    const png = await renderCard(built.card, brand(cfg));
    const hook = text.hooks[0];
    const caption = toCaption(hook, text.body);

    if (auto) {
      await tg.sendPhotoBuffer(cfg.channel, png, { caption, silent });
      await tg.sendText(cfg.ownerId, `${rubric === 'alert' ? '⚡' : '📢'} Опубликовал «${escapeHtml(name)}»: ${escapeHtml(hook)}`, { disable_notification: true });
    } else {
      const id = String(state.nextId++);
      const msg = await tg.sendPhotoBuffer(cfg.ownerId, png, { caption, replyMarkup: draftKeyboard(id) });
      state.drafts[id] = {
        id,
        rubric,
        kind: 'post',
        hooks: text.hooks,
        hookIdx: 0,
        body: text.body,
        original: text.original,
        allowed: text.allowed,
        mode: built.mode,
        ending: text.ending,
        photoFileId: msg.photo.at(-1).file_id,
        ownerMessageId: msg.message_id,
        status: 'pending',
        createdAt: ctx.now.toISOString(),
      };
    }
    applyMeta(state, built.meta);
    state.lastEndings = [...(state.lastEndings || []), text.ending].slice(-5);
    markSlot(state, job, 'done');
    if (rubric === 'alert' || rubric === 'ath') state.counters[counterKey(ctx, rubric)] = (state.counters[counterKey(ctx, rubric)] || 0) + 1;
    return true;
  } catch (e) {
    log(`Ошибка рубрики ${rubric}: ${e.stack || e.message}`);
    if (job.coin) (rubric === 'ath' ? state.ath : state.alerts)[job.coin.id] = ctx.now.toISOString();
    const key = job.slotKey || `${kyivNow(ctx.now).date}:${rubric}:${job.source}`;
    state.attempts[key] = (state.attempts[key] || 0) + 1;
    const final = job.source !== 'schedule' || state.attempts[key] >= MAX_SLOT_ATTEMPTS;
    if (final) {
      markSlot(state, job, 'failed');
      if (rubric !== 'alert' && rubric !== 'ath') {
        await tg.sendText(cfg.ownerId, `⚠️ Не получилось сделать «${escapeHtml(name)}»: ${escapeHtml(e.message).slice(0, 300)}\n\nПопробуй позже командой /post ${rubric}`).catch(() => null);
      }
    }
    return false;
  }
}

// ——— Кнопки и команды владельца ———
const HELP = `<b>Пульт бота «Крипто Факты»</b>

/post market — рынок за ночь
/post news — разбор главной новости
/post heatmap — итоги дня
/post why — почему это случилось
/post trending — что сейчас ищут
/post plain — простыми словами
/post scam — как разводят
/post week — неделя в цифрах
/post poll — опрос недели

/status — что сейчас происходит
/plan — план на сегодня
/pause и /resume — остановить и запустить расписание
/auto market on — публиковать рубрику без утверждения (off — вернуть утверждение)
/alerts on или off — молнии и рекорды

Кнопки под черновиком срабатывают в течение ~5 минут.`;

function planText(ctx) {
  const auto = autoList(ctx);
  const lines = todaySlots(ctx.now).map((s) => `${s.time} — ${RUBRIC_NAMES[s.rubric]}${auto.includes(s.rubric) ? ' (сам)' : ''}`);
  const alerts = ctx.state.settings.alerts ? 'включены' : 'выключены';
  return `☀️ <b>План на сегодня</b>\n\n${lines.join('\n')}\n\nМолнии и рекорды: ${alerts}${auto.includes('alert') ? ', публикуются сами' : ''}.${ctx.state.settings.paused ? '\n\n⏸ Расписание на паузе — /resume' : ''}`;
}

async function handleCommand(ctx, text) {
  const { tg, cfg, state } = ctx;
  const [cmdRaw, ...args] = text.trim().split(/\s+/);
  const cmd = cmdRaw.toLowerCase().replace(/@.*$/, '');
  const reply = (t) => tg.sendText(cfg.ownerId, t);
  switch (cmd) {
    case '/start':
    case '/help':
      return reply(HELP);
    case '/post': {
      const r = (args[0] || '').toLowerCase();
      if (!MANUAL_RUBRICS.includes(r)) return reply(`Укажи рубрику: ${MANUAL_RUBRICS.join(', ')}`);
      state.queue.push({ rubric: r, source: 'manual' });
      return reply(`Ок, делаю «${RUBRIC_NAMES[r]}» — пришлю черновик в течение нескольких минут.`);
    }
    case '/pause':
      state.settings.paused = true;
      return reply('⏸ Расписание и молнии на паузе. /post работает. Вернуть — /resume');
    case '/resume':
      state.settings.paused = false;
      return reply('▶️ Расписание снова работает.');
    case '/alerts': {
      const on = (args[0] || '').toLowerCase() !== 'off';
      state.settings.alerts = on;
      return reply(on ? '⚡ Молнии и рекорды включены.' : 'Молнии и рекорды выключены.');
    }
    case '/auto': {
      const r = (args[0] || '').toLowerCase();
      const on = (args[1] || 'on').toLowerCase() !== 'off';
      const valid = [...MANUAL_RUBRICS, 'alert', 'ath'];
      if (!valid.includes(r)) return reply(`Пример: /auto market on. Рубрики: ${valid.join(', ')}`);
      const set = new Set(autoList(ctx));
      if (on) set.add(r);
      else set.delete(r);
      state.settings.auto = [...set];
      return reply(on ? `«${RUBRIC_NAMES[r]}» теперь публикуется сама.` : `«${RUBRIC_NAMES[r]}» снова приходит тебе на утверждение.`);
    }
    case '/plan':
      return reply(planText(ctx));
    case '/status': {
      const pending = Object.values(state.drafts).filter((d) => d.status === 'pending').length;
      const today = kyivNow(ctx.now).date;
      const done = Object.entries(state.slots).filter(([k, v]) => k.startsWith(today) && v === 'done').length;
      return reply(
        `<b>Статус</b>\nРасписание: ${state.settings.paused ? 'на паузе' : 'работает'}\nСегодня сделано постов: ${done}\nЖдут утверждения: ${pending}\nСами публикуются: ${autoList(ctx).map((r) => RUBRIC_NAMES[r]).join(', ') || 'ничего'}`,
      );
    }
    default:
      return reply('Не понял команду. /help — список команд.');
  }
}

async function handleCallback(ctx, cq) {
  const { tg, cfg, state } = ctx;
  const [action, id] = String(cq.data || '').split(':');
  if (action === 'noop') return tg.answer(cq.id);
  const draft = state.drafts[id];
  const chat = cfg.ownerId;
  if (!draft || draft.status !== 'pending') {
    await tg.answer(cq.id, 'Этот черновик уже обработан');
    return;
  }
  const silent = isQuiet(ctx.now);
  if (action === 'p') {
    if (draft.kind === 'poll') {
      await tg.sendPoll(cfg.channel, draft.poll.question, draft.poll.options, { silent });
    } else {
      const caption = toCaption(draft.hooks[draft.hookIdx], draft.body);
      await tg.sendPhotoId(cfg.channel, draft.photoFileId, { caption, silent });
    }
    draft.status = 'published';
    await tg.answer(cq.id, 'Опубликовано');
    await tg.editMarkup(chat, draft.ownerMessageId, doneKeyboard('✅ Опубликовано')).catch(() => null);
  } else if (action === 'd') {
    draft.status = 'deleted';
    await tg.answer(cq.id, 'Удалено');
    await tg.editMarkup(chat, draft.ownerMessageId, doneKeyboard('🗑 Удалён')).catch(() => null);
  } else if (action === 'h' && draft.kind === 'post') {
    if (draft.hooks.length < 2) {
      await tg.answer(cq.id, 'Других заголовков нет — нажми «Переписать»');
      return;
    }
    draft.hookIdx = (draft.hookIdx + 1) % draft.hooks.length;
    await tg.editCaption(chat, draft.ownerMessageId, toCaption(draft.hooks[draft.hookIdx], draft.body), draftKeyboard(id));
    await tg.answer(cq.id, `Заголовок ${draft.hookIdx + 1} из ${draft.hooks.length}`);
  } else if (action === 's' && draft.kind === 'post') {
    try {
      const res = await shortenPost({ llm: ctx.llm, original: draft.original, hook: draft.hooks[draft.hookIdx], body: draft.body, allowed: draft.allowed, mode: draft.mode, ending: draft.ending });
      draft.body = res.body;
      draft.hooks = res.hooks;
      draft.hookIdx = 0;
      await tg.editCaption(chat, draft.ownerMessageId, toCaption(draft.hooks[0], draft.body), draftKeyboard(id));
      await tg.answer(cq.id, 'Сократил');
    } catch (e) {
      ctx.log(`Не удалось сократить: ${e.message}`);
      await tg.sendText(chat, 'Не получилось сократить этот пост — попробуй «Переписать».');
    }
  } else if (action === 'r') {
    draft.status = 'replaced';
    state.queue.unshift({ rubric: draft.rubric, source: 'redo', length: 'normal' });
    await tg.answer(cq.id, 'Переписываю');
    await tg.editMarkup(chat, draft.ownerMessageId, doneKeyboard('♻️ Заменён новым вариантом')).catch(() => null);
  }
}

async function handleUpdates(ctx) {
  const { tg, cfg, state } = ctx;
  const updates = await tg.getUpdates(state.offset);
  for (const u of updates) {
    state.offset = u.update_id + 1;
    try {
      if (u.callback_query) {
        if (u.callback_query.from?.id !== cfg.ownerId) continue;
        await handleCallback(ctx, u.callback_query);
      } else if (u.message?.text) {
        if (u.message.from?.id !== cfg.ownerId || u.message.chat?.type !== 'private') continue;
        await handleCommand(ctx, u.message.text);
      }
    } catch (e) {
      ctx.log(`Ошибка обработки обновления: ${e.message}`);
    }
  }
}

async function maybePlan(ctx) {
  const now = kyivNow(ctx.now);
  if (ctx.state.lastPlanDate === now.date) return;
  const start = toMinutes(PLAN_TIME);
  if (now.minutes < start || now.minutes > start + 180) return;
  ctx.state.lastPlanDate = now.date;
  await ctx.tg.sendText(ctx.cfg.ownerId, planText(ctx), { disable_notification: true }).catch(() => null);
}

async function maybeAlerts(ctx) {
  const { state } = ctx;
  if (!state.settings.alerts || state.settings.paused) return false;
  if (state.lastAlertCheck && ctx.now.getTime() - Date.parse(state.lastAlertCheck) < (ALERT_CHECK_EVERY_MIN - 1) * 60e3) return false;
  state.lastAlertCheck = ctx.now.toISOString();
  const markets = await ctx.data.markets();
  if ((state.counters[counterKey(ctx, 'alert')] || 0) < ALERTS_PER_DAY) {
    const coin = detectAlert(markets, state.alerts, ctx.now);
    if (coin) return produce(ctx, { rubric: 'alert', source: 'alert', coin });
  }
  if ((state.counters[counterKey(ctx, 'ath')] || 0) < ATH_PER_DAY) {
    const coin = detectAth(markets, state.ath, ctx.now);
    if (coin) return produce(ctx, { rubric: 'ath', source: 'ath', coin });
  }
  return false;
}

function expireDrafts(ctx) {
  for (const d of Object.values(ctx.state.drafts)) {
    if (d.status !== 'pending') continue;
    if (ctx.now.getTime() - Date.parse(d.createdAt) > DRAFT_TTL_HOURS * 3600e3) {
      d.status = 'expired';
      ctx.tg.editMarkup(ctx.cfg.ownerId, d.ownerMessageId, doneKeyboard('⌛ Устарел')).catch(() => null);
    }
  }
}

export async function run(deps) {
  const ctx = { random: Math.random, log: console.log, ...deps };
  ctx.data = makeData(ctx);
  const { state } = ctx;

  await handleUpdates(ctx);
  await maybePlan(ctx);

  // Сначала то, что владелец попросил кнопкой или командой
  let job = state.queue.shift();
  if (job) {
    await produce(ctx, job);
  } else {
    let didAlert = false;
    try {
      didAlert = await maybeAlerts(ctx);
    } catch (e) {
      ctx.log(`Проверка молний не удалась: ${e.message}`);
    }
    if (!didAlert && !state.settings.paused) {
      job = dueSlot(state, ctx.now);
      if (job) await produce(ctx, job);
    }
  }
  expireDrafts(ctx);
  pruneState(state, ctx.now);
  return state;
}
