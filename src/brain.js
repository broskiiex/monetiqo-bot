// «Мозг» канала: каждое утро смотрит на рынок, новости, события, вопросы подписчиков и реакции
// на прошлые посты — и решает, что поставить в свободные слоты. Раз в неделю разбирает канал целиком.
import { GROUPS, BASE_SCORE, WEEKLY_CAP, RUBRIC_NAMES, kyivNow, ruDate, MAJORS } from './config.js';
import { EDITOR_SYSTEM, WEEKLY_SYSTEM } from './prompts.js';
import { weightsBy, summary, subsGrowth, engagement, ENDING_NAMES } from './stats.js';
import { termContext, numberCandidates, pickIfBought, followupCandidates } from './facts-live.js';
import { pickTerm, GLOSSARY } from './glossary.js';
import { findSequels } from './news.js';
import { PLAIN_TOPICS, SCAM_TOPICS, pickTopic } from './topics.js';
import { regular, ch24, ch1y, label, coinName, sym, matchHeadlines } from './facts.js';
import { fmtPct, groupInt } from './format.js';
import { cleanShort, ideaProblems } from './quality.js';
import { nextAsset } from './reports.js';

export const groupOf = (rubric) => (GROUPS.learn.includes(rubric) ? 'learn' : 'market');
const SLOT_GROUP = { flex1: 'learn', flex2: 'market' };
export const SLOT_TIME = { flex1: '13:00', flex2: '18:00' };

const H = 3600e3;

function lastAt(state, rubric) {
  const items = (state.history || []).filter((h) => h.rubric === rubric);
  return items.length ? Math.max(...items.map((h) => Date.parse(h.at))) : null;
}

function countSince(state, rubric, sinceMs) {
  return (state.history || []).filter((h) => h.rubric === rubric && Date.parse(h.at) >= sinceMs).length;
}

// Давно не было — чуть выше, было вчера — сильно ниже
function recencyFactor(state, rubric, now) {
  const last = lastAt(state, rubric);
  if (!last) return 1.15;
  const age = now.getTime() - last;
  if (age < 20 * H) return 0.25;
  if (age < 44 * H) return 0.6;
  if (age > 96 * H) return 1.2;
  return 1;
}

// Рубрики, которые выходят по поводу, а не по очереди: им не нужны штрафы за недавность
const EVENT_DRIVEN = new Set(['followup', 'sequel', 'result', 'answer', 'idea', 'best']);

function cand(rubric, { title, why, score, job, must = false }) {
  return { rubric, title, why, score: Number(score.toFixed(3)), job: { rubric, ...job }, must };
}

