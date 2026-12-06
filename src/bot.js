// Один запуск бота: обработать кнопки, команды, комментарии и реакции, проверить молнии,
// сделать пост по расписанию (свободные слоты заполняет «мозг»).
import {
  dueSlot, kyivNow, isQuiet, MAX_SLOT_ATTEMPTS, DRAFT_TTL_HOURS, ALERT_CHECK_EVERY_MIN, ALERTS_PER_DAY, MOVES_PER_DAY, MOVE_GAP_H, ALERT_COIN_COOLDOWN_H, AUTO_DELAY_MIN, ATH_PER_DAY,
  KEY_COINS, RUBRIC_NAMES, TEXT_SHARE,
} from './config.js';
import { detectAlert, detectAth, detectMarketMove } from './facts.js';
import { marketContext } from './facts-live.js';
import { buildContent, applyMeta, SkipError } from './content.js';
import { timeOfDayHint, CHOSEN_NOTE } from './prompts.js';
import { writePost, fallbackText, pickEnding } from './writer.js';
import { renderCard, LAYOUTS } from './cards.js';
import { escapeHtml } from './format.js';
import { pruneState } from './state.js';
import { applyReactionCount, applyPollUpdate, weightsBy } from './stats.js';
import { makePlan, chosen, nextOption } from './brain.js';
import { handleGroupMessage, handleDm } from './community.js';
import { sendPreview, publish, doneKeyboard, quotesOf, keyboardOf } from './drafts.js';
import { handleCommand, handleCallback, maybeMorning, maybeWeekly, autoList, handleDraftReply } from './owner.js';

export { draftKeyboard } from './drafts.js';
import { preflight, qaNote, serializePeriods, PublishBlocked, PRICE_RUBRICS, forceKeyboard } from './verify.js';

// Длина поста по рубрике. Обычные новости и молнии — коротко: ленту листают, длинное не читают.
// Длинно — только разборы, где без объяснений никак: «По графику», «Простыми словами», ответы и идеи.
const LENGTH_PLAN = {
  default: { short: 30, normal: 70 },
  alert: { short: 100 },
  ath: { short: 100 },
  followup: { short: 100 },
  result: { short: 100 },
  news: { short: 70, normal: 30 },
  sequel: { short: 75, normal: 25 },
  why: { short: 55, normal: 45 },
  trending: { short: 70, normal: 30 },
  number: { short: 50, normal: 50 },
  ifbought: { short: 50, normal: 50 },
  market: { short: 40, normal: 60 },
  heatmap: { normal: 100 },
  calendar: { normal: 100 },
  chart: { long: 100 },
  asset: { normal: 40, long: 60 },
  onchain: { short: 30, normal: 70 },
  plain: { normal: 60, long: 40 },
  scam: { normal: 60, long: 40 },
  answer: { normal: 50, long: 50 },
  idea: { normal: 50, long: 50 },
};
const BUMP = { short: 'normal', normal: 'long', long: 'long' };

export function pickLength(rubric, rnd = Math.random, { withTa = false } = {}) {
  const plan = LENGTH_PLAN[rubric] || LENGTH_PLAN.default;
  const total = Object.values(plan).reduce((a, b) => a + b, 0);
  let r = rnd() * total;
  let len = 'normal';
  for (const [k, w] of Object.entries(plan)) {
    if ((r -= w) < 0) {
      len = k;
      break;
    }
  }
  // блок «📐 По графику» занимает место — даём на ступень больше, но не больше «длинного»
  return withTa && rubric !== 'chart' ? BUMP[len] : len;
}

function counterKey(ctx, name) {
  return `${kyivNow(ctx.now).date}:${name}`;
}

