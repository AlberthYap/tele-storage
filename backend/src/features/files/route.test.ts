import { describe, test, expect, beforeAll, afterAll, afterEach, beforeEach } from "bun:test";
import { eq } from "drizzle-orm";
import { app } from "../../app";
import { db } from "../../shared/db";
import { files, categories, tags } from "./schema";
import { insertFile } from "./queries";
import { issueLoginCode, login } from "../auth/service";
import { cleanupAuthKeysForUser } from "../auth/test-helpers";

// Clearly-fake userId so these tests never touch real catalog data.
const TEST_USER = 900000005;

// Issuing a login code is rate-limited per user (see auth/session.ts), so this file logs in
// once and reuses the access token across tests instead of calling getAccessToken() per test.
let accessToken: string;

beforeAll(async () => {
  const codeResult = await issueLoginCode(TEST_USER);
  if (!("code" in codeResult)) throw new Error("expected a code, got cooldown");
  const tokens = await login(codeResult.code);
  if (!tokens || tokens === "RATE_LIMITED") throw new Error("login failed");
  accessToken = tokens.accessToken;
});

afterAll(() => cleanupAuthKeysForUser(TEST_USER));

function authedReq(method: string, path: string, token: string, body?: unknown) {
  return app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
  );
}

afterEach(async () => {
  await db.delete(files).where(eq(files.userId, TEST_USER));
  await db.delete(categories).where(eq(categories.userId, TEST_USER));
  await db.delete(tags).where(eq(tags.userId, TEST_USER));
});

describe("files HTTP routes — auth guard", () => {
  test("401s without a token", async () => {
    const res = await app.handle(new Request("http://localhost/files"));
    expect(res.status).toBe(401);
  });

  test("401s with a garbage token", async () => {
    const res = await authedReq("GET", "/files", "garbage-token");
    expect(res.status).toBe(401);
  });
});

