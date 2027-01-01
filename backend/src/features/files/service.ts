import {
  insertFileWithTags,
  searchFiles,
  countFiles,
  getFileById,
  getFileByIdForUser,
  getFilesByIdsForUser,
  getOrInsertTag,
  upsertCategoryForSourceThread,
  getTagsForFile,
  getCategoriesByUser,
  getTagsByUser,
  insertCategory,
  insertTag,
  renameCategory,
  deleteCategory,
  renameTag,
  deleteTag,
  toggleFavorite,
  deleteFile,
  getCategoryByIdForUser,
  getCategoryBySourceThread,
  getTagByIdForUser,
  countFilesByCategory,
  getRecentFiles,
  getFavoriteFiles,
  getCategoryWithCount,
  getTagWithCount,
  getStats,
  updateCategoryThreadId,
  getCategoriesByStorageTopic,
  getCategoriesBySourceTopic,
  isStorageTopicOfAnotherNamespace,
} from "./queries";
import type { CategoryRow } from "./queries";
import {
  COPY_MESSAGES_MAX,
  copyMessage,
  copyMessages,
  downloadFile,
  createForumTopic,
  editForumTopic,
} from "../../lib/telegram";
import { logger } from "../../lib/logger";
import { redis } from "../../lib/redis";
import type { ServiceResult, FileInfo, FileDetail } from "./types";

const PG_UNIQUE_VIOLATION = "23505";
const PG_FOREIGN_KEY_VIOLATION = "23503";

// Drizzle wraps driver errors; the Postgres SQLSTATE lives on the error or its `cause`.
function pgErrorCode(err: unknown): string | undefined {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = e?.code ?? e?.cause?.code;
  return typeof code === "string" ? code : undefined;
}

// ─── Upload ───────────────────────────────────────────────────────────────────

export async function ingestFile(args: {
  userId: number;
  fileName: string;
  fileType: string | null;
  mimeType: string | null;
  fileSize: number;
  fileId: string;
  fileUniqueId: string;
  thumbFileId?: string | null;
  preview?: string | null;
  storageChatId: string;
  storageMessageId: number;
  originalChatId: string;
  originalMessageId: number;
  categoryId: string;
  tagIds: string[];
  caption: string | null;
  eventDate: string | null;
}): Promise<string | null> {
  const { tagIds, ...fileArgs } = args;

  return insertFileWithTags(fileArgs, tagIds); // null = duplicate; file was already ingested
}

// ─── Search ───────────────────────────────────────────────────────────────────

export async function listFiles(args: {
  userId: number;
  q?: string;
  categoryId?: string;
  tagIds?: string[];
  eventDateFrom?: string;
  eventDateTo?: string;
  uploadDateFrom?: string;
  uploadDateTo?: string;
  fileType?: string;
  favorite?: boolean;
  limit: number;
  offset: number;
}): Promise<{ items: FileInfo[]; total?: number }> {
  // The total only matters for the first page (header count, paging); later pages skip the
  // extra COUNT query so scrolling costs one query per page.
  if (args.offset > 0) return { items: (await searchFiles(args)).map(toFileInfo) };
  const [rows, total] = await Promise.all([searchFiles(args), countFiles(args)]);

  return { items: rows.map(toFileInfo), total };
}

export async function listRecent(userId: number, limit = 20): Promise<{ items: FileInfo[] }> {
  const rows = await getRecentFiles(userId, limit);

  return { items: rows.map(toFileInfo) };
}

export async function listFavorites(
  userId: number,
  limit = 20,
  offset = 0,
): Promise<{ items: FileInfo[] }> {
  const rows = await getFavoriteFiles(userId, limit, offset);

  return { items: rows.map(toFileInfo) };
}

export async function getStatistics(userId: number) {
  return getStats(userId);
}

export async function getFileDetail(
  id: string,
  userId: number,
): Promise<ServiceResult<FileDetail>> {
  const row = await getFileByIdForUser(id, userId);
  if (!row) {
    return { ok: false, error: { code: "NOT_FOUND", message: "file tidak ditemukan" } };
  }
  const fileTags = await getTagsForFile(id);

  return {
    ok: true,
    value: { ...toFileInfo(row), tags: fileTags },
  };
}

