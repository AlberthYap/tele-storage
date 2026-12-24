import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { eq } from "drizzle-orm";
import { db } from "../../shared/db";
import { redis } from "../../lib/redis";
import { categories, files, tags } from "../files/schema";
import { ingestFile } from "../files";
import { TOPIC_QUOTA_MAX, topicQuotaKey, updateCategory } from "../files/service";
import { cleanupAuthKeysForUser } from "../auth/test-helpers";
import { handleCallbackQuery, handleFile, handleText } from "./service";
import { claimUpdate } from "./queries";
import { app } from "../../app";
import { seenUpdates } from "./schema";
import { inArray } from "drizzle-orm";
import {
  addFileToSession,
  clearSession,
  getSession,
  setSession,
  UploadStep,
  type PendingFile,
} from "./session";

// Clearly-fake chat ids so these tests never touch real sessions or catalog data.
const PRIVATE_CHAT = 900000007;
const GROUP_CHAT = -900000008;

type TgCall = { method: string; body: Record<string, unknown> };
let tgCalls: TgCall[] = [];
const originalFetch = globalThis.fetch;
const originalBotToken = process.env.BOT_TOKEN;

// Only the Telegram Bot API goes through fetch (Postgres/Redis use sockets), so this captures
// every outgoing bot message without touching the real database.
beforeEach(() => {
  tgCalls = [];
  process.env.BOT_TOKEN = "dummy-token";
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const method = String(url).split("/").pop()!;
    tgCalls.push({ method, body: JSON.parse(String(init?.body ?? "{}")) });
    // createForumTopic answers with a thread id, like the real API; other methods with a message.
    const result = method === "createForumTopic" ? { message_thread_id: 77 } : { message_id: 1 };
    return new Response(JSON.stringify({ ok: true, result }));
  }) as unknown as typeof fetch;
});

afterEach(async () => {
  globalThis.fetch = originalFetch;
  process.env.BOT_TOKEN = originalBotToken;
  await clearSession(PRIVATE_CHAT);
  await clearSession(GROUP_CHAT);
  await db.delete(files).where(eq(files.userId, PRIVATE_CHAT));
  await db.delete(categories).where(eq(categories.userId, PRIVATE_CHAT));
  await cleanupAuthKeysForUser(GROUP_CHAT);
});

function documentMsg(fileName: string, chatId = PRIVATE_CHAT) {
  return {
    message_id: 42,
    chat: { id: chatId, type: "private" },
    document: {
      file_id: "fid",
      file_unique_id: `bot-test-${Date.now()}-${Math.random()}`,
      file_name: fileName,
      mime_type: "application/pdf",
      file_size: 10,
    },
  };
}

function pending(name: string): PendingFile {
  return {
    fileId: `fid-${name}`,
    fileUniqueId: `fuid-${name}`,
    fileName: name,
    fileType: "document",
    mimeType: null,
    fileSize: 1,
    originalChatId: String(PRIVATE_CHAT),
    originalMessageId: 1,
    caption: null,
  };
}

describe("bot — user text in formatted messages", () => {
  test("file names with Markdown/HTML characters are sent as escaped HTML", async () => {
    await handleFile(
      PRIVATE_CHAT,
      PRIVATE_CHAT,
      documentMsg("laporan_final *v2* <draft>.pdf"),
      false,
    );

    const sent = tgCalls.find((c) => c.method === "sendMessage");
    expect(sent?.body.parse_mode).toBe("HTML");
    expect(String(sent?.body.text)).toContain("laporan_final *v2* &lt;draft&gt;.pdf");

    const session = await getSession(PRIVATE_CHAT);
    expect(session?.files).toHaveLength(1);
  });
});