describe("categories HTTP routes", () => {
  // Category create/rename also syncs a forum topic in the storage group, so the Bot API is
  // stubbed here: these tests must never create real topics.
  const originalFetch = globalThis.fetch;
  const originalChatId = process.env.STORAGE_CHAT_ID;
  let botCalls: { method: string; body: Record<string, unknown> }[] = [];
  let failTopics = false;

  beforeEach(() => {
    botCalls = [];
    failTopics = false;
    process.env.STORAGE_CHAT_ID = "-1009999";
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      const method = String(url).split("/").pop()!;
      botCalls.push({ method, body: JSON.parse(String(init?.body ?? "{}")) });
      if (failTopics) {
        return new Response(JSON.stringify({ ok: false, description: "not enough rights" }));
      }
      const result = method === "createForumTopic" ? { message_thread_id: 4242, name: "x" } : true;
      return new Response(JSON.stringify({ ok: true, result }));
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env.STORAGE_CHAT_ID = originalChatId;
  });

  test("create makes a forum topic and rename renames it", async () => {
    const create = await authedReq("POST", "/categories", accessToken, { name: "  Topic Cat " });
    expect(create.status).toBe(200);
    const body = (await create.json()) as { id: string; threadId: number; topic: string };
    expect(body).toMatchObject({ threadId: 4242, topic: "created" });
    expect(botCalls[0]).toMatchObject({
      method: "createForumTopic",
      body: { chat_id: -1009999, name: "Topic Cat" },
    });
    const [row] = await db.select().from(categories).where(eq(categories.id, body.id));
    expect(row!.threadId).toBe(4242);

    const rename = await authedReq("PATCH", `/categories/${body.id}`, accessToken, {
      name: "Topic Cat 2",
    });
    expect(rename.status).toBe(200);
    expect(botCalls[1]).toMatchObject({
      method: "editForumTopic",
      body: { chat_id: -1009999, message_thread_id: 4242, name: "Topic Cat 2" },
    });
  });

  test("still creates the category when the topic cannot be made", async () => {
    failTopics = true;
    const create = await authedReq("POST", "/categories", accessToken, { name: "No Rights Cat" });
    expect(create.status).toBe(200);
    const body = (await create.json()) as { id: string; threadId: number | null; topic: string };
    expect(body).toMatchObject({ threadId: null, topic: "failed" });

    const rename = await authedReq("PATCH", `/categories/${body.id}`, accessToken, {
      name: "No Rights Cat 2",
    });
    expect(rename.status).toBe(200);
  });

  test("duplicate name makes no topic", async () => {
    await authedReq("POST", "/categories", accessToken, { name: "Dup Cat" });
    botCalls = [];
    const dup = await authedReq("POST", "/categories", accessToken, { name: "Dup Cat" });
    expect(dup.status).toBe(409);
    expect(botCalls).toEqual([]);
  });

  test("create, list, rename, delete round-trip through real HTTP", async () => {
    const token = accessToken;

    const create = await authedReq("POST", "/categories", token, { name: "HTTP Test Cat" });
    expect(create.status).toBe(200);
    const { id } = (await create.json()) as { id: string };

    const dup = await authedReq("POST", "/categories", token, { name: "HTTP Test Cat" });
    expect(dup.status).toBe(409);

    const list = await authedReq("GET", "/categories", token);
    const items = (await list.json()) as { id: string; name: string; fileCount: number }[];
    const found = items.find((c) => c.id === id);
    expect(found).toBeDefined();
    expect(found?.fileCount).toBe(0);

    const rename = await authedReq("PATCH", `/categories/${id}`, token, {
      name: "HTTP Test Cat Renamed",
    });
    expect(rename.status).toBe(200);

    const del = await authedReq("DELETE", `/categories/${id}`, token);
    expect(del.status).toBe(204);
  });

  test("blocks delete with 409 while a file references the category", async () => {
    const token = accessToken;
    const create = await authedReq("POST", "/categories", token, { name: "HTTP Test Cat Blocked" });
    const { id } = (await create.json()) as { id: string };

    await insertFile({
      userId: TEST_USER,
      fileName: "dummy.txt",
      fileType: "document",
      mimeType: "text/plain",
      fileSize: 1,
      fileId: "dummy-fid",
      fileUniqueId: `dummy-fuid-${Date.now()}`,
      storageChatId: "-100",
      storageMessageId: 1,
      originalChatId: String(TEST_USER),
      originalMessageId: 1,
      categoryId: id,
      caption: null,
      eventDate: null,
    });

    const del = await authedReq("DELETE", `/categories/${id}`, token);
    expect(del.status).toBe(409);
  });
});

describe("stats HTTP route", () => {
  test("returns the expected shape", async () => {
    const token = accessToken;
    const res = await authedReq("GET", "/stats", token);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      totalFiles: number;
      totalCategories: number;
      totalTags: number;
    };
    expect(typeof json.totalFiles).toBe("number");
    expect(typeof json.totalCategories).toBe("number");
    expect(typeof json.totalTags).toBe("number");
  });
});

