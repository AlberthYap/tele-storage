import { describe, test, expect, beforeAll, afterAll, beforeEach, afterEach } from "bun:test";
import { decodeJwt } from "jose";
import { redis } from "../../lib/redis";
import { issueLoginCode, login, refresh, logout, verifyAccessToken } from "./service";
import { allowTestUsers, cleanupAuthKeysForUser, cleanupLoginAttemptCounter } from "./test-helpers";

const TEST_USER = 900000002;

let restoreAllowlist: () => void;
beforeAll(() => {
  process.env.JWT_SECRET ??= "test-secret-for-auth-service-tests";
  restoreAllowlist = allowTestUsers(TEST_USER);
});
afterAll(() => restoreAllowlist());

// login() shares a global (non-per-user) rate-limit counter with session.test.ts's own test of
// that limiter — clear it so this file's logins aren't flaky depending on run order/timing.
beforeEach(cleanupLoginAttemptCounter);

afterEach(() => cleanupAuthKeysForUser(TEST_USER));

async function getCode(): Promise<string> {
  const result = await issueLoginCode(TEST_USER);
  if (!("code" in result)) throw new Error("expected a code, got cooldown");
  return result.code;
}

describe("auth/service login → refresh → logout", () => {
  test("login with a valid code issues a usable token pair", async () => {
    const code = await getCode();
    const tokens = await login(code);
    expect(tokens).not.toBeNull();
    expect(tokens).not.toBe("RATE_LIMITED");
    if (tokens && tokens !== "RATE_LIMITED") {
      const userId = await verifyAccessToken(tokens.accessToken);
      expect(userId).toBe(TEST_USER);
    }
  });

  test("login with an invalid code returns null", async () => {
    const result = await login("999999");
    expect(result).toBeNull();
  });

  test("refresh rotates tokens and invalidates the old refresh token", async () => {
    const code = await getCode();
    const first = await login(code);
    if (!first || first === "RATE_LIMITED") throw new Error("login failed");

    const second = await refresh(first.refreshToken);
    expect(second).not.toBeNull();

    // old refresh token is single-use — reusing it must fail
    const reuse = await refresh(first.refreshToken);
    expect(reuse).toBeNull();
  });

  test("logout revokes the refresh token so it can no longer be refreshed", async () => {
    const code = await getCode();
    const tokens = await login(code);
    if (!tokens || tokens === "RATE_LIMITED") throw new Error("login failed");

    await logout(tokens.refreshToken);
    expect(await refresh(tokens.refreshToken)).toBeNull();
  });

  test("verifyAccessToken rejects a refresh token presented as an access token", async () => {
    const code = await getCode();
    const tokens = await login(code);
    if (!tokens || tokens === "RATE_LIMITED") throw new Error("login failed");

    expect(await verifyAccessToken(tokens.refreshToken)).toBeNull();
  });

  test("verifyAccessToken rejects garbage input", async () => {
    expect(await verifyAccessToken("not-a-real-token")).toBeNull();
  });
});

describe("auth/service allowlist revocation", () => {
  test("a chat removed from AUTHORIZED_CHAT_IDS loses access and cannot refresh", async () => {
    const code = await getCode();
    const tokens = await login(code);
    if (!tokens || tokens === "RATE_LIMITED") throw new Error("login failed");
    expect(await verifyAccessToken(tokens.accessToken)).toBe(TEST_USER);

    const saved = process.env.AUTHORIZED_CHAT_IDS;
    process.env.AUTHORIZED_CHAT_IDS = (saved ?? "")
      .split(",")
      .filter((id) => id.trim() !== String(TEST_USER))
      .join(",");
    try {
      expect(await verifyAccessToken(tokens.accessToken)).toBeNull();
      expect(await refresh(tokens.refreshToken)).toBeNull();
    } finally {
      process.env.AUTHORIZED_CHAT_IDS = saved;
    }
  });

  test("login refuses a code whose user is not on the allowlist", async () => {
    const code = await getCode();
    const saved = process.env.AUTHORIZED_CHAT_IDS;
    process.env.AUTHORIZED_CHAT_IDS = "";
    try {
      expect(await login(code)).toBeNull();
    } finally {
      process.env.AUTHORIZED_CHAT_IDS = saved;
    }
  });
});

describe("auth/service refresh token families", () => {
  test("replaying a rotated refresh token revokes the whole chain", async () => {
    const tokens = await login(await getCode());
    if (!tokens || tokens === "RATE_LIMITED") throw new Error("login failed");
    const second = await refresh(tokens.refreshToken);
    if (!second) throw new Error("refresh failed");

    // Past the parallel-refresh grace: the old token is now a replay.
    const { jti } = decodeJwt(tokens.refreshToken);
    await redis.del(`auth:refresh_used:${jti}`);
    expect(await refresh(tokens.refreshToken)).toBeNull();
    expect(await refresh(second.refreshToken)).toBeNull();
  });

  test("a parallel refresh within the grace period does not end the session", async () => {
    const tokens = await login(await getCode());
    if (!tokens || tokens === "RATE_LIMITED") throw new Error("login failed");
    const [a, b] = await Promise.all([refresh(tokens.refreshToken), refresh(tokens.refreshToken)]);
    const winner = a ?? b;
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(await refresh(winner!.refreshToken)).not.toBeNull();
  });
});

describe("auth/service group sessions follow membership", () => {
  const GROUP = -900000015;
  const MEMBER = 900000016;
  const originalFetch = globalThis.fetch;
  let status = "member";
  let restoreGroup: () => void;

  beforeAll(() => {
    restoreGroup = allowTestUsers(GROUP);
  });
  afterAll(() => restoreGroup());
  beforeEach(() => {
    status = "member";
    globalThis.fetch = (async (url: string | URL) => {
      expect(String(url)).toEndWith("/getChatMember");
      return new Response(JSON.stringify({ ok: true, result: { status } }));
    }) as unknown as typeof fetch;
  });
  afterEach(async () => {
    globalThis.fetch = originalFetch;
    await cleanupAuthKeysForUser(GROUP);
  });

  test("a member removed from the group can no longer refresh", async () => {
    const result = await issueLoginCode(GROUP, MEMBER);
    if (!("code" in result)) throw new Error("expected a code");
    const tokens = await login(result.code);
    if (!tokens || tokens === "RATE_LIMITED") throw new Error("login failed");

    const still = await refresh(tokens.refreshToken);
    expect(still).not.toBeNull();

    status = "left";
    expect(await refresh(still!.refreshToken)).toBeNull();
  });

  test("Telegram errors fail closed", async () => {
    const result = await issueLoginCode(GROUP, MEMBER);
    if (!("code" in result)) throw new Error("expected a code");
    const tokens = await login(result.code);
    if (!tokens || tokens === "RATE_LIMITED") throw new Error("login failed");
    globalThis.fetch = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    expect(await refresh(tokens.refreshToken)).toBeNull();
  });
});
