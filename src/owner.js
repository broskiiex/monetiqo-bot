// Пульт владельца: команды, кнопки, утренний план, вопросы подписчиков и недельный разбор.
import {
  kyivNow, todaySlots, toMinutes, PLAN_TIME, REPORT_TIME, RUBRIC_NAMES, isQuiet, AUTO_DELAY_MIN } from './config.js';
import { escapeHtml, groupInt, plural } from './format.js';
import { shortenPost } from './writer.js';
import { qaNote, forceKeyboard, PublishBlocked } from './verify.js';
import { ASSET_ROTATION } from './reports.js';
const ASSET_TICKERS = { bitcoin: 'btc', ethereum: 'eth', solana: 'sol', ripple: 'xrp', binancecoin: 'bnb', 'the-open-network': 'ton' };
import { draftKeyboard, doneKeyboard, publish, refreshPreview, sendPreview, captionOf, quotesOf, keyboardOf, visibleLength } from './drafts.js';
import { renderCard } from './cards.js';
import { makePlan, chosen, nextOption, resolvePolls, candidates, weeklyNumbers, weeklyThoughts, adjustmentsText, SLOT_TIME } from './brain.js';
import { summary, weightsBy, subsGrowth, ENDING_NAMES } from './stats.js';
import { findTerm, termAnswerHtml, GLOSSARY } from './glossary.js';
import { calendarRunsOut, CALENDAR_LAST_DATE } from './events.js';

export const MANUAL_RUBRICS = [
  'market', 'news', 'heatmap', 'why', 'trending', 'plain', 'scam', 'week', 'poll',
  'quiz', 'number', 'ifbought', 'calendar', 'vote', 'best', 'answer', 'idea', 'followup', 'sequel', 'chart', 'result', 'asset', 'onchain',
];

export const EMOJI = {
  market: '☀️', news: '📰', heatmap: '🌙', why: '🔍', trending: '🔥', plain: '🧠', scam: '🛡', week: '📊', poll: '🗳',
  slang: '📖', quiz: '🧩', number: '🔢', ifbought: '⏳', followup: '↩️', calendar: '📅', answer: '💬', idea: '💡',
  vote: '🗳', result: '🎯', best: '🏆', alert: '⚡', ath: '🏆', asset: '📊', onchain: '⛓', chart: '📐', sequel: '↩️',
};

export function autoList(ctx) {
  return ctx.state.settings.auto ?? ctx.cfg.autoPublish;
}

const HELP = `<b>Пульт бота MONETIQO</b>

<b>Сделать пост сейчас</b> — /post и рубрика:
market — рынок за ночь · news — разбор новости · heatmap — итоги дня
why — почему монета двинулась · trending — что ищут · number — цифра дня
ifbought — если бы купил год назад · followup — что было дальше
calendar — неделя впереди · week — неделя в цифрах
plain — простыми словами · scam — как разводят
quiz — викторина · vote — опрос «о чём написать» · poll — прогноз по биткоину
answer — ответ подписчику · idea — разбор идеи · best — лучшее за неделю
chart — биткоин по графику · sequel — продолжение истории
asset — обзор актива (asset solana — конкретной монеты) · onchain — сеть биткоина

<b>Мозг бота</b>
/plan — план на сегодня (кнопки «Заменить»)
/brain — все варианты, из которых бот выбирает, с оценками
/stats — что заходит подписчикам
/report — разбор канала за неделю (сам приходит в воскресенье вечером)
/questions — вопросы из комментариев

<b>Настройки</b>
/pause и /resume — остановить и запустить расписание
/auto number on — рубрика выходит без утверждения (off — вернуть утверждение)
/alerts on или off — молнии и рекорды
/replies on или off — ответы на «что такое …» в комментариях
/pics — сколько постов с картинкой, а сколько просто текстом
/delay on — черновики по расписанию выходят сами через 45 мин, если не остановил (/delay off — выключить)

✍️ <b>Правка своими словами:</b> ответь на черновик сообщением.
«+ текст» — допишу твой абзац в конец поста.
Скопировал пост, поправил и прислал ответом — заменю целиком (первая строка — заголовок).
Просто текст — заменю текст поста, заголовок останется.
/word памп — проверить словарь

Кнопки срабатывают в течение ~5 минут.`;