describe("bot — commands during an upload", () => {
  test("/cancel while choosing a category cancels instead of creating a '/cancel' category", async () => {
    await handleFile(PRIVATE_CHAT, PRIVATE_CHAT, documentMsg("a.pdf"), false);
    expect((await getSession(PRIVATE_CHAT))?.step).toBe(UploadStep.AwaitingCategory);

    await handleText(PRIVATE_CHAT, PRIVATE_CHAT, "/cancel");

    expect(await getSession(PRIVATE_CHAT)).toBeUndefined();
    const created = await db.select().from(categories).where(eq(categories.userId, PRIVATE_CHAT));
    expect(created).toHaveLength(0);
  });

  test("plain text while choosing a category still creates that category", async () => {
    await handleFile(PRIVATE_CHAT, PRIVATE_CHAT, documentMsg("b.pdf"), false);
    await handleText(PRIVATE_CHAT, PRIVATE_CHAT, "Bot Test Category");

    const created = await db.select().from(categories).where(eq(categories.userId, PRIVATE_CHAT));
    expect(created.map((c) => c.name)).toEqual(["Bot Test Category"]);
    expect((await getSession(PRIVATE_CHAT))?.step).toBe(UploadStep.AwaitingTags);
  });
});

describe("bot — session file list", () => {
  test("setSession with a stale copy keeps files appended concurrently (album race)", async () => {
    await setSession(PRIVATE_CHAT, {
      step: UploadStep.AwaitingCategory,
      files: [],
      skippedFiles: [],
      userId: PRIVATE_CHAT,
      threadId: null,
      categoryId: null,
      categoryName: null,
      tagIds: [],
      eventDate: null,
      keyboardMessageId: null,
    });
    await addFileToSession(PRIVATE_CHAT, pending("1.jpg"));
    const stale = (await getSession(PRIVATE_CHAT))!;

    // More album photos arrive while the category tap is being processed...
    await addFileToSession(PRIVATE_CHAT, pending("2.jpg"));
    await addFileToSession(PRIVATE_CHAT, pending("3.jpg"));

    // ...and the handler then persists its older in-memory copy.
    stale.step = UploadStep.AwaitingTags;
    await setSession(PRIVATE_CHAT, stale);

    const after = (await getSession(PRIVATE_CHAT))!;
    expect(after.step).toBe(UploadStep.AwaitingTags);
    expect(after.files.map((f) => f.fileName)).toEqual(["1.jpg", "2.jpg", "3.jpg"]);
  });

  test("adding a file keeps the session alive as long as its file list (no stale batch leak)", async () => {
    await setSession(PRIVATE_CHAT, {
      step: UploadStep.AwaitingCategory,
      files: [],
      skippedFiles: [],
      userId: PRIVATE_CHAT,
      threadId: null,
      categoryId: null,
      categoryName: null,
      tagIds: [],
      eventDate: null,
      keyboardMessageId: null,
    });
    // Simulate a session that is about to expire, then a late file arriving.
    await redis.expire(`session:upload:${PRIVATE_CHAT}`, 5);
    await addFileToSession(PRIVATE_CHAT, pending("late.jpg"));

    const metaTtl = await redis.ttl(`session:upload:${PRIVATE_CHAT}`);
    const filesTtl = await redis.ttl(`session:upload:files:${PRIVATE_CHAT}`);
    expect(metaTtl).toBeGreaterThan(5);
    expect(Math.abs(metaTtl - filesTtl)).toBeLessThanOrEqual(1);
  });
});

describe("bot — group namespace", () => {
  test("/login in a group without topics issues the code for the group, where its files live", async () => {
    const memberId = 900000009;
    await handleText(GROUP_CHAT, memberId, "/login", null);

    expect(await redis.get(`auth:login_code_by_user:${GROUP_CHAT}`)).not.toBeNull();
    expect(await redis.get(`auth:login_code_by_user:${memberId}`)).toBeNull();
  });
});

