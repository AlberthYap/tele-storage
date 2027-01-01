import { describe, test, expect, afterEach } from "bun:test";
import { redis } from "../../lib/redis";
import {
  createLoginCode,
  consumeLoginCode,
  registerLoginAttempt,
  releaseLoginAttempt,
  clientKey,
  trackRefreshJti,
  consumeRefreshJti,
  revokeRefreshJti,
} from "./session";
import { cleanupAuthKeysForUser, cleanupLoginAttemptCounter } from "./test-helpers";

// Clearly-fake userId range so these tests never collide with real authorized users.
const TEST_USER = 900000001;

async function cleanupTestKeys() {
  await cleanupAuthKeysForUser(TEST_USER);
  await cleanupLoginAttemptCounter();
  const extra = await redis.keys("auth:refresh:test-jti*");
  if (extra.length > 0) await redis.del(...extra);
}

afterEach(cleanupTestKeys);

describe("auth/session login codes", () => {
  test("issues a code that can be consumed exactly once", async () => {
    const result = await createLoginCode(TEST_USER);
    expect("code" in result).toBe(true);
    const code = (result as { code: string }).code;

    const grant = await consumeLoginCode(code);
    expect(grant).toEqual({ userId: TEST_USER, memberId: null });

    const second = await consumeLoginCode(code);
    expect(second).toBeNull();
  });

  test("returns null for an unknown code", async () => {
    expect(await consumeLoginCode("000000")).toBeNull();
  });

  test("enforces a cooldown between issuing codes for the same user", async () => {
    const first = await createLoginCode(TEST_USER);
    expect("code" in first).toBe(true);

    const second = await createLoginCode(TEST_USER);
    expect("cooldownSeconds" in second).toBe(true);
    if ("cooldownSeconds" in second) {
      expect(second.cooldownSeconds).toBeGreaterThan(0);
      expect(second.cooldownSeconds).toBeLessThanOrEqual(30);
    }
  });

  test("a newly issued code invalidates the previous one", async () => {
    const first = await createLoginCode(TEST_USER);
    expect("code" in first).toBe(true);
    const oldCode = (first as { code: string }).code;

    // simulate the cooldown having elapsed
    await redis.del(`auth:login_cooldown:${TEST_USER}`);

    const second = await createLoginCode(TEST_USER);
    expect("code" in second).toBe(true);
    const newCode = (second as { code: string }).code;

    expect(await consumeLoginCode(oldCode)).toBeNull();
    expect((await consumeLoginCode(newCode))?.userId).toBe(TEST_USER);
  });
});

describe("auth/session refresh jti tracking", () => {
  const jti = `test-jti-${Date.now()}`;

  const session = { userId: TEST_USER, memberId: null, family: "fam-test" };

  test("a tracked jti can be consumed exactly once", async () => {
    await trackRefreshJti(jti, session);
    expect(await consumeRefreshJti(jti)).toEqual(session);
    expect(await consumeRefreshJti(jti)).toBeNull();
  });

  test("a refresh value from before families reads as its own family", async () => {
    const legacy = `test-jti-legacy-${Date.now()}`;
    await redis.set(`auth:refresh:${legacy}`, String(TEST_USER), "EX", 60);
    expect(await consumeRefreshJti(legacy)).toEqual({
      userId: TEST_USER,
      memberId: null,
      family: legacy,
    });
  });

  test("a group login code carries the member who asked for it", async () => {
    const GROUP = -900000013;
    const result = await createLoginCode(GROUP, 900000014);
    const code = (result as { code: string }).code;
    expect(code).toHaveLength(8);
    expect(await consumeLoginCode(code)).toEqual({ userId: GROUP, memberId: 900000014 });
    await redis.del(`auth:login_cooldown:${GROUP}`);
  });

  test("revoking a jti makes it unusable", async () => {
    const jti2 = `test-jti-revoke-${Date.now()}`;
    await trackRefreshJti(jti2, session);
    await revokeRefreshJti(jti2);
    expect(await consumeRefreshJti(jti2)).toBeNull();
  });
});