describe("CORS", () => {
  test("allows the configured origin and rejects others on preflight", async () => {
    const allowedOrigin = (process.env.CORS_ORIGIN ?? "http://localhost:5173")
      .split(",")[0]!
      .trim();

    const allowed = await app.handle(
      new Request("http://localhost/stats", {
        method: "OPTIONS",
        headers: { Origin: allowedOrigin, "Access-Control-Request-Method": "GET" },
      }),
    );
    expect(allowed.headers.get("access-control-allow-origin")).toBe(allowedOrigin);

    const disallowed = await app.handle(
      new Request("http://localhost/stats", {
        method: "OPTIONS",
        headers: { Origin: "http://evil.example.com", "Access-Control-Request-Method": "GET" },
      }),
    );
    expect(disallowed.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("ownership — another user's ids must be invisible", () => {
  const OTHER_USER = 900000006;

  afterEach(async () => {
    await db.delete(files).where(eq(files.userId, OTHER_USER));
    await db.delete(categories).where(eq(categories.userId, OTHER_USER));
  });

  test("file and category endpoints 404 for rows owned by someone else, and leave them intact", async () => {
    const [cat] = await db
      .insert(categories)
      .values({ userId: OTHER_USER, name: "Other User Cat" })
      .returning({ id: categories.id });
    const fileId = await insertFile({
      userId: OTHER_USER,
      fileName: "secret.pdf",
      fileType: "photo",
      mimeType: "image/jpeg",
      fileSize: 1,
      fileId: "other-fid",
      fileUniqueId: `other-fuid-${Date.now()}`,
      storageChatId: "-100",
      storageMessageId: 1,
      originalChatId: String(OTHER_USER),
      originalMessageId: 1,
      categoryId: cat!.id,
      caption: null,
      eventDate: null,
    });

    const attempts = [
      authedReq("GET", `/files/${fileId}`, accessToken),
      authedReq("GET", `/files/${fileId}/thumbnail`, accessToken),
      authedReq("POST", `/files/${fileId}/resend`, accessToken),
      authedReq("PATCH", `/files/${fileId}/favorite`, accessToken, { isFavorite: true }),
      authedReq("DELETE", `/files/${fileId}`, accessToken),
      authedReq("PATCH", `/categories/${cat!.id}`, accessToken, { name: "Hijacked" }),
      authedReq("DELETE", `/categories/${cat!.id}`, accessToken),
    ];
    for (const res of await Promise.all(attempts)) expect(res.status).toBe(404);

    const [fileRow] = await db.select().from(files).where(eq(files.id, fileId!));
    expect(fileRow?.isFavorite).toBe(false);
    const [catRow] = await db.select().from(categories).where(eq(categories.id, cat!.id));
    expect(catRow?.name).toBe("Other User Cat");
  });
});

describe("input validation — bad input is a 4xx, never a 500", () => {
  test.each([
    ["GET", "/files/not-a-uuid"],
    ["DELETE", "/categories/123"],
    ["GET", "/files?limit=abc"],
    ["GET", "/files?limit=1000"],
    ["GET", "/files?offset=-1"],
    ["GET", "/files?uploadDateFrom=foo"],
    ["GET", "/files?categoryId=nope"],
    ["GET", "/files?tagIds=a,b"],
  ])("%s %s", async (method, path) => {
    const res = await authedReq(method, path, accessToken);
    expect(res.status).toBe(422);
  });

  test("blank category name is rejected", async () => {
    const res = await authedReq("POST", "/categories", accessToken, { name: "   " });
    expect(res.status).toBe(422);
  });

  test("valid date and paging params still work", async () => {
    const res = await authedReq(
      "GET",
      "/files?limit=5&offset=0&uploadDateFrom=2026-01-01",
      accessToken,
    );
    expect(res.status).toBe(200);
  });
});

function fileArgs(overrides: Partial<Parameters<typeof insertFile>[0]> = {}) {
  return {
    userId: TEST_USER,
    fileName: "f.jpg",
    fileType: "photo",
    mimeType: "image/jpeg",
    fileSize: 1,
    fileId: "full-size-fid",
    fileUniqueId: `fuid-${Date.now()}-${Math.random()}`,
    storageChatId: "-100",
    storageMessageId: 1,
    originalChatId: String(TEST_USER),
    originalMessageId: 1,
    categoryId: null as unknown as string,
    caption: null,
    eventDate: null,
    ...overrides,
  };
}

describe("favorites pagination", () => {
  test("GET /files/favorites honours limit/offset", async () => {
    for (let i = 0; i < 3; i++) {
      const id = await insertFile(fileArgs({ fileName: `fav-${i}.jpg` }));
      await db.update(files).set({ isFavorite: true }).where(eq(files.id, id!));
    }
    const page1 = (await (
      await authedReq("GET", "/files/favorites?limit=2", accessToken)
    ).json()) as {
      items: unknown[];
    };
    const page2 = (await (
      await authedReq("GET", "/files/favorites?limit=2&offset=2", accessToken)
    ).json()) as { items: unknown[] };
    expect(page1.items).toHaveLength(2);
    expect(page2.items).toHaveLength(1);
  });

  test("GET /files?favorite=true combines with search and returns only favorites", async () => {
    const favId = await insertFile(fileArgs({ fileName: "favfilter-yes.jpg" }));
    await insertFile(fileArgs({ fileName: "favfilter-no.jpg" }));
    await db.update(files).set({ isFavorite: true }).where(eq(files.id, favId!));

    const res = await authedReq("GET", "/files?q=favfilter&favorite=true", accessToken);
    const body = (await res.json()) as { items: { fileName: string }[] };
    expect(body.items.map((i) => i.fileName)).toEqual(["favfilter-yes.jpg"]);

    const all = (await (
      await authedReq("GET", "/files?q=favfilter&favorite=false", accessToken)
    ).json()) as { items: unknown[] };
    expect(all.items).toHaveLength(2);
  });
});

describe("thumbnail", () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test("serves the small preview size, not the full-resolution photo", async () => {
    const id = await insertFile(fileArgs({ thumbFileId: "small-fid" }));
    const requested: string[] = [];
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      if (String(url).includes("/getFile")) {
        requested.push(JSON.parse(String(init?.body)).file_id);
        return new Response(JSON.stringify({ ok: true, result: { file_path: "photos/x.jpg" } }));
      }
      return new Response("img", { headers: { "content-type": "image/jpeg" } });
    }) as unknown as typeof fetch;

    const res = await authedReq("GET", `/files/${id}/thumbnail`, accessToken);
    expect(res.status).toBe(200);
    expect(requested).toEqual(["small-fid"]);
  });
});

describe("duplicate detection is per user", () => {
  const OTHER_USER = 900000010;
  afterEach(async () => {
    await db.delete(files).where(eq(files.userId, OTHER_USER));
  });

  test("the same Telegram file can be stored by two users, but only once per user", async () => {
    const fileUniqueId = `shared-${Date.now()}`;
    expect(await insertFile(fileArgs({ fileUniqueId }))).not.toBeNull();
    expect(await insertFile(fileArgs({ fileUniqueId, userId: OTHER_USER }))).not.toBeNull();
    expect(await insertFile(fileArgs({ fileUniqueId }))).toBeNull();
  });
});

describe("search", () => {
  test.each([
    ["laporan", "laporan_final.pdf"],
    ["final", "laporan_final.pdf"],
    ["pdf", "laporan_final.pdf"],
    ["laporan_final", "laporan_final.pdf"],
    ["rapat", "rapat-q4.mp4"],
  ])("q=%s finds %s", async (q, expected) => {
    await insertFile(fileArgs({ fileName: "laporan_final.pdf", fileType: "document" }));
    await insertFile(fileArgs({ fileName: "rapat-q4.mp4", fileType: "video" }));
    const res = await authedReq("GET", `/files?q=${encodeURIComponent(q)}`, accessToken);
    const body = (await res.json()) as { items: { fileName: string }[] };
    expect(body.items.map((i) => i.fileName)).toEqual([expected]);
  });

  test("websearch exclusion still works", async () => {
    await insertFile(fileArgs({ fileName: "laporan_final.pdf", fileType: "document" }));
    await insertFile(fileArgs({ fileName: "laporan_draft.pdf", fileType: "document" }));
    const res = await authedReq(
      "GET",
      `/files?q=${encodeURIComponent("laporan -draft")}`,
      accessToken,
    );
    const body = (await res.json()) as { items: { fileName: string }[] };
    expect(body.items.map((i) => i.fileName)).toEqual(["laporan_final.pdf"]);
  });
});