describe("bot — callback buttons", () => {
  test("the page-counter (noop) button is acknowledged and does not reply 'Session expired'", async () => {
    await handleCallbackQuery(PRIVATE_CHAT, PRIVATE_CHAT, "noop", 5, null, "cb-1");
    expect(tgCalls.map((c) => c.method)).toEqual(["answerCallbackQuery"]);
  });

  test("regular buttons are acknowledged immediately so Telegram's spinner stops", async () => {
    await handleCallbackQuery(PRIVATE_CHAT, PRIVATE_CHAT, "cat:does-not-matter", 5, null, "cb-2");
    expect(tgCalls[0]?.method).toBe("answerCallbackQuery");
  });

  test("forged callback data cannot pick another namespace's category or tag", async () => {
    const [foreignCat] = await db
      .insert(categories)
      .values({ userId: GROUP_CHAT, name: "Victim Cat" })
      .returning();
    const [foreignTag] = await db
      .insert(tags)
      .values({ userId: GROUP_CHAT, name: "victim-tag" })
      .returning();
    const [ownCat] = await db
      .insert(categories)
      .values({ userId: PRIVATE_CHAT, name: "Own Cat" })
      .returning();
    try {
      await handleFile(PRIVATE_CHAT, PRIVATE_CHAT, documentMsg("f.pdf"), false);

      await handleCallbackQuery(PRIVATE_CHAT, PRIVATE_CHAT, `cat:${foreignCat!.id}`, 5, null, "c1");
      let session = await getSession(PRIVATE_CHAT);
      expect(session?.step).toBe(UploadStep.AwaitingCategory);
      expect(session?.categoryId).toBeFalsy();

      await handleCallbackQuery(PRIVATE_CHAT, PRIVATE_CHAT, `cat:${ownCat!.id}`, 5, null, "c2");
      await handleCallbackQuery(PRIVATE_CHAT, PRIVATE_CHAT, `tag:${foreignTag!.id}`, 5, null, "c3");
      session = await getSession(PRIVATE_CHAT);
      expect(session?.categoryId).toBe(ownCat!.id);
      expect(session?.tagIds).toEqual([]);
    } finally {
      await db.delete(categories).where(eq(categories.id, foreignCat!.id));
      await db.delete(tags).where(eq(tags.id, foreignTag!.id));
    }
  });

  test("ingestFile refuses a category or tag of another namespace", async () => {
    const [foreignCat] = await db
      .insert(categories)
      .values({ userId: GROUP_CHAT, name: "Victim Cat 2" })
      .returning();
    const [foreignTag] = await db
      .insert(tags)
      .values({ userId: GROUP_CHAT, name: "victim-tag-2" })
      .returning();
    const [ownCat] = await db
      .insert(categories)
      .values({ userId: PRIVATE_CHAT, name: "Own Cat 2" })
      .returning();
    const base = {
      userId: PRIVATE_CHAT,
      fileName: "x.pdf",
      fileType: "document",
      mimeType: "application/pdf",
      fileSize: 1,
      fileId: "fid",
      fileUniqueId: `own-${Date.now()}`,
      storageChatId: "-100",
      storageMessageId: 1,
      originalChatId: String(PRIVATE_CHAT),
      originalMessageId: 1,
      caption: null,
      eventDate: null,
    };
    try {
      await expect(
        ingestFile({ ...base, categoryId: foreignCat!.id, tagIds: [] }),
      ).rejects.toThrow();
      await expect(
        ingestFile({ ...base, categoryId: ownCat!.id, tagIds: [foreignTag!.id] }),
      ).rejects.toThrow();
      const saved = await db.select().from(files).where(eq(files.userId, PRIVATE_CHAT));
      expect(saved).toHaveLength(0);
    } finally {
      await db.delete(categories).where(eq(categories.id, foreignCat!.id));
      await db.delete(tags).where(eq(tags.id, foreignTag!.id));
    }
  });

  test("long category lists are paged, and the page button edits the tapped message", async () => {
    await db.insert(categories).values(
      Array.from({ length: 10 }, (_, i) => ({
        userId: PRIVATE_CHAT,
        name: `Cat ${String(i).padStart(2, "0")}`,
      })),
    );
    await handleFile(PRIVATE_CHAT, PRIVATE_CHAT, documentMsg("c.pdf"), false);

    const first = tgCalls.find((c) => c.method === "sendMessage")!;
    const firstRows = (first.body.reply_markup as { inline_keyboard: { text: string }[][] })
      .inline_keyboard;
    expect(firstRows.flat().filter((b) => b.text.startsWith("Cat "))).toHaveLength(8);

    tgCalls = [];
    await handleCallbackQuery(PRIVATE_CHAT, PRIVATE_CHAT, "catpg:1", 77, null, "cb-3");
    const edit = tgCalls.find((c) => c.method === "editMessageReplyMarkup")!;
    expect(edit.body.message_id).toBe(77);
    const rows = (edit.body.reply_markup as { inline_keyboard: { text: string }[][] })
      .inline_keyboard;
    expect(
      rows
        .flat()
        .filter((b) => b.text.startsWith("Cat "))
        .map((b) => b.text),
    ).toEqual(["Cat 08", "Cat 09"]);
  });
});