// ——— Кандидаты на сегодня ———
export async function candidates(ctx, mc) {
  const { state, now } = ctx;
  const rnd = ctx.random || Math.random;
  const list = [];
  const safe = async (fn) => {
    try {
      const r = await fn();
      if (r) list.push(...[].concat(r));
    } catch (e) {
      ctx.log?.(`Мозг: кандидат не собрался — ${e.message}`);
    }
  };
  const weekend = [0, 6].includes(kyivNow(now).weekday);

  // ——— «Понять крипту» ———
  await safe(() => {
    const p = pickTopic(PLAIN_TOPICS, state.used.plain, rnd);
    return cand('plain', { title: `Простыми словами: ${p.topic}`, why: 'вечная тема, которую новички стесняются спросить', score: BASE_SCORE.plain, job: { topicIdx: p.idx } });
  });
  await safe(() => {
    const p = pickTopic(SCAM_TOPICS, state.used.scam, rnd);
    const hack = mc.topics.includes('hack');
    return cand('scam', {
      title: `Как разводят: ${p.topic}`,
      why: hack ? 'в новостях взлом — самое время напомнить, как уводят деньги' : 'полезно, чтобы подписчики не попались',
      score: BASE_SCORE.scam * (hack ? 1.8 : 1),
      job: { topicIdx: p.idx },
    });
  });
  await safe(() => cand('quiz', { title: 'Викторина «Проверь себя»', why: weekend ? 'выходные — люди охотно играют' : 'викторины собирают больше всего касаний', score: BASE_SCORE.quiz * (weekend ? 1.25 : 1), job: {} }));
  await safe(() => {
    const open = Object.values(state.polls || {}).some((p) => p.kind === 'vote' && !p.resolved);
    if (open) return null;
    return cand('vote', { title: 'Опрос: о чём сделать разбор', why: 'спросим подписчиков, о чём им интересно', score: BASE_SCORE.vote * ([3, 4].includes(kyivNow(now).weekday) ? 1.3 : 1), job: {} });
  });
  for (const idea of (state.ideas || []).filter((i) => i.status === 'new')) {
    if (idea.type === 'answer') {
      list.push(cand('answer', { title: `Ответ подписчику: «${idea.title.slice(0, 70)}»`, why: 'вопрос из комментариев, ты отметил его для ответа', score: BASE_SCORE.answer, job: { questionId: idea.questionId, ideaId: idea.id } }));
    } else if (idea.type === 'idea') {
      list.push(cand('idea', { title: `Разбор: ${idea.title}`, why: 'идея из недельного разбора, ты её одобрил', score: BASE_SCORE.idea, job: { ideaId: idea.id } }));
    } else if (idea.type === 'vote' && idea.job) {
      list.push(cand(idea.job.rubric, { title: `Выбор подписчиков: ${idea.title}`, why: `победил в опросе «о чём написать» (${idea.votes} голосов)`, score: 2.6, job: { ...idea.job, chosen: true, ideaId: idea.id }, must: true }));
    }
  }
  for (const [mid, p] of Object.entries(state.polls || {})) {
    if (p.kind === 'predict' && p.ready && !p.posted && p.total > 0) {
      list.push(cand('result', { title: 'Итоги прогноза по биткоину', why: `неделю назад проголосовали ${p.total} человек — пора подвести итоги`, score: BASE_SCORE.result, job: { pollMid: Number(mid) }, must: true }));
    }
  }

  // ——— «Рынок и истории» ———
  await safe(() => {
    const recent = new Set((state.recentMovers || []).map((r) => r.id));
    // «Почему вырос/упал» — только главные монеты
    const movers = mc.markets
      .filter((c) => MAJORS.includes(c.id) && Number.isFinite(ch24(c)) && Math.abs(ch24(c)) >= 3 && !recent.has(c.id))
      .sort((a, b) => Math.abs(ch24(b)) - Math.abs(ch24(a)));
    const c = movers[0];
    if (!c) return null;
    const strength = Math.abs(ch24(c)) / (c.market_cap_rank <= 20 ? 5 : 9);
    const news = matchHeadlines(c, ctx.headlinesCache || []).length > 0;
    return cand('why', {
      title: `Почему ${coinName(c)} ${ch24(c) > 0 ? 'вырос' : 'упал'}`,
      why: `${label(c)} ${fmtPct(ch24(c))} за сутки${news ? ', и об этом пишут' : ''}`,
      score: BASE_SCORE.why * Math.max(0.6, Math.min(1.8, 0.6 + 0.5 * strength)) * (news ? 1.2 : 1),
      job: {},
    });
  });
  await safe(() => {
    // «По графику»: чаще, когда биткоин сильно двинулся
    const btc = mc.markets.find((c) => c.id === 'bitcoin');
    if (!btc) return null;
    const move = Math.max(Math.abs(ch24(btc) || 0) / 4, Math.abs(btc.price_change_percentage_7d_in_currency || 0) / 8);
    return cand('chart', {
      title: 'Биткоин по графику: уровни и сценарии',
      why: move >= 1 ? `биткоин ${fmtPct(ch24(btc))} за сутки — всем интересно, где дно и куда дальше` : 'спокойный разбор уровней',
      score: BASE_SCORE.chart * Math.max(0.6, Math.min(1.7, 0.6 + 0.6 * move)),
      job: { coinId: 'bitcoin' },
    });
  });
  await safe(() => {
    // «Обзор актива»: главные монеты по кругу; заметное движение за неделю — повод поднять выше
    const id = nextAsset(state.used.asset || []);
    const c = mc.markets.find((x) => x.id === id);
    if (!c) return null;
    const w = Math.abs(c.price_change_percentage_7d_in_currency || 0);
    return cand('asset', {
      title: `Обзор актива: ${coinName(c)}`,
      why: w >= 7 ? `${label(c)} ${fmtPct(c.price_change_percentage_7d_in_currency)} за неделю` : 'регулярный обзор главной монеты: цифры, уровни, индикаторы',
      score: BASE_SCORE.asset * (w >= 7 ? 1.3 : 1),
      job: { coinId: id },
    });
  });
  await safe(() => {
    // «Сеть биткоина»: высокие комиссии — повод
    const fee = mc.chain?.fees?.fastestFee;
    if (!mc.chain) return null;
    const hot = Number.isFinite(fee) && fee >= 30;
    return cand('onchain', {
      title: 'Сеть биткоина: комиссии, хешрейт, сложность',
      why: hot ? `комиссия ${fee} сат/vB — перевод заметно подорожал` : 'регулярный срез данных блокчейна',
      score: BASE_SCORE.onchain * (hot ? 1.4 : 1),
      job: {},
    });
  });
  await safe(async () => {
    const tr = await ctx.data.trending();
    const hot = tr.map((it) => ({ it, ch: it.data?.price_change_percentage_24h?.usd })).filter((x) => Number.isFinite(x.ch)).sort((a, b) => b.ch - a.ch)[0];
    const big = hot && hot.ch >= 20;
    return cand('trending', { title: 'Что сейчас ищут на CoinGecko', why: big ? `в поиске ${String(hot.it.symbol).toUpperCase()} ${fmtPct(hot.ch)} за сутки` : 'на что смотрит толпа', score: BASE_SCORE.trending * (big ? 1.4 : 1), job: {} });
  });
  await safe(() => {
    const top = numberCandidates(mc, state.used.number, now)[0];
    if (!top) return null;
    return cand('number', { title: `Цифра дня: ${top.big} ${top.caption}`, why: 'одна цифра, которая цепляет и легко пересылается', score: BASE_SCORE.number * (0.7 + top.score * 0.6), job: { numberKey: top.key } });
  });
  await safe(() => {
    const c = pickIfBought(mc, state.used.ifbought, now);
    if (!c || Math.abs(ch1y(c)) < 30) return null;
    return cand('ifbought', { title: `Если бы купил ${coinName(c)} год назад`, why: `${label(c)} за год ${fmtPct(ch1y(c))}`, score: BASE_SCORE.ifbought * (Math.abs(ch1y(c)) >= 100 ? 1.3 : 1), job: { coinId: c.id } });
  });
  await safe(() => {
    const today = kyivNow(now).date;
    if ((state.history || []).some((h) => h.rubric === 'sequel' && kyivNow(new Date(h.at)).date === today)) return null;
    const s = findSequels({ headlines: ctx.headlinesCache || [], markets: mc.markets, posts: state.posts, used: state.newsUsed, now })[0];
    if (!s) return null;
    return cand('sequel', {
      title: `Продолжение: ${s.post.title}`,
      why: `по истории, о которой мы писали ${s.post.memory?.kind === 'coin' ? 'недавно' : 'раньше'}, появились новости (${new Set(s.story.items.map((i) => i.source)).size} источн.)`,
      score: BASE_SCORE.sequel * Math.min(1.6, 0.8 + s.sim * 2),
      job: { postMid: s.mid },
    });
  });
  await safe(() => {
    const f = followupCandidates(state, mc.markets, now)[0];
    if (!f) return null;
    return cand('followup', { title: `Что было дальше: ${f.post.title}`, why: `${sym(f.coin)} ${fmtPct(f.change)} с момента поста`, score: BASE_SCORE.followup * Math.min(1.5, 0.8 + 0.2 * f.score), job: { postMid: f.mid } });
  });
  await safe(() => {
    const evs = mc.events.filter((e) => e.kind === 'fomc' || e.kind === 'cpi' || e.kind === 'fomc-strategy');
    const today = evs.find((e) => e.isToday);
    const tomorrow = evs.find((e) => e.whenText.startsWith('завтра'));
    const monday = kyivNow(now).weekday === 1 && evs.length;
    if (!today && !tomorrow && !monday) return null;
    const e = today || tomorrow || evs[0];
    return cand('calendar', {
      title: today ? `Сегодня: ${e.title.toLowerCase()}` : 'Неделя впереди',
      why: `${e.whenText} — ${e.title.toLowerCase()}`,
      score: BASE_SCORE.calendar * (today ? 1.25 : tomorrow ? 0.85 : 1),
      job: {},
    });
  });
  await safe(() => {
    if (kyivNow(now).weekday !== 0) return null;
    const withReactions = Object.values(state.posts).filter((p) => (p.kind === 'post' || p.kind === 'text') && p.reactions > 0 && Date.parse(p.at) > now.getTime() - 7 * 864e5);
    if (withReactions.length < 3) return null;
    return cand('best', { title: 'Лучшее за неделю', why: 'воскресенье: соберём посты, которые вы оценили больше всего', score: BASE_SCORE.best, job: {} });
  });

  // Поправки: как давно была рубрика, недельные лимиты, реакции подписчиков
  const learned = weightsBy(state, 'rubric', now);
  const weekAgo = now.getTime() - 7 * 864e5;
  const out = [];
  for (const c of list) {
    if (WEEKLY_CAP[c.rubric] && countSince(state, c.rubric, weekAgo) >= WEEKLY_CAP[c.rubric]) continue;
    if (c.rubric === 'calendar' && countSince(state, 'calendar', now.getTime() - 20 * H) > 0) continue;
    let k = 1;
    if (!EVENT_DRIVEN.has(c.rubric) && !c.must) k *= recencyFactor(state, c.rubric, now);
    k *= learned[c.rubric] || 1;
    out.push({ ...c, score: Number((c.score * k).toFixed(3)), group: groupOf(c.rubric) });
  }
  return out.sort((a, b) => b.score - a.score);
}

