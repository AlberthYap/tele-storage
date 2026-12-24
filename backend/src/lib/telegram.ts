import { redis } from "./redis";

// ─── Types ────────────────────────────────────────────────────────────────────

type MsgOpts = {
  parse_mode?: string;
  reply_markup?: unknown;
  message_thread_id?: number;
};

// ─── Internal ─────────────────────────────────────────────────────────────────

function BOT_TOKEN() {
  return process.env.BOT_TOKEN!;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// Every Telegram URL embeds BOT_TOKEN. A runtime fetch error can carry the request URL (in its
// message or a property such as `path`), and errors are logged whole, so rethrow network failures
// as a fresh error that holds only the label and the error code.
async function tgFetch(url: string, label: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    const code = (err as { code?: unknown } | null)?.code;
    throw new Error(
      `Telegram ${label} request failed${typeof code === "string" ? ` (${code})` : ""}`,
    );
  }
}

const MAX_ATTEMPTS = 4;

// Honors Telegram's `retry_after` (authoritative flood-wait duration) on 429, retrying up to
// MAX_ATTEMPTS times. Each wait already includes Telegram's requested delay, so this naturally
// backs off instead of hammering the API again immediately.
async function call<T = unknown>(method: string, body: Record<string, unknown>): Promise<T> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const res = await tgFetch(`https://api.telegram.org/bot${BOT_TOKEN()}/${method}`, method, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    const json = (await res.json()) as {
      ok: boolean;
      result?: T;
      description?: string;
      parameters?: { retry_after?: number };
    };

    if (!json.ok) {
      const retryAfter = json.parameters?.retry_after;
      if (res.status === 429 && typeof retryAfter === "number") {
        if (attempt < MAX_ATTEMPTS - 1) {
          await sleep((retryAfter + 1) * 1000);
          continue;
        }
        const err = new Error(`rate limited: retry after ${retryAfter}s`) as Error & {
          retryAfterSec?: number;
        };
        err.retryAfterSec = retryAfter;
        throw err;
      }
      throw new Error(`Bot API ${method} failed: ${json.description ?? "unknown error"}`);
    }

    return json.result as T;
  }
  throw new Error(`Bot API ${method} failed after ${MAX_ATTEMPTS} attempts`);
}

// ─── Exports ──────────────────────────────────────────────────────────────────

export async function getMe() {
  return call<{ id: number; username: string }>("getMe", {});
}

// Whether a Telegram user is currently in a group (left/kicked users and non-members are not).
export async function isChatMember(chatId: number, userId: number): Promise<boolean> {
  const member = await call<{ status: string; is_member?: boolean }>("getChatMember", {
    chat_id: chatId,
    user_id: userId,
  });
  if (member.status === "restricted") return member.is_member === true;
  return ["creator", "administrator", "member"].includes(member.status);
}

export async function getFile(fileId: string): Promise<{ file_path?: string }> {
  return call<{ file_id: string; file_path?: string }>("getFile", { file_id: fileId });
}

// Telegram guarantees a getFile link for at least an hour; cache the path a bit less than that
// so a repeat thumbnail costs one request to Telegram instead of two (getFile + download).
const FILE_PATH_TTL_SEC = 50 * 60;
const filePathKey = (fileId: string) => `tg:file_path:${fileId}`;

// The cache only saves a round trip, so it must never cost more than one: a slow or unreachable
// Redis (ioredis queues commands while reconnecting) gives up after this and falls back to getFile.
const CACHE_TIMEOUT_MS = 300;