describe("bot — photo previews", () => {
  test("a photo keeps a small size for dashboard thumbnails alongside the full-size file", async () => {
    await handleFile(
      PRIVATE_CHAT,
      PRIVATE_CHAT,
      {
        message_id: 43,
        chat: { id: PRIVATE_CHAT, type: "private" },
        photo: [
          { file_id: "s90", file_unique_id: "u90" },
          { file_id: "m320", file_unique_id: "u320" },
          { file_id: "x1280", file_unique_id: `u1280-${Date.now()}` },
        ],
      },
      false,
    );
    const [file] = (await getSession(PRIVATE_CHAT))!.files;
    expect(file?.fileId).toBe("x1280");
    expect(file?.thumbFileId).toBe("m320");
  });
});

describe("bot — webhook redelivery", () => {
  const ids = [990000001, 990000002];
  afterEach(async () => {
    await db.delete(seenUpdates).where(inArray(seenUpdates.updateId, ids));
  });

  test("an update is claimed once, even when redeliveries race", async () => {
    expect(await claimUpdate(ids[0]!)).toBe(true);
    expect(await claimUpdate(ids[0]!)).toBe(false);

    const raced = await Promise.all(Array.from({ length: 5 }, () => claimUpdate(ids[1]!)));
    expect(raced.filter(Boolean)).toHaveLength(1);
  });
});

