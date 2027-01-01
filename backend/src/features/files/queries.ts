import { eq, ne, desc, sql, and, or, inArray, gte, lte, isNotNull } from "drizzle-orm";
import { db } from "../../shared/db";
import { files, categories, tags, fileTags } from "./schema";

export type FileRow = typeof files.$inferSelect;
export type CategoryRow = typeof categories.$inferSelect;
export type TagRow = typeof tags.$inferSelect;

// ─── Categories ───────────────────────────────────────────────────────────────

export async function getCategoriesByUser(userId: number): Promise<CategoryRow[]> {
  // Stable order: the bot pages through this list, so it must not shuffle between renders.
  return db.select().from(categories).where(eq(categories.userId, userId)).orderBy(categories.name);
}

export async function insertCategory(
  userId: number,
  name: string,
  threadId?: number,
): Promise<string> {
  const rows = await db
    .insert(categories)
    .values({
      userId,
      name,
      threadId,
    })
    .returning({ id: categories.id });
  return rows[0]!.id;
}

// Insert-or-adopt on the (user_id, name) unique index: concurrent webhooks for the same topic
// (e.g. an album) all resolve to one row instead of all-but-one throwing a unique violation.
// Adopting an existing category only links the source topic; its storage topic (threadId) stays.
export async function upsertCategoryForSourceThread(
  userId: number,
  name: string,
  sourceThreadId: number,
): Promise<{ id: string; name: string }> {
  const rows = await db
    .insert(categories)
    .values({ userId, name, sourceThreadId })
    .onConflictDoUpdate({ target: [categories.userId, categories.name], set: { sourceThreadId } })
    .returning({ id: categories.id, name: categories.name });
  return rows[0]!;
}

// The category made from topic `threadId` of the group `userId` uploads from. In the storage
// group's own namespace a topic the bot created there (threadId) counts as well.
export async function getCategoryBySourceThread(
  userId: number,
  threadId: number,
  includeStorageTopic: boolean,
): Promise<CategoryRow | undefined> {
  const bySource = eq(categories.sourceThreadId, threadId);
  const rows = await db
    .select()
    .from(categories)
    .where(
      and(
        eq(categories.userId, userId),
        includeStorageTopic ? or(bySource, eq(categories.threadId, threadId)) : bySource,
      ),
    );
  return rows[0];
}

// Categories whose STORAGE topic is `threadId`, in every namespace (the storage group holds topics
// for categories of any user or group), plus the storage group's own source-topic categories.
export async function getCategoriesByStorageTopic(
  threadId: number,
  storageChatId: number,
): Promise<CategoryRow[]> {
  return db
    .select()
    .from(categories)
    .where(
      or(
        eq(categories.threadId, threadId),
        and(eq(categories.userId, storageChatId), eq(categories.sourceThreadId, threadId)),
      ),
    );
}

// Whether a category outside namespace `userId` is filed into storage topic `threadId`.
export async function isStorageTopicOfAnotherNamespace(
  threadId: number,
  userId: number,
): Promise<boolean> {
  const rows = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.threadId, threadId), ne(categories.userId, userId)))
    .limit(1);
  return rows.length > 0;
}

// Categories of group `userId` made from its own topic `threadId`.
export async function getCategoriesBySourceTopic(
  userId: number,
  threadId: number,
): Promise<CategoryRow[]> {
  return db
    .select()
    .from(categories)
    .where(and(eq(categories.userId, userId), eq(categories.sourceThreadId, threadId)));
}

export async function getCategoryById(id: string): Promise<CategoryRow | undefined> {
  const rows = await db.select().from(categories).where(eq(categories.id, id));
  return rows[0];
}

export async function getCategoryByIdForUser(
  id: string,
  userId: number,
): Promise<CategoryRow | undefined> {
  const rows = await db
    .select()
    .from(categories)
    .where(and(eq(categories.id, id), eq(categories.userId, userId)));
  return rows[0];
}

export async function renameCategory(id: string, name: string): Promise<void> {
  await db.update(categories).set({ name }).where(eq(categories.id, id));
}