// ——— Нейросеть-редактор выбирает из лучших вариантов ———
function parseJsonLoose(raw) {
  const s = String(raw || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a === -1 || b === -1) throw new Error('нет JSON');
  return JSON.parse(s.slice(a, b + 1));
}

function historyLines(state, now, days = 3) {
  const fmt = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Kyiv', weekday: 'short', hour: '2-digit', minute: '2-digit' });
  return (state.history || [])
    .filter((h) => Date.parse(h.at) > now.getTime() - days * 864e5)
    .slice(-25)
    .map((h) => `- ${fmt.format(new Date(h.at))} ${RUBRIC_NAMES[h.rubric] || h.rubric}: ${h.title || ''}`);
}

export function editorPrompt({ mc, state, now, learn, market }) {
  const k = kyivNow(now);
  const day = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Kyiv', weekday: 'long', day: 'numeric', month: 'long' }).format(now);
  const lines = [`Сегодня: ${day}.`];
  const m = [];
  if (Number.isFinite(mc.btc24)) m.push(`биткоин ${mc.btc24Text} за сутки и ${mc.btc7Text} за неделю`);
  if (Number.isFinite(mc.cap24)) m.push(`весь рынок ${mc.cap24Text} за сутки`);
  if (Number.isFinite(mc.fng)) m.push(`индекс страха и жадности ${mc.fng} из 100 (${mc.fngWord})`);
  if (Number.isFinite(mc.athGapPct)) m.push(`биткоин ниже рекорда на ${fmtPct(Math.abs(mc.athGapPct)).replace('+', '')}`);
  if (m.length) lines.push(`Рынок: ${m.join('; ')}.`);
  if (mc.stories?.length) lines.push(`Главные новости дня:\n${mc.stories.slice(0, 3).map((s) => `- ${s.items[0].title} (${s.items[0].source})`).join('\n')}`);
  if (mc.events?.length) lines.push(`События недели:\n${mc.events.map((e) => `- ${e.title} — ${e.whenText}`).join('\n')}`);
  const hist = historyLines(state, now);
  lines.push(`Что выходило за последние 3 дня:\n${hist.length ? hist.join('\n') : '- пока ничего'}`);
  const learned = weightsBy(state, 'rubric', now);
  const liked = Object.entries(learned).sort((a, b) => b[1] - a[1]);
  if (liked.length) lines.push(`Как заходят рубрики по реакциям (1 — средне, выше — лучше):\n${liked.map(([r, w]) => `- ${RUBRIC_NAMES[r] || r}: ${w}`).join('\n')}`);
  const waiting = (state.questions || []).filter((q) => q.status === 'new' || q.status === 'notified').length;
  if (waiting) lines.push(`Вопросов подписчиков в комментариях без ответа: ${waiting}.`);
  const opt = (c, id) => `${id}. ${c.title} — ${c.why}${c.must ? ' — ОБЯЗАТЕЛЬНО' : ''}`;
  lines.push(`Варианты для 13:00 («понять крипту»):\n${learn.map((c, i) => opt(c, `L${i + 1}`)).join('\n')}`);
  lines.push(`Варианты для 18:00 («рынок и истории»):\n${market.map((c, i) => opt(c, `M${i + 1}`)).join('\n')}`);
  lines.push(`Сейчас ${k.hour}:00 по Киеву. Выбери по одному варианту для каждого слота.`);
  return lines.join('\n\n');
}