describe("auth/session login attempt rate limit", () => {
  test("blocks after the per-window attempt limit is exceeded", async () => {
    await cleanupTestKeys(); // ensure a clean rate-limit window before counting
    const results: boolean[] = [];
    for (let i = 0; i < 12; i++) {
      results.push(await registerLoginAttempt());
    }
    // first 10 allowed, rest blocked within the same 60s window
    expect(results.slice(0, 10).every(Boolean)).toBe(true);
    expect(results.slice(10).every((ok) => !ok)).toBe(true);
  });

  test("one client hitting the limit does not lock out a different client", async () => {
    await cleanupTestKeys();
    for (let i = 0; i < 12; i++) await registerLoginAttempt("203.0.113.1");
    expect(await registerLoginAttempt("203.0.113.1")).toBe(false);
    expect(await registerLoginAttempt("198.51.100.7")).toBe(true);
  });

  test("a flood of rejected attempts from one client does not trip the global ceiling", async () => {
    await cleanupTestKeys();
    for (let i = 0; i < 150; i++) await registerLoginAttempt("203.0.113.9");
    expect(await registerLoginAttempt("198.51.100.8")).toBe(true);
  });

  test("once the global ceiling is reached every client is refused", async () => {
    await cleanupTestKeys();
    const bucket = Math.floor(Date.now() / 1000 / 60);
    await redis.set(`auth:login_attempts:global_failed:${bucket}`, "1000", "EX", 60);
    expect(await registerLoginAttempt("198.51.100.9")).toBe(false);
  });

  test("a concurrent burst from many clients cannot exceed the global ceiling", async () => {
    await cleanupTestKeys();
    const bucket = Math.floor(Date.now() / 1000 / 60);
    await redis.set(`auth:login_attempts:global_failed:${bucket}`, "990", "EX", 60);
    const burst = Array.from({ length: 50 }, (_, i) => registerLoginAttempt(`192.0.2.${i}`));
    const allowed = (await Promise.all(burst)).filter(Boolean).length;
    expect(allowed).toBe(10);
  });

  test("a released slot (successful login) does not count against the ceiling", async () => {
    await cleanupTestKeys();
    const bucket = Math.floor(Date.now() / 1000 / 60);
    const key = `auth:login_attempts:global_failed:${bucket}`;
    await registerLoginAttempt("198.51.100.10");
    await releaseLoginAttempt();
    expect(Number(await redis.get(key))).toBe(0);
  });

  test("addresses of one IPv6 /64 share a single per-client limit", async () => {
    await cleanupTestKeys();
    for (let i = 1; i <= 10; i++) await registerLoginAttempt(`2001:db8:1:2::${i.toString(16)}`);
    expect(await registerLoginAttempt("2001:db8:1:2:ffff::1")).toBe(false);
    expect(await registerLoginAttempt("2001:db8:1:3::1")).toBe(true);
  });
});

describe("auth/session clientKey", () => {
  test("groups IPv6 by /64 and leaves IPv4 alone", () => {
    expect(clientKey("203.0.113.5")).toBe("203.0.113.5");
    expect(clientKey("::ffff:203.0.113.5")).toBe("203.0.113.5");
    expect(clientKey("2001:db8:1:2::abcd")).toBe("2001:db8:1:2::/64");
    expect(clientKey("2001:DB8:1:2:3:4:5:6")).toBe("2001:db8:1:2::/64");
    expect(clientKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(clientKey("::1")).toBe("0:0:0:0::/64");
  });
});

describe("auth/session single-use under concurrency", () => {
  test("a login code raced by parallel requests is redeemed exactly once", async () => {
    const result = await createLoginCode(TEST_USER);
    const code = (result as { code: string }).code;
    const outcomes = await Promise.all(Array.from({ length: 10 }, () => consumeLoginCode(code)));
    expect(outcomes.filter((g) => g?.userId === TEST_USER)).toHaveLength(1);
  });

  test("a refresh jti raced by parallel requests is consumed exactly once", async () => {
    await trackRefreshJti("test-jti-race", { userId: TEST_USER, memberId: null, family: "f" });
    const outcomes = await Promise.all(
      Array.from({ length: 10 }, () => consumeRefreshJti("test-jti-race")),
    );
    expect(outcomes.filter((g) => g?.userId === TEST_USER)).toHaveLength(1);
  });
});