// Only photos have a usable preview — Telegram photo messages store the image itself as
// `fileId`, while video/audio/document `fileId`s point at non-image binaries.
export async function getThumbnail(
  id: string,
  userId: number,
): Promise<ServiceResult<{ body: ReadableStream<Uint8Array>; contentType: string }>> {
  const row = await getFileByIdForUser(id, userId);
  // Only the small preview size is ever proxied. Older rows without one get no thumbnail rather
  // than the full-resolution photo: the server must not pull whole files (PRD 13.1), and on Vercel
  // that would cost 10-20x the bandwidth and function time of a thumbnail.
  if (!row || row.fileType !== "photo" || !row.thumbFileId) {
    return { ok: false, error: { code: "NOT_FOUND", message: "thumbnail tidak tersedia" } };
  }
  // Each miss of the browser's own cache costs function time, bandwidth and (when the Redis path
  // cache misses) a getFile call against the shared bot, so it is metered like resends.
  if (!(await reserveQuota(THUMB_QUOTA, userId, 1))) return rateLimited(THUMB_QUOTA);
  try {
    const res = await downloadFile(row.thumbFileId);
    if (!res.body) {
      return { ok: false, error: { code: "TELEGRAM_ERROR", message: "file kosong" } };
    }
    return {
      ok: true,
      value: { body: res.body, contentType: res.headers.get("content-type") ?? "image/jpeg" },
    };
  } catch (err) {
    return {
      ok: false,
      error: {
        code: "TELEGRAM_ERROR",
        message: err instanceof Error ? err.message : "gagal mengambil file",
      },
    };
  }
}

// ─── Per-user quotas ──────────────────────────────────────────────────────────

// Resends and forum-topic edits make the shared bot call Telegram, which limits calls per bot, so
// one user looping requests could put the bot into flood waits for everyone. Fixed-window quotas
// in Redis, per user namespace.
type Quota = { name: string; max: number; windowSec: number; message: string };

// Counted in files (a bulk resend of 100 costs 100), shared by single and bulk resend.
export const RESEND_QUOTA_MAX = 300;
const RESEND_QUOTA: Quota = {
  name: "resend",
  max: RESEND_QUOTA_MAX,
  windowSec: 10 * 60,
  message: `Batas kirim ${RESEND_QUOTA_MAX} file per 10 menit tercapai. Coba lagi nanti.`,
};

// Web category create and rename, each of which creates or edits a forum topic.
export const TOPIC_QUOTA_MAX = 20;
const TOPIC_QUOTA: Quota = {
  name: "topic",
  max: TOPIC_QUOTA_MAX,
  windowSec: 10 * 60,
  message: `Batas ${TOPIC_QUOTA_MAX} buat/ubah kategori per 10 menit tercapai. Coba lagi nanti.`,
};

// Thumbnail proxying. Far above a person scrolling the grid (the browser keeps a 30 MB cache of
// thumbnails it has fetched), low enough to stop a loop.
export const THUMB_QUOTA_MAX = 1500;
const THUMB_QUOTA: Quota = {
  name: "thumb",
  max: THUMB_QUOTA_MAX,
  windowSec: 10 * 60,
  message: `Batas ${THUMB_QUOTA_MAX} thumbnail per 10 menit tercapai. Coba lagi nanti.`,
};

const quotaKey = (q: Quota, userId: number, now: number): string =>
  `rl:${q.name}:${userId}:${Math.floor(now / 1000 / q.windowSec)}`;

export const resendQuotaKey = (userId: number, now = Date.now()) =>
  quotaKey(RESEND_QUOTA, userId, now);
export const topicQuotaKey = (userId: number, now = Date.now()) =>
  quotaKey(TOPIC_QUOTA, userId, now);
export const thumbQuotaKey = (userId: number, now = Date.now()) =>
  quotaKey(THUMB_QUOTA, userId, now);

const rateLimited = (q: Quota): ServiceResult<never> => ({
  ok: false,
  error: { code: "RATE_LIMITED", message: q.message },
});

// Reserves `count` units of the user's quota; a request that would exceed it reserves nothing.
// Fails closed: if Redis is unreachable the error propagates and nothing is sent.
async function reserveQuota(q: Quota, userId: number, count: number): Promise<boolean> {
  const key = quotaKey(q, userId, Date.now());
  const used = await redis.incrby(key, count);
  if (used === count) await redis.expire(key, q.windowSec);
  if (used <= q.max) return true;
  await redis.decrby(key, count);
  return false;
}

// ─── Resend ───────────────────────────────────────────────────────────────────

