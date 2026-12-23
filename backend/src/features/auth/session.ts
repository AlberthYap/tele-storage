import { randomInt } from "node:crypto";
import { redis } from "../../lib/redis";

const LOGIN_CODE_TTL = 5 * 60; // 5 minutes
const LOGIN_COOLDOWN = 30; // seconds between new codes, per user
const REFRESH_TTL = 30 * 24 * 60 * 60; // 30 days
const LOGIN_ATTEMPT_WINDOW = 60; // seconds
const LOGIN_ATTEMPT_MAX = 10; // attempts allowed per client IP per window
const LOGIN_FAILURE_GLOBAL_MAX = 100; // failed attempts across all clients per window

const K = {
  loginCode: (code: string) => `auth:login_code:${code}`,
  loginCodeByUser: (userId: number) => `auth:login_code_by_user:${userId}`,
  loginCooldown: (userId: number) => `auth:login_cooldown:${userId}`,
  loginAttempts: (scope: string, bucket: number) => `auth:login_attempts:${scope}:${bucket}`,
  refreshJti: (jti: string) => `auth:refresh:${jti}`,
};

// CSPRNG: Math.random() output is predictable enough to narrow down a 6-digit login code.
function genCode(): string {
  return String(randomInt(100000, 1000000));
}

export type CreateLoginCodeResult = { code: string } | { cooldownSeconds: number };

// One-time 6-digit code, typed into the web login form.
// Rate-limited per user (one new code per LOGIN_COOLDOWN seconds) so spamming /login can't
// flood the chat with Telegram messages, and issuing a new code invalidates the previous one
// so at most one code is ever valid at a time.
export async function createLoginCode(userId: number): Promise<CreateLoginCodeResult> {
  const cooldownKey = K.loginCooldown(userId);
  const remaining = await redis.ttl(cooldownKey);
  if (remaining > 0) return { cooldownSeconds: remaining };

  const prevCode = await redis.get(K.loginCodeByUser(userId));
  if (prevCode) await redis.del(K.loginCode(prevCode));

  for (let i = 0; i < 5; i++) {
    const code = genCode();
    const ok = await redis.set(K.loginCode(code), String(userId), "EX", LOGIN_CODE_TTL, "NX");
    if (ok) {
      await redis.set(K.loginCodeByUser(userId), code, "EX", LOGIN_CODE_TTL);
      await redis.set(cooldownKey, "1", "EX", LOGIN_COOLDOWN);
      return { code };
    }
  }
  throw new Error("failed to generate a unique login code");
}

// Fixed-window rate limit on POST /auth/login attempts, independent of the per-user cooldown
// above — this guards against brute-forcing the 6-digit code itself via direct HTTP requests.
// Per client IP, plus a global ceiling on *failed* guesses that still bounds the total if an
// attacker rotates IPs. The global counter only sees attempts that passed the per-IP limit and
// then failed, so one client (capped at LOGIN_ATTEMPT_MAX per window) can't exhaust it and lock
// every other user out of login.
const loginBucket = () => Math.floor(Date.now() / 1000 / LOGIN_ATTEMPT_WINDOW);

export async function registerLoginAttempt(clientIp = "unknown"): Promise<boolean> {
  const bucket = loginBucket();
  const ipKey = K.loginAttempts(`ip:${clientIp}`, bucket);
  const ipCount = await redis.incr(ipKey);
  if (ipCount === 1) await redis.expire(ipKey, LOGIN_ATTEMPT_WINDOW);
  if (ipCount > LOGIN_ATTEMPT_MAX) return false;
  const failures = Number(await redis.get(K.loginAttempts("global_failed", bucket)));
  return failures < LOGIN_FAILURE_GLOBAL_MAX;
}

// Called after an attempt that passed registerLoginAttempt but presented a wrong code.
export async function registerLoginFailure(): Promise<void> {
  const key = K.loginAttempts("global_failed", loginBucket());
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, LOGIN_ATTEMPT_WINDOW);
}

// GETDEL is atomic, so two concurrent requests can never redeem the same single-use code.
export async function consumeLoginCode(code: string): Promise<number | null> {
  const userId = await redis.getdel(K.loginCode(code));
  if (!userId) return null;
  await redis.del(K.loginCodeByUser(Number(userId)));
  return Number(userId);
}

// Tracks issued refresh tokens by jti so they can be revoked/rotated server-side.
export async function trackRefreshJti(jti: string, userId: number): Promise<void> {
  await redis.set(K.refreshJti(jti), String(userId), "EX", REFRESH_TTL);
}

// Consumes (deletes) a refresh jti — used for rotation: a refresh token is single-use.
// GETDEL is atomic, so a token raced by two requests is honoured exactly once.
export async function consumeRefreshJti(jti: string): Promise<number | null> {
  const userId = await redis.getdel(K.refreshJti(jti));
  return userId ? Number(userId) : null;
}

export async function revokeRefreshJti(jti: string): Promise<void> {
  await redis.del(K.refreshJti(jti));
}
