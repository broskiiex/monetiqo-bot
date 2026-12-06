// Поддельные Telegram и нейросеть для тестов: бот гоняется целиком, без сети.
import { loadEnv } from '../src/config.js';
import { parseRss } from '../src/data.js';
import { makeMarkets, GLOBAL, FNG, TRENDING, RSS, RSS_RU, makeChart, CHAIN, ONCHAIN, makeHourly } from './fixtures.js';

export const CHANNEL_ID = -1001234;

export function fakeTg() {
  const log = [];
  let mid = 100;
  const updates = [];
  const pollResults = {};
  const chatOf = (chat) => (chat === '@MONETIQO' ? { id: CHANNEL_ID, type: 'channel', username: 'MONETIQO' } : { id: chat, type: typeof chat === 'number' && chat < 0 ? 'supergroup' : 'private' });
  return {
    log,
    updates,
    pollResults,
    getUpdates: async (offset) => updates.filter((u) => u.update_id >= offset),
    sendPhotoBuffer: async (chat, buf, opts) => {
      log.push({ m: 'photo', chat, size: buf.length, caption: opts.caption, kb: opts.replyMarkup, replyTo: opts.replyTo });
      return { message_id: ++mid, chat: chatOf(chat), photo: [{ file_id: 'small' }, { file_id: `file${mid}` }] };
    },
    sendPhotoId: async (chat, fileId, opts) => {
      log.push({ m: 'photoId', chat, fileId, caption: opts.caption, replyTo: opts.replyTo });
      return { message_id: ++mid, chat: chatOf(chat) };
    },
    sendText: async (chat, text, extra) => {
      log.push({ m: 'text', chat, text, kb: extra?.reply_markup, reply: extra?.reply_parameters });
      return { message_id: ++mid, chat: chatOf(chat) };
    },
    sendPoll: async (chat, q, options, opts = {}) => {
      log.push({ m: 'poll', chat, q, options, quiz: opts.quiz });
      ++mid;
      return { message_id: mid, chat: chatOf(chat), poll: { id: `poll${mid}` } };
    },
    stopPoll: async (chat, id) => {
      log.push({ m: 'stopPoll', chat, id });
      const counts = pollResults[id] || [0, 0, 0, 0];
      return { id: `poll${id}`, options: counts.map((voter_count, i) => ({ text: `o${i}`, voter_count })), total_voter_count: counts.reduce((a, b) => a + b, 0) };
    },
    memberCount: async () => 1240,
    editCaption: async (chat, id, caption) => log.push({ m: 'editCaption', id, caption }),
    editText: async (chat, id, text) => log.push({ m: 'editText', id, text }),
    editMarkup: async (chat, id, kb) => log.push({ m: 'editMarkup', id, kb }),
    answer: async (id, text) => log.push({ m: 'answer', text }),
    deleteMessage: async (chat, id) => log.push({ m: 'delete', chat, id }),
  };
}

// Концовка под задание в промпте
function endingFor(user) {
  if (user.includes('голосованием реакциями')) return '🔥 — держу, 🐳 — уже продал.';
  if (user.includes('поставьте 🔥')) return 'Если тема интересна, поставьте 🔥, разберём подробнее, кто за этим стоит.';
  if (user.includes('сохранить пост')) return 'Сохрани и перешли тому, кто только заходит в крипту.';
  if (user.includes('пожеланием')) return 'Спокойного вечера и ровных графиков.';
  return 'Рынок, как обычно, никого не спрашивает.';
}

const EVERGREEN = ['Простыми словами', 'Как разводят', 'Ответ подписчику', 'Рубрика «Разбор»'];

// Поддельная нейросеть: пишет посты только из цифр, которые есть в ДАННЫХ; умеет быть редактором
export function fakeLlm(calls, { editor = { flex1: 'L1', flex2: 'M1' }, weekly = null } = {}) {
  return async (system, user) => {
    calls.push(user);
    if (system.includes('Каждое утро ты решаешь')) {
      return JSON.stringify({ flex1: { id: editor.flex1, why: 'редактор выбрал это для теста' }, flex2: { id: editor.flex2, why: 'вечером рынок' } });
    }
    if (system.includes('разбираешь прошедшую неделю')) {
      return JSON.stringify(
        weekly || {
          thoughts: ['Словарь собирает больше реакций, чем «Неделя в цифрах».', 'Вопросов в комментариях стало больше — им нужен отдельный слот.'],
          ideas: [
            { title: 'Почему биткоин падает, когда растёт доллар', why: 'спрашивали в комментариях' },
            { title: 'Как проверить, что монету можно продать', why: 'пробел в рубриках' },
            { title: 'Купить 100 $ вместо отпуска?!', why: 'должна отсеяться' },
          ],
        },
      );
    }
    const end = endingFor(user);
    if (user.includes('Сократи')) {
      return JSON.stringify({ hooks: ['Короткий заголовок про рынок крипты'], body: `Коротко: рынок спокоен, крупные монеты стоят на месте.\n\n${end}` });
    }
    const pctMatch = user.match(/[+−]\d+,\d%/);
    const evergreen = EVERGREEN.some((w) => user.includes(w));
    const hook = evergreen || !pctMatch ? 'Твои монеты лежат не в телефоне, и вот где' : `${pctMatch[0]}: главное движение на рынке`;
    const body = evergreen || !pctMatch
      ? `Кошелёк в телефоне хранит ключ, а не сами монеты. Монеты записаны в блокчейне, приложение только открывает к ним доступ.\n\nПотерял ключ, значит потерял доступ. Поэтому секретную фразу пишут на бумаге и прячут подальше от телефона.\n\n${end}`
      : `Главное изменение: ${pctMatch[0]}. Крупные монеты двигаются в одном направлении.\n\nОбъёмы торгов держатся около обычного уровня.\n\n${end}`;
    return JSON.stringify({ hooks: [hook, 'Рынок за ночь: главные изменения', 'Крупные монеты двигаются вместе'], cardTitle: 'Главное за сутки на крипторынке', body });
  };
}

export function ctxFor(now, state, tg, llmCalls, { markets, llmOpts, random = () => 0.99 } = {}) {
  const m = markets || makeMarkets({ now });
  return {
    cfg: { ...loadEnv({ TG_BOT_TOKEN: 'x', TG_OWNER_ID: '42', GEMINI_API_KEY: 'k' }) },
    state,
    now,
    tg,
    llm: fakeLlm(llmCalls, llmOpts),
    log: () => {},
    random,
    fetchers: {
      markets: async () => m,
      coinsByIds: async () => [],
      global: async () => GLOBAL,
      fng: async () => FNG,
      headlines: async () => [...parseRss(RSS, 'CoinDesk'), ...parseRss(RSS_RU, 'ForkLog')],
      trending: async () => TRENDING.map((t) => ({ ...t })),
      chart: async () => makeChart({ now }),
      hourly: async () => makeHourly({ now }),
      chain: async () => CHAIN,
      onchain: async () => ONCHAIN,
    },
  };
}

// Обычный тестовый запуск: утренний план уже был, молнии уже проверены
export function quietState(state, date, now) {
  state.lastPlanDate = date;
  state.lastAlertCheck = now.toISOString();
  return state;
}
