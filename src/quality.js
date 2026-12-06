// Проверки текста: штампы, длина, заголовок и сверка цифр с данными.

const NB = '(?<![а-яё])';
const BANNED = [
  // Редакционный стандарт: без драматизма и жаргона
  [new RegExp(`лежит\\s+пластом|${NB}смыл(о|а|и)?(?![а-яё])|продавц\\S*\\s+(выдох|выдых)|выгоран\\S*\\s+продавц|${NB}дед(а|у|ом|е)?(?![а-яё])|спикир|рухн|посыпал|обычный\\s+день\\s+в\\s+крипт|нащупа\\S*\\s+дно|набежал\\S*\\s+плюс|в\\s+панике|${NB}паник(а|и|у|ой|е)(?![а-яё])|в\\s+пропасть|обвал\\s+века|кровав|${NB}пампит|${NB}дампит|ракет(а|ой|у)\\s|to\\s+the\\s+moon`, 'i'), 'драматизм или жаргон («смыло», «пластом», «паника»…) — нейтральнее, цифрами'],
  [/!\s*$/m, 'восклицательный знак — не нужен в деловом тексте'],
  // Штампы, по которым читатели узнают нейросеть
  [/(?<![а-яё])не\s+(просто|только|столько|лишь)\s[^.!?\n]{1,80}?,\s*(а|но)\s/i, '«не просто X, а Y»'],
  [/(?<![а-яё])это\s+не\s+[^.!?\n]{1,60},\s*а\s/i, '«это не X, а Y»'],
  [/масла\s+в\s+огонь|пыла(ет|ют|ла)\s+красн|против\s+течения|американск\S*\s+горк|кровав\S*\s+бан|карточн\S*\s+дом|затяжн\S*\s+пике|как\s+по\s+нотам/i, 'штампованная метафора — лучше цифра или факт'],
  [/(?<![а-яё])(буквально|по\s+сути|на\s+самом\s+деле|является|представляет\s+собой)(?![а-яё])/i, 'слово-пустышка («буквально», «по сути», «является»…)'],
  [/(завари|налива|выключай\s+(терминал|комп|график|бирж)|хорош\S*\s+(выходн|дня|вечера|ночи)|удачного\s+дня|спокойной\s+ночи|пусть\s+[^.!?\n]{0,40}(пройд|будет|принес))/i, 'пожелание читателю в конце'],
  // Мораль и советы читателю — сразу палят нейросеть
  [/без\s+суеты/i, '«без суеты»'],
  [/главное\s*(—|-|:)?\s*(не\s|без\s|сохраня|держ|помн|не\s+забыва)/i, 'мораль «главное — …»'],
  [/холодн\S*\s+голов/i, '«холодная голова»'],
  [/не\s+паник/i, '«не паникуй»'],
  [/руку\s+на\s+пульсе/i, '«руку на пульсе»'],
  [/(докупа|продаёшь|продаешь|продаете|продаёте|откупа)[^.!\n]*\?/i, 'вопрос «покупаешь или продаёшь»'],
  [/(а|и)\s+(ты|вы)\s+что\s+(думаешь|думаете|делаешь|делаете)/i, 'вопрос к читателю'],
  [/(рынок|всё|все)\s+(тянет|потянуло|тянут)\s+(вниз|за\s+собой)|за\s+ним\s+(тянется|потянулся)\s+(весь\s+)?рынок/i, 'банальность «биткоин тянет рынок»'],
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
  [/(стоит\s+помнить|не\s+стоит\s+забывать)/i, '«стоит помнить / не стоит забывать»'],
  [/(время|будущее)\s+покажет/i, '«время покажет»'],
  [/таким\s+образом/i, '«таким образом»'],
  [/(^|[.!?]\s+|\n)(в\s+итоге|итого)[,\s]/i, 'вывод «в итоге»'],
  [/игра\S*\s+ключев\S*\s+рол/i, '«играет ключевую роль»'],
  [/свидетельству\S*\s+о\s/i, '«свидетельствует о»'],
  [/(эксперты|аналитики)\s+(считают|отмечают|говорят|полагают|уверены)|по\s+мнению\s+(экспертов|аналитиков)/i, 'безымянные «эксперты»'],
  [/(^|[\s,.!?])это\s+не\s+[^.,!?\n]{1,30},\s*а\s/i, 'шаблон «это не …, а …»'],
  [/перспективы\s+огромн|светл\S*\s+будущ/i, 'утешительный финал'],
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

// exempt — обороты, которые можно в этом посте (например, «иксы», когда слово «иксы» и объясняем)
export function bannedIn(text, exempt = []) {
  return BANNED.filter(([re, name]) => !exempt.includes(name) && re.test(text)).map(([, name]) => `запрещённый оборот: ${name}`);
}

export function checkHookNotNumber(h) {
  return /^\s*[+−\-]?\d/.test(h) ? ['заголовок начинается с цифры, а последние уже так начинались'] : [];
}

export function checkHook(hook, { allowed, mode, exempt = [] }) {
  const p = [];
  if (!hook) return ['пустой заголовок'];
  if (hook.length > 75) p.push(`заголовок длиннее 70 символов (${hook.length})`);
  if (hook.length < 15) p.push('заголовок слишком короткий');
  if (BAD_HOOK_START.test(hook)) p.push('заголовок начинается с запрещённого слова');
  if ((hook.match(EMOJI) || []).length) p.push('эмодзи в заголовке');
  p.push(...bannedIn(hook, exempt));
  p.push(...checkNumbers(hook, allowed, mode));
  return p;
}

const MAX_LEN = { short: 310, normal: 440, long: 680 };

// Пересказ, а не копия: 6 слов подряд из заголовка или описания новости — уже списано
const words = (t) => String(t).toLowerCase().replace(/ё/g, 'е').match(/[\p{L}\d]+/gu) || [];
export function copiedFrom(body, sources = [], n = 6) {
  const src = new Set();
  for (const s of sources) {
    const w = words(s);
    for (let i = 0; i + n <= w.length; i++) src.add(w.slice(i, i + n).join(' '));
  }
  if (!src.size) return null;
  const b = words(body);
  for (let i = 0; i + n <= b.length; i++) {
    const g = b.slice(i, i + n).join(' ');
    if (src.has(g)) return g;
  }
  return null;
}

export function checkBody(body, { allowed, mode, length, ending, exempt = [], sources = [] }) {
  const p = [];
  const max = MAX_LEN[length] || 760;
  const text = String(body || '').trim();
  // Метки блоков «🎯 Уровни дня» и «📐 По графику» — часть формата: их эмодзи и тире не считаем
  const blockLines = (line) => /^\s*(🎯|📐)/u.test(line);
  const plainText = text.split('\n').filter((l) => !blockLines(l)).join('\n');
  const emoji = (plainText.match(EMOJI) || []).length;
  if (text.length < 60) p.push('текст слишком короткий');
  if (text.length > max) p.push(`текст длиннее ${max} символов (${text.length}) — сократи`);
  if (emoji > 2) p.push('больше двух эмодзи');
  // В голосовании реакциями тире — часть формата («🔥 — держу»), их не считаем
  const dashText = ending === 'vote' ? plainText.split('\n').slice(0, -1).join('\n') : plainText;
  if ((dashText.match(/—|\s–\s/g) || []).length > 3) p.push('слишком много тире — перестрой фразы через союзы');
  if (/^\s*([-•*]|\d+[.)])\s/m.test(text)) p.push('списки со значками — пиши обычными абзацами');
  if (ending) {
    const endsWithQuestion = /\?\s*\S{0,3}\s*$/.test(text);
    if (endsWithQuestion || /\?/.test(text.split('\n').filter(Boolean).at(-1) || '')) p.push('никаких вопросов к читателю в конце — нужна другая концовка');
    if (ending === 'vote' && emoji < 2) p.push('в голосовании реакциями нужны два варианта с эмодзи');
    if (ending === 'more' && !text.includes('🔥')) p.push('в концовке попроси поставить 🔥');
  }
  // «X, а не Y»: одно — можно, если правда поправляет частое заблуждение; два и больше или в конце — штамп
  const contrasts = plainText.match(/,\s*а\s+не\s+[а-яё]/gi) || [];
  // Последняя фраза-«мудрость» без цифр: «рынок всегда…», «капитал горит одинаково»
  const paras = plainText.split('\n').map((l) => l.trim()).filter(Boolean);
  const lastPara = (ending === 'vote' ? paras.slice(0, -1) : paras).at(-1) || '';
  const lastSentence = (lastPara.match(/[^.!?]+[.!?]*$/) || [''])[0];
  if (contrasts.length >= 2 || /,\s*а\s+не\s+[а-яё]/i.test(lastPara)) p.push('противопоставления «X, а не Y» — скажи прямо, что есть (максимум одно и не в конце)');
  if (!/\d/.test(lastSentence) && /(всегда|никогда|(?<![а-яё])люб(ой|ого|ое|ому|ая)(?![а-яё])|одинаково|без\s+лишних|не\s+прощает|как\s+известно|так\s+устроен|таков\s+рынок|вот\s+почему|в\s+этом\s+и\s+(есть|заключ))/i.test(lastSentence)) {
    p.push('последняя фраза — мораль или «мудрость»; закончи конкретным фактом');
  }
  p.push(...bannedIn(plainText, exempt));
  p.push(...checkRepeats(plainText));
  if ((text.match(/«/g) || []).length !== (text.match(/»/g) || []).length) p.push('незакрытые кавычки «»');
  p.push(...checkNumbers(body, allowed, mode));
  const copied = copiedFrom(body, sources);
  if (copied) p.push(`кусок списан из источника («${copied}…») — перескажи своими словами`);
  return [...new Set(p)];
}

