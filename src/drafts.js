// Черновики: как они выглядят у владельца и как уходят в канал.
import { RUBRIC_NAMES, isQuiet } from './config.js';
import { escapeHtml } from './format.js';
import { recordPost } from './stats.js';
import { preflight, quickCheck, qaNote, PublishBlocked } from './verify.js';

// Кнопка автопубликации: «выйдет сам в 10:45 — нажми, чтобы не выходил»
const autoRow = (id, autoAt) => {
  if (!autoAt) return [];
  const hhmm = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Kyiv', hour: '2-digit', minute: '2-digit' }).format(new Date(autoAt));
  return [[{ text: `⏳ Выйдет сам в ${hhmm} · ⏸ остановить`, callback_data: `k:${id}` }]];
};

// pic: 'off' — пост с картинкой, можно убрать; 'on' — текстовый, картинку можно вернуть; null — кнопки нет
export function draftKeyboard(id, { shorten = true, pic = null, autoAt = null } = {}) {
  return {
    inline_keyboard: [
      [{ text: '✅ Опубликовать', callback_data: `p:${id}` }],
      [{ text: '🔄 Другой заголовок', callback_data: `h:${id}` }, ...(shorten ? [{ text: '✂️ Короче', callback_data: `s:${id}` }] : [])],
      ...(pic ? [[{ text: pic === 'off' ? '📝 Без картинки' : '🖼 С картинкой', callback_data: `v:${id}` }]] : []),
      [
        { text: '♻️ Переписать', callback_data: `r:${id}` },
        { text: '🗑 Удалить', callback_data: `d:${id}` },
      ],
      ...autoRow(id, autoAt),
    ],
  };
}

export function picToggle(draft) {
  if (draft.kind === 'post') return 'off';
  if (draft.kind === 'text' && !draft.replyTo && !draft.html && (draft.photoFileId || draft.cardSpec)) return 'on';
  return null;
}
export const keyboardOf = (draft) =>
  draft.kind === 'poll' || draft.kind === 'quiz' || draft.kind === 'vote'
    ? pollKeyboard(draft.id, draft.kind === 'quiz', draft.autoAt)
    : draftKeyboard(draft.id, { shorten: !draft.html, pic: picToggle(draft), autoAt: draft.autoAt });

// Котировки в текстовом посте: картинки нет, поэтому главные цифры — строчками под заголовком
export function quotesOf(card) {
  if (!card) return null;
  const d = card.data || {};
  let coins = null;
  if (card.type === 'board') coins = d.coins;
  else if (d.coin) coins = [d.coin];
  // Молния: в строке — изменение за час; рекорд, «почему»: за сутки
  else if (['why', 'alert', 'ath'].includes(card.type) && d.symbol && d.priceText) {
    const period = card.type === 'alert' ? d.periodText || 'за час' : 'за сутки';
    coins = [{ symbol: d.symbol, priceText: d.priceText, changeText: d.changeText ? `${d.changeText} ${period.replace('за последний час', 'за час')}` : '', change24: card.type === 'alert' ? d.change1h : d.change24 }];
  }
  if (!coins?.length) return null;
  return coins.slice(0, 4).map((c) => ({ symbol: c.symbol, priceText: c.priceText, changeText: c.changeText || '', up: (c.change24 ?? 0) >= 0 }));
}
function quotesHtml(quotes) {
  return quotes.map((q) => `${q.up ? '🟢' : '🔴'} <b>${escapeHtml(q.symbol)}</b> ${escapeHtml(q.priceText)}${q.changeText ? ` · ${escapeHtml(q.changeText)}` : ''}`).join('\n');
}

export const pollKeyboard = (id, quiz = false, autoAt = null) => ({
  inline_keyboard: [
    [{ text: quiz ? '✅ Опубликовать викторину' : '✅ Опубликовать опрос', callback_data: `p:${id}` }],
    [
      { text: '♻️ Другой вариант', callback_data: `r:${id}` },
      { text: '🗑 Удалить', callback_data: `d:${id}` },
    ],
    ...autoRow(id, autoAt),
  ],
});

export const doneKeyboard = (text) => ({ inline_keyboard: [[{ text, callback_data: 'noop' }]] });

// Текст поста так, как он выйдет в канал
// Источник — кликабельным словом: первое упоминание издания в тексте становится ссылкой на оригинал.
// Если издание в тексте не названо, а пост про новость — внизу строка «Источник: <ссылка-слово>».
const NEWS_RUBRICS = new Set(['news', 'sequel']);
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hrefOf = (url) => String(url).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '%3C').replace(/>/g, '%3E');
export function linkSources(bodyHtml, sources = [], rubric = '') {
  let out = bodyHtml;
  const linked = [];
  for (const s of sources || []) {
    if (!s?.url || !/^https?:\/\//i.test(s.url)) continue;
    const name = escapeHtml(s.name);
    const re = new RegExp(`(?<![\\p{L}\\d])${reEsc(name)}(?![\\p{L}\\d])`, 'iu');
    const m = out.match(re);
    if (!m) continue;
    out = out.slice(0, m.index) + `<a href="${hrefOf(s.url)}">${m[0]}</a>` + out.slice(m.index + m[0].length);
    linked.push(s);
  }
  if (!linked.length && NEWS_RUBRICS.has(rubric)) {
    const first = (sources || []).filter((s) => s?.url && /^https?:\/\//i.test(s.url)).slice(0, 2);
    if (first.length) out += `\n\n${first.length > 1 ? 'Источники' : 'Источник'}: ${first.map((s) => `<a href="${hrefOf(s.url)}">${escapeHtml(s.name)}</a>`).join(', ')}`;
  }
  return out;
}

export function captionOf(draft) {
  if (draft.html) return draft.html;
  const hook = draft.hooks[draft.hookIdx || 0];
  const body = linkSources(escapeHtml(draft.body), draft.sources, draft.rubric);
  if (draft.kind === 'text' && draft.quotes?.length) {
    return `<b>${escapeHtml(hook)}</b>\n\n${quotesHtml(draft.quotes)}\n\n${body}`;
  }
  return `<b>${escapeHtml(hook)}</b>\n\n${body}`;
}

// Длина, которую считает Telegram: без тегов и с раскрытыми сущностями
export const visibleLength = (html) => String(html).replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot);/g, '_').length;

