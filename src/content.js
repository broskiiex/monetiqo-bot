// Сборка материала для поста любой рубрики: факты для нейросети, картинка, служебные отметки.
import { KEY_COINS } from './config.js';
import {
  marketFacts, heatmapFacts, whyFacts, trendingFacts, weekFacts, alertFacts, athFacts, topicFacts, pollFacts, newsFacts, sym, marketMoveFacts } from './facts.js';
import {
  slangFacts, numberCandidates, numberFacts, pickIfBought, ifboughtFacts, followupFacts, calendarFacts, answerFacts, ideaFacts,
  resultFacts, bestPost, quizContent, voteContent, termContext, followupCandidates,
} from './facts-live.js';
import { rankStories, storyLines, storyMark, storyMemory, coinMemory, findSequels, storySources } from './news.js';
import { kyivNow } from './config.js';
import { technicals } from './ta.js';
import { candlesFrom } from './charts.js';
import { fmtPrice, fmtPct } from './format.js';
import { PLAIN_TOPICS, SCAM_TOPICS, pickTopic } from './topics.js';
import { termById, pickTerm } from './glossary.js';
import { upcomingEvents } from './events.js';
import { assetFacts, onchainFacts, nextAsset } from './reports.js';

export class SkipError extends Error {}

// Свечи для карточки: 4-часовые за последние days дней или дневные. Нет данных — карточка нарисует линию.
async function candlesFor(d, coinId, { hours = 24, days = 60 } = {}) {
  const h = await d.hourly(coinId).catch(() => null);
  if (!h?.prices?.length) return null;
  const all = candlesFrom(h.prices, h.volumes, hours);
  return all.slice(-Math.round((days * 24) / hours));
}

// Теханализ по монете: дневной график за год + почасовой за неделю. Не получилось — пост выйдет без него.
async function taFor(d, coin) {
  if (!coin) return null;
  const daily = await d.chart(coin.id).catch(() => null);
  if (!daily?.length) return null;
  const h = await d.hourly(coin.id).catch(() => null);
  return technicals({ id: coin.id, daily, hourly: coin.sparkline_in_7d?.price || [], price: coin.current_price, volume24: coin.total_volume, volumes: h?.volumes || [] });
}

function chartContent(coin, ta, now) {
  const ch7 = coin.price_change_percentage_7d_in_currency;
  const levels = [
    ...ta.fib.filter((x) => [0.382, 0.5, 0.618].includes(x.f)).map((x) => ({ kind: 'fib', price: x.price, label: String(x.f).replace('.', ','), priceText: fmtPrice(x.price) })),
    ...ta.supports.slice(0, 1).map((x) => ({ kind: 'support', price: x.price, label: 'поддержка', priceText: fmtPrice(x.price) })),
  ];
  const name = coin.id === 'bitcoin' ? 'БИТКОИН' : coin.id === 'ethereum' ? 'ЭФИР' : sym(coin);
  return {
    facts: {
      монета: `${coin.name} (${sym(coin)})`,
      'цена сейчас': fmtPrice(coin.current_price),
      'за 24 часа': fmtPct(coin.price_change_percentage_24h_in_currency ?? coin.price_change_percentage_24h),
      'за 7 дней': fmtPct(ch7),
      'тех. картина (посчитано по графику)': ta.facts,
    },
    card: {
      type: 'ta',
      data: {
        title: `${name} ПО ГРАФИКУ`,
        date: new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Kyiv', day: 'numeric', month: 'long' }).format(now),
        priceText: fmtPrice(coin.current_price),
        change7: ch7,
        change7Text: fmtPct(ch7),
        subtitle: ta.swing ? `Фибоначчи от ${ta.swing.down ? 'падения' : 'роста'} ${fmtPrice(ta.swing.down ? ta.swing.H : ta.swing.L)} → ${fmtPrice(ta.swing.down ? ta.swing.L : ta.swing.H)}` : 'Ключевые уровни',
        closes: ta.closes,
        levels,
        rsi: ta.rsi,
        rsiText: Number.isFinite(ta.rsi) ? `RSI ${Math.round(ta.rsi)}${ta.rsi < 30 ? ' · перепродан' : ta.rsi > 70 ? ' · перекуплен' : ''}` : '',
      },
    },
    mode: 'strict',
    title: `${coin.name} по графику`,
    meta: {},
  };
}