export async function editorPick({ llm, mc, state, now, learn, market }) {
  const raw = await llm(EDITOR_SYSTEM, editorPrompt({ mc, state, now, learn, market }));
  const j = parseJsonLoose(raw);
  const idx = (v, prefix, len) => {
    const m = String(v?.id || '').match(new RegExp(`^${prefix}(\\d+)$`, 'i'));
    const n = m ? Number(m[1]) - 1 : -1;
    return n >= 0 && n < len ? n : -1;
  };
  return {
    flex1: { idx: idx(j.flex1, 'L', learn.length), why: cleanShort(j.flex1?.why, 140) },
    flex2: { idx: idx(j.flex2, 'M', market.length), why: cleanShort(j.flex2?.why, 140) },
  };
}

const slim = (c) => ({ rubric: c.rubric, title: c.title, why: c.why, score: c.score, job: c.job, must: c.must });

// ——— План на день ———
export async function makePlan(ctx) {
  const { state, now } = ctx;
  const mc = await ctx.data.mc();
  ctx.headlinesCache = await ctx.data.headlines();
  const all = await candidates(ctx, mc);
  let learn = all.filter((c) => c.group === 'learn').slice(0, 6);
  let market = all.filter((c) => c.group === 'market').slice(0, 6);
  if (!learn.length) learn = [cand('plain', { title: 'Простыми словами', why: 'запасной вариант', score: 0.5, job: {} })];
  if (!market.length) market = all.filter((c) => !learn.includes(c)).slice(0, 3);
  if (!market.length) market = [cand('number', { title: 'Цифра дня', why: 'запасной вариант', score: 0.5, job: {} })];
  // Обязательное (итоги опроса, выбор подписчиков) всегда первым в своей группе
  const mustFirst = (l) => [...l.filter((c) => c.must), ...l.filter((c) => !c.must)];
  learn = mustFirst(learn);
  market = mustFirst(market);
  const plan = {
    date: kyivNow(now).date,
    at: now.toISOString(),
    by: 'score',
    slots: {
      flex1: { options: learn.map(slim), idx: 0, why: learn[0].why },
      flex2: { options: market.map(slim), idx: 0, why: market[0].why },
    },
  };
  try {
    const ed = await editorPick({ llm: ctx.llm, mc, state, now, learn, market });
    for (const [slot, list] of [['flex1', learn], ['flex2', market]]) {
      const pick = ed[slot];
      if (pick.idx < 0) continue;
      if (list[0].must && !list[pick.idx].must) continue; // обязательное не отдаём
      plan.slots[slot].idx = pick.idx;
      plan.slots[slot].why = pick.why || list[pick.idx].why;
    }
    plan.by = 'editor';
  } catch (e) {
    ctx.log?.(`Редактор-нейросеть не ответил (${e.message}), план по очкам`);
  }
  // Одна и та же рубрика в обоих слотах — второй слот берёт следующий вариант
  const r1 = plan.slots.flex1.options[plan.slots.flex1.idx]?.rubric;
  const s2 = plan.slots.flex2;
  if (s2.options[s2.idx]?.rubric === r1) {
    const alt = s2.options.findIndex((o) => o.rubric !== r1);
    if (alt >= 0) {
      s2.idx = alt;
      s2.why = s2.options[alt].why;
    }
  }
  state.plan = plan;
  return plan;
}