// ——— План ———
function slotStatus(state, date, slot) {
  const st = state.slots[`${date}:${slot.key || slot.rubric}`];
  return st === 'done' ? '✅ ' : st === 'failed' ? '⚠️ ' : st === 'skipped' ? '⏭ ' : '';
}

export function planText(ctx) {
  const { state, now } = ctx;
  const k = kyivNow(now);
  const ACC = { среда: 'среду', пятница: 'пятницу', суббота: 'субботу' };
  const wd = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Kyiv', weekday: 'long' }).format(now);
  const day = `${ACC[wd] || wd}, ${new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Kyiv', day: 'numeric', month: 'long' }).format(now)}`;
  const auto = autoList(ctx);
  const lines = todaySlots(now).map((s) => {
    const mark = slotStatus(state, k.date, s);
    if (s.rubric !== 'flex') return `${mark}${s.time} ${EMOJI[s.rubric] || '•'} ${RUBRIC_NAMES[s.rubric]}${auto.includes(s.rubric) ? ' (сам)' : ''}`;
    const opt = state.plan?.date === k.date ? chosen(state.plan, s.key) : null;
    if (!opt) return `${mark}${s.time} 🎲 решу ближе к делу`;
    const why = state.plan.slots[s.key].why;
    return `${mark}${s.time} ${EMOJI[opt.rubric] || '•'} ${escapeHtml(opt.title)}\n      ↳ <i>${escapeHtml(why || '')}</i>`;
  });
  const alerts = state.settings.alerts ? `включены${auto.includes('alert') ? ', выходят сами' : ''}` : 'выключены';
  const by = state.plan?.by === 'editor' ? 'Свободные слоты выбрал редактор-нейросеть.' : 'Свободные слоты выбраны по оценкам бота.';
  return `🧠 <b>План на ${day}</b>\n\n${lines.join('\n')}\n\n⚡ Молнии и рекорды: ${alerts}.\n<i>${by}</i>${state.settings.paused ? '\n\n⏸ Расписание на паузе — /resume' : ''}`;
}

export function planKeyboard() {
  return { inline_keyboard: [[{ text: `🔁 Заменить ${SLOT_TIME.flex1}`, callback_data: 'sw:flex1' }, { text: `🔁 Заменить ${SLOT_TIME.flex2}`, callback_data: 'sw:flex2' }]] };
}

async function sendPlan(ctx) {
  const msg = await ctx.tg.sendText(ctx.cfg.ownerId, planText(ctx), { reply_markup: planKeyboard(), disable_notification: true });
  if (ctx.state.plan) ctx.state.plan.messageId = msg.message_id;
}

// ——— Вопросы подписчиков ———
function questionsDigest(state) {
  const fresh = state.questions.filter((q) => q.status === 'new').slice(-5);
  if (!fresh.length) return null;
  for (const q of fresh) q.status = 'notified';
  const text = `💬 <b>Вопросы из комментариев</b>\n\n${fresh.map((q, i) => `${i + 1}. «${escapeHtml(q.text.slice(0, 220))}»`).join('\n')}\n\nНажми номер — бот ответит постом в ближайшем слоте ${SLOT_TIME.flex1}.`;
  const kb = { inline_keyboard: [fresh.map((q, i) => ({ text: `✍️ ${i + 1}`, callback_data: `qa:${q.id}` })), [{ text: '🙈 Скрыть все', callback_data: 'qx' }]] };
  return { text, kb };
}