// ——— Продолжение истории: ответ на свой же старый пост, когда по ней появились новости ———
const sequelsToday = (state, now) => (state.history || []).filter((h) => h.rubric === 'sequel' && kyivNow(new Date(h.at)).date === kyivNow(now).date).length;

function sequelContent(s, now) {
  const { post, story } = s;
  const when = new Date(post.at);
  const time = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Kyiv', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(when);
  const coin = story.items.flatMap((i) => i.coins)[0];
  return {
    rubric: 'sequel',
    facts: {
      'наш прошлый пост': { когда: time, заголовок: post.title, 'что мы тогда писали': post.gist || 'только заголовок' },
      'что нужно сделать': 'рассказать, что нового случилось в этой истории после нашего поста (новости — в блоке НОВОСТИ)',
    },
    news: storyLines(story),
    sources: storySources(story),
    newsAt: Math.max(...story.items.map((i) => i.time || 0)) || null,
    mode: 'strict',
    kind: 'text',
    card: null,
    replyTo: Number(s.mid),
    title: `Продолжение: ${post.title}`,
    memory: storyMemory(story, post.memory),
    meta: { story: storyMark(story, now), sequelOf: String(s.mid) },
    track: coin ? { coinId: coin.id, symbol: sym(coin), price: coin.current_price } : null,
  };
}

// Что искать на фото: по теме новости, иначе по монете. Только предметы и места — без имён людей.
const TOPIC_PHOTO = {
  hack: ['hacker computer', 'cyber security'],
  etf: ['stock exchange', 'wall street'],
  sec: ['courthouse', 'gavel'],
  regulation: ['courthouse', 'gavel'],
  fed: ['federal reserve building', 'bank building'],
  liquidations: ['stock market screen', 'trading charts'],
  tether: ['dollar banknotes'],
  binance: ['trading charts'],
  coinbase: ['trading charts'],
  telegram: ['smartphone'],
  trump: ['white house washington'],
  blackrock: ['skyscrapers'],
  strategy: ['office building'],
};
export function photoQueries(story) {
  const topics = story.items.flatMap((i) => i.topics.map((t) => t.k));
  const coins = story.items.flatMap((i) => i.coins.map((c) => c.id));
  const out = [];
  for (const k of topics) out.push(...(TOPIC_PHOTO[k] || []));
  if (coins.includes('bitcoin')) out.push('bitcoin');
  if (coins.includes('ethereum')) out.push('ethereum');
  out.push('bitcoin', 'cryptocurrency');
  return [...new Set(out)].slice(0, 4);
}