export function chosen(plan, slot) {
  const s = plan?.slots?.[slot];
  return s ? s.options[s.idx] : null;
}

// Следующий вариант для слота (кнопка «Заменить» или если первый не получился)
export function nextOption(plan, slot) {
  const s = plan.slots[slot];
  const other = chosen(plan, slot === 'flex1' ? 'flex2' : 'flex1')?.rubric;
  for (let step = 1; step <= s.options.length; step++) {
    const i = (s.idx + step) % s.options.length;
    if (s.options[i].rubric !== other || s.options.length === 1) {
      s.idx = i;
      s.why = s.options[i].why;
      return s.options[i];
    }
  }
  return chosen(plan, slot);
}

// ——— Итоги опросов: «о чём написать» через ~2 суток, прогноз — в назначенный день ———
export async function resolvePolls(ctx) {
  const { state, now, tg, cfg } = ctx;
  const today = kyivNow(now).date;
  for (const [mid, p] of Object.entries(state.polls || {})) {
    if (p.resolved) continue;
    const due = p.kind === 'vote' ? now.getTime() - Date.parse(p.at) >= 40 * H : p.kind === 'predict' ? today >= p.resolveDate : false;
    if (!due) continue;
    try {
      const poll = await tg.stopPoll(cfg.channel, Number(mid));
      p.counts = (poll.options || []).map((o) => o.voter_count || 0);
      p.total = poll.total_voter_count || p.counts.reduce((a, b) => a + b, 0);
    } catch (e) {
      ctx.log?.(`Не удалось закрыть опрос ${mid}: ${e.message}`);
    }
    p.resolved = true;
    p.resolvedAt = now.toISOString();
    if (p.kind === 'vote' && p.total > 0 && p.counts?.length) {
      const w = p.counts.indexOf(Math.max(...p.counts));
      p.winner = w;
      state.ideas.push({ id: `v${mid}`, type: 'vote', title: p.options[w], job: p.jobs?.[w], votes: p.counts[w], status: 'new', at: now.toISOString() });
    }
    if (p.kind === 'predict') p.ready = Boolean(p.total > 0);
  }
}