// ——— Утро: итоги опросов, подписчики, план, вопросы ———
export async function maybeMorning(ctx) {
  const { state, now, tg, cfg } = ctx;
  const k = kyivNow(now);
  if (state.lastPlanDate === k.date) return false;
  const start = toMinutes(PLAN_TIME);
  if (k.minutes < start || k.minutes > start + 180) return false;
  state.lastPlanDate = k.date;
  await resolvePolls(ctx).catch((e) => ctx.log(`Итоги опросов: ${e.message}`));
  try {
    const n = await tg.memberCount(cfg.channel);
    if (Number.isFinite(n)) state.subs[k.date] = n;
  } catch (e) {
    ctx.log(`Число подписчиков: ${e.message}`);
  }
  try {
    await makePlan(ctx);
  } catch (e) {
    ctx.log(`План не собрался: ${e.message}`);
  }
  await sendPlan(ctx).catch(() => null);
  const dig = questionsDigest(state);
  if (dig) await tg.sendText(cfg.ownerId, dig.text, { reply_markup: dig.kb, disable_notification: true }).catch(() => null);
  if (calendarRunsOut(now) && state.calendarWarned !== CALENDAR_LAST_DATE) {
    state.calendarWarned = CALENDAR_LAST_DATE;
    await tg.sendText(cfg.ownerId, `📅 Календарь событий (ФРС и инфляция США) в боте заканчивается ${CALENDAR_LAST_DATE}. Попроси Claude дописать даты на следующий год в файл src/events.js.`).catch(() => null);
  }
  return true;
}

// ——— Недельный разбор: воскресенье вечером ———
export async function weeklyReport(ctx) {
  const { state, now, cfg } = ctx;
  const nums = weeklyNumbers(state, now);
  const { s, g, questions, covered, totalTerms } = nums;
  const handle = String(cfg.channel).startsWith('@') ? cfg.channel.slice(1) : null;
  const lines = [`📈 <b>Неделя канала</b>`];
  if (g) lines.push(`Подписчики: ${groupInt(g.now)} (${g.delta >= 0 ? '+' : ''}${groupInt(g.delta)} за неделю)`);
  lines.push(`Постов: ${s.count} · реакций: ${groupInt(s.reactions)} · голосов в опросах: ${groupInt(s.votes)}`);
  if (s.count) lines.push(`В среднем ${s.avg.toFixed(1).replace('.', ',')} ${plural(Math.round(s.avg), 'реакция', 'реакции', 'реакций')} на пост`);
  const rated = s.byRubric.filter((r) => r.n >= 2);
  if (rated.length >= 2) {
    lines.push('', `Лучше всего заходят: ${rated.slice(0, 2).map((r) => `${r.name} (${r.avg.toFixed(0)})`).join(', ')}`);
    lines.push(`Слабее всего: ${rated.at(-1).name} (${rated.at(-1).avg.toFixed(0)})`);
  }
  if (s.byEnding[0]) lines.push(`Лучшая концовка: ${ENDING_NAMES[s.byEnding[0].ending] || s.byEnding[0].ending}`);
  if (s.top.length) {
    lines.push('', '🏆 <b>Топ недели</b>');
    s.top.forEach((p, i) => {
      const title = escapeHtml(p.title || 'пост');
      const votes = p.votes ? ` · ${groupInt(p.votes)} ${plural(p.votes, 'голос', 'голоса', 'голосов')}` : '';
      lines.push(`${i + 1}. ${handle ? `<a href="https://t.me/${handle}/${p.mid}">${title}</a>` : title} — ${p.reactions || 0} ${plural(p.reactions || 0, 'реакция', 'реакции', 'реакций')}${votes}`);
    });
  }
  lines.push('', `💬 Вопросов в комментариях: ${questions}`);
  let ideas = [];
  try {
    const t = await weeklyThoughts({ llm: ctx.llm, state, now, nums });
    if (t.thoughts.length) lines.push('', '🧠 <b>Мысли редактора</b>', ...t.thoughts.map((x) => `— ${escapeHtml(x)}`));
    ideas = t.ideas;
  } catch (e) {
    ctx.log(`Недельные мысли не получились: ${e.message}`);
  }
  lines.push('', `🔧 <b>Что я поменяю:</b> ${escapeHtml(adjustmentsText(state, now))}`);
  if (ideas.length) {
    lines.push('', '💡 <b>Идеи на следующую неделю</b> — нажми, чтобы добавить в план:');
    ideas.forEach((i, n) => lines.push(`${n + 1}. ${escapeHtml(i.title)}${i.why ? ` <i>— ${escapeHtml(i.why)}</i>` : ''}`));
  }
  state.reportIdeas = ideas;
  const kb = ideas.length ? { inline_keyboard: [ideas.map((_, n) => ({ text: `➕ ${n + 1}`, callback_data: `ia:${n}` }))] } : undefined;
  return { text: lines.join('\n'), kb };
}