// ——— Данные с кешем на один запуск ———
function makeData(ctx) {
  const memo = {};
  const once = (k, fn) => (memo[k] ??= fn());
  const f = ctx.fetchers;
  const data = {
    markets: () => once('markets', () => f.markets()),
    extra: () =>
      once('extra', async () => {
        const m = await f.markets();
        const missing = KEY_COINS.filter((id) => !m.some((c) => c.id === id));
        return missing.length ? f.coinsByIds(missing).catch(() => []) : [];
      }),
    coinsByIds: (ids) => f.coinsByIds(ids),
    global: () => once('global', () => f.global()),
    fng: () => once('fng', () => f.fng()),
    headlines: () => once('headlines', () => f.headlines().catch(() => [])),
    trending: () => once('trending', () => f.trending()),
    chart: (id) => once(`chart:${id}`, () => f.chart(id)),
    hourly: (id) => once(`hourly:${id}`, () => (f.hourly ? f.hourly(id) : Promise.reject(new Error('нет почасовых данных')))),
    chain: () => once('chain', () => (f.chain ? f.chain() : Promise.reject(new Error('нет источника')))),
    onchain: () => once('onchain', () => (f.onchain ? f.onchain() : Promise.reject(new Error('нет источника')))),
    photo: (queries, used) => (f.photo ? f.photo(queries, used) : Promise.resolve(null)),
  };
  data.mc = () =>
    once('mc', async () =>
      marketContext({
        markets: await data.markets(),
        global: await data.global().catch(() => null),
        fng: await data.fng().catch(() => null),
        headlines: await data.headlines(),
        chain: await data.chain().catch(() => null),
        now: ctx.now,
      }),
    );
  return data;
}

// Последние посты канала по времени
export function recentPosts(state, n = 5) {
  return Object.values(state.posts || {})
    .filter((p) => p.at)
    .sort((a, b) => String(a.at).localeCompare(String(b.at)))
    .slice(-n);
}

function nextLayout(state, type, rnd = Math.random) {
  const n = LAYOUTS[type] || 1;
  if (n < 2) return 0;
  state.layouts = state.layouts || {};
  let v = Math.floor(rnd() * n);
  if (v === state.layouts[type]) v = (v + 1) % n;
  state.layouts[type] = v;
  return v;
}

export const brand = (cfg) => ({ title: cfg.channelTitle, handle: cfg.channelHandle });

function markSlot(state, job, status) {
  if (job.slotKey) state.slots[job.slotKey] = status;
}

// Пост с картинкой или просто текстом. Владелец может закрепить выбор кнопкой (job.picture) или командой /pics.
// Чтобы лента не была сплошь из картинок: после трёх картинок подряд — текст, после двух текстов подряд — картинка.
export function wantsText(state, rubric, job, rnd = Math.random) {
  if (job.picture === true) return false;
  if (job.picture === false) return true;
  if (!(rubric in TEXT_SHARE)) return false;
  const pics = state.settings?.pics;
  const share = pics == null ? TEXT_SHARE[rubric] : 1 - pics / 100;
  if (share <= 0) return false;
  if (share >= 1) return true;
  const recent = Object.values(state.posts || {})
    .filter((p) => p.kind === 'post' || p.kind === 'text')
    .sort((a, b) => String(a.at).localeCompare(String(b.at)))
    .slice(-3)
    .map((p) => p.kind);
  if (recent.length === 3 && recent.every((k) => k === 'post')) return true;
  if (recent.slice(-2).length === 2 && recent.slice(-2).every((k) => k === 'text')) return false;
  return rnd() < share;
}

const TEXT_NOTE = 'Этот пост выйдет без картинки, просто текстом. Не упоминай картинку, плитки или карточку. Главные цены будут строчками над текстом, так что не перечисляй их все подряд.';

// В черновике храним только то, что нужно, чтобы переписать пост на ту же тему
function slimJob(job) {
  const { coin, slotKey, source, flexSlot, ...rest } = job;
  return coin ? { ...rest, coinId: coin.id } : rest;
}