// ——— Недельный разбор канала ———
export function weeklyNumbers(state, now) {
  const s = summary(state, now, 7);
  const g = subsGrowth(state, now, 7);
  const questions = (state.questions || []).filter((q) => Date.parse(q.at) > now.getTime() - 7 * 864e5).length;
  const covered = new Set(state.used.slang || []).size;
  return { s, g, questions, covered, totalTerms: GLOSSARY.length };
}

export function weeklyPrompt({ state, now, nums }) {
  const { s, g, questions } = nums;
  const posts = Object.entries(state.posts)
    .map(([mid, p]) => ({ mid, ...p }))
    .filter((p) => Date.parse(p.at) > now.getTime() - 7 * 864e5)
    .sort((a, b) => engagement(b) - engagement(a));
  const lines = [
    `Период: ${ruDate(new Date(now.getTime() - 6 * 864e5))} — ${ruDate(now)}.`,
    g ? `Подписчиков: ${g.now} (${g.delta >= 0 ? '+' : ''}${g.delta} за неделю).` : 'Подписчиков: нет данных.',
    `Постов в канале: ${s.count}, реакций: ${s.reactions}, голосов в опросах: ${s.votes}, в среднем ${s.avg.toFixed(1)} реакции на пост.`,
    `Рубрики (средняя отдача на пост):\n${s.byRubric.map((r) => `- ${r.name}: ${r.n} постов, ${r.avg.toFixed(1)}`).join('\n') || '- нет данных'}`,
    `Концовки:\n${s.byEnding.map((e) => `- ${ENDING_NAMES[e.ending] || e.ending}: ${e.avg.toFixed(1)}`).join('\n') || '- мало данных'}`,
    `Посты недели (реакции, голоса):\n${posts.slice(0, 25).map((p) => `- [${RUBRIC_NAMES[p.rubric] || p.rubric}] ${p.title} — ${p.reactions || 0} / ${p.votes || 0}`).join('\n') || '- нет'}`,
    `Вопросы подписчиков за неделю (${questions}):\n${(state.questions || []).slice(-8).map((q) => `- ${q.text}`).join('\n') || '- нет'}`,
    `Рубрики бота: ${Object.values(RUBRIC_NAMES).filter((n) => n !== 'На выбор бота').join(', ')}.`,
  ];
  return lines.join('\n\n');
}

export async function weeklyThoughts({ llm, state, now, nums }) {
  const raw = await llm(WEEKLY_SYSTEM, weeklyPrompt({ state, now, nums }));
  const j = parseJsonLoose(raw);
  const thoughts = (Array.isArray(j.thoughts) ? j.thoughts : [])
    .map((t) => String(t || '').replace(/[<>*_#]/g, '').replace(/\s+/g, ' ').trim().slice(0, 300))
    .filter((t) => t.length > 10)
    .slice(0, 3);
  const ideas = (Array.isArray(j.ideas) ? j.ideas : [])
    .map((i) => ({ title: cleanShort(i?.title, 95), why: cleanShort(i?.why, 160) }))
    .filter((i) => !ideaProblems(i.title).length)
    .slice(0, 3);
  return { thoughts, ideas };
}

// Что бот поменяет в выборе: рубрики, которые заходят заметно лучше/хуже среднего
export function adjustmentsText(state, now) {
  const w = weightsBy(state, 'rubric', now);
  const up = Object.entries(w).filter(([, v]) => v >= 1.15).map(([r]) => RUBRIC_NAMES[r] || r);
  const down = Object.entries(w).filter(([, v]) => v <= 0.85).map(([r]) => RUBRIC_NAMES[r] || r);
  const parts = [];
  if (up.length) parts.push(`чаще ставлю: ${up.join(', ')}`);
  if (down.length) parts.push(`реже: ${down.join(', ')}`);
  return parts.length ? parts.join('; ') : 'пока данных мало — выбираю по поводам дня и чередую рубрики';
}

export const fmtCount = (n) => groupInt(n);