// Одна и та же цифра в разных абзацах: процент называем один раз, цену — не больше чем в двух абзацах
export function checkRepeats(text) {
  const paras = String(text).split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  const pct = new Map();
  const usd = new Map();
  paras.forEach((para, i) => {
    for (const m of para.matchAll(/[+−-]?\d{1,4}(?:[.,]\d{1,2})?\s?%/g)) {
      const k = m[0].replace(/[+−-]|\s/g, '');
      if (!pct.has(k)) pct.set(k, new Set());
      pct.get(k).add(i);
    }
    for (const m of para.matchAll(/\d[\d\s\u00a0]{2,}(?:[.,]\d+)?\s?\$/g)) {
      const k = m[0].replace(/[\s\u00a0$]/g, '');
      if (!usd.has(k)) usd.set(k, new Set());
      usd.get(k).add(i);
    }
  });
  const out = [];
  for (const [k, set] of pct) if (set.size >= 2) out.push(`${k} повторяется в нескольких абзацах — назови один раз`);
  for (const [k, set] of usd) if (set.size >= 3) out.push(`цена ${k} $ повторяется в каждом абзаце — назови один-два раза`);
  return out;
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
  const cardTitle = cleanHook(obj.cardTitle || '');
  return { hooks, body, cardTitle };
}

// Проверяем весь ответ: оставляем годные заголовки, возвращаем проблемы
export function review(parsed, opts) {
  const goodHooks = [];
  const goodIdx = [];
  const hookProblems = [];
  parsed.hooks.forEach((h, i) => {
    const p = checkHook(h, opts);
    if (p.length) hookProblems.push(`заголовок «${h}»: ${p.join('; ')}`);
    else {
      goodHooks.push(h);
      goodIdx.push(i);
    }
  });
  const bodyProblems = checkBody(parsed.body, opts);
  const problems = [...bodyProblems];
  if (!goodHooks.length) problems.push(...hookProblems);
  return { ok: problems.length === 0, hooks: goodHooks, hookIdx: goodIdx, body: parsed.body, cardTitle: parsed.cardTitle, problems };
}

// Короткая проверка для текстов, которые пишет «мозг» (идеи постов, причины в плане)
export function cleanShort(s, max = 140) {
  const t = cleanHook(String(s || '')).replace(/[<>]/g, '');
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function ideaProblems(title) {
  const p = [];
  if (title.length < 15 || title.length > 95) p.push('длина');
  p.push(...bannedIn(title));
  if (/\d/.test(title) && /%|\$|руб|грн/.test(title)) p.push('цифры');
  return p;
}
