// Минимальный клиент Telegram Bot API.

export function makeTelegram(token) {
  const base = `https://api.telegram.org/bot${token}`;

  async function call(method, params = {}) {
    const res = await fetch(`${base}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(30000),
    });
    const j = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
    if (!j.ok) throw new Error(`Telegram ${method}: ${j.description}`);
    return j.result;
  }

  async function sendPhotoBuffer(chatId, buffer, { caption, replyMarkup, silent } = {}) {
    const fd = new FormData();
    fd.append('chat_id', String(chatId));
    fd.append('photo', new Blob([buffer], { type: 'image/png' }), 'card.png');
    if (caption) {
      fd.append('caption', caption);
      fd.append('parse_mode', 'HTML');
    }
    if (replyMarkup) fd.append('reply_markup', JSON.stringify(replyMarkup));
    if (silent) fd.append('disable_notification', 'true');
    const res = await fetch(`${base}/sendPhoto`, { method: 'POST', body: fd, signal: AbortSignal.timeout(60000) });
    const j = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
    if (!j.ok) throw new Error(`Telegram sendPhoto: ${j.description}`);
    return j.result;
  }

  return {
    call,
    sendPhotoBuffer,
    sendPhotoId: (chatId, fileId, { caption, replyMarkup, silent } = {}) =>
      call('sendPhoto', {
        chat_id: chatId,
        photo: fileId,
        caption,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
        disable_notification: Boolean(silent),
      }),
    sendText: (chatId, text, extra = {}) =>
      call('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra }),
    sendPoll: (chatId, question, options, { silent } = {}) =>
      call('sendPoll', {
        chat_id: chatId,
        question,
        options: options.map((text) => ({ text })),
        is_anonymous: true,
        disable_notification: Boolean(silent),
      }),
    editCaption: (chatId, messageId, caption, replyMarkup) =>
      call('editMessageCaption', { chat_id: chatId, message_id: messageId, caption, parse_mode: 'HTML', reply_markup: replyMarkup }),
    editMarkup: (chatId, messageId, replyMarkup) =>
      call('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: replyMarkup }),
    answer: (id, text) => call('answerCallbackQuery', { callback_query_id: id, text }).catch(() => null),
    getUpdates: (offset) =>
      call('getUpdates', { offset, timeout: 0, limit: 100, allowed_updates: ['message', 'callback_query'] }),
  };
}