export async function updateCategoryThreadId(id: string, threadId: number): Promise<void> {
  await db.update(categories).set({ threadId }).where(eq(categories.id, id));
}

export async function countFilesByCategory(categoryId: string): Promise<number> {
  const rows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(files)
    .where(eq(files.categoryId, categoryId));
  return rows[0]?.count ?? 0;
}

export async function deleteCategory(id: string): Promise<void> {
  await db.delete(categories).where(eq(categories.id, id));
}

// ─── Tags ─────────────────────────────────────────────────────────────────────

export async function getTagsByUser(userId: number): Promise<TagRow[]> {
  return db.select().from(tags).where(eq(tags.userId, userId)).orderBy(tags.name);
}

export async function insertTag(userId: number, name: string): Promise<string> {
  const rows = await db.insert(tags).values({ userId, name }).returning({ id: tags.id });
  return rows[0]!.id;
}

// Insert-if-missing, then read: safe when concurrent uploads introduce the same tag.
export async function getOrInsertTag(
  userId: number,
  name: string,
): Promise<{ id: string; name: string }> {
  await db
    .insert(tags)
    .values({ userId, name })
    .onConflictDoNothing({ target: [tags.userId, tags.name] });
  const rows = await db
    .select({ id: tags.id, name: tags.name })
    .from(tags)
    .where(and(eq(tags.userId, userId), eq(tags.name, name)));
  return rows[0]!;
}

export async function getTagById(id: string): Promise<TagRow | undefined> {
  const rows = await db.select().from(tags).where(eq(tags.id, id));
  return rows[0];
}

export async function getTagByName(userId: number, name: string): Promise<TagRow | undefined> {
  const rows = await db
    .select()
    .from(tags)
    .where(and(eq(tags.userId, userId), eq(tags.name, name)));
  return rows[0];
}

export async function getTagByIdForUser(id: string, userId: number): Promise<TagRow | undefined> {
  const rows = await db
    .select()
    .from(tags)
    .where(and(eq(tags.id, id), eq(tags.userId, userId)));
  return rows[0];
}

export async function renameTag(id: string, name: string): Promise<void> {
  await db.update(tags).set({ name }).where(eq(tags.id, id));
}

export async function countFilesByTag(tagId: string): Promise<number> {
  const rows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(fileTags)
    .where(eq(fileTags.tagId, tagId));
  return rows[0]?.count ?? 0;
}

export async function deleteTag(id: string): Promise<void> {
  await db.delete(tags).where(eq(tags.id, id));
}

// ─── Files ────────────────────────────────────────────────────────────────────

export async function insertFile(args: {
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
  caption: string | null;
  eventDate: string | null;
}): Promise<string | null> {
  const rows = await db
    .insert(files)
    .values(args)
    .onConflictDoNothing({ target: [files.userId, files.fileUniqueId] })
    .returning({ id: files.id });
  return rows[0]?.id ?? null; // null means file already exists (ON CONFLICT DO NOTHING)
}

export class ForeignOwnershipError extends Error {
  constructor() {
    super("category or tag does not belong to the file's user");
    this.name = "ForeignOwnershipError";
  }
}

// File row + tag links in one transaction, so a failing tag insert can't leave a tagless file
// behind that later retries would skip as a "duplicate". The category and tags must belong to
// the same user namespace as the file: the ids come from Telegram callback data, which a client
// can forge, and the foreign keys alone only check that the rows exist.
export async function insertFileWithTags(
  args: Parameters<typeof insertFile>[0],
  tagIds: string[],
): Promise<string | null> {
  const uniqueTagIds = [...new Set(tagIds)];
  return db.transaction(async (tx) => {
    if (args.categoryId) {
      const cat = await tx
        .select({ id: categories.id })
        .from(categories)
        .where(and(eq(categories.id, args.categoryId), eq(categories.userId, args.userId)));
      if (cat.length === 0) throw new ForeignOwnershipError();
    }
    if (uniqueTagIds.length > 0) {
      const owned = await tx
        .select({ id: tags.id })
        .from(tags)
        .where(and(inArray(tags.id, uniqueTagIds), eq(tags.userId, args.userId)));
      if (owned.length !== uniqueTagIds.length) throw new ForeignOwnershipError();
    }
    const rows = await tx
      .insert(files)
      .values(args)
      .onConflictDoNothing({ target: [files.userId, files.fileUniqueId] })
      .returning({ id: files.id });
    const id = rows[0]?.id ?? null;
    if (id && uniqueTagIds.length > 0) {
      await tx.insert(fileTags).values(uniqueTagIds.map((tagId) => ({ fileId: id, tagId })));
    }
    return id;
  });
}