describe("bot — topic renamed in Telegram", () => {
  const OTHER_USER = 900000011;
  const updateIds = [990000101, 990000102, 990000103, 990000104];
  const saved = {
    secret: process.env.WEBHOOK_SECRET,
    authorized: process.env.AUTHORIZED_CHAT_IDS,
    storage: process.env.STORAGE_CHAT_ID,
  };
  let nextUpdate = 0;

  beforeEach(() => {
    nextUpdate = 0;
    process.env.WEBHOOK_SECRET = "test-secret";
    process.env.AUTHORIZED_CHAT_IDS = String(GROUP_CHAT);
    process.env.STORAGE_CHAT_ID = String(GROUP_CHAT);
  });

  afterEach(async () => {
    process.env.WEBHOOK_SECRET = saved.secret;
    process.env.AUTHORIZED_CHAT_IDS = saved.authorized;
    process.env.STORAGE_CHAT_ID = saved.storage;
    await db.delete(seenUpdates).where(inArray(seenUpdates.updateId, updateIds));
    await db.delete(categories).where(inArray(categories.userId, [GROUP_CHAT, OTHER_USER]));
  });

  function topicEdited(threadId: number, edited: Record<string, unknown>) {
    return app.handle(
      new Request("http://localhost/bot/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-bot-api-secret-token": "test-secret",
        },
        body: JSON.stringify({
          update_id: updateIds[nextUpdate++],
          message: {
            message_id: 5,
            message_thread_id: threadId,
            chat: { id: GROUP_CHAT, type: "supergroup" },
            from: { id: OTHER_USER },
            forum_topic_edited: edited,
          },
        }),
      }),
    );
  }

  async function nameOf(id: string) {
    const [row] = await db.select().from(categories).where(eq(categories.id, id));
    return row!.name;
  }

  test("renames every category linked to the storage-group topic, in any namespace", async () => {
    const [mine] = await db
      .insert(categories)
      .values({ userId: GROUP_CHAT, name: "Lama", threadId: 501 })
      .returning();
    const [web] = await db
      .insert(categories)
      .values({ userId: OTHER_USER, name: "Lama Web", threadId: 501 })
      .returning();
    const [untouched] = await db
      .insert(categories)
      .values({ userId: GROUP_CHAT, name: "Lain", threadId: 502 })
      .returning();

    const res = await topicEdited(501, { name: "Baru" });
    expect(res.status).toBe(200);
    expect(await nameOf(mine!.id)).toBe("Baru");
    expect(await nameOf(web!.id)).toBe("Baru");
    expect(await nameOf(untouched!.id)).toBe("Lain");
    expect(tgCalls).toEqual([]);
  });

  test("a storage-group edit leaves another group's own-topic categories alone, even on the same id", async () => {
    const OTHER_GROUP = -900000012;
    const [mine] = await db
      .insert(categories)
      .values({ userId: GROUP_CHAT, name: "Punya Storage", sourceThreadId: 506 })
      .returning();
    // Made from topic 506 of OTHER_GROUP itself: a different group's id space.
    const [otherGroup] = await db
      .insert(categories)
      .values({ userId: OTHER_GROUP, name: "Punya Grup Lain", sourceThreadId: 506 })
      .returning();

    await topicEdited(506, { name: "Diganti" });
    expect(await nameOf(mine!.id)).toBe("Diganti");
    expect(await nameOf(otherGroup!.id)).toBe("Punya Grup Lain");
    await db.delete(categories).where(eq(categories.userId, OTHER_GROUP));
  });

  test("icon-only edits change nothing", async () => {
    const [cat] = await db
      .insert(categories)
      .values({ userId: GROUP_CHAT, name: "Ikon", threadId: 503 })
      .returning();
    await topicEdited(503, { icon_custom_emoji_id: "123" });
    expect(await nameOf(cat!.id)).toBe("Ikon");
  });

  test("a name already used in the namespace is skipped with a warning in the topic", async () => {
    const [cat] = await db
      .insert(categories)
      .values({ userId: GROUP_CHAT, name: "Satu", threadId: 504 })
      .returning();
    await db.insert(categories).values({ userId: GROUP_CHAT, name: "Dua" });

    await topicEdited(504, { name: "Dua" });
    expect(await nameOf(cat!.id)).toBe("Satu");
    expect(tgCalls).toHaveLength(1);
    expect(tgCalls[0]).toMatchObject({
      method: "sendMessage",
      body: { chat_id: GROUP_CHAT, message_thread_id: 504 },
    });
  });

  test("outside the storage group only that group's own categories follow", async () => {
    process.env.STORAGE_CHAT_ID = "-1009999";
    const [own] = await db
      .insert(categories)
      .values({ userId: GROUP_CHAT, name: "Grup", sourceThreadId: 505 })
      .returning();
    const [other] = await db
      .insert(categories)
      .values({ userId: OTHER_USER, name: "Orang Lain", threadId: 505 })
      .returning();
    // The group's category whose STORAGE topic happens to share the number: not this topic.
    const [ownStorage] = await db
      .insert(categories)
      .values({ userId: GROUP_CHAT, name: "Grup Storage", threadId: 505 })
      .returning();

    await topicEdited(505, { name: "Grup Baru" });
    expect(await nameOf(own!.id)).toBe("Grup Baru");
    expect(await nameOf(other!.id)).toBe("Orang Lain");
    expect(await nameOf(ownStorage!.id)).toBe("Grup Storage");
  });
});

