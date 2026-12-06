// Настройки бота. Расписание — по киевскому времени.
export const TZ = 'Europe/Kyiv';

// days: 0 — воскресенье, 1 — понедельник … 6 — суббота
// flex — свободные слоты: что в них выйдет, каждое утро решает «мозг» бота (brain.js)
const ALL = [0, 1, 2, 3, 4, 5, 6];
export const SLOTS = [
  { rubric: 'market', time: '08:00', days: ALL },
  { rubric: 'news', time: '10:30', days: ALL },
  { rubric: 'poll', time: '11:00', days: [6] },
  { rubric: 'week', time: '12:00', days: [0] },
  { rubric: 'flex', time: '13:00', days: ALL, key: 'flex1', group: 'learn' },
  { rubric: 'news', time: '15:30', days: ALL, key: 'news2' },
  { rubric: 'flex', time: '18:00', days: ALL, key: 'flex2', group: 'market' },
  { rubric: 'heatmap', time: '21:00', days: ALL },
];

// Аудитория — всё СНГ: время событий в постах пишем сразу для трёх городов.
// Астана живёт по UTC+5, как Ташкент (Asia/Tashkent — без перехода на летнее время).
export const AUDIENCE_ZONES = [
  { name: 'Киев', tz: 'Europe/Kyiv' },
  { name: 'Москва', tz: 'Europe/Moscow' },
  { name: 'Астана', tz: 'Asia/Tashkent' },
];

// Утренний план владельцу и недельный разбор канала (воскресенье)
export const PLAN_TIME = '07:40';
export const REPORT_TIME = '20:30';

// ——— Мозг: из чего выбирает свободные слоты ———
// learn — «понять крипту» (лёгкое, днём), market — «рынок и истории» (вечером)
export const GROUPS = {
  // Словарь сленга убран по решению владельца: канал не обучающий. Объяснения слов остались только в комментариях.
  learn: ['plain', 'scam', 'quiz', 'vote', 'answer', 'idea', 'result'],
  // «Что ищут на CoinGecko» (почти всегда мемы) убрано из плана — тренды теперь в итогах дня
  // asset — обзор актива (шаблон E), onchain — сеть биткоина (шаблон F)
  market: ['sequel', 'chart', 'asset', 'onchain', 'why', 'number', 'ifbought', 'followup', 'calendar', 'best'],
};
// Базовая ценность рубрики; дальше её двигают поводы, реакции подписчиков и то, как давно рубрика выходила
export const BASE_SCORE = {
  slang: 1.0, plain: 0.85, scam: 0.75, quiz: 0.9, vote: 0.7, answer: 1.7, idea: 1.3,
  why: 0.9, trending: 0.6, number: 0.9, ifbought: 0.8, followup: 2.0, sequel: 2.6, chart: 1.9, asset: 1.6, onchain: 1.3, calendar: 1.8, result: 3.0, best: 2.4,
};
// Не чаще, чем столько раз за 7 дней
export const WEEKLY_CAP = { quiz: 2, vote: 1, ifbought: 2, trending: 2, chart: 3, asset: 3, onchain: 2, scam: 2, number: 3, calendar: 3, best: 1 };
// Ответы в комментариях на «что такое …»
export const GROUP_REPLIES_PER_DAY = 30;

// Сколько минут после времени слота ещё можно сделать пост (если запуск опоздал).
export const SLOT_WINDOW_MIN = 300;
// Сколько раз пробуем слот, если не удалось получить данные или текст.
export const MAX_SLOT_ATTEMPTS = 3;
// Через сколько часов неутверждённый черновик считается устаревшим.
export const DRAFT_TTL_HOURS = 36;
// Автопубликация черновиков выключена, пока владелец сам не включит её командой /delay (по умолчанию — 45 минут)
export const AUTO_DELAY_MIN = 45;

// Главные монеты для доски цен (id из CoinGecko)
export const KEY_COINS = ['bitcoin', 'ethereum', 'solana', 'binancecoin', 'ripple', 'the-open-network'];

// Молнии: порог изменения цены за час, %
// Отдельные посты — только про главные монеты. Альты и мемы — одним итогом дня (вечерняя карта рынка).
export const MAJORS = ['bitcoin', 'ethereum', 'solana', 'binancecoin', 'ripple', 'the-open-network'];
export const MEMES = ['dogecoin', 'shiba-inu', 'pepe', 'bonk', 'dogwifcoin', 'floki', 'official-trump', 'fartcoin', 'pudgy-penguins', 'spx6900', 'brett', 'popcat', 'mog-coin', 'book-of-meme', 'turbo', 'pepecoin', 'cat-in-a-dogs-world', 'peanut-the-squirrel', 'memecoin-2', 'baby-doge-coin'];
export const ALERT_RULES = {
  solana: 4,
  binancecoin: 4,
  ripple: 4,
  'the-open-network': 5,
};
export const ALERT_CHECK_EVERY_MIN = 15;
export const ALERT_COIN_COOLDOWN_H = 6;
export const ALERTS_PER_DAY = 1; // молнии по SOL, BNB, XRP, TON
// Большие движения биткоина и эфира — главная новость, у них свой лимит и приоритет над альтами.
// Срабатывает, если за час, за 4 часа или за сутки движение больше порога, или пробит круглый уровень.
export const MARKET_MOVE = {
  bitcoin: { h1: 2, h4: 4, h24: 7, step: 5000 },
  ethereum: { h1: 3, h4: 6, h24: 10, step: 250 },
};
export const MOVES_PER_DAY = 2; // по биткоину и эфиру вместе
export const MOVE_GAP_H = 4; // между молниями о большом движении
// После молнии по биткоину альты, которые просто падают или растут вместе с ним, молнией не считаются
export const FOLLOW_SUPPRESS_H = 6;
export const ATH_TOP_N = 50;
export const ATH_PER_DAY = 2;
// Ночью посты выходят без звука
export const QUIET_HOURS = { from: 23, to: 8 };

