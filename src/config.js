// Настройки бота. Расписание — по киевскому времени.
export const TZ = 'Europe/Kyiv';

// days: 0 — воскресенье, 1 — понедельник … 6 — суббота
export const SLOTS = [
  { rubric: 'market', time: '08:00', days: [0, 1, 2, 3, 4, 5, 6] },
  { rubric: 'news', time: '10:30', days: [0, 1, 2, 3, 4, 5, 6] },
  { rubric: 'poll', time: '11:00', days: [6] },
  { rubric: 'week', time: '12:00', days: [0] },
  { rubric: 'plain', time: '13:00', days: [0, 1, 2, 3, 4, 5, 6] },
  { rubric: 'news', time: '15:30', days: [0, 1, 2, 3, 4, 5, 6], key: 'news2' },
  { rubric: 'why', time: '18:00', days: [1, 3, 5] },
  { rubric: 'trending', time: '18:00', days: [2, 6] },
  { rubric: 'scam', time: '18:00', days: [4] },
  { rubric: 'heatmap', time: '21:00', days: [0, 1, 2, 3, 4, 5, 6] },
];

// Утренний план владельцу
export const PLAN_TIME = '07:40';

// Сколько минут после времени слота ещё можно сделать пост (если запуск опоздал).
export const SLOT_WINDOW_MIN = 300;
// Сколько раз пробуем слот, если не удалось получить данные или текст.
export const MAX_SLOT_ATTEMPTS = 3;
// Через сколько часов неутверждённый черновик считается устаревшим.
export const DRAFT_TTL_HOURS = 36;

// Главные монеты для доски цен (id из CoinGecko)
export const KEY_COINS = ['bitcoin', 'ethereum', 'solana', 'binancecoin', 'ripple', 'the-open-network'];

// Молнии: порог изменения цены за час, %
export const ALERT_RULES = {
  bitcoin: 2,
  ethereum: 3,
  topN: 20, // остальные монеты из топ-20
  other: 6,
};
export const ALERT_CHECK_EVERY_MIN = 15;
export const ALERT_COIN_COOLDOWN_H = 6;
export const ALERTS_PER_DAY = 4;
export const ATH_TOP_N = 50;
export const ATH_PER_DAY = 2;
// Ночью посты выходят без звука
export const QUIET_HOURS = { from: 23, to: 8 };

// Рубрики, которые по умолчанию публикуются сами (без утверждения)
export const DEFAULT_AUTO = ['alert', 'ath'];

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
};

export function loadEnv(env = process.env) {
  // Пустое значение = настройки по умолчанию; менять удобнее командой /auto в боте
  const auto = env.AUTO_PUBLISH
    ? env.AUTO_PUBLISH.split(',').map((s) => s.trim()).filter(Boolean)
    : DEFAULT_AUTO;
  return {
    token: env.TG_BOT_TOKEN || '',
    ownerId: Number(env.TG_OWNER_ID || 0),
    channel: env.TG_CHANNEL || '@kriptafakty',
    channelHandle: env.CHANNEL_HANDLE || env.TG_CHANNEL || '@kriptafakty',
    channelTitle: env.CHANNEL_TITLE || 'Крипто Факты',
    llmProvider: env.LLM_PROVIDER || (env.GEMINI_API_KEY ? 'gemini' : env.ANTHROPIC_API_KEY ? 'claude' : ''),
    geminiKey: env.GEMINI_API_KEY || '',
    geminiModel: env.GEMINI_MODEL || '',
    anthropicKey: env.ANTHROPIC_API_KEY || '',
    claudeModel: env.CLAUDE_MODEL || '',
    coingeckoKey: env.COINGECKO_KEY || '',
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
    return { rubric: slot.rubric, slotKey: key, source: 'schedule' };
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
