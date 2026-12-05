// Минимальный клиент Telegram Bot API.

export function makeTelegram(token) {
  const base = `https://api.telegram.org/bot${token}`;

  // Сеть до Telegram иногда моргает: на сбое соединения (не на ответе с ошибкой) пробуем ещё два раза
  async function send(url, init) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await fetch(url, { ...init, signal: AbortSignal.timeout(30000) });
      } catch (e) {
        if (attempt >= 2) throw e;
        await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
      }
    }
  }

  async function call(method, params = {}) {
    const res = await send(`${base}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(params),
    });
    const j = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
    if (!j.ok) throw new Error(`Telegram ${method}: ${j.description}`);
    return j.result;
  }

  async function sendPhotoBuffer(chatId, buffer, { caption, replyMarkup, silent, replyTo } = {}) {
    const fd = new FormData();
    fd.append('chat_id', String(chatId));
    const jpeg = buffer[0] === 0xff && buffer[1] === 0xd8;
    fd.append('photo', new Blob([buffer], { type: jpeg ? 'image/jpeg' : 'image/png' }), jpeg ? 'card.jpg' : 'card.png');
    if (caption) {
      fd.append('caption', caption);
      fd.append('parse_mode', 'HTML');
    }
    if (replyMarkup) fd.append('reply_markup', JSON.stringify(replyMarkup));
    if (silent) fd.append('disable_notification', 'true');
    if (replyTo) fd.append('reply_parameters', JSON.stringify({ message_id: replyTo, allow_sending_without_reply: true }));
    const res = await fetch(`${base}/sendPhoto`, { method: 'POST', body: fd, signal: AbortSignal.timeout(60000) });
    const j = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
    if (!j.ok) throw new Error(`Telegram sendPhoto: ${j.description}`);
    return j.result;
  }

  return {
    call,
    sendPhotoBuffer,
    sendPhotoId: (chatId, fileId, { caption, replyMarkup, silent, replyTo } = {}) =>
      call('sendPhoto', {
        chat_id: chatId,
        photo: fileId,
        caption,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
        disable_notification: Boolean(silent),
        ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
      }),
    sendText: (chatId, text, extra = {}) =>
      call('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra }),
    // Опрос или викторина. Для викторины: quiz = { correct: индекс, explanation }
    sendPoll: (chatId, question, options, { silent, quiz } = {}) =>
      call('sendPoll', {
        chat_id: chatId,
        question,
        options: options.map((text) => ({ text })),
        is_anonymous: true,
        disable_notification: Boolean(silent),
        ...(quiz ? { type: 'quiz', correct_option_ids: [quiz.correct], explanation: quiz.explanation } : {}),
      }),
    stopPoll: (chatId, messageId) => call('stopPoll', { chat_id: chatId, message_id: messageId }),
    memberCount: (chatId) => call('getChatMemberCount', { chat_id: chatId }),
    editText: (chatId, messageId, text, replyMarkup) =>
      call('editMessageText', { chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: replyMarkup }),
    editCaption: (chatId, messageId, caption, replyMarkup) =>
      call('editMessageCaption', { chat_id: chatId, message_id: messageId, caption, parse_mode: 'HTML', reply_markup: replyMarkup }),
    deleteMessage: (chatId, messageId) => call('deleteMessage', { chat_id: chatId, message_id: messageId }),
    editMarkup: (chatId, messageId, replyMarkup) =>
      call('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: replyMarkup }),
    answer: (id, text) => call('answerCallbackQuery', { callback_query_id: id, text }).catch(() => null),
    getUpdates: (offset) =>
      call('getUpdates', {
        offset,
        timeout: 0,
        limit: 100,
        // Реакции в канале приходят только если их явно запросить (и бот — админ канала)
        allowed_updates: ['message', 'callback_query', 'message_reaction_count', 'poll'],
      }),
  };
}