export async function buildContent(ctx, job) {
  const d = ctx.data;
  const { now, state } = ctx;
  const rnd = ctx.random || Math.random;
  const rubric = job.rubric;
  // Переписать молнию или рекорд: монету берём заново по id
  if ((rubric === 'alert' || rubric === 'ath') && !job.coin && job.coinId) {
    const coin = (await d.markets()).find((c) => c.id === job.coinId);
    if (!coin) throw new Error('монета пропала из топа');
    job = { ...job, coin };
  }
  switch (rubric) {
    case 'market': {
      const markets = await d.markets();
      const built = { ...marketFacts({ markets, extra: await d.extra(), global: await d.global(), fng: await d.fng(), now }), mode: 'strict', title: 'Рынок за ночь' };
      // Уровни биткоина на сегодня — каждый день; полная тех. картина — когда рынок сильно двинулся
      const btc = markets.find((c) => c.id === 'bitcoin');
      const ta = await taFor(d, btc);
      if (ta) {
        built.facts['уровни биткоина на сегодня (по графику)'] = ta.today;
        const big = Math.abs(btc.price_change_percentage_24h_in_currency ?? 0) >= 3 || Math.abs(btc.price_change_percentage_7d_in_currency ?? 0) >= 8;
        const taFresh = !state.lastTaAt || now.getTime() - Date.parse(state.lastTaAt) > 8 * 3600e3;
        if (big && taFresh) {
          built.facts['тех. картина биткоина (посчитано по графику)'] = ta.facts;
          built.meta = { ...(built.meta || {}), ta: now.toISOString() };
        }
      }
      return built;
    }
    case 'chart': {
      const markets = await d.markets();
      const coin = markets.find((c) => c.id === (job.coinId || 'bitcoin'));
      const ta = await taFor(d, coin);
      if (!ta) throw new SkipError('не удалось получить график для теханализа');
      const built = chartContent(coin, ta, now);
      const candles = await candlesFor(d, coin.id, { hours: 24, days: 90 });
      if (candles) built.card.data.candles = candles;
      return { ...built, meta: { ta: now.toISOString() } };
    }
    case 'asset': {
      // Шаблон E: обзор одной из главных монет — по кругу, кого давно не было
      const markets = await d.markets();
      const id = job.coinId || nextAsset(state.used.asset || []);
      const coin = markets.find((c) => c.id === id) || (await d.coinsByIds([id]).catch(() => []))[0];
      if (!coin) throw new SkipError(`нет данных по ${id}`);
      const daily = await d.chart(coin.id).catch(() => []);
      const ta = await taFor(d, coin);
      const candles = await candlesFor(d, coin.id, { hours: 24, days: 90 });
      const built = assetFacts({ coin, daily, ta, candles, now });
      const title = `Обзор: ${built.card.data.name}`;
      return { ...built, mode: 'strict', title, memory: coinMemory(coin.id, title), track: { coinId: coin.id, symbol: sym(coin), price: coin.current_price } };
    }
    case 'onchain': {
      // Шаблон F: сеть биткоина — комиссии, мемпул, хешрейт, сложность, халвинг
      const onchain = await d.onchain().catch(() => null);
      const btc = (await d.markets()).find((c) => c.id === 'bitcoin');
      const built = onchainFacts({ onchain, btc, now });
      return { ...built, mode: 'strict', title: 'Сеть биткоина' };
    }
    case 'heatmap': {
      const markets = await d.markets();
      const stories = rankStories({ headlines: await d.headlines(), markets, now }).slice(0, 3);
      const built = { ...heatmapFacts({ markets, now }), news: stories.flatMap((st) => storyLines(st, 2)), mode: 'strict', title: 'Итоги дня' };
      const tr = await d.trending().catch(() => []);
      const hot = tr.slice(0, 4).map((it) => `${String(it.symbol || '').toUpperCase()}${Number.isFinite(it.data?.price_change_percentage_24h?.usd) ? ` ${fmtPct(it.data.price_change_percentage_24h.usd)}` : ''}`).filter((x) => x.trim());
      if (hot.length) built.facts['что больше всего ищут на CoinGecko'] = hot.join(', ');
      return built;
    }
    case 'news': {
      const markets = await d.markets();
      // Есть развитие истории, о которой мы уже писали, — вместо новой новости отвечаем на свой пост (не чаще раза в день)
      if (job.source === 'schedule' && !sequelsToday(state, now)) {
        const s = findSequels({ headlines: await d.headlines(), markets, posts: state.posts, used: state.newsUsed, now })[0];
        if (s && (s.sim >= 0.25 || new Set(s.story.items.map((i) => i.source)).size >= 2)) return sequelContent(s, now);
      }
      const [story] = rankStories({ headlines: await d.headlines(), markets, used: state.newsUsed, posts: state.posts, now });
      if (!story) throw new Error('нет свежих новостей, которые ещё не разбирали');
      const built = newsFacts({ story, now });
      const coin = story.items.flatMap((i) => i.coins)[0];
      // Фото к новости из открытых лицензий; не нашлось — останется фирменная карточка
      const photo = job.textOnly ? null : await d.photo(photoQueries(story), state.used.photos || []).catch(() => null);
      if (photo) {
        built.card.photo = photo;
        built.meta = { ...built.meta, photo: photo.id };
      } else {
        // без живого фото новость выходит текстом — шаблонная карточка с заголовком смотрится как нейросеть
        built.preferText = true;
      }
      return { ...built, mode: 'strict', title: story.items[0].title, memory: storyMemory(story), track: coin ? { coinId: coin.id, symbol: sym(coin), price: coin.current_price } : null };
    }
    case 'sequel': {
      if (job.source !== 'manual' && sequelsToday(state, now)) throw new SkipError('продолжение истории сегодня уже было');
      const list = findSequels({ headlines: await d.headlines(), markets: await d.markets(), posts: state.posts, used: state.newsUsed, now });
      const s = (job.postMid && list.find((x) => String(x.mid) === String(job.postMid))) || list[0];
      if (!s) throw new SkipError('по прошлым постам канала пока ничего нового — продолжать нечего');
      return sequelContent(s, now);
    }
    case 'why': {
      const built = whyFacts({ markets: await d.markets(), headlines: await d.headlines(), recentMovers: state.recentMovers, now });
      const coin = (await d.markets()).find((c) => c.id === built.meta.mover.id);
      const candles = coin ? await candlesFor(d, coin.id, { hours: 24, days: 45 }) : null;
      if (candles) Object.assign(built.card.data, { candles, candleHours: 24 });
      const title = `Почему ${built.card.data.name} ${built.card.data.change24 > 0 ? 'вырос' : 'упал'}`;
      return { ...built, mode: 'strict', title, memory: coin ? coinMemory(coin.id, title) : null, track: coin ? { coinId: coin.id, symbol: sym(coin), price: coin.current_price } : null };
    }
    case 'trending':
      return { ...trendingFacts({ trending: await d.trending(), headlines: await d.headlines(), now }), mode: 'strict', title: 'Что сейчас ищут' };
    case 'week':
      return { ...weekFacts({ markets: await d.markets(), fng: await d.fng(), now }), mode: 'strict', title: 'Неделя в цифрах' };
    case 'plain':
    case 'scam': {
      const list = rubric === 'plain' ? PLAIN_TOPICS : SCAM_TOPICS;
      const pick = Number.isInteger(job.topicIdx) && list[job.topicIdx] ? { idx: job.topicIdx, topic: list[job.topicIdx], reset: false } : pickTopic(list, state.used[rubric], rnd);
      const built = topicFacts({ topic: pick.topic, rubric, now });
      return { ...built, mode: 'evergreen', title: pick.topic, meta: { topic: { rubric, idx: pick.idx, reset: pick.reset }, ideaUsed: job.ideaId } };
    }
    case 'alert': {
      if (job.move) {
        const built = marketMoveFacts({ move: job.move, markets: await d.markets(), now });
        const candles = await candlesFor(d, job.move.coin.id, { hours: 4, days: 6 });
        if (candles) Object.assign(built.card.data, { candles, candleHours: 4 });
        // блок «По графику» — не чаще раза в 8 часов, иначе он повторяется в каждой молнии
        const taFresh = !state.lastTaAt || now.getTime() - Date.parse(state.lastTaAt) > 8 * 3600e3;
        const ta = taFresh ? await taFor(d, job.move.coin) : null;
        if (ta) {
          built.facts['тех. картина (посчитано по графику)'] = ta.facts;
          built.meta = { ...built.meta, ta: now.toISOString() };
        }
        return { ...built, mode: 'strict', title: `Молния: ${built.facts['монета']} ${built.facts['движение']}`, memory: coinMemory(job.coin.id, job.coin.name || ''), track: { coinId: job.coin.id, symbol: sym(job.coin), price: job.coin.current_price } };
      }
      const built = alertFacts({ coin: job.coin, markets: await d.markets(), now });
      const candles = await candlesFor(d, job.coin.id, { hours: 4, days: 4 });
      if (candles) Object.assign(built.card.data, { candles, candleHours: 4 });
      return { ...built, mode: 'strict', title: `Молния: ${built.facts['монета']} ${built.facts['изменение за последний час']} за час`, memory: coinMemory(job.coin.id, job.coin.name || ''), track: { coinId: job.coin.id, symbol: sym(job.coin), price: job.coin.current_price } };
    }
    case 'ath': {
      const built = athFacts({ coin: job.coin, now });
      return { ...built, mode: 'strict', title: `Новый рекорд: ${built.facts['монета']}`, track: { coinId: job.coin.id, symbol: sym(job.coin), price: job.coin.current_price } };
    }
    case 'poll':
      return { ...pollFacts({ markets: await d.markets(), now }), kind: 'poll', title: 'Опрос: где будет биткоин' };

    // ——— Новые рубрики ———
    case 'slang': {
      const mc = await d.mc();
      const entry = termById(job.termId) || pickTerm({ context: termContext(mc), used: state.used.slang, rnd }).entry;
      const built = slangFacts({ entry, mc, now });
      return { ...built, meta: { ...built.meta, ideaUsed: job.ideaId } };
    }
    case 'number': {
      const mc = await d.mc();
      const list = numberCandidates(mc, job.numberKey ? {} : state.used.number, now);
      const pick = list.find((c) => c.key === job.numberKey) || list[0];
      if (!pick) throw new Error('нет подходящей цифры дня');
      return numberFacts({ pick, mc, now });
    }
    case 'ifbought': {
      const mc = await d.mc();
      const coin = (job.coinId && mc.markets.find((c) => c.id === job.coinId)) || pickIfBought(mc, state.used.ifbought, now);
      if (!coin) throw new Error('нет монеты с историей цены за год');
      return ifboughtFacts({ coin, chart: await d.chart(coin.id), now });
    }
    case 'followup': {
      const markets = await d.markets();
      if (!job.postMid) {
        const f = followupCandidates(state, markets, now)[0];
        if (!f) throw new SkipError('ни одна монета из недавних постов заметно не сдвинулась — продолжать нечего');
        job = { ...job, postMid: f.mid };
      }
      const post = state.posts[job.postMid];
      if (!post?.coin) throw new Error('пост для продолжения не найден');
      const coin = markets.find((c) => c.id === post.coin) || (await d.coinsByIds([post.coin]))[0];
      if (!coin) throw new Error('нет цены монеты');
      const change = (100 * (coin.current_price - post.price)) / post.price;
      return { ...followupFacts({ post: { ...post, mid: job.postMid }, coin, change, now }), kind: 'text', replyTo: Number(job.postMid) };
    }
    case 'calendar': {
      const chain = await d.chain().catch(() => null);
      return calendarFacts({ events: upcomingEvents(now, 7), chain, now });
    }
    case 'answer': {
      const q = state.questions.find((x) => x.id === job.questionId) || state.questions.find((x) => x.status === 'queued');
      if (!q) throw new SkipError('нет вопроса подписчика для ответа');
      const built = answerFacts({ question: q, now });
      return { ...built, meta: { ...built.meta, ideaUsed: job.ideaId } };
    }
    case 'idea': {
      const idea = state.ideas.find((i) => i.id === job.ideaId) || state.ideas.find((i) => i.type === 'idea' && i.status === 'new');
      if (!idea) throw new SkipError('нет одобренных идей');
      return ideaFacts({ idea, now });
    }
    case 'result': {
      if (!job.pollMid) {
        const ready = Object.entries(state.polls).find(([, p]) => p.kind === 'predict' && p.ready && !p.posted);
        if (!ready) throw new SkipError('нет закрытого прогноза, по которому можно подвести итоги');
        job = { ...job, pollMid: Number(ready[0]) };
      }
      const poll = state.polls[job.pollMid];
      if (!poll?.counts) throw new Error('итоги опроса ещё не готовы');
      const btc = (await d.markets()).find((c) => c.id === 'bitcoin');
      return { ...resultFacts({ poll: { ...poll, mid: job.pollMid }, counts: poll.counts, btc, now }), kind: 'text', replyTo: Number(job.pollMid) };
    }
    case 'best': {
      // В канал — только посты (не опросы), по числу реакций
      const top = Object.entries(state.posts)
        .map(([mid, p]) => ({ mid: Number(mid), ...p }))
        .filter((p) => (p.kind === 'post' || p.kind === 'text') && p.reactions > 0 && Date.parse(p.at) > now.getTime() - 7 * 864e5)
        .sort((a, b) => b.reactions - a.reactions)
        .slice(0, 3);
      const b = bestPost({ top, channel: ctx.cfg.channel, rnd });
      return { kind: 'text', html: b.html, hook: b.hook, title: b.title, meta: {} };
    }
    case 'quiz': {
      const q = quizContent({ mc: await d.mc(), used: state.used.quiz, rnd });
      return { kind: 'quiz', poll: q.quiz, meta: q.meta, title: q.title };
    }
    case 'vote':
      return { ...voteContent({ state, rnd }), kind: 'poll' };
    default:
      throw new Error(`Неизвестная рубрика: ${rubric}`);
  }
}

