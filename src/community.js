// Подписчики: ответы на «что такое …» в комментариях и в личке бота, сбор вопросов для постов-ответов.
import { askedTerm, findTerm, termAnswerHtml } from './glossary.js';
import { escapeHtml } from './format.js';
import { kyivNow, GROUP_REPLIES_PER_DAY } from './config.js';
import { isChannelChat } from './stats.js';

const CRYPTO_RE = /крипт|биткоин|биток|btc|эфир|eth|монет|бирж|кошел|usdt|\bton\b|тон|токен|coin|солан|\bsol\b|курс|рынок|стейк|майн|альт|памп|дамп|шорт|лонг|плеч|дроп|nft|defi|ставк|фрс|etf|халвинг|binance|bybit|okx/i;
// \b в JS не работает с кириллицей, поэтому граница слова — пробел, знак или конец строки
const QUESTION_START = /^(как|почему|зачем|что|когда|где|куда|сколько|стоит ли|можно ли|есть ли|а если|кто|какой|какая|какие|чем|будет ли|правда ли)(?=[\s,?!.]|$)/i;

export function looksLikeQuestion(text) {
  const t = String(text || '').trim();
  if (t.length < 12 || t.length > 300) return false;
  if (/https?:\/\/|t\.me\//i.test(t)) return false;
  const isQ = t.includes('?') || QUESTION_START.test(t);
  return isQ && (CRYPTO_RE.test(t) || Boolean(findTerm(t)));
}

const normQ = (s) => String(s).toLowerCase().replace(/[^\p{L}\d ]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 50);

export function storeQuestion(state, { text, postMid, now }) {
  const key = normQ(text);
  if (state.questions.some((q) => normQ(q.text) === key)) return null;
  const q = { id: `q${state.nextId++}`, text: String(text).replace(/\s+/g, ' ').trim(), postMid: postMid || null, at: now.toISOString(), status: 'new' };
  state.questions.push(q);
  return q;
}

function replyBudget(state, now, key, perDay) {
  const day = kyivNow(now).date;
  const k = `${day}:${key}`;
  if ((state.replies[k] || 0) >= perDay) return false;
  state.replies[k] = (state.replies[k] || 0) + 1;
  return true;
}

// Сообщение в группе обсуждений канала
export async function handleGroupMessage(ctx, msg) {
  const { state, cfg, tg, now } = ctx;
  // Автопересылка поста канала в группу — так узнаём, какая группа наша
  if (msg.is_automatic_forward) {
    if (!state.groupId && isChannelChat(state, cfg, msg.sender_chat || msg.forward_origin?.chat)) state.groupId = msg.chat.id;
    return 'forward';
  }
  const groupId = cfg.groupId || state.groupId;
  if (!groupId || msg.chat?.id !== groupId) return 'other-group';
  if (msg.sender_chat || msg.from?.is_bot) return 'skip';
  const text = msg.text || msg.caption || '';
  if (!text || text.startsWith('/')) return 'skip';
  const entry = askedTerm(text);
  if (entry) {
    if (state.settings.replies === false) return 'replies-off';
    // Одно и то же слово в группе — не чаще раза в час, всего — не больше лимита в день
    const termKey = `term:${entry.id}`;
    const last = state.replies[termKey];
    if (last && now.getTime() - Date.parse(last) < 3600e3) return 'term-cooldown';
    if (!replyBudget(state, now, 'group', GROUP_REPLIES_PER_DAY)) return 'limit';
    state.replies[termKey] = now.toISOString();
    await tg.sendText(groupId, termAnswerHtml(entry, escapeHtml), {
      reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true },
      disable_notification: true,
    });
    return 'answered';
  }
  if (looksLikeQuestion(text)) {
    storeQuestion(state, { text, postMid: msg.reply_to_message?.forward_origin?.message_id, now });
    return 'question';
  }
  return 'skip';
}

export const PUBLIC_HELP = (channel) =>
  `Я бот канала ${escapeHtml(channel)} 👋\n\nНапиши любое крипто-слово или спроси «что такое памп», «что значит рект», «кто такие киты» — объясню по-человечески.\n\nРазборы рынка и новостей — в канале.`;

// Личные сообщения от подписчиков (не владельца)
export async function handleDm(ctx, msg) {
  const { state, cfg, tg, now } = ctx;
  const text = String(msg.text || '').trim();
  const chatId = msg.chat.id;
  if (!replyBudget(state, now, `dm:${chatId}`, 25)) return 'limit';
  const entry = askedTerm(text) || (text.length <= 40 && !text.startsWith('/') ? findTerm(text) : null);
  if (entry) {
    await tg.sendText(chatId, termAnswerHtml(entry, escapeHtml));
    return 'answered';
  }
  await tg.sendText(chatId, PUBLIC_HELP(cfg.channel));
  return 'help';
}