export async function maybeWeekly(ctx) {
  const { state, now, tg, cfg } = ctx;
  const k = kyivNow(now);
  if (k.weekday !== 0 || k.minutes < toMinutes(REPORT_TIME) || state.lastReport === k.date) return false;
  state.lastReport = k.date;
  const r = await weeklyReport(ctx);
  await tg.sendText(cfg.ownerId, r.text, { reply_markup: r.kb });
  return true;
}

// ——— Статистика по команде ———
function statsText(ctx) {
  const { state, now } = ctx;
  const s = summary(state, now, 14);
  const g = subsGrowth(state, now, 7);
  const w = weightsBy(state, 'rubric', now);
  const lines = ['📊 <b>Что заходит (за 14 дней)</b>', ''];
  if (g) lines.push(`Подписчики: ${groupInt(g.now)} (${g.delta >= 0 ? '+' : ''}${groupInt(g.delta)} за неделю)`);
  lines.push(`Постов: ${s.count}, реакций: ${groupInt(s.reactions)}, голосов: ${groupInt(s.votes)}`);
  if (s.byRubric.length) {
    lines.push('', 'Средняя отдача на пост:');
    for (const r of s.byRubric) lines.push(`${EMOJI[r.rubric] || '•'} ${r.name}: ${r.avg.toFixed(1).replace('.', ',')} (${r.n})`);
  }
  if (Object.keys(w).length) lines.push('', `Бот учитывает это при выборе: ${escapeHtml(adjustmentsText(state, now))}`);
  else lines.push('', 'Реакций пока мало — бот начнёт подстраиваться, когда наберётся хотя бы 8 постов старше суток.');
  return lines.join('\n');
}