// Что запомнить после того, как пост сделан
export function applyMeta(state, meta = {}, now = new Date()) {
  const at = now.toISOString();
  if (meta.mover) state.recentMovers.push(meta.mover);
  if (meta.topic) {
    const { rubric, idx, reset } = meta.topic;
    if (reset) state.used[rubric] = [];
    if (!state.used[rubric].includes(idx)) state.used[rubric].push(idx);
  }
  if (meta.alert) state.alerts[meta.alert.id] = meta.alert.at;
  if (meta.ta) state.lastTaAt = meta.ta;
  if (meta.asset) state.used.asset = [...(state.used.asset || []).filter((x) => x.id !== meta.asset.id), meta.asset].slice(-12);
  if (meta.onchain) state.lastOnchainAt = meta.onchain;
  if (meta.move) state.moves = { ...(state.moves || {}), [meta.move.id]: meta.move };
  if (meta.ath) state.ath[meta.ath.id] = meta.ath.at;
  if (meta.story) state.newsUsed = [...(state.newsUsed || []), meta.story];
  if (meta.slang) state.used.slang = [...(state.used.slang || []).filter((x) => x !== meta.slang), meta.slang];
  if (meta.quiz) state.used.quiz = meta.quizReset ? [meta.quiz] : [...(state.used.quiz || []), meta.quiz];
  if (meta.number) state.used.number[meta.number] = at;
  if (meta.photo) state.used.photos = [...(state.used.photos || []), meta.photo].slice(-60);
  if (meta.ifbought) state.used.ifbought[meta.ifbought] = at;
  if (meta.followed) state.followed[meta.followed] = at;
  if (meta.sequelOf && state.posts?.[meta.sequelOf]) {
    const p = state.posts[meta.sequelOf];
    p.sequels = (p.sequels || 0) + 1;
    p.lastSequelAt = at;
  }
  if (meta.resultDone && state.polls[meta.resultDone]) state.polls[meta.resultDone].posted = at;
  if (meta.answered) {
    const q = state.questions.find((x) => x.id === meta.answered);
    if (q) q.status = 'answered';
  }
  if (meta.ideaUsed) {
    const i = state.ideas.find((x) => x.id === meta.ideaUsed);
    if (i) {
      i.status = 'used';
      i.usedAt = at;
    }
  }
}

export { KEY_COINS };
