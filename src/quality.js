// Проверки текста: штампы, длина, заголовок и сверка цифр с данными.

const BANNED = [
  [/давайте\s+разбер[её]мся/i, '«давайте разберёмся»'],
  [/в\s+современном\s+мире/i, '«в современном мире»'],
  [/в\s+мире\s+криптовалют/i, '«в мире криптовалют»'],
  [/(важно|стоит)\s+отметить/i, '«важно/стоит отметить»'],
  [/не\s+секрет,?\s+что/i, '«не секрет, что»'],
  [/подводя\s+итог/i, '«подводя итог»'],
  [/в\s+заключени/i, '«в заключение»'],
  [/(^|[\s.!?])итак[,\s]/i, '«итак»'],
  [/(^|[^\p{L}])друзья([^\p{L}]|$)/iu, '«друзья»'],
  [/дорогие\s+подписчики/i, '«дорогие подписчики»'],
  [/не\s+просто\s+[^.,!?\n]{1,40},\s*а\s/i, 'конструкция «не просто …, а …»'],
  [/не\s+(является\s+)?финансов\S*\s+совет/i, 'дисклеймер «не финансовый совет»'],
  [/to\s+the\s+moon/i, '«to the moon»'],
  [/(^|[^\p{L}])иксы?([^\p{L}]|$)/iu, '«иксы»'],
  [/(^|[^\p{L}])успей/iu, '«успей»'],
  [/(^|\s)#[\p{L}\d_]+/u, 'хештег'],
  [/https?:\/\/|t\.me\//i, 'ссылка'],
  [/подписывайтесь|подпишись/i, 'призыв подписаться'],
  [/гарантированн/i, 'обещание гарантий'],
  [/(^|[^\p{L}])(покупай|продавай|закупайся|скупай)/iu, 'призыв покупать/продавать'],
  [/рекомендую\s+(купить|продать)/i, 'рекомендация купить/продать'],
];

const BAD_HOOK_START = /^(сегодня|новости|внимание|друзья|итак)([^\p{L}]|$)/iu;
const EMOJI = /\p{Extended_Pictographic}/gu;

export function cleanText(s) {
  return String(s || '')
    .replace(/\r/g, '')
    .replace(/\*\*|__|\*/g, '')
    .replace(/^#+\s*/gm, '')
    .replace(/^["«»“”']+|["«»“”']+$/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function cleanHook(s) {
  return cleanText(s).replace(/\s*\n\s*/g, ' ').replace(/[.。]+$/, '').trim();
}

const MULT = { тыс: 1e3, млн: 1e6, млрд: 1e9, трлн: 1e12 };
const NUM_RE = /(?<![\p{L}\d])[+\-−]?(\d{1,3}(?:[   ]\d{3})+|\d+)(?:[.,](\d+))?(\s*(?:трлн|млрд|млн|тыс)\.?)?(\s*%|\s*\$)?/gu;

export function parseNumbers(text) {
  const out = [];
  for (const m of String(text).matchAll(NUM_RE)) {
    const int = m[1].replace(/[   ]/g, '');
    const frac = m[2] ? `.${m[2]}` : '';
    let value = Number(int + frac);
    const multWord = (m[3] || '').trim().replace('.', '');
    if (multWord) value *= MULT[multWord];
    out.push({ raw: m[0].trim(), value: Math.abs(value), unit: (m[4] || '').trim(), hasMult: Boolean(multWord) });
  }
  return out;
}

function collectStrings(obj, acc = []) {
  if (obj == null) return acc;
  if (typeof obj === 'string') acc.push(obj);
  else if (typeof obj === 'number') acc.push(String(obj));
  else if (Array.isArray(obj)) obj.forEach((v) => collectStrings(v, acc));
  else if (typeof obj === 'object') Object.values(obj).forEach((v) => collectStrings(v, acc));
  return acc;
}

export function allowedNumbers(...sources) {
  const vals = [];
  for (const s of sources) for (const str of collectStrings(s)) for (const n of parseNumbers(str)) vals.push(n.value);
  return vals;
}

function isWhitelisted(n) {
  if (n.unit || n.hasMult) return false;
  const v = n.value;
  if (Number.isInteger(v) && v <= 31) return true;
  if ([48, 50, 100, 365].includes(v)) return true;
  if (Number.isInteger(v) && v >= 2008 && v <= 2035) return true;
  return false;
}

function matchesAllowed(v, allowed) {
  return allowed.some((a) => {
    const tol = a >= 1 ? Math.max(a * 0.015, 0.051) : Math.max(a * 0.03, 1e-9);
    return Math.abs(v - a) <= tol;
  });
}

export function checkNumbers(text, allowed, mode = 'strict') {
  const problems = [];
  for (const n of parseNumbers(text)) {
    if (mode === 'evergreen') {
      if (n.unit === '%' || n.unit === '$' || n.hasMult) problems.push(`в тексте есть «${n.raw}» — в этой рубрике не нужны проценты, курсы и суммы`);
      continue;
    }
    if (isWhitelisted(n)) continue;
    if (!matchesAllowed(n.value, allowed)) problems.push(`число «${n.raw}» не из ДАННЫХ — убери его или возьми цифру ровно из ДАННЫХ`);
  }
  if (mode === 'evergreen' && /(руб|грн|долл|евро|USDT)/i.test(text)) problems.push('в этой рубрике не нужны суммы в валюте');
  return problems;
}

function bannedIn(text) {
  return BANNED.filter(([re]) => re.test(text)).map(([, name]) => `запрещённый оборот: ${name}`);
}

export function checkHook(hook, { allowed, mode }) {
  const p = [];
  if (!hook) return ['пустой заголовок'];
  if (hook.length > 75) p.push(`заголовок длиннее 70 символов (${hook.length})`);
  if (hook.length < 15) p.push('заголовок слишком короткий');
  if (BAD_HOOK_START.test(hook)) p.push('заголовок начинается с запрещённого слова');
  if ((hook.match(EMOJI) || []).length) p.push('эмодзи в заголовке');
  p.push(...bannedIn(hook));
  p.push(...checkNumbers(hook, allowed, mode));
  return p;
}

export function checkBody(body, { allowed, mode, length }) {
  const p = [];
  const max = length === 'short' ? 380 : 760;
  if (!body || body.length < 60) p.push('текст слишком короткий');
  if (body.length > max) p.push(`текст длиннее ${max} символов (${body.length}) — сократи`);
  if ((body.match(EMOJI) || []).length > 1) p.push('больше одного эмодзи');
  if (length === 'normal' && !/\?\s*$/.test(body.trim())) p.push('нет вопроса к читателю в конце');
  p.push(...bannedIn(body));
  p.push(...checkNumbers(body, allowed, mode));
  return [...new Set(p)];
}

// Разбор ответа нейросети: {"hooks": [...], "body": "..."}
export function parseLlmJson(raw) {
  let s = String(raw || '').trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a === -1 || b === -1) throw new Error('В ответе нет JSON');
  const obj = JSON.parse(s.slice(a, b + 1));
  const hooks = (Array.isArray(obj.hooks) ? obj.hooks : [obj.hook]).map(cleanHook).filter(Boolean);
  const body = cleanText(obj.body);
  return { hooks, body };
}

// Проверяем весь ответ: оставляем годные заголовки, возвращаем проблемы
export function review(parsed, opts) {
  const goodHooks = [];
  const hookProblems = [];
  for (const h of parsed.hooks) {
    const p = checkHook(h, opts);
    if (p.length) hookProblems.push(`заголовок «${h}»: ${p.join('; ')}`);
    else goodHooks.push(h);
  }
  const bodyProblems = checkBody(parsed.body, opts);
  const problems = [...bodyProblems];
  if (!goodHooks.length) problems.push(...hookProblems);
  return { ok: problems.length === 0, hooks: goodHooks, body: parsed.body, problems };
}