export async function resendFile(
  id: string,
  toChatId: number,
): Promise<ServiceResult<{ messageId: number }>> {
  // The API user id doubles as their Telegram chat id, so ownership == destination.
  const row = await getFileByIdForUser(id, toChatId);
  if (!row) {
    return { ok: false, error: { code: "NOT_FOUND", message: "file tidak ditemukan" } };
  }
  if (!row.storageChatId || !row.storageMessageId) {
    return { ok: false, error: { code: "NOT_FOUND", message: "storage ref belum ada" } };
  }
  if (!(await reserveQuota(RESEND_QUOTA, toChatId, 1))) return rateLimited(RESEND_QUOTA);

  try {
    const sent = await copyMessage(toChatId, Number(row.storageChatId), row.storageMessageId);

    return {
      ok: true,
      value: { messageId: sent.message_id },
    };
  } catch (e) {
    return {
      ok: false,
      error: { code: "TELEGRAM_ERROR", message: e instanceof Error ? e.message : String(e) },
    };
  }
}

// Bulk resend: one copyMessages call per storage chat (per 100 files) instead of one call per file,
// which keeps both Telegram rate limits and the serverless function's run time flat. Files arrive
// in upload order (storage message id), not selection order.
export async function resendFiles(
  ids: string[],
  toChatId: number,
): Promise<ServiceResult<{ requested: number; sent: number; notFound: number }>> {
  const unique = [...new Set(ids)];
  const rows = await getFilesByIdsForUser(unique, toChatId);
  const byChat = new Map<number, number[]>();
  for (const row of rows) {
    if (!row.storageChatId || !row.storageMessageId) continue;
    const chat = Number(row.storageChatId);
    byChat.set(chat, [...(byChat.get(chat) ?? []), row.storageMessageId]);
  }
  const located = [...byChat.values()].reduce((n, list) => n + list.length, 0);
  if (located > 0 && !(await reserveQuota(RESEND_QUOTA, toChatId, located))) {
    return rateLimited(RESEND_QUOTA);
  }

  let sent = 0;
  const errors: string[] = [];
  for (const [fromChat, messageIds] of byChat) {
    const sorted = [...new Set(messageIds)].sort((a, b) => a - b);
    for (let i = 0; i < sorted.length; i += COPY_MESSAGES_MAX) {
      try {
        sent += (await copyMessages(toChatId, fromChat, sorted.slice(i, i + COPY_MESSAGES_MAX)))
          .length;
      } catch (err) {
        // A failed chunk is otherwise invisible when another chunk succeeds (the caller only sees
        // a lower `sent`), so log it for diagnosis.
        logger.warn({ err, fromChat, count: messageIds.length }, "copyMessages error");
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }
  }

  if (sent === 0 && errors.length > 0) {
    return { ok: false, error: { code: "TELEGRAM_ERROR", message: errors[0]! } };
  }
  return {
    ok: true,
    value: { requested: unique.length, sent, notFound: unique.length - located },
  };
}

// ─── Favorite ─────────────────────────────────────────────────────────────────

export async function setFavorite(
  id: string,
  userId: number,
  isFavorite: boolean,
): Promise<ServiceResult<true>> {
  const row = await getFileByIdForUser(id, userId);
  if (!row) {
    return { ok: false, error: { code: "NOT_FOUND", message: "file tidak ditemukan" } };
  }
  await toggleFavorite(id, isFavorite);

  return {
    ok: true,
    value: true,
  };
}

// ─── Delete ───────────────────────────────────────────────────────────────────

export async function removeFile(id: string, userId: number): Promise<ServiceResult<true>> {
  const count = await deleteFile(id, userId);
  if (count === 0) {
    return { ok: false, error: { code: "NOT_FOUND", message: "file tidak ditemukan" } };
  }

  return {
    ok: true,
    value: true,
  };
}

// ─── Categories ───────────────────────────────────────────────────────────────

export async function listCategories(userId: number) {
  return getCategoriesByUser(userId);
}

export async function createCategory(
  userId: number,
  name: string,
  threadId?: number,
): Promise<ServiceResult<{ id: string }>> {
  try {
    const id = await insertCategory(userId, name.trim(), threadId);

    return {
      ok: true,
      value: { id },
    };
  } catch (err) {
    if (pgErrorCode(err) !== PG_UNIQUE_VIOLATION) throw err;
    return { ok: false, error: { code: "CONFLICT", message: "kategori sudah ada" } };
  }
}

// Every category gets a forum topic in the storage group so saved files land in their own topic.
// Topic sync is best-effort: a missing STORAGE_CHAT_ID or a bot without Manage Topics must not
// block the category itself, so failures are logged and reported back instead of thrown.
function storageChatId(): number | null {
  const id = Number(process.env.STORAGE_CHAT_ID);
  return Number.isFinite(id) && id !== 0 ? id : null;
}

export type TopicStatus = "created" | "failed" | "disabled";

// Creates the forum topic for a category and links it. Returns the threadId, or null.
async function createCategoryTopic(categoryId: string, name: string): Promise<number | null> {
  const groupId = storageChatId();
  if (!groupId) return null;
  try {
    const topic = await createForumTopic(groupId, name);
    await updateCategoryThreadId(categoryId, topic.message_thread_id);
    return topic.message_thread_id;
  } catch (err) {
    logger.error({ err, categoryId }, "createForumTopic error");
    return null;
  }
}

// The storage-group topic of a category. In the storage group's own namespace a topic it was
// made from lives in the storage group too — unless that topic is another namespace's storage
// topic (a member posted into it), which this category must not rename.
async function storageTopicOf(row: CategoryRow): Promise<number | null> {
  if (row.threadId) return row.threadId;
  if (row.userId !== storageChatId() || !row.sourceThreadId) return null;
  const taken = await isStorageTopicOfAnotherNamespace(row.sourceThreadId, row.userId);
  return taken ? null : row.sourceThreadId;
}

async function renameCategoryTopic(threadId: number | null, name: string): Promise<void> {
  const groupId = storageChatId();
  if (!groupId || !threadId) return;
  try {
    await editForumTopic(groupId, threadId, name);
  } catch (err) {
    // "TOPIC_NOT_MODIFIED" (same name) or a topic deleted by hand in Telegram — the DB rename stands.
    logger.warn({ err, threadId }, "editForumTopic error");
  }
}

// The other direction: a topic renamed by hand in Telegram renames its categories. A storage-group
// topic renames the categories filed into it, of any namespace; a topic in another group renames
// only that group's categories made from it. A name already taken in a namespace is skipped.
export async function renameCategoriesForTopic(
  chatId: number,
  threadId: number,
  name: string,
): Promise<{ renamed: string[]; conflicts: string[] }> {
  const trimmed = name.trim();
  const storage = storageChatId();
  const rows =
    chatId === storage
      ? await getCategoriesByStorageTopic(threadId, storage)
      : await getCategoriesBySourceTopic(chatId, threadId);
  const renamed: string[] = [];
  const conflicts: string[] = [];
  for (const row of rows) {
    if (!trimmed || row.name === trimmed) continue;
    try {
      await renameCategory(row.id, trimmed);
      renamed.push(row.id);
    } catch (err) {
      if (pgErrorCode(err) !== PG_UNIQUE_VIOLATION) throw err;
      conflicts.push(row.id);
    }
  }
  return { renamed, conflicts };
}

// Creates a category together with its forum topic — the web counterpart of the bot's /newcategory.
export async function createCategoryWithTopic(
  userId: number,
  name: string,
): Promise<ServiceResult<{ id: string; threadId: number | null; topic: TopicStatus }>> {
  const trimmed = name.trim();
  if (storageChatId() && !(await reserveQuota(TOPIC_QUOTA, userId, 1))) {
    return rateLimited(TOPIC_QUOTA);
  }
  const result = await createCategory(userId, trimmed);
  if (!result.ok) return result;
  if (!storageChatId()) {
    return { ok: true, value: { id: result.value.id, threadId: null, topic: "disabled" } };
  }
  const threadId = await createCategoryTopic(result.value.id, trimmed);
  return {
    ok: true,
    value: { id: result.value.id, threadId, topic: threadId ? "created" : "failed" },
  };
}

export async function getOrCreateTagByName(
  userId: number,
  name: string,
): Promise<{ id: string; name: string }> {
  const slug = name.toLowerCase().replace(/\s+/g, "-");
  return getOrInsertTag(userId, slug);
}

export async function getOrCreateCategoryByThread(
  userId: number,
  threadId: number,
  topicName: string,
): Promise<{ id: string; name: string }> {
  const existing = await getCategoryBySourceThread(userId, threadId, userId === storageChatId());
  if (existing) {
    return {
      id: existing.id,
      name: existing.name,
    };
  }
  return upsertCategoryForSourceThread(userId, topicName, threadId);
}

export async function updateCategory(
  id: string,
  userId: number,
  name: string,
): Promise<ServiceResult<true>> {
  const row = await getCategoryByIdForUser(id, userId);
  if (!row) {
    return { ok: false, error: { code: "NOT_FOUND", message: "category tidak ditemukan" } };
  }
  const topic = await storageTopicOf(row);
  const renamesTopic = topic !== null && storageChatId() !== null;
  if (renamesTopic && !(await reserveQuota(TOPIC_QUOTA, userId, 1))) {
    return rateLimited(TOPIC_QUOTA);
  }
  try {
    await renameCategory(id, name.trim());
  } catch (err) {
    if (pgErrorCode(err) !== PG_UNIQUE_VIOLATION) throw err;
    return { ok: false, error: { code: "CONFLICT", message: "nama kategori sudah dipakai" } };
  }
  await renameCategoryTopic(topic, name.trim());

  return {
    ok: true,
    value: true,
  };
}

export async function removeCategory(id: string, userId: number): Promise<ServiceResult<true>> {
  const row = await getCategoryByIdForUser(id, userId);
  if (!row) {
    return { ok: false, error: { code: "NOT_FOUND", message: "category tidak ditemukan" } };
  }
  const fileCount = await countFilesByCategory(id);
  if (fileCount > 0) {
    return {
      ok: false,
      error: { code: "CONFLICT", message: `kategori masih dipakai oleh ${fileCount} file` },
    };
  }
  try {
    await deleteCategory(id);
  } catch (err) {
    // A file saved between the count above and this delete trips the FK constraint.
    if (pgErrorCode(err) !== PG_FOREIGN_KEY_VIOLATION) throw err;
    return { ok: false, error: { code: "CONFLICT", message: "kategori masih dipakai oleh file" } };
  }

  return {
    ok: true,
    value: true,
  };
}

export async function listCategoriesWithCount(userId: number) {
  return getCategoryWithCount(userId);
}

// ─── Tags ─────────────────────────────────────────────────────────────────────

export async function listTags(userId: number) {
  return getTagsByUser(userId);
}

export async function createTag(
  userId: number,
  name: string,
): Promise<ServiceResult<{ id: string }>> {
  try {
    const id = await insertTag(userId, name.trim().toLowerCase());

    return {
      ok: true,
      value: { id },
    };
  } catch (err) {
    if (pgErrorCode(err) !== PG_UNIQUE_VIOLATION) throw err;
    return { ok: false, error: { code: "CONFLICT", message: "tag sudah ada" } };
  }
}

export async function listTagsWithCount(userId: number) {
  return getTagWithCount(userId);
}

export async function updateTag(
  id: string,
  userId: number,
  name: string,
): Promise<ServiceResult<true>> {
  const tag = await getTagByIdForUser(id, userId);
  if (!tag) {
    return { ok: false, error: { code: "NOT_FOUND", message: "tag tidak ditemukan" } };
  }
  try {
    await renameTag(id, name.trim().toLowerCase());

    return {
      ok: true,
      value: true,
    };
  } catch (err) {
    if (pgErrorCode(err) !== PG_UNIQUE_VIOLATION) throw err;
    return { ok: false, error: { code: "CONFLICT", message: "nama tag sudah dipakai" } };
  }
}

export async function removeTag(id: string, userId: number): Promise<ServiceResult<true>> {
  const tag = await getTagByIdForUser(id, userId);
  if (!tag) {
    return { ok: false, error: { code: "NOT_FOUND", message: "tag tidak ditemukan" } };
  }
  await deleteTag(id);

  return {
    ok: true,
    value: true,
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function toFileInfo(row: Awaited<ReturnType<typeof getFileById>> & {}): FileInfo {
  return {
    id: row!.id,
    fileName: row!.fileName,
    fileType: row!.fileType,
    mimeType: row!.mimeType,
    fileSize: row!.fileSize,
    categoryId: row!.categoryId,
    caption: row!.caption,
    eventDate: row!.eventDate,
    isFavorite: row!.isFavorite,
    createdAt: row!.createdAt,
    preview: row!.preview,
    hasThumbnail: row!.fileType === "photo" && row!.thumbFileId !== null,
  };
}