async function withTimeout<T>(op: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), CACHE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([op.catch(() => null), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function cachedFilePath(fileId: string): Promise<string | null> {
  return withTimeout(redis.get(filePathKey(fileId)));
}

async function cacheFilePath(fileId: string, filePath: string | null): Promise<void> {
  await withTimeout<unknown>(
    filePath
      ? redis.set(filePathKey(fileId), filePath, "EX", FILE_PATH_TTL_SEC)
      : redis.del(filePathKey(fileId)),
  );
}

const fileUrl = (filePath: string) => `https://api.telegram.org/file/bot${BOT_TOKEN()}/${filePath}`;

// Downloads the raw file bytes from Telegram's file CDN (separate from the Bot API's JSON
// endpoint). Used to proxy small previews to the browser without exposing BOT_TOKEN client-side.
// `cache: false` for one-off downloads (the ThumbHash source at upload), where storing the path
// would only spend Redis commands.
export async function downloadFile(
  fileId: string,
  { cache = true }: { cache?: boolean } = {},
): Promise<Response> {
  const cached = cache ? await cachedFilePath(fileId) : null;
  if (cached) {
    const res = await tgFetch(fileUrl(cached), "file download");
    if (res.ok) return res;
    // The link expired early (or the file moved): forget it and resolve a fresh one below.
    await res.body?.cancel();
    await cacheFilePath(fileId, null);
  }

  const { file_path } = await getFile(fileId);
  if (!file_path) throw new Error(`getFile returned no file_path for ${fileId}`);
  const res = await tgFetch(fileUrl(file_path), "file download");
  if (!res.ok) throw new Error(`failed to download file: ${res.status}`);
  if (cache) await cacheFilePath(fileId, file_path);
  return res;
}

export async function sendMessage(
  chatId: number,
  text: string,
  opts?: MsgOpts,
): Promise<{ message_id: number }> {
  return call("sendMessage", { chat_id: chatId, text, ...opts });
}

export async function editMessageText(
  chatId: number,
  messageId: number,
  text: string,
  opts?: Omit<MsgOpts, "message_thread_id">,
): Promise<void> {
  try {
    await call("editMessageText", { chat_id: chatId, message_id: messageId, text, ...opts });
  } catch {
    // message may have been deleted or content is unchanged — safe to ignore
  }
}

// Swaps only the inline keyboard (e.g. paging through a long list) and keeps the message text.
export async function editMessageReplyMarkup(
  chatId: number,
  messageId: number,
  replyMarkup: unknown,
): Promise<void> {
  try {
    await call("editMessageReplyMarkup", {
      chat_id: chatId,
      message_id: messageId,
      reply_markup: replyMarkup,
    });
  } catch {
    // message may have been deleted or the keyboard is unchanged — safe to ignore
  }
}

export async function createForumTopic(
  chatId: number,
  name: string,
): Promise<{ message_thread_id: number; name: string }> {
  return call("createForumTopic", { chat_id: chatId, name });
}

export async function editForumTopic(
  chatId: number,
  threadId: number,
  name: string,
): Promise<void> {
  await call("editForumTopic", { chat_id: chatId, message_thread_id: threadId, name });
}

// Copies up to 100 messages from one chat in a single call (Bot API 7.0+), so a bulk resend costs
// one request instead of one per file. Ids must be strictly increasing; messages that can't be
// found or copied are skipped, so the result can be shorter than the input.
export const COPY_MESSAGES_MAX = 100;

export async function copyMessages(
  toChatId: number,
  fromChatId: number,
  messageIds: number[],
): Promise<{ message_id: number }[]> {
  return call("copyMessages", {
    chat_id: toChatId,
    from_chat_id: fromChatId,
    message_ids: messageIds,
  });
}

export async function copyMessage(
  toChatId: number,
  fromChatId: number,
  messageId: number,
  messageThreadId?: number,
): Promise<{ message_id: number }> {
  return call("copyMessage", {
    chat_id: toChatId,
    from_chat_id: fromChatId,
    message_id: messageId,
    ...(messageThreadId ? { message_thread_id: messageThreadId } : {}),
  });
}

export async function sendFileMessage(
  chatId: number,
  fileType: string,
  fileId: string,
  caption: string,
  opts?: Omit<MsgOpts, "parse_mode">,
): Promise<{ message_id: number }> {
  const methodMap: Record<string, string> = {
    photo: "sendPhoto",
    video: "sendVideo",
    audio: "sendAudio",
  };
  const fieldMap: Record<string, string> = {
    photo: "photo",
    video: "video",
    audio: "audio",
  };
  const method = methodMap[fileType] ?? "sendDocument";
  const field = fieldMap[fileType] ?? "document";
  return call(method, { chat_id: chatId, [field]: fileId, caption, ...opts });
}

export async function editMessageMedia(
  chatId: number,
  messageId: number,
  fileType: string,
  fileId: string,
  caption: string,
  replyMarkup?: unknown,
): Promise<void> {
  const type = ["photo", "video", "audio"].includes(fileType) ? fileType : "document";
  try {
    await call("editMessageMedia", {
      chat_id: chatId,
      message_id: messageId,
      media: { type, media: fileId, caption },
      reply_markup: replyMarkup,
    });
  } catch {
    // message may have been deleted — safe to ignore
  }
}

export async function deleteMessage(chatId: number, messageId: number): Promise<void> {
  try {
    await call("deleteMessage", { chat_id: chatId, message_id: messageId });
  } catch {
    // message may already be deleted — safe to ignore
  }
}

export async function answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
  try {
    await call("answerCallbackQuery", { callback_query_id: callbackQueryId, text });
  } catch {
    // best-effort
  }
}

export async function setMyCommands(
  commands: { command: string; description: string }[],
): Promise<void> {
  await call("setMyCommands", { commands });
}