// ——— Создать пост: черновик владельцу или сразу в канал ———
export async function produce(ctx, job) {
  const { state, cfg, tg, log, now } = ctx;
  let rubric = job.rubric;
  let name = RUBRIC_NAMES[rubric] || rubric;
  try {
    const textOnly = wantsText(state, rubric, job, ctx.random);
    const built = await buildContent(ctx, { ...job, textOnly });
    // Композиция картинки: те же цвета и шрифты, но не та же раскладка, что в прошлый раз
    if (built.card) built.card.variant = nextLayout(state, built.card.type, ctx.random);
    // Сборщик может решить иначе: например, вместо новой новости — продолжение старой истории
    if (built.rubric && built.rubric !== rubric) {
      rubric = built.rubric;
      name = RUBRIC_NAMES[rubric] || rubric;
    }
    const auto = autoList(ctx).includes(rubric) && job.source !== 'manual' && job.source !== 'redo';
    let kind = built.kind || (built.card ? 'post' : 'text');
    // Текстовый пост: картинку не рисуем, но описание карточки храним — вдруг владелец захочет её вернуть
    let cardSpec = null;
    if (kind === 'post' && (textOnly || built.preferText)) {
      kind = 'text';
      const { photo, ...rest } = built.card;
      cardSpec = rest;
    }
    const draft = {
      id: String(state.nextId++),
      rubric,
      kind,
      job: slimJob(job),
      track: built.track || null,
      memory: built.memory || null,
      sources: built.sources?.length ? built.sources : null,
      newsAt: built.newsAt || null,
      // какие проценты к каким периодам относятся — для проверки перед публикацией
      pct: built.facts ? serializePeriods(built.facts) : null,
      replyTo: built.replyTo || null,
      title: built.title || name,
      status: 'pending',
      createdAt: now.toISOString(),
    };
    // «♻️ Переписать» у продолжения должно снова делать продолжение того же поста
    if (built.rubric === 'sequel') draft.job = { ...draft.job, rubric: 'sequel', postMid: String(built.replyTo) };
    let png = null;
    if (kind === 'poll' || kind === 'quiz') {
      draft.poll = built.poll;
      draft.pollMeta = built.pollMeta || null;
    } else if (built.html) {
      Object.assign(draft, { html: built.html, hooks: [built.hook], hookTypes: [null], hookIdx: 0 });
    } else {
      const ending = pickEnding(rubric, state.lastEndings, ctx.random, weightsBy(state, 'ending', now));
      const k = kyivNow(now);
      let text;
      try {
        text = await writePost({
          llm: ctx.llm,
          rubric,
          // с блоком «По графику» нужен запас по длине
          length: job.length || pickLength(rubric, ctx.random, { withTa: Object.keys(built.facts || {}).some((k) => k.startsWith('тех. картина')) }),
          ending,
          facts: built.facts,
          mode: built.mode,
          newsAboutCoin: built.newsAboutCoin,
          otherNews: built.otherNews,
          news: built.news,
          timeHint: timeOfDayHint(k.hour, k.weekday),
          note: [job.chosen ? CHOSEN_NOTE : '', cardSpec ? TEXT_NOTE : ''].filter(Boolean).join('\n'),
          exempt: built.exempt || [],
          rnd: ctx.random,
          learnedHooks: weightsBy(state, 'hookType', now),
          recentHooks: recentPosts(state, 5).map((p) => p.title).filter(Boolean),
        });
      } catch (e) {
        const fb = fallbackText(rubric, built.facts);
        if (!fb) throw e;
        log(`Нейросеть не справилась (${e.message}), беру запасной текст`);
        text = { ...fb, hookTypes: [null], original: '', allowed: [], ending: 'punch', exempt: [] };
      }
      if (built.card?.needsTitle) built.card.data.title = text.cardTitle || text.hooks[0];
      if (cardSpec) draft.cardSpec = cardSpec;
      // Строчки с ценами нужны только текстовому посту, но храним всегда — на случай «📝 Без картинки»
      if (built.card) draft.quotes = quotesOf(cardSpec || built.card);
      Object.assign(draft, {
        hooks: text.hooks,
        hookTypes: text.hookTypes || [],
        hookIdx: 0,
        body: text.body,
        original: text.original,
        allowed: text.allowed,
        mode: built.mode,
        ending: text.ending,
        exempt: text.exempt || [],
      });
      state.lastEndings = [...(state.lastEndings || []), text.ending].slice(-5);
      if (built.card && kind === 'post') png = await renderCard(built.card, brand(cfg));
    }

    // Посты с ценами без отслеживаемой монеты сверяем по биткоину
    if (!draft.track && PRICE_RUBRICS.has(rubric)) {
      const btc = (await ctx.data.markets().catch(() => null))?.find((c) => c.id === 'bitcoin');
      if (btc) draft.priceCheck = { coinId: 'bitcoin', symbol: 'BTC', price: btc.current_price };
    }
    // Проверка достоверности: периоды, картинка ↔ текст, источники, второй источник цены
    const qa = draft.body ? await preflight(ctx, draft, { stage: 'draft', facts: built.facts, card: built.card }) : null;
    if (qa) draft.qa = qa;
    const blocked = Boolean(qa?.critical.length);
    if (blocked) log(`Проверка не пройдена (${rubric}): ${qa.critical.join('; ')}`);

    if (auto && !blocked) {
      await publish(ctx, draft, png, { checked: qa });
      draft.status = 'published';
      const head = draft.poll ? draft.poll.question : draft.hooks[0];
      await tg.sendText(cfg.ownerId, `${rubric === 'alert' ? '⚡' : '📢'} Опубликовал «${escapeHtml(name)}»: ${escapeHtml(head)}`, { disable_notification: true });
    } else {
      // Черновик по расписанию выйдет сам через AUTO_DELAY_MIN минут, если владелец не вмешается.
      // Что попросил сам владелец (/post), сам и публикует.
      const delay = state.settings.delay ?? 0;
      if (delay > 0 && job.source !== 'manual' && !blocked) draft.autoAt = new Date(now.getTime() + delay * 60e3).toISOString();
      await sendPreview(ctx, draft, png);
      state.drafts[draft.id] = draft;
    }
    applyMeta(state, built.meta, now);
    state.history.push({ rubric, at: now.toISOString(), title: String(draft.title).slice(0, 120) });
    markSlot(state, job, 'done');
    if (rubric === 'alert' || rubric === 'ath') {
      const key = counterKey(ctx, job.move ? 'move' : rubric);
      state.counters[key] = (state.counters[key] || 0) + 1;
    }
    return true;
  } catch (e) {
    const skip = e instanceof SkipError;
    log(`${skip ? 'Пропуск' : 'Ошибка'} рубрики ${rubric}: ${skip ? e.message : e.stack || e.message}`);
    // Последние ошибки — в state.json, чтобы их было видно и без логов GitHub
    state.errors = [...(state.errors || []), { at: now.toISOString(), rubric, source: job.source, msg: String(e.message).slice(0, 600) }].slice(-15);
    // Не получилось — пробуем снова минут через 20, а не через 6 часов
    if (job.coin && !job.move) {
      const retry = new Date(now.getTime() - (rubric === 'ath' ? 24 : ALERT_COIN_COOLDOWN_H) * 3600e3 + 20 * 60e3);
      (rubric === 'ath' ? state.ath : state.alerts)[job.coin.id] = retry.toISOString();
    }
    // Свободный слот: в следующий запуск пробуем следующий вариант из плана
    if (job.flexSlot && state.plan) nextOption(state.plan, job.flexSlot);
    const key = job.slotKey || `${kyivNow(now).date}:${rubric}:${job.source}`;
    state.attempts[key] = (state.attempts[key] || 0) + 1;
    const final = job.source !== 'schedule' || state.attempts[key] >= MAX_SLOT_ATTEMPTS;
    if (final) {
      markSlot(state, job, 'failed');
      if (rubric !== 'alert' && rubric !== 'ath') {
        const msg = skip ? `ℹ️ «${escapeHtml(name)}»: ${escapeHtml(e.message)}` : `⚠️ Не получилось сделать «${escapeHtml(name)}»: ${escapeHtml(e.message).slice(0, 300)}\n\nПопробуй позже командой /post ${rubric}`;
        await tg.sendText(cfg.ownerId, msg).catch(() => null);
      }
    }
    return false;
  }
}