describe("bot — group topic vs storage topic ids", () => {
  const saved = process.env.STORAGE_CHAT_ID;
  const STORAGE = -1009999;

  beforeEach(() => {
    process.env.STORAGE_CHAT_ID = String(STORAGE);
  });

  afterEach(async () => {
    process.env.STORAGE_CHAT_ID = saved;
    await db.delete(files).where(eq(files.userId, GROUP_CHAT));
    await db.delete(categories).where(eq(categories.userId, GROUP_CHAT));
    await db.delete(tags).where(eq(tags.userId, GROUP_CHAT));
    await redis.del(topicQuotaKey(GROUP_CHAT));
  });

  test("a file uploaded in a group topic is not copied into the storage topic with that number", async () => {
    // Someone else's category owns storage topic 777.
    const [victim] = await db
      .insert(categories)
      .values({ userId: PRIVATE_CHAT, name: "Kerja", threadId: 777 })
      .returning();

    const msg = {
      ...documentMsg("liburan.pdf", GROUP_CHAT),
      chat: { id: GROUP_CHAT, type: "supergroup" },
      message_thread_id: 777,
      reply_to_message: { forum_topic_created: { name: "Liburan" } },
    };
    await handleFile(GROUP_CHAT, 900000009, msg, true);
    await handleCallbackQuery(GROUP_CHAT, 900000009, "date:skip", 5, 777, "g1");
    await handleCallbackQuery(GROUP_CHAT, 900000009, "confirm:save", 5, 777, "g2");

    const copy = tgCalls.find((c) => c.method === "copyMessage");
    expect(copy?.body.chat_id).toBe(STORAGE);
    expect(copy?.body.message_thread_id).toBeUndefined();

    const [cat] = await db.select().from(categories).where(eq(categories.userId, GROUP_CHAT));
    expect(cat).toMatchObject({ name: "Liburan", sourceThreadId: 777, threadId: null });
    expect((await db.select().from(categories).where(eq(categories.id, victim!.id)))[0]!.name).toBe(
      "Kerja",
    );
  });

  test("renaming a group's own-topic category from the web leaves storage topics alone", async () => {
    const [cat] = await db
      .insert(categories)
      .values({ userId: GROUP_CHAT, name: "Liburan", sourceThreadId: 777 })
      .returning();
    const result = await updateCategory(cat!.id, GROUP_CHAT, "Liburan 2");
    expect(result.ok).toBe(true);
    expect(tgCalls.filter((c) => c.method === "editForumTopic")).toEqual([]);
  });

  test("a storage-group category made in another namespace's topic cannot rename that topic", async () => {
    process.env.STORAGE_CHAT_ID = String(GROUP_CHAT);
    // PRIVATE_CHAT's category owns storage topic 999; a storage-group member posted into it.
    const [victim] = await db
      .insert(categories)
      .values({ userId: PRIVATE_CHAT, name: "Milik Orang", threadId: 999 })
      .returning();
    const [mine] = await db
      .insert(categories)
      .values({ userId: GROUP_CHAT, name: "Ikut Numpang", sourceThreadId: 999 })
      .returning();
    const result = await updateCategory(mine!.id, GROUP_CHAT, "Diganti Penyusup");
    expect(result.ok).toBe(true);
    expect(tgCalls.filter((c) => c.method === "editForumTopic")).toEqual([]);
    expect((await db.select().from(categories).where(eq(categories.id, victim!.id)))[0]!.name).toBe(
      "Milik Orang",
    );
  });

  test("/newcategory from the bot is held to the same topic quota as the web", async () => {
    await redis.set(topicQuotaKey(GROUP_CHAT), String(TOPIC_QUOTA_MAX), "EX", 60);
    await handleText(GROUP_CHAT, 900000009, "/newcategory Banjir", null);
    expect(tgCalls.filter((c) => c.method === "createForumTopic")).toEqual([]);
    const reply = tgCalls.find((c) => c.method === "sendMessage");
    expect(String(reply?.body.text)).toContain("Batas");
    expect(await db.select().from(categories).where(eq(categories.userId, GROUP_CHAT))).toEqual([]);
  });

  test("in the storage group's own namespace its source topic is the storage topic", async () => {
    process.env.STORAGE_CHAT_ID = String(GROUP_CHAT);
    const [cat] = await db
      .insert(categories)
      .values({ userId: GROUP_CHAT, name: "Arsip", sourceThreadId: 888 })
      .returning();
    await updateCategory(cat!.id, GROUP_CHAT, "Arsip 2");
    expect(tgCalls.find((c) => c.method === "editForumTopic")?.body).toMatchObject({
      chat_id: GROUP_CHAT,
      message_thread_id: 888,
      name: "Arsip 2",
    });
  });
});
