import { Elysia, t } from "elysia";
import { verifyAccessToken } from "../auth";
import {
  listFiles,
  getFileDetail,
  resendFile,
  resendFiles,
  setFavorite,
  removeFile,
  listCategoriesWithCount,
  createCategoryWithTopic,
  updateCategory,
  removeCategory,
  listTagsWithCount,
  createTag,
  updateTag,
  removeTag,
  listRecent,
  listFavorites,
  getStatistics,
  getThumbnail,
} from "./service";
import type { ServiceError, ServiceResult } from "./types";

const auth = (app: Elysia) =>
  app
    .derive(async ({ request }) => {
      const header = request.headers.get("authorization");
      const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : null;
      const userId = token ? await verifyAccessToken(token) : null;
      return { userId };
    })
    .onBeforeHandle(({ userId, set }) => {
      if (!userId) {
        set.status = 401;
        return { code: "UNAUTHORIZED", message: "missing or invalid access token" };
      }
    });

const ERROR_STATUS: Record<string, number> = {
  NOT_FOUND: 404,
  CONFLICT: 409,
  TELEGRAM_ERROR: 502,
  RATE_LIMITED: 429,
};

function unwrap<T>(r: ServiceResult<T>, set: { status?: number | string }): T | ServiceError {
  if (r.ok) return r.value;

  set.status = ERROR_STATUS[r.error.code] ?? 500;

  return r.error;
}

// Non-UUID ids would otherwise reach Postgres and fail with a 500 (invalid input syntax for uuid).
const idParams = t.Object({ id: t.String({ format: "uuid" }) });
const uuidList = t.String({ pattern: "^[0-9a-fA-F-]{36}(,[0-9a-fA-F-]{36})*$" });
const pageLimit = t.Optional(t.Numeric({ minimum: 1, maximum: 100 }));
const isoDate = t.Optional(t.String({ format: "date" }));
const isoDateTime = t.Optional(
  t.Union([t.String({ format: "date" }), t.String({ format: "date-time" })]),
);

const nameBody = t.Object({ name: t.String({ minLength: 1, maxLength: 100, pattern: "\\S" }) });

export const filesRoute = new Elysia()
  .use(auth)

  // ── Files ────────────────────────────────────────────────────────────────
  .get(
    "/files",
    async ({ query, userId }) => {
      const tagIds = query.tagIds ? query.tagIds.split(",") : undefined;
      return listFiles({
        userId: userId!,
        q: query.q,
        categoryId: query.categoryId,
        tagIds,
        fileType: query.fileType,
        favorite: query.favorite === "true",
        eventDateFrom: query.eventDateFrom,
        eventDateTo: query.eventDateTo,
        uploadDateFrom: query.uploadDateFrom,
        uploadDateTo: query.uploadDateTo,
        limit: query.limit ?? 20,
        offset: query.offset ?? 0,
      });
    },
    {
      query: t.Object({
        q: t.Optional(t.String()),
        categoryId: t.Optional(t.String({ format: "uuid" })),
        tagIds: t.Optional(uuidList), // comma-separated UUIDs
        fileType: t.Optional(t.String()),
        favorite: t.Optional(t.Union([t.Literal("true"), t.Literal("false")])),
        eventDateFrom: isoDate,
        eventDateTo: isoDate,
        uploadDateFrom: isoDateTime,
        uploadDateTo: isoDateTime,
        limit: pageLimit,
        offset: t.Optional(t.Numeric({ minimum: 0 })),
      }),
    },
  )

  .get("/files/recent", async ({ query, userId }) => listRecent(userId!, query.limit ?? 20), {
    query: t.Object({ limit: pageLimit }),
  })

  .get(
    "/files/favorites",
    async ({ query, userId }) => listFavorites(userId!, query.limit ?? 20, query.offset ?? 0),
    { query: t.Object({ limit: pageLimit, offset: t.Optional(t.Numeric({ minimum: 0 })) }) },
  )

  .get(
    "/files/:id",
    async ({ params, userId, set }) => unwrap(await getFileDetail(params.id, userId!), set),
    {
      params: idParams,
    },
  )

  .get(
    "/files/:id/thumbnail",
    async ({ params, userId, set }) => {
      const r = await getThumbnail(params.id, userId!);
      if (!r.ok) return unwrap(r, set);
      return new Response(r.value.body, {
        headers: {
          "Content-Type": r.value.contentType,
          // Telegram file bytes for a given fileId are immutable; cache aggressively.
          "Cache-Control": "private, max-age=86400, immutable",
        },
      });
    },
    { params: idParams },
  )

  // Bulk resend (up to 100 files, the copyMessages limit) to the caller's Telegram chat.
  .post(
    "/files/resend",
    async ({ body, userId, set }) => unwrap(await resendFiles(body.ids, userId!), set),
    {
      body: t.Object({
        ids: t.Array(t.String({ format: "uuid" }), { minItems: 1, maxItems: 100 }),
      }),
    },
  )

  .post(
    "/files/:id/resend",
    async ({ params, userId, set }) => unwrap(await resendFile(params.id, userId!), set),
    { params: idParams },
  )

  .patch(
    "/files/:id/favorite",
    async ({ params, body, userId, set }) =>
      unwrap(await setFavorite(params.id, userId!, body.isFavorite), set),
    { params: idParams, body: t.Object({ isFavorite: t.Boolean() }) },
  )

  .delete(
    "/files/:id",
    async ({ params, userId, set }) => {
      const r = await removeFile(params.id, userId!);
      const value = unwrap(r, set);
      if (!r.ok) return value;
      set.status = 204;
      return null;
    },
    { params: idParams },
  )

  // ── Categories ───────────────────────────────────────────────────────────
  .get("/categories", async ({ userId }) => listCategoriesWithCount(userId!))

  .post(
    "/categories",
    async ({ body, userId, set }) => unwrap(await createCategoryWithTopic(userId!, body.name), set),
    { body: nameBody },
  )

  .patch(
    "/categories/:id",
    async ({ params, body, userId, set }) =>
      unwrap(await updateCategory(params.id, userId!, body.name), set),
    { params: idParams, body: nameBody },
  )

  .delete(
    "/categories/:id",
    async ({ params, userId, set }) => {
      const r = await removeCategory(params.id, userId!);
      const value = unwrap(r, set);
      if (!r.ok) return value;
      set.status = 204;
      return null;
    },
    { params: idParams },
  )

  // ── Tags ─────────────────────────────────────────────────────────────────
  .get("/tags", async ({ userId }) => listTagsWithCount(userId!))

  .post(
    "/tags",
    async ({ body, userId, set }) => unwrap(await createTag(userId!, body.name), set),
    { body: nameBody },
  )

  .patch(
    "/tags/:id",
    async ({ params, body, userId, set }) =>
      unwrap(await updateTag(params.id, userId!, body.name), set),
    { params: idParams, body: nameBody },
  )

  .delete(
    "/tags/:id",
    async ({ params, userId, set }) => {
      const r = await removeTag(params.id, userId!);
      const value = unwrap(r, set);
      if (!r.ok) return value;
      set.status = 204;
      return null;
    },
    { params: idParams },
  )

  // ── Stats ────────────────────────────────────────────────────────────────
  .get("/stats", async ({ userId }) => getStatistics(userId!));
