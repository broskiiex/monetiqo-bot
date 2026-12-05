// Обратная связь от подписчиков: что вышло в канал и как на это отреагировали.
// Реакции приходят от Telegram (message_reaction_count), голоса — из обновлений опросов.
import { kyivNow, RUBRIC_NAMES } from './config.js';

export function isChannelChat(state, cfg, chat) {
  if (!chat) return false;
  if (state.channelId && chat.id === state.channelId) return true;
  const handle = String(cfg.channel || '').toLowerCase();
  if (chat.username && handle === `@${String(chat.username).toLowerCase()}`) return true;
  return String(cfg.channel) === String(chat.id);
}

// Запомнить опубликованный пост
export function recordPost(state, msg, info, now = new Date()) {
  if (!msg?.message_id) return null;
  if (msg.chat?.id && msg.chat.type === 'channel') state.channelId = msg.chat.id;
  const p = {
    rubric: info.rubric,
    kind: info.kind || 'post',
    title: String(info.title || '').slice(0, 140),
    hookType: info.hookType || null,
    ending: info.ending || null,
    at: now.toISOString(),
    hour: kyivNow(now).hour,
    reactions: 0,
    votes: 0,
  };
  if (info.track?.coinId) {
    p.coin = info.track.coinId;
    p.coinSymbol = info.track.symbol;
    p.price = info.track.price;
  }
  if (msg.poll?.id) p.pollId = msg.poll.id;
  // Память канала: о чём был пост — чтобы потом ответить на него продолжением
  if (info.memory) p.memory = info.memory;
  if (info.gist) p.gist = info.gist;
  state.posts[msg.message_id] = p;
  return p;
}

export function applyReactionCount(state, cfg, upd, now = new Date()) {
  if (!isChannelChat(state, cfg, upd.chat)) return false;
  const p = state.posts[upd.message_id];
  if (!p) return false;
  p.reactions = (upd.reactions || []).reduce((a, r) => a + (r.total_count || 0), 0);
  p.reactionsAt = now.toISOString();
  return true;
}

export function applyPollUpdate(state, poll) {
  if (!poll?.id) return false;
  let hit = false;
  for (const p of Object.values(state.posts)) {
    if (p.pollId === poll.id) {
      p.votes = poll.total_voter_count || 0;
      hit = true;
    }
  }
  for (const p of Object.values(state.polls)) {
    if (p.pollId === poll.id) {
      p.counts = (poll.options || []).map((o) => o.voter_count || 0);
      p.total = poll.total_voter_count || 0;
      hit = true;
    }
  }
  return hit;
}

// Опрос голосами весит меньше реакции: проголосовать проще, чем отреагировать
export const engagement = (p) => (p.reactions || 0) + 0.3 * (p.votes || 0);

function postsBetween(state, fromMs, toMs) {
  return Object.entries(state.posts)
    .map(([mid, p]) => ({ mid: Number(mid), ...p }))
    .filter((p) => {
      const t = Date.parse(p.at);
      return t >= fromMs && t <= toMs;
    });
}

// Посты, по которым уже можно судить: им больше суток (реакции успели набраться) и меньше 30 дней
export function maturePosts(state, now = new Date()) {
  return postsBetween(state, now.getTime() - 30 * 864e5, now.getTime() - 20 * 3600e3);
}

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

// Множители по полю (рубрика, концовка, тип заголовка): >1 — заходит лучше среднего.
// Сглаживаем к среднему, пока данных мало, и ограничиваем, чтобы бот не зацикливался на одном.
export function weightsBy(state, field, now = new Date(), { prior = 3, min = 0.7, max = 1.45, minPosts = 8 } = {}) {
  const posts = maturePosts(state, now).filter((p) => p[field]);
  if (posts.length < minPosts) return {};
  const avg = mean(posts.map(engagement));
  if (avg <= 0) return {};
  const groups = {};
  for (const p of posts) (groups[p[field]] ||= []).push(engagement(p));
  const out = {};
  for (const [k, list] of Object.entries(groups)) {
    const w = (list.reduce((a, b) => a + b, 0) + prior * avg) / (list.length + prior) / avg;
    out[k] = Math.max(min, Math.min(max, Number(w.toFixed(3))));
  }
  return out;
}

// Сводка за период — для недельного разбора и команды /stats
export function summary(state, now = new Date(), days = 7) {
  const posts = postsBetween(state, now.getTime() - days * 864e5, now.getTime());
  const total = posts.reduce((a, p) => a + (p.reactions || 0), 0);
  const votes = posts.reduce((a, p) => a + (p.votes || 0), 0);
  const by = {};
  for (const p of posts) (by[p.rubric] ||= []).push(p);
  const byRubric = Object.entries(by)
    .map(([rubric, list]) => ({ rubric, name: RUBRIC_NAMES[rubric] || rubric, n: list.length, avg: mean(list.map(engagement)) }))
    .sort((a, b) => b.avg - a.avg);
  const endings = {};
  for (const p of posts) if (p.ending) (endings[p.ending] ||= []).push(engagement(p));
  const byEnding = Object.entries(endings)
    .filter(([, l]) => l.length >= 2)
    .map(([ending, l]) => ({ ending, n: l.length, avg: mean(l) }))
    .sort((a, b) => b.avg - a.avg);
  const top = [...posts].filter((p) => engagement(p) > 0).sort((a, b) => engagement(b) - engagement(a)).slice(0, 3);
  return { days, count: posts.length, reactions: total, votes, avg: posts.length ? total / posts.length : 0, byRubric, byEnding, top };
}

// Прирост подписчиков за n дней
export function subsGrowth(state, now = new Date(), days = 7) {
  const dates = Object.keys(state.subs || {}).sort();
  if (!dates.length) return null;
  const last = dates.at(-1);
  const cut = new Date(now.getTime() - days * 864e5).toISOString().slice(0, 10);
  const base = dates.find((d) => d >= cut) || dates[0];
  return { now: state.subs[last], delta: state.subs[last] - state.subs[base], since: base };
}

export const ENDING_NAMES = {
  plain: 'без концовки, на факте',
  punch: 'цепляющая деталь в конце',
  vote: 'голосование реакциями',
  more: '«накидай 🔥 — разберу»',
  share: '«сохрани и перешли»',
  wish: 'пожелание',
  question: 'вопрос с вариантами',
};