export type FileFilter = {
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
};

// Newest first; id breaks ties (a batch can share a timestamp) so offset pages never repeat or
// skip a file.
const newestFirst = [desc(files.createdAt), desc(files.id)];

function fileConditions(args: FileFilter) {
  const conditions = [eq(files.userId, args.userId)];

  if (args.favorite) conditions.push(eq(files.isFavorite, true));
  if (args.categoryId) conditions.push(eq(files.categoryId, args.categoryId));
  if (args.fileType) conditions.push(eq(files.fileType, args.fileType));
  if (args.eventDateFrom) conditions.push(gte(files.eventDate, args.eventDateFrom));
  if (args.eventDateTo) conditions.push(lte(files.eventDate, args.eventDateTo));
  if (args.uploadDateFrom) conditions.push(gte(files.createdAt, new Date(args.uploadDateFrom)));
  if (args.uploadDateTo) conditions.push(lte(files.createdAt, new Date(args.uploadDateTo)));

  if (args.q && args.q.trim()) {
    // Postgres' parser reads "laporan_final.pdf" as one "host" token, so "laporan" would never
    // match. Split on _ . - in the document, and (only between word characters, so websearch's
    // "-exclude" syntax still works) in the query too.
    const q = args.q.trim().replace(/(?<=\w)[._-]+(?=\w)/g, " ");
    conditions.push(
      sql`to_tsvector('simple', regexp_replace(${files.fileName} || ' ' || coalesce(${files.caption}, ''), '[._-]+', ' ', 'g'))
          @@ websearch_to_tsquery('simple', ${q})`,
    );
  }

  if (args.tagIds && args.tagIds.length > 0) {
    // only return files that have ALL requested tags (not just any)
    const fileIdsWithTags = db
      .select({ fileId: fileTags.fileId })
      .from(fileTags)
      .where(inArray(fileTags.tagId, args.tagIds))
      .groupBy(fileTags.fileId)
      .having(sql`count(distinct ${fileTags.tagId}) = ${args.tagIds.length}`);

    conditions.push(inArray(files.id, fileIdsWithTags));
  }

  return and(...conditions);
}

export async function searchFiles(
  args: FileFilter & { limit: number; offset: number },
): Promise<FileRow[]> {
  return db
    .select()
    .from(files)
    .where(fileConditions(args))
    .orderBy(...newestFirst)
    .limit(args.limit)
    .offset(args.offset);
}

export async function countFiles(args: FileFilter): Promise<number> {
  const rows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(files)
    .where(fileConditions(args));
  return rows[0]?.count ?? 0;
}

export async function getFileById(id: string): Promise<FileRow | undefined> {
  const rows = await db.select().from(files).where(eq(files.id, id));
  return rows[0];
}

export async function getFileByIdForUser(id: string, userId: number): Promise<FileRow | undefined> {
  const rows = await db
    .select()
    .from(files)
    .where(and(eq(files.id, id), eq(files.userId, userId)));
  return rows[0];
}

export async function getFilesByIdsForUser(ids: string[], userId: number): Promise<FileRow[]> {
  if (ids.length === 0) return [];
  return db
    .select()
    .from(files)
    .where(and(inArray(files.id, ids), eq(files.userId, userId)));
}

