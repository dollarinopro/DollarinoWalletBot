export type ReplyKeyboardButton = {
  text: string;
  web_app?: { url: string };
};

export type InlineKeyboardButton = {
  text: string;
  callback_data?: string;
  url?: string;
  web_app?: { url: string };
  style?: 'primary' | 'success' | 'danger';
};

export function stripButtonStyles(markup: unknown): unknown {
  if (!markup || typeof markup !== 'object') return markup;
  const obj = markup as Record<string, unknown>;
  if (!Array.isArray(obj.inline_keyboard)) return markup;
  return {
    ...obj,
    inline_keyboard: obj.inline_keyboard.map((row) =>
      Array.isArray(row)
        ? row.map((btn) => {
            if (!btn || typeof btn !== 'object') return btn;
            const { style: _style, ...rest } = btn as Record<string, unknown>;
            return rest;
          })
        : row
    ),
  };
}

export function escapeTelegramHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function formatTelegramHtml(raw: string): string {
  const normalized = raw.replace(/\\n/g, '\n');
  const escaped = escapeTelegramHtml(normalized);
  return escaped
    .replace(/\*\*([^\n*]+?)\*\*/g, '<b>$1</b>')
    .replace(/`([^\n`]+?)`/g, '<code>$1</code>');
}

export function stripTelegramHtmlTags(html: string): string {
  return html
    .replace(/<\/?(b|code|i|u|s|pre)>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export class TelegramBotClient {
  constructor(private token: string) {}

  private async call<T = unknown>(method: string, body: Record<string, unknown>): Promise<T> {
    const res = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json()) as { ok: boolean; result?: T; description?: string };

    if (!json.ok && body.parse_mode && /parse|entit|tag/i.test(json.description ?? '')) {
      const cleanBody: Record<string, unknown> = { ...body };
      delete cleanBody.parse_mode;
      if (typeof cleanBody.text === 'string') cleanBody.text = stripTelegramHtmlTags(cleanBody.text);
      if (typeof cleanBody.caption === 'string') cleanBody.caption = stripTelegramHtmlTags(cleanBody.caption);
      const retryPlain = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cleanBody),
        signal: AbortSignal.timeout(15_000),
      });
      const retryJson = (await retryPlain.json()) as { ok: boolean; result?: T; description?: string };
      if (!retryJson.ok) {
        throw new Error(`Telegram ${method} failed: ${retryJson.description ?? retryPlain.status}`);
      }
      return retryJson.result as T;
    }

    if (!json.ok && body.reply_markup && /style|button|markup|field|web_app/i.test(json.description ?? '')) {
      const retryRes = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, reply_markup: stripButtonStyles(body.reply_markup) }),
        signal: AbortSignal.timeout(15_000),
      });
      const retryJson = (await retryRes.json()) as { ok: boolean; result?: T; description?: string };
      if (!retryJson.ok) {
        throw new Error(`Telegram ${method} failed: ${retryJson.description ?? retryRes.status}`);
      }
      return retryJson.result as T;
    }

    if (!json.ok) {
      throw new Error(`Telegram ${method} failed: ${json.description ?? res.status}`);
    }
    return json.result as T;
  }

  getMe() {
    return this.call<{ id: number; username: string; first_name: string }>('getMe', {});
  }

  getUpdates(offset?: number, timeoutSec = 0) {
    return this.call<Array<Record<string, unknown>>>('getUpdates', {
      offset,
      timeout: timeoutSec,
      limit: 30,
      allowed_updates: ['message', 'callback_query'],
    });
  }

  setWebhook(url: string, secretToken?: string) {
    return this.call<boolean>('setWebhook', {
      url,
      ...(secretToken ? { secret_token: secretToken } : {}),
      allowed_updates: ['message', 'callback_query'],
    });
  }

  deleteWebhook(dropPendingUpdates = false) {
    return this.call<boolean>('deleteWebhook', { drop_pending_updates: dropPendingUpdates });
  }

  setMyCommands(commands: Array<{ command: string; description: string }>) {
    return this.call<boolean>('setMyCommands', { commands });
  }

  setChatMenuButton(webAppUrl?: string, text = '🚀 Mini App') {
    if (webAppUrl && webAppUrl.startsWith('https://')) {
      return this.call<boolean>('setChatMenuButton', {
        menu_button: {
          type: 'web_app',
          text,
          web_app: { url: webAppUrl },
        },
      });
    }
    return this.call<boolean>('setChatMenuButton', {
      menu_button: { type: 'commands' },
    });
  }

  getUserProfilePhotos(userId: string | number, limit = 1) {
    return this.call<{
      total_count: number;
      photos: Array<Array<{ file_id: string; file_unique_id: string; width: number; height: number }>>;
    }>('getUserProfilePhotos', { user_id: Number(userId), limit });
  }

  getFile(fileId: string) {
    return this.call<{ file_id: string; file_path?: string }>('getFile', { file_id: fileId });
  }

  async downloadFileAsDataUrl(fileId: string, maxBytes = 4_500_000): Promise<{ dataUrl: string; mimeType: string }> {
    const file = await this.getFile(fileId);
    if (!file.file_path) throw new Error('Telegram file_path unavailable');
    const url = `https://api.telegram.org/file/bot${this.token}/${file.file_path}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`Download failed (${res.status})`);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new Error('File too large');
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) {
      bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    }
    const mimeType = file.file_path.endsWith('.png') ? 'image/png' : 'image/jpeg';
    return { dataUrl: `data:${mimeType};base64,${btoa(bin)}`, mimeType };
  }

  sendMessage(
    chatId: string | number,
    text: string,
    opts?: {
      inlineKeyboard?: InlineKeyboardButton[][];
      replyKeyboard?: ReplyKeyboardButton[][];
      disablePreview?: boolean;
    }
  ) {
    const reply_markup = opts?.inlineKeyboard
      ? { inline_keyboard: opts.inlineKeyboard }
      : opts?.replyKeyboard
        ? { keyboard: opts.replyKeyboard, resize_keyboard: true }
        : undefined;
    return this.call<{ message_id: number }>('sendMessage', {
      chat_id: chatId,
      text: formatTelegramHtml(text),
      parse_mode: 'HTML',
      disable_web_page_preview: opts?.disablePreview ?? true,
      ...(reply_markup ? { reply_markup } : {}),
    });
  }

  editMessageText(
    chatId: string | number,
    messageId: number,
    text: string,
    inlineKeyboard?: InlineKeyboardButton[][]
  ) {
    return this.call<{ message_id: number }>('editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      text: formatTelegramHtml(text),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...(inlineKeyboard ? { reply_markup: { inline_keyboard: inlineKeyboard } } : {}),
    });
  }

  answerCallbackQuery(callbackQueryId: string, text?: string, showAlert = false) {
    return this.call<boolean>('answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      ...(text ? { text: text.slice(0, 190) } : {}),
      show_alert: showAlert,
    }).catch(() => false);
  }

  deleteMessage(chatId: string | number, messageId: number) {
    return this.call<boolean>('deleteMessage', { chat_id: chatId, message_id: messageId }).catch(() => false);
  }

  restrictChatMember(chatId: string | number, userId: number, untilDateUnix: number) {
    return this.call<boolean>('restrictChatMember', {
      chat_id: chatId,
      user_id: userId,
      until_date: untilDateUnix,
      permissions: { can_send_messages: false },
    }).catch(() => false);
  }

  async sendPhotoBytes(
    chatId: string | number,
    pngBytes: Uint8Array,
    caption: string,
    inlineKeyboard?: InlineKeyboardButton[][]
  ) {
    const fd = new FormData();
    fd.append('chat_id', String(chatId));
    const safeBytes = new Uint8Array(pngBytes.byteLength);
    safeBytes.set(pngBytes);
    fd.append('photo', new Blob([safeBytes.buffer], { type: 'image/png' }), 'dollarino-card.png');
    fd.append('caption', formatTelegramHtml(caption).slice(0, 1020));
    fd.append('parse_mode', 'HTML');
    if (inlineKeyboard) {
      fd.append('reply_markup', JSON.stringify(stripButtonStyles({ inline_keyboard: inlineKeyboard })));
    }
    const res = await fetch(`https://api.telegram.org/bot${this.token}/sendPhoto`, {
      method: 'POST',
      body: fd,
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json()) as { ok: boolean; result?: { message_id: number }; description?: string };
    if (!json.ok) {
      throw new Error(`Telegram sendPhoto failed: ${json.description ?? res.status}`);
    }
    return json.result!;
  }

  async sendDocumentText(
    chatId: string | number,
    filename: string,
    content: string,
    caption?: string
  ) {
    const fd = new FormData();
    fd.append('chat_id', String(chatId));
    fd.append('document', new Blob([content], { type: 'application/json' }), filename);
    if (caption) {
      fd.append('caption', formatTelegramHtml(caption).slice(0, 1020));
      fd.append('parse_mode', 'HTML');
    }
    const res = await fetch(`https://api.telegram.org/bot${this.token}/sendDocument`, {
      method: 'POST',
      body: fd,
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json()) as { ok: boolean; result?: { message_id: number }; description?: string };
    if (!json.ok) {
      throw new Error(`Telegram sendDocument failed: ${json.description ?? res.status}`);
    }
    return json.result!;
  }
}