// Что видит владелец: для ответов — пометка, к какому посту канала
export function previewText(draft, state) {
  const target = draft.replyTo ? state.posts?.[draft.replyTo] || state.polls?.[draft.replyTo] : null;
  const note = draft.replyTo ? `<i>↩️ Выйдет ответом на пост канала${target?.title || target?.question ? ` «${escapeHtml((target.title || target.question).slice(0, 80))}»` : ''}</i>\n\n` : '';
  return note + qaNote(draft.qa) + captionOf(draft);
}

export function pollPreview(draft) {
  const quiz = draft.kind === 'quiz';
  const { question, options, correct, explanation } = draft.poll;
  const name = RUBRIC_NAMES[draft.rubric] || draft.rubric;
  const lines = options.map((o, i) => `${quiz && i === correct ? '✅' : '•'} ${escapeHtml(o)}`).join('\n');
  return `${quiz ? '🧩' : '🗳'} <b>${escapeHtml(name)}</b>\n\n${escapeHtml(question)}\n${lines}${quiz && explanation ? `\n\n💡 ${escapeHtml(explanation)}` : ''}`;
}

export async function sendPreview(ctx, draft, png) {
  const { tg, cfg, state } = ctx;
  let msg;
  if (draft.kind === 'post') {
    if (png) {
      msg = await tg.sendPhotoBuffer(cfg.ownerId, png, { caption: captionOf(draft), replyMarkup: keyboardOf(draft) });
      draft.photoFileId = msg.photo?.at(-1)?.file_id;
    } else {
      msg = await tg.sendPhotoId(cfg.ownerId, draft.photoFileId, { caption: captionOf(draft), replyMarkup: keyboardOf(draft) });
    }
  } else if (draft.kind === 'text') {
    msg = await tg.sendText(cfg.ownerId, previewText(draft, state), { reply_markup: keyboardOf(draft) });
  } else {
    msg = await tg.sendText(cfg.ownerId, pollPreview(draft), { reply_markup: keyboardOf(draft) });
  }
  draft.ownerMessageId = msg.message_id;
  // У поста с картинкой подпись короткая — итог проверки отдельным сообщением ответом на черновик
  if (draft.kind === 'post' && (draft.qa?.critical?.length || draft.qa?.fixed?.length)) {
    await tg.sendText(cfg.ownerId, qaNote(draft.qa).trim(), { reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true } }).catch(() => null);
  }
  return msg;
}

// Обновить черновик у владельца после смены заголовка или сокращения
export async function refreshPreview(ctx, draft) {
  const { tg, cfg, state } = ctx;
  // текст мог измениться — быстрая проверка заново (полная, с ценами, — при публикации)
  if (draft.body) draft.qa = quickCheck(draft);
  if (draft.kind === 'post') return tg.editCaption(cfg.ownerId, draft.ownerMessageId, captionOf(draft), keyboardOf(draft));
  return tg.editText(cfg.ownerId, draft.ownerMessageId, previewText(draft, state), keyboardOf(draft));
}

// Публикация в канал + запись в статистику
// Перед выходом — проверка. Критическая ошибка останавливает публикацию (кроме «опубликовать всё равно» от владельца).
export async function publish(ctx, draft, png = null, { force = false, checked = null } = {}) {
  const { tg, cfg, state, now } = ctx;
  if (!force && draft.body) {
    const qa = checked || (await preflight(ctx, draft, { stage: 'publish' }));
    draft.qa = qa;
    if (qa.critical.length) throw new PublishBlocked(qa);
  }
  const silent = isQuiet(now);
  const ch = cfg.channel;
  const replyTo = draft.replyTo || undefined;
  let msg;
  if (draft.kind === 'post') {
    msg = png
      ? await tg.sendPhotoBuffer(ch, png, { caption: captionOf(draft), silent, replyTo })
      : await tg.sendPhotoId(ch, draft.photoFileId, { caption: captionOf(draft), silent, replyTo });
  } else if (draft.kind === 'text') {
    msg = await tg.sendText(ch, captionOf(draft), {
      disable_notification: silent,
      ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
    });
  } else {
    const { question, options, correct, explanation } = draft.poll;
    msg = await tg.sendPoll(ch, question, options, { silent, quiz: draft.kind === 'quiz' ? { correct, explanation } : undefined });
  }
  const idx = draft.hookIdx || 0;
  recordPost(
    state,
    msg,
    {
      rubric: draft.rubric,
      kind: draft.kind,
      title: draft.poll ? draft.poll.question : draft.hooks?.[idx] || draft.title,
      hookType: draft.hookTypes?.[idx] || null,
      ending: draft.ending || null,
      track: draft.track,
      memory: draft.memory || null,
      gist: draft.body ? String(draft.body).replace(/\s+/g, ' ').slice(0, 360) : null,
    },
    now,
  );
  if (draft.pollMeta && msg?.message_id) state.polls[msg.message_id] = { ...draft.pollMeta, pollId: msg.poll?.id || null, at: now.toISOString() };
  return msg;
}
