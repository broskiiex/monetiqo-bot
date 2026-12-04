// Состояние бота хранится в state/state.json и коммитится обратно в репозиторий после каждого запуска.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function emptyState() {
  return {
    offset: 0,
    slots: {},
    attempts: {},
    drafts: {},
    queue: [],
    used: { plain: [], scam: [], slang: [], quiz: [], number: {}, ifbought: {}, photos: [] },
    recentMovers: [],
    alerts: {},
    ath: {},
    counters: {},
    lastAlertCheck: null,
    lastPlanDate: null,
    newsUsed: [],
    lastEndings: [],
    settings: { paused: false, auto: null, alerts: true, replies: true },
    nextId: 1,
    // ——— мозг и обратная связь ———
    channelId: null, // числовой id канала (узнаём после первой публикации)
    groupId: null, // группа обсуждений канала
    posts: {}, // опубликованные посты: message_id → рубрика, заголовок, реакции, голоса
    polls: {}, // опросы в канале: message_id → прогноз / «о чём написать» и итоги
    history: [], // что бот делал: рубрика, время, тема — чтобы не повторяться
    plan: null, // план свободных слотов на сегодня
    questions: [], // вопросы подписчиков из комментариев
    ideas: [], // идеи постов, которые одобрил владелец
    subs: {}, // число подписчиков по дням
    replies: {}, // ответы в комментариях: счётчики на день и по словам
    followed: {}, // к каким постам уже был «что было дальше»
    lastReport: null,
    calendarWarned: null,
  };
}

export function normalizeState(s) {
  const base = emptyState();
  const out = { ...base, ...(s || {}) };
  out.used = { ...base.used, ...(s?.used || {}) };
  for (const k of ['posts', 'polls', 'subs', 'replies', 'followed']) out[k] = { ...(s?.[k] || {}) };
  for (const k of ['history', 'questions', 'ideas']) out[k] = [...(s?.[k] || [])];
  out.settings = { ...base.settings, ...(s?.settings || {}) };
  return out;
}

export function loadState(path) {
  try {
    return normalizeState(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return emptyState();
  }
}

export function saveState(path, state) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(state, null, 1) + '\n');
}

// Чистим старое, чтобы файл не рос бесконечно
export function pruneState(state, now = new Date()) {
  const cutoff = now.getTime() - 14 * 864e5;
  const dateCut = new Date(cutoff).toISOString().slice(0, 10);
  for (const k of Object.keys(state.slots)) if (k.slice(0, 10) < dateCut) delete state.slots[k];
  for (const k of Object.keys(state.attempts)) if (k.slice(0, 10) < dateCut) delete state.attempts[k];
  for (const k of Object.keys(state.counters)) if (k.slice(0, 10) < dateCut) delete state.counters[k];
  for (const [id, d] of Object.entries(state.drafts)) {
    if (Date.parse(d.createdAt) < now.getTime() - 4 * 864e5) delete state.drafts[id];
  }
  state.recentMovers = state.recentMovers.filter((m) => Date.parse(m.at) > now.getTime() - 3 * 864e5);
  state.newsUsed = (state.newsUsed || []).filter((m) => Date.parse(m.at) > now.getTime() - 2 * 864e5);
  state.lastEndings = (state.lastEndings || []).slice(-5);
  for (const map of [state.alerts, state.ath]) {
    for (const [id, at] of Object.entries(map)) if (Date.parse(at) < cutoff) delete map[id];
  }
  const ago = (days) => now.getTime() - days * 864e5;
  for (const [mid, p] of Object.entries(state.posts || {})) if (Date.parse(p.at) < ago(45)) delete state.posts[mid];
  for (const [mid, p] of Object.entries(state.polls || {})) if (Date.parse(p.at) < ago(21)) delete state.polls[mid];
  for (const [mid, at] of Object.entries(state.followed || {})) if (Date.parse(at) < ago(10)) delete state.followed[mid];
  state.history = (state.history || []).filter((h) => Date.parse(h.at) > ago(30)).slice(-400);
  state.questions = (state.questions || []).filter((q) => Date.parse(q.at) > ago(10)).slice(-60);
  state.ideas = (state.ideas || []).filter((i) => i.status === 'new' || Date.parse(i.at) > ago(30)).slice(-40);
  const subCut = new Date(ago(120)).toISOString().slice(0, 10);
  for (const d of Object.keys(state.subs || {})) if (d < subCut) delete state.subs[d];
  for (const k of Object.keys(state.replies || {})) if (k.slice(0, 10) < dateCut) delete state.replies[k];
  for (const k of ['number', 'ifbought']) {
    for (const [key, at] of Object.entries(state.used[k] || {})) if (Date.parse(at) < ago(60)) delete state.used[k][key];
  }
  if (state.used.slang?.length > 110) state.used.slang = state.used.slang.slice(-60);
  if (state.used.quiz?.length > 110) state.used.quiz = state.used.quiz.slice(-60);
}