// Свободный слот → конкретная рубрика из утреннего плана
async function resolveFlex(ctx, job) {
  const { state, now } = ctx;
  if (!state.plan || state.plan.date !== kyivNow(now).date) {
    try {
      await makePlan(ctx);
    } catch (e) {
      ctx.log(`План не собрался: ${e.message}`);
      return { rubric: job.group === 'learn' ? 'plain' : 'number', slotKey: job.slotKey, source: 'schedule' };
    }
  }
  const opt = chosen(state.plan, job.flex);
  if (!opt) return { rubric: job.group === 'learn' ? 'plain' : 'number', slotKey: job.slotKey, source: 'schedule' };
  return { ...opt.job, slotKey: job.slotKey, source: 'schedule', flexSlot: job.flex };
}

// ——— Входящие обновления ———
async function handleUpdates(ctx) {
  const { tg, cfg, state } = ctx;
  const updates = await tg.getUpdates(state.offset);
  for (const u of updates) {
    state.offset = u.update_id + 1;
    try {
      if (u.callback_query) {
        if (u.callback_query.from?.id !== cfg.ownerId) continue;
        await handleCallback(ctx, u.callback_query);
      } else if (u.message) {
        const m = u.message;
        if (m.chat?.type === 'private') {
          if (m.from?.id === cfg.ownerId) {
            if (String(m.text || '').startsWith('/')) await handleCommand(ctx, m.text);
            else if (m.text && !(await handleDraftReply(ctx, m))) await handleDm(ctx, m);
          } else if (m.text && state.settings.replies !== false) {
            await handleDm(ctx, m);
          }
        } else if (m.chat?.type === 'group' || m.chat?.type === 'supergroup') {
          await handleGroupMessage(ctx, m);
        }
      } else if (u.message_reaction_count) {
        applyReactionCount(state, cfg, u.message_reaction_count, ctx.now);
      } else if (u.poll) {
        applyPollUpdate(state, u.poll);
      }
    } catch (e) {
      ctx.log(`Ошибка обработки обновления: ${e.message}`);
    }
  }
}