export async function getFileByUniqueId(
  userId: number,
  fileUniqueId: string,
): Promise<FileRow | undefined> {
  const rows = await db
    .select()
    .from(files)
    .where(and(eq(files.userId, userId), eq(files.fileUniqueId, fileUniqueId)));
  return rows[0];
}

export async function getTagsForFile(fileId: string): Promise<TagRow[]> {
  return db
    .select({ id: tags.id, userId: tags.userId, name: tags.name, createdAt: tags.createdAt })
    .from(fileTags)
    .innerJoin(tags, eq(fileTags.tagId, tags.id))
    .where(eq(fileTags.fileId, fileId));
}

export async function toggleFavorite(id: string, isFavorite: boolean): Promise<void> {
  await db
    .update(files)
    .set({
      isFavorite,
      updatedAt: new Date(),
    })
    .where(eq(files.id, id));
}

export async function deleteFile(id: string, userId: number): Promise<number> {
  const rows = await db
    .delete(files)
    .where(and(eq(files.id, id), eq(files.userId, userId)))
    .returning({ id: files.id });
  return rows.length;
}

export async function getRecentFiles(userId: number, limit = 20): Promise<FileRow[]> {
  return db
    .select()
    .from(files)
    .where(eq(files.userId, userId))
    .orderBy(...newestFirst)
    .limit(limit);
}

export async function getFavoriteFiles(
  userId: number,
  limit: number,
  offset: number,
): Promise<FileRow[]> {
  return db
    .select()
    .from(files)
    .where(and(eq(files.userId, userId), eq(files.isFavorite, true)))
    .orderBy(...newestFirst)
    .limit(limit)
    .offset(offset);
}

export async function getCategoryWithCount(
  userId: number,
): Promise<{ id: string; name: string; fileCount: number }[]> {
  return db
    .select({
      id: categories.id,
      name: categories.name,
      fileCount: sql<number>`count(${files.id})::int`,
    })
    .from(categories)
    .leftJoin(files, eq(files.categoryId, categories.id))
    .where(eq(categories.userId, userId))
    .groupBy(categories.id, categories.name)
    .orderBy(categories.name);
}

export async function getTagWithCount(
  userId: number,
): Promise<{ id: string; name: string; fileCount: number }[]> {
  return db
    .select({
      id: tags.id,
      name: tags.name,
      fileCount: sql<number>`count(${fileTags.fileId})::int`,
    })
    .from(tags)
    .leftJoin(fileTags, eq(fileTags.tagId, tags.id))
    .where(eq(tags.userId, userId))
    .groupBy(tags.id, tags.name)
    .orderBy(tags.name);
}

export async function getStats(userId: number): Promise<{
  totalFiles: number;
  totalCategories: number;
  totalTags: number;
  byFileType: { fileType: string; count: number }[];
  last7Days: number;
  last30Days: number;
}> {
  const now = new Date();
  const d7 = new Date(now);
  d7.setDate(d7.getDate() - 7);

  const d30 = new Date(now);
  d30.setDate(d30.getDate() - 30);

  const [[totalFilesRow], [totalCatsRow], [totalTagsRow], byType, [last7Row], [last30Row]] =
    await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(files)
        .where(eq(files.userId, userId)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(categories)
        .where(eq(categories.userId, userId)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(tags)
        .where(eq(tags.userId, userId)),
      db
        .select({ fileType: files.fileType, count: sql<number>`count(*)::int` })
        .from(files)
        .where(eq(files.userId, userId))
        .groupBy(files.fileType),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(files)
        .where(and(eq(files.userId, userId), gte(files.createdAt, d7))),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(files)
        .where(and(eq(files.userId, userId), gte(files.createdAt, d30))),
    ]);

  return {
    totalFiles: totalFilesRow?.count ?? 0,
    totalCategories: totalCatsRow?.count ?? 0,
    totalTags: totalTagsRow?.count ?? 0,
    byFileType: [...byType]
      .sort((a, b) => b.count - a.count)
      .map((r) => ({ fileType: r.fileType ?? "lainnya", count: r.count })),
    last7Days: last7Row?.count ?? 0,
    last30Days: last30Row?.count ?? 0,
  };
}