// Рубрики, которые по умолчанию публикуются сами (без утверждения)
export const DEFAULT_AUTO = ['alert', 'ath'];

// Не каждому посту нужна картинка. Доля постов рубрики, которые выходят просто текстом.
// Рубрик, где картинка — и есть содержание (карта рынка, цифра дня, «если бы купил», календарь, неделя), тут нет.
// Владелец меняет командой /pics (сколько процентов таких постов — с картинкой).
// «Простыми словами», «Как разводят», ответы и идеи — всегда текстом: шаблонная карточка с заголовком выглядела как нейросеть
export const TEXT_SHARE = { onchain: 0.25, market: 0.4, news: 0.45, why: 0.3, trending: 0.35, plain: 1, scam: 1, answer: 1, idea: 1, alert: 0.25, ath: 0.3 };

export const RUBRIC_NAMES = {
  market: 'Рынок за ночь',
  plain: 'Простыми словами',
  why: 'Почему это случилось',
  trending: 'Что сейчас ищут',
  scam: 'Как разводят',
  week: 'Неделя в цифрах',
  heatmap: 'Итоги дня',
  news: 'Разбор новости',
  poll: 'Опрос недели',
  alert: 'Молния',
  ath: 'Новый рекорд',
  slang: 'Словарь криптана',
  quiz: 'Проверь себя',
  number: 'Цифра дня',
  ifbought: 'Если бы купил год назад',
  followup: 'Что было дальше',
  sequel: 'Продолжение истории',
  chart: 'По графику',
  asset: 'Обзор актива',
  onchain: 'Сеть биткоина',
  calendar: 'Неделя впереди',
  answer: 'Ответ подписчику',
  idea: 'Разбор',
  vote: 'О чём написать',
  result: 'Итоги прогноза',
  best: 'Лучшее за неделю',
  flex: 'На выбор бота',
};

export function loadEnv(env = process.env) {
  // Пустое значение = настройки по умолчанию; менять удобнее командой /auto в боте
  const auto = env.AUTO_PUBLISH
    ? env.AUTO_PUBLISH.split(',').map((s) => s.trim()).filter(Boolean)
    : DEFAULT_AUTO;
  return {
    token: env.TG_BOT_TOKEN || '',
    ownerId: Number(env.TG_OWNER_ID || 0),
    channel: env.TG_CHANNEL || '@MONETIQO',
    channelHandle: env.CHANNEL_HANDLE || env.TG_CHANNEL || '@MONETIQO',
    channelTitle: env.CHANNEL_TITLE || 'MONETIQO',
    llmProvider: env.LLM_PROVIDER || (env.GEMINI_API_KEY ? 'gemini' : env.ANTHROPIC_API_KEY ? 'claude' : ''),
    geminiKey: env.GEMINI_API_KEY || '',
    geminiModel: env.GEMINI_MODEL || '',
    anthropicKey: env.ANTHROPIC_API_KEY || '',
    claudeModel: env.CLAUDE_MODEL || '',
    coingeckoKey: env.COINGECKO_KEY || '',
    // Группа обсуждений канала (необязательно: бот сам узнает её по первому комментарию)
    groupId: env.TG_GROUP_ID ? Number(env.TG_GROUP_ID) : null,
    autoPublish: auto,
    statePath: env.STATE_PATH || 'state/state.json',
  };
}

export function validateEnv(cfg) {
  const missing = [];
  if (!cfg.token) missing.push('TG_BOT_TOKEN');
  if (!cfg.ownerId) missing.push('TG_OWNER_ID');
  if (!cfg.llmProvider) missing.push('GEMINI_API_KEY или ANTHROPIC_API_KEY');
  return missing;
}

// Текущее время в Киеве: дата (YYYY-MM-DD), минуты от полуночи, день недели, час.
export function kyivNow(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  const weekday = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[parts.weekday];
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
    hour: Number(parts.hour),
    weekday,
  };
}

export function ruDate(date = new Date()) {
  return new Intl.DateTimeFormat('ru-RU', { timeZone: TZ, day: 'numeric', month: 'long' }).format(date);
}

export function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function isQuiet(date = new Date()) {
  const { hour } = kyivNow(date);
  return hour >= QUIET_HOURS.from || hour < QUIET_HOURS.to;
}

// Какой слот пора делать сейчас (первый подходящий), или null.
export function dueSlot(state, date = new Date(), slots = SLOTS) {
  const now = kyivNow(date);
  for (const slot of slots) {
    if (!slot.days.includes(now.weekday)) continue;
    const start = toMinutes(slot.time);
    if (now.minutes < start || now.minutes >= start + SLOT_WINDOW_MIN) continue;
    const key = `${now.date}:${slot.key || slot.rubric}`;
    if (state.slots?.[key]) continue;
    return { rubric: slot.rubric, slotKey: key, source: 'schedule', flex: slot.rubric === 'flex' ? slot.key : undefined, group: slot.group };
  }
  return null;
}

// Слоты на сегодня — для утреннего плана
export function todaySlots(date = new Date(), slots = SLOTS) {
  const now = kyivNow(date);
  return slots
    .filter((s) => s.days.includes(now.weekday))
    .sort((a, b) => toMinutes(a.time) - toMinutes(b.time));
}
