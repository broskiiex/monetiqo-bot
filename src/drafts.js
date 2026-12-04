// Черновики: как они выглядят у владельца и как уходят в канал.
import { RUBRIC_NAMES, isQuiet } from './config.js';
import { escapeHtml } from './format.js';
import { toCaption } from './writer.js';
import { recordPost } from './stats.js';

export function draftKeyboard(id, { shorten = true } = {}) {
  return {
    inline_keyboard: [
      [{ text: '✅ Опубликовать', callback_data: `p:${id}` }],
      [{ text: '🔄 Другой заголовок', callback_data: `h:${id}` }, ...(shorten ? [{ text: '✂️ Короче', callback_data: `s:${id}` }] : [])],
      [
        { text: '♻️ Переписать', callback_data: `r:${id}` },
        { text: '🗑 Удалить', callback_data: `d:${id}` },
      ],
    ],
  };
}

export const pollKeyboard = (id, quiz = false) => ({
  inline_keyboard: [
    [{ text: quiz ? '✅ Опубликовать викторину' : '✅ Опубликовать опрос', callback_data: `p:${id}` }],
    [
      { text: '♻️ Другой вариант', callback_data: `r:${id}` },
      { text: '🗑 Удалить', callback_data: `d:${id}` },
    ],
  ],
});

export const doneKeyboard = (text) => ({ inline_keyboard: [[{ text, callback_data: 'noop' }]] });

// Текст поста так, как он выйдет в канал
export function captionOf(draft) {
  if (draft.html) return draft.html;
  return toCaption(draft.hooks[draft.hookIdx || 0], draft.body);
}

// Что видит владелец: для ответов — пометка, к какому посту канала
export function previewText(draft, state) {
  const target = draft.replyTo ? state.posts?.[draft.replyTo] || state.polls?.[draft.replyTo] : null;
  const note = draft.replyTo ? `<i>↩️ Выйдет ответом на пост канала${target?.title || target?.question ? ` «${escapeHtml((target.title || target.question).slice(0, 80))}»` : ''}</i>\n\n` : '';
  return note + captionOf(draft);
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
    msg = await tg.sendPhotoBuffer(cfg.ownerId, png, { caption: captionOf(draft), replyMarkup: draftKeyboard(draft.id) });
    draft.photoFileId = msg.photo?.at(-1)?.file_id;
  } else if (draft.kind === 'text') {
    msg = await tg.sendText(cfg.ownerId, previewText(draft, state), { reply_markup: draftKeyboard(draft.id, { shorten: !draft.html }) });
  } else {
    msg = await tg.sendText(cfg.ownerId, pollPreview(draft), { reply_markup: pollKeyboard(draft.id, draft.kind === 'quiz') });
  }
  draft.ownerMessageId = msg.message_id;
  return msg;
}

// Обновить черновик у владельца после смены заголовка или сокращения
export async function refreshPreview(ctx, draft) {
  const { tg, cfg, state } = ctx;
  if (draft.kind === 'post') return tg.editCaption(cfg.ownerId, draft.ownerMessageId, captionOf(draft), draftKeyboard(draft.id));
  return tg.editText(cfg.ownerId, draft.ownerMessageId, previewText(draft, state), draftKeyboard(draft.id, { shorten: !draft.html }));
}

// Публикация в канал + запись в статистику
export async function publish(ctx, draft, png = null) {
  const { tg, cfg, state, now } = ctx;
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
    },
    now,
  );
  if (draft.pollMeta && msg?.message_id) state.polls[msg.message_id] = { ...draft.pollMeta, pollId: msg.poll?.id || null, at: now.toISOString() };
  return msg;
}
