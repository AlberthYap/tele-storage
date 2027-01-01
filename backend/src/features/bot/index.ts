import { Elysia, t } from "elysia";
import { claimUpdate } from "./queries";
import {
  handleFile,
  handleCallbackQuery,
  handleText,
  handleTopicEdited,
  isAuthorized,
} from "./service";
import { logger } from "../../lib/logger";

// Only the fields this webhook reads. The body stays unvalidated at runtime (Telegram adds fields
// freely), but typing it stops `undefined` chat ids etc. from silently flowing through as `any`.
type TgChat = { id: number; type?: string };
type TgMessage = Record<string, unknown> & {
  message_id: number;
  message_thread_id?: number;
  chat: TgChat;
  from?: { id: number };
  text?: string;
  document?: unknown;
  photo?: unknown;
  video?: unknown;
  audio?: unknown;
  forum_topic_edited?: { name?: string; icon_custom_emoji_id?: string };
};
type TgUpdate = {
  update_id?: number;
  message?: TgMessage;
  callback_query?: {
    id: string;
    data?: string;
    from?: { id: number };
    message?: { message_id: number; message_thread_id?: number; chat: TgChat };
  };
};

export const botWebhook = new Elysia().post(
  "/bot/webhook",
  async ({ request, body, set }) => {
    const secret = request.headers.get("x-telegram-bot-api-secret-token");
    if (secret !== process.env.WEBHOOK_SECRET) {
      set.status = 401;
      return { ok: false };
    }

    const update = body as TgUpdate;

    try {
      // idempotency guard: skip already-processed updates
      const updateId = update.update_id;
      if (typeof updateId === "number") {
        if (!(await claimUpdate(updateId))) return { ok: true };
      }

      // inline keyboard callback
      if (update.callback_query) {
        const cb = update.callback_query;
        const chatId = cb.message?.chat.id;
        if (chatId === undefined || !isAuthorized(chatId)) return { ok: true };
        const userId = cb.from?.id ?? chatId;
        const cbThreadId = cb.message?.message_thread_id ?? null;
        await handleCallbackQuery(
          chatId,
          userId,
          cb.data ?? "",
          cb.message?.message_id ?? 0,
          cbThreadId,
          cb.id,
        );
        return { ok: true };
      }

      const msg = update.message;
      if (!msg) return { ok: true };

      const chatId = msg.chat.id;
      if (!isAuthorized(chatId)) return { ok: true };

      const userId = msg.from?.id ?? chatId;
      const isGroup = msg.chat?.type === "group" || msg.chat?.type === "supergroup";

      if (msg.document || msg.photo || msg.video || msg.audio) {
        await handleFile(chatId, userId, msg, isGroup);
        return { ok: true };
      }

      // Service message: topic renamed (or only its icon changed, which carries no name).
      const editedName = msg.forum_topic_edited?.name;
      if (editedName && msg.message_thread_id) {
        await handleTopicEdited(chatId, msg.message_thread_id, editedName);
        return { ok: true };
      }

      if (msg.text) {
        const threadId = msg.message_thread_id ?? null;
        await handleText(chatId, userId, msg.text, threadId);
        return { ok: true };
      }

      return { ok: true };
    } catch (err) {
      logger.error({ err }, "webhook unhandled error");
      return { ok: true }; // always 200 so Telegram doesn't keep retrying
    }
  },
  { body: t.Any() },
);