async function maybeAlerts(ctx) {
  const { state } = ctx;
  if (!state.settings.alerts || state.settings.paused) return false;
  if (state.lastAlertCheck && ctx.now.getTime() - Date.parse(state.lastAlertCheck) < (ALERT_CHECK_EVERY_MIN - 1) * 60e3) return false;
  state.lastAlertCheck = ctx.now.toISOString();
  const markets = await ctx.data.markets();
  // Сначала биткоин и эфир: их большое движение — главная новость, у неё свой лимит
  const lastMoveAt = Math.max(0, ...Object.values(state.moves || {}).map((m) => Date.parse(m.at) || 0));
  if ((state.counters[counterKey(ctx, 'move')] || 0) < MOVES_PER_DAY && ctx.now.getTime() - lastMoveAt > MOVE_GAP_H * 3600e3) {
    const move = detectMarketMove(markets, state.moves || {}, ctx.now);
    if (move) return produce(ctx, { rubric: 'alert', source: 'alert', coin: move.coin, move });
  }
  if ((state.counters[counterKey(ctx, 'alert')] || 0) < ALERTS_PER_DAY) {
    const coin = detectAlert(markets, state.alerts, ctx.now, state.moves || {});
    if (coin) return produce(ctx, { rubric: 'alert', source: 'alert', coin });
  }
  if ((state.counters[counterKey(ctx, 'ath')] || 0) < ATH_PER_DAY) {
    const coin = detectAth(markets, state.ath, ctx.now);
    if (coin) return produce(ctx, { rubric: 'ath', source: 'ath', coin });
  }
  return false;
}

// Черновики, время которых пришло, выходят сами — по одному за запуск и не впритык к другому посту
async function publishDue(ctx) {
  const { state, now, tg, cfg } = ctx;
  const due = Object.values(state.drafts)
    .filter((d) => d.status === 'pending' && d.autoAt && Date.parse(d.autoAt) <= now.getTime())
    .sort((a, b) => a.autoAt.localeCompare(b.autoAt));
  for (const d of due) {
    // проспали больше трёх часов (сбой запусков) — такой черновик уже не свежий, решит владелец
    if (now.getTime() - Date.parse(d.autoAt) > 3 * 3600e3) {
      delete d.autoAt;
      await tg.editMarkup(cfg.ownerId, d.ownerMessageId, keyboardOf(d)).catch(() => null);
    }
  }
  const next = due.find((d) => d.autoAt);
  if (!next) return false;
  const last = recentPosts(state, 1)[0];
  if (last && now.getTime() - Date.parse(last.at) < 15 * 60e3) return false;
  try {
    await publish(ctx, next);
  } catch (e) {
    if (!(e instanceof PublishBlocked)) throw e;
    // не прошёл проверку — сам не выходит, решает владелец
    delete next.autoAt;
    await tg.editMarkup(cfg.ownerId, next.ownerMessageId, keyboardOf(next)).catch(() => null);
    await tg.sendText(cfg.ownerId, `${qaNote(e.qa)}Черновик не вышел сам.`, { reply_markup: forceKeyboard(next.id), reply_parameters: { message_id: next.ownerMessageId, allow_sending_without_reply: true } }).catch(() => null);
    ctx.log(`Черновик ${next.id} не прошёл проверку: ${e.message}`);
    return false;
  }
  next.status = 'published';
  await tg.editMarkup(cfg.ownerId, next.ownerMessageId, doneKeyboard('✅ Вышел сам')).catch(() => null);
  ctx.log(`Черновик ${next.id} «${next.rubric}» вышел сам`);
  return true;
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
  await maybeMorning(ctx).catch((e) => ctx.log(`Утренний план: ${e.message}`));
  await maybeWeekly(ctx).catch((e) => ctx.log(`Недельный разбор: ${e.message}`));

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
      if (job?.rubric === 'flex') job = await resolveFlex(ctx, job);
      if (job) await produce(ctx, job);
    }
  }
  if (!state.settings.paused) await publishDue(ctx).catch((e) => ctx.log(`Автопубликация: ${e.message}`));
  expireDrafts(ctx);
  pruneState(state, ctx.now);
  return state;
}

export { isQuiet };