// ——— Команды ———
export async function handleCommand(ctx, text) {
  const { tg, cfg, state } = ctx;
  const [cmdRaw, ...args] = text.trim().split(/\s+/);
  const cmd = cmdRaw.toLowerCase().replace(/@.*$/, '');
  const reply = (t, extra) => tg.sendText(cfg.ownerId, t, extra);
  switch (cmd) {
    case '/start':
    case '/help':
      return reply(HELP);
    case '/post': {
      const r = (args[0] || '').toLowerCase();
      if (!MANUAL_RUBRICS.includes(r)) return reply(`Укажи рубрику: ${MANUAL_RUBRICS.join(', ')}`);
      // «/post asset solana» — обзор конкретной монеты из главных
      const coinId = r === 'asset' && args[1] ? ASSET_ROTATION.find((id) => id.startsWith(args[1].toLowerCase()) || ASSET_TICKERS[id] === args[1].toLowerCase()) : null;
      state.queue.push({ rubric: r, source: 'manual', ...(coinId ? { coinId } : {}) });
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
    case '/delay': {
      const arg = (args[0] || '').toLowerCase();
      const cur = state.settings.delay ?? 0;
      if (!arg) return reply(`⏳ Автопубликация черновиков: ${cur > 0 ? `включена, через ${cur} мин, если ты не удалил черновик и не нажал «⏸ остановить»` : 'выключена — всё только по кнопке «✅ Опубликовать»'}.\n\n/delay on — включить (через ${AUTO_DELAY_MIN} мин)\n/delay 30 — через 30 минут\n/delay off — только по кнопке`);
      if (arg === 'on') {
        state.settings.delay = AUTO_DELAY_MIN;
        return reply(`⏳ Включил: черновик по расписанию выходит сам через ${AUTO_DELAY_MIN} мин, если ты не вмешался. Заказанное через /post — только по кнопке.`);
      }
      if (arg === 'off' || arg === '0') {
        state.settings.delay = 0;
        return reply('⏳ Выключил: черновики выходят только по кнопке «✅ Опубликовать».');
      }
      const n = Number(arg);
      if (!Number.isFinite(n) || n < 5 || n > 600) return reply('Пример: /delay 30 (минут) или /delay off');
      state.settings.delay = Math.round(n);
      return reply(`⏳ Ок: черновик выходит сам через ${Math.round(n)} мин, если ты не вмешался.`);
    }
    case '/pics': {
      const arg = (args[0] || '').toLowerCase();
      if (!arg) {
        const p = state.settings.pics;
        return reply(`🖼 Картинки: ${p == null ? 'как решит бот (примерно половина новостей и обзоров — просто текстом)' : `${p}% постов с картинкой`}.\n\nКарта рынка, «Цифра дня», «Если бы купил», календарь и итоги недели всегда с картинкой.\n\n/pics 30 — с картинкой 30% постов, остальные текстом\n/pics 0 — все такие посты текстом\n/pics auto — снова на выбор бота`);
      }
      if (arg === 'auto') {
        state.settings.pics = null;
        return reply('🖼 Ок, картинку или текст снова выбирает бот.');
      }
      const n = Number(arg.replace('%', ''));
      if (!Number.isFinite(n) || n < 0 || n > 100) return reply('Пример: /pics 40 (процент постов с картинкой) или /pics auto');
      state.settings.pics = Math.round(n);
      return reply(`🖼 Ок: ${Math.round(n)}% постов с картинкой, остальные — просто текстом. Под каждым черновиком можно переключить вручную.`);
    }
    case '/replies': {
      const on = (args[0] || '').toLowerCase() !== 'off';
      state.settings.replies = on;
      return reply(on ? '💬 Отвечаю в комментариях на «что такое …».' : 'Больше не отвечаю в комментариях. Вопросы всё равно собираю.');
    }
    case '/auto': {
      const r = (args[0] || '').toLowerCase();
      const on = (args[1] || 'on').toLowerCase() !== 'off';
      const valid = [...MANUAL_RUBRICS, 'alert', 'ath'];
      if (!valid.includes(r)) return reply(`Пример: /auto number on. Рубрики: ${valid.join(', ')}`);
      const set = new Set(autoList(ctx));
      if (on) set.add(r);
      else set.delete(r);
      state.settings.auto = [...set];
      return reply(on ? `«${RUBRIC_NAMES[r]}» теперь публикуется сама.` : `«${RUBRIC_NAMES[r]}» снова приходит тебе на утверждение.`);
    }
    case '/plan': {
      if (!state.plan || state.plan.date !== kyivNow(ctx.now).date) await makePlan(ctx).catch((e) => ctx.log(e.message));
      return sendPlan(ctx);
    }
    case '/brain': {
      const mc = await ctx.data.mc();
      ctx.headlinesCache = await ctx.data.headlines();
      const list = await candidates(ctx, mc);
      const fmt = (c) => `${EMOJI[c.rubric] || '•'} <b>${c.score.toFixed(2)}</b> ${escapeHtml(c.title)}\n      ↳ <i>${escapeHtml(c.why)}</i>`;
      const learn = list.filter((c) => c.group === 'learn').slice(0, 6).map(fmt);
      const market = list.filter((c) => c.group === 'market').slice(0, 6).map(fmt);
      return reply(`🧠 <b>Из чего бот выбирает прямо сейчас</b>\n\n<b>${SLOT_TIME.flex1} · понять крипту</b>\n${learn.join('\n') || '—'}\n\n<b>${SLOT_TIME.flex2} · рынок и истории</b>\n${market.join('\n') || '—'}\n\n<i>Оценка = ценность рубрики × повод дня × как давно было × реакции подписчиков.</i>`);
    }
    case '/stats':
      return reply(statsText(ctx));
    case '/report': {
      const r = await weeklyReport(ctx);
      return reply(r.text, { reply_markup: r.kb });
    }
    case '/questions': {
      for (const q of state.questions) if (q.status === 'notified') q.status = 'new';
      const dig = questionsDigest(state);
      if (!dig) return reply('Новых вопросов в комментариях нет. Бот видит комментарии, если он админ в группе обсуждений канала.');
      return reply(dig.text, { reply_markup: dig.kb });
    }
    case '/word': {
      const e = findTerm(args.join(' '));
      return reply(e ? termAnswerHtml(e, escapeHtml) : `Такого слова в словаре нет. Всего слов: ${GLOSSARY.length}.`);
    }
    case '/status': {
      const pending = Object.values(state.drafts).filter((d) => d.status === 'pending').length;
      const today = kyivNow(ctx.now).date;
      const done = Object.entries(state.slots).filter(([k, v]) => k.startsWith(today) && v === 'done').length;
      return reply(
        `<b>Статус</b>\nРасписание: ${state.settings.paused ? 'на паузе' : 'работает'}\nСегодня сделано постов: ${done}\nЖдут утверждения: ${pending}\nСами публикуются: ${autoList(ctx).map((r) => RUBRIC_NAMES[r]).join(', ') || 'ничего'}\nОтветы в комментариях: ${state.settings.replies === false ? 'выключены' : 'включены'}${state.groupId ? '' : ' (группа обсуждений ещё не найдена)'}`,
      );
    }
    default:
      return reply('Не понял команду. /help — список команд.');
  }
}

// ——— Кнопки ———
// ——— Владелец правит черновик своими словами: отвечает на превью сообщением ———
export async function handleDraftReply(ctx, m) {
  const { state, tg, cfg } = ctx;
  const replyId = m.reply_to_message?.message_id;
  if (!replyId) return false;
  const draft = Object.values(state.drafts).find((d) => d.ownerMessageId === replyId && d.status === 'pending');
  if (!draft) return false;
  const reply = (text) => tg.sendText(cfg.ownerId, text);
  if (!['post', 'text'].includes(draft.kind) || draft.html || !draft.body) {
    await reply('Этот черновик правится только кнопками.');
    return true;
  }
  const before = { body: draft.body, hooks: [...draft.hooks], hookIdx: draft.hookIdx };
  const text = String(m.text || '').trim();
  const hook = draft.hooks[draft.hookIdx || 0];
  // строки с ценами (🟢/🔴) и служебные пометки бот добавляет сам — из скопированного текста их убираем
  const clean = (t) => t.split('\n').filter((l) => !/^\s*(🟢|🔴|↩️|🖼|📝|—\s*черновик)/u.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (text.startsWith('+')) {
    const add = text.slice(1).trim();
    const paras = draft.body.split(/\n\s*\n/);
    // голосование реакциями остаётся последним
    if (draft.ending === 'vote' && paras.length > 1) paras.splice(paras.length - 1, 0, add);
    else paras.push(add);
    draft.body = paras.join('\n\n');
  } else {
    const lines = clean(text).split('\n');
    const first = lines[0].trim();
    if (lines.length > 1 && (draft.hooks.some((h) => h.trim() === first) || first === hook)) {
      draft.hooks = [first, ...draft.hooks.filter((h) => h.trim() !== first)];
      draft.hookIdx = 0;
      draft.body = lines.slice(1).join('\n').trim();
    } else {
      draft.body = clean(text);
    }
  }
  if (draft.kind === 'post' && visibleLength(captionOf(draft)) > 1024) {
    Object.assign(draft, before);
    await reply('Для подписи к картинке получилось длиннее 1024 знаков — сократи немного или убери картинку кнопкой «📝 Без картинки».');
    return true;
  }
  draft.edited = true;
  await refreshPreview(ctx, draft);
  await reply('✍️ Обновил черновик — проверь и жми «✅ Опубликовать».');
  return true;
}

export async function handleCallback(ctx, cq) {
  const { tg, cfg, state } = ctx;
  const [action, id] = String(cq.data || '').split(':');
  const chat = cfg.ownerId;
  if (action === 'noop') return tg.answer(cq.id);

  if (action === 'sw') {
    const plan = state.plan;
    const key = `${kyivNow(ctx.now).date}:${id}`;
    if (!plan || plan.date !== kyivNow(ctx.now).date) return tg.answer(cq.id, 'План устарел — /plan');
    if (state.slots[key]) return tg.answer(cq.id, 'Этот слот уже вышел');
    const opt = nextOption(plan, id);
    await tg.answer(cq.id, `Теперь: ${opt.title.slice(0, 60)}`);
    if (plan.messageId) await tg.editText(chat, plan.messageId, planText(ctx), planKeyboard()).catch(() => null);
    return;
  }
  if (action === 'qa') {
    const q = state.questions.find((x) => x.id === id);
    if (!q || q.status === 'queued' || q.status === 'answered') return tg.answer(cq.id, 'Уже в работе');
    q.status = 'queued';
    state.ideas.push({ id: `a${q.id}`, type: 'answer', questionId: q.id, title: q.text, status: 'new', at: ctx.now.toISOString() });
    return tg.answer(cq.id, `Отвечу постом в ${SLOT_TIME.flex1}`);
  }
  if (action === 'qx') {
    for (const q of state.questions) if (q.status === 'notified') q.status = 'skipped';
    return tg.answer(cq.id, 'Скрыл');
  }
  if (action === 'ia') {
    const idea = state.reportIdeas?.[Number(id)];
    if (!idea) return tg.answer(cq.id, 'Идея устарела');
    if (state.ideas.some((i) => i.title === idea.title)) return tg.answer(cq.id, 'Уже в плане');
    state.ideas.push({ id: `i${state.nextId++}`, type: 'idea', title: idea.title, status: 'new', at: ctx.now.toISOString() });
    return tg.answer(cq.id, 'Добавил: выйдет в одном из ближайших слотов');
  }

  const draft = state.drafts[id];
  if (!draft || draft.status !== 'pending') {
    await tg.answer(cq.id, 'Этот черновик уже обработан');
    return;
  }
  if (action === 'p' || action === 'f') {
    try {
      // «f» — «опубликовать всё равно»: владелец видел причины блокировки и решил сам
      await publish(ctx, draft, null, { force: action === 'f' });
    } catch (e) {
      if (!(e instanceof PublishBlocked)) throw e;
      await tg.answer(cq.id, '⛔ Не опубликовано: проверка нашла ошибки');
      await tg.sendText(chat, `${qaNote(e.qa)}Исправь текст ответом на черновик, нажми «♻️ Переписать» или опубликуй под свою ответственность.`, {
        reply_markup: forceKeyboard(draft.id),
        reply_parameters: { message_id: draft.ownerMessageId, allow_sending_without_reply: true },
      });
      return;
    }
    draft.status = 'published';
    await tg.answer(cq.id, 'Опубликовано');
    await tg.editMarkup(chat, draft.ownerMessageId, doneKeyboard('✅ Опубликовано')).catch(() => null);
    if (action === 'f' && cq.message?.message_id !== draft.ownerMessageId) await tg.editMarkup(chat, cq.message.message_id, doneKeyboard('✅ Опубликовано под ответственность владельца')).catch(() => null);
  } else if (action === 'd') {
    draft.status = 'deleted';
    await tg.answer(cq.id, 'Удалено');
    await tg.editMarkup(chat, draft.ownerMessageId, doneKeyboard('🗑 Удалён')).catch(() => null);
  } else if (action === 'h') {
    if (!draft.hooks || draft.hooks.length < 2) {
      await tg.answer(cq.id, 'Других заголовков нет — нажми «Переписать»');
      return;
    }
    draft.hookIdx = (draft.hookIdx + 1) % draft.hooks.length;
    await refreshPreview(ctx, draft);
    await tg.answer(cq.id, `Заголовок ${draft.hookIdx + 1} из ${draft.hooks.length}`);
  } else if (action === 's' && draft.body) {
    try {
      const res = await shortenPost({ llm: ctx.llm, original: draft.original, hook: draft.hooks[draft.hookIdx], body: draft.body, allowed: draft.allowed, mode: draft.mode, ending: draft.ending, exempt: draft.exempt });
      draft.body = res.body;
      const kept = draft.hookTypes?.[draft.hookIdx] || null;
      draft.hooks = res.hooks;
      draft.hookTypes = [kept, ...res.hooks.slice(1).map(() => null)];
      draft.hookIdx = 0;
      await refreshPreview(ctx, draft);
      await tg.answer(cq.id, 'Сократил');
    } catch (e) {
      ctx.log(`Не удалось сократить: ${e.message}`);
      await tg.sendText(chat, 'Не получилось сократить этот пост — попробуй «Переписать».');
    }
  } else if (action === 'v') {
    // Убрать или вернуть картинку: превью нельзя превратить из фото в текст, поэтому шлём новое и стираем старое
    const old = draft.ownerMessageId;
    let png = null;
    if (draft.kind === 'post') {
      draft.kind = 'text';
      if (!draft.quotes && draft.cardSpec) draft.quotes = quotesOf(draft.cardSpec);
    } else if (draft.kind === 'text' && (draft.photoFileId || draft.cardSpec)) {
      const plain = captionOf({ ...draft, kind: 'post' }).replace(/<[^>]+>/g, '');
      if (plain.length > 1024) {
        await tg.answer(cq.id, 'Для подписи к картинке текст длинноват — сначала нажми «✂️ Короче»');
        return;
      }
      if (!draft.photoFileId) png = await renderCard(draft.cardSpec, { title: ctx.cfg.channelTitle, handle: ctx.cfg.channelHandle });
      draft.kind = 'post';
    } else {
      await tg.answer(cq.id, 'У этого поста нет картинки');
      return;
    }
    // Запоминаем выбор: «♻️ Переписать» сохранит его
    draft.job = { ...(draft.job || { rubric: draft.rubric }), picture: draft.kind === 'post' };
    await sendPreview(ctx, draft, png);
    await tg.deleteMessage(chat, old).catch(() => null);
    await tg.answer(cq.id, draft.kind === 'post' ? 'Вернул картинку' : 'Убрал картинку');
  } else if (action === 'k') {
    // Остановить автопубликацию: черновик ждёт ручного решения
    delete draft.autoAt;
    await tg.answer(cq.id, 'Ок, сам не выйдет — жду твоего решения');
    await tg.editMarkup(chat, draft.ownerMessageId, keyboardOf(draft)).catch(() => null);
  } else if (action === 'r') {
    draft.status = 'replaced';
    // Для опросов и викторин — новый вариант, для постов — та же тема заново
    const job = draft.kind === 'quiz' || draft.kind === 'vote' ? { rubric: draft.rubric } : { ...(draft.job || { rubric: draft.rubric }) };
    state.queue.unshift({ ...job, source: 'redo', length: 'normal' });
    await tg.answer(cq.id, 'Переписываю');
    await tg.editMarkup(chat, draft.ownerMessageId, doneKeyboard('♻️ Заменён новым вариантом')).catch(() => null);
  }
}

export { isQuiet, draftKeyboard };
