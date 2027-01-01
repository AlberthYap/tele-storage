import { randomInt } from "node:crypto";
import { redis } from "../../lib/redis";

const LOGIN_CODE_TTL = 5 * 60; // 5 minutes
const LOGIN_COOLDOWN = 30; // seconds between new codes, per user
const REFRESH_TTL = 30 * 24 * 60 * 60; // 30 days
const REFRESH_REUSE_GRACE = 60; // seconds a rotated refresh token counts as a parallel refresh
const LOGIN_ATTEMPT_WINDOW = 60; // seconds
const LOGIN_ATTEMPT_MAX = 10; // attempts allowed per client IP per window
const LOGIN_FAILURE_GLOBAL_MAX = 1000; // failed attempts across all clients per window

const K = {
  loginCode: (code: string) => `auth:login_code:${code}`,
  loginCodeByUser: (userId: number) => `auth:login_code_by_user:${userId}`,
  loginCooldown: (userId: number) => `auth:login_cooldown:${userId}`,
  loginAttempts: (scope: string, bucket: number) => `auth:login_attempts:${scope}:${bucket}`,
  refreshJti: (jti: string) => `auth:refresh:${jti}`,
  refreshUsed: (jti: string) => `auth:refresh_used:${jti}`,
  familyRevoked: (family: string) => `auth:refresh_family_revoked:${family}`,
};

// Who a login code or session belongs to. In a group the namespace (userId) is the group's chat
// id, shared by every member, so memberId records which Telegram user redeemed it: their
// membership is re-checked on refresh, so removing them from the group ends their access.
export type LoginGrant = { userId: number; memberId: number | null };
// family: one id for the whole chain of refresh tokens that rotation issues from one login.
export type RefreshSession = LoginGrant & { family: string };

// CSPRNG: Math.random() output is predictable enough to narrow down a login code.
// 8 digits (90M codes): with the global ceiling below, a full window of guesses during a code's
// 5-minute life hits it with a chance of about 1000 * 5 / 90M.
export const LOGIN_CODE_LENGTH = 8;
function genCode(): string {
  return String(randomInt(10 ** (LOGIN_CODE_LENGTH - 1), 10 ** LOGIN_CODE_LENGTH));
}

export type CreateLoginCodeResult = { code: string } | { cooldownSeconds: number };

// One-time 8-digit code, typed into the web login form.
// Rate-limited per user (one new code per LOGIN_COOLDOWN seconds) so spamming /login can't
// flood the chat with Telegram messages, and issuing a new code invalidates the previous one
// so at most one code is ever valid at a time.
export async function createLoginCode(
  userId: number,
  memberId: number | null = null,
): Promise<CreateLoginCodeResult> {
  const cooldownKey = K.loginCooldown(userId);
  const remaining = await redis.ttl(cooldownKey);
  if (remaining > 0) return { cooldownSeconds: remaining };

  const prevCode = await redis.get(K.loginCodeByUser(userId));
  if (prevCode) await redis.del(K.loginCode(prevCode));

  for (let i = 0; i < 5; i++) {
    const code = genCode();
    const value = memberId === null ? String(userId) : `${userId}:${memberId}`;
    const ok = await redis.set(K.loginCode(code), value, "EX", LOGIN_CODE_TTL, "NX");
    if (ok) {
      await redis.set(K.loginCodeByUser(userId), code, "EX", LOGIN_CODE_TTL);
      await redis.set(cooldownKey, "1", "EX", LOGIN_COOLDOWN);
      return { code };
    }
  }
  throw new Error("failed to generate a unique login code");
}

// Fixed-window rate limit on POST /auth/login attempts, independent of the per-user cooldown
// above — this guards against brute-forcing the login code itself via direct HTTP requests.
//
// Per client (an IPv4 address, or an IPv6 /64: one host is usually handed a whole /64), plus a
// global ceiling on failed guesses that bounds the total if an attacker rotates addresses. Each
// attempt that passes the per-client limit reserves a global slot with one atomic INCR *before*
// its code is checked, so a concurrent burst can't all read "under the cap" and slip past it; a
// successful login gives its slot back (releaseLoginAttempt). A client is capped at
// LOGIN_ATTEMPT_MAX per window, so tripping the ceiling takes 100+ distinct clients.
const loginBucket = () => Math.floor(Date.now() / 1000 / LOGIN_ATTEMPT_WINDOW);

export function clientKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const v4mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (v4mapped) return v4mapped[1]!;
  // Expand "::" so the first four groups (the /64) are always positional.
  const [head, tail] = ip.toLowerCase().split("::");
  const h = head ? head.split(":") : [];
  const t = tail !== undefined && tail !== "" ? tail.split(":") : [];
  const groups = tail === undefined ? h : [...h, ...Array(8 - h.length - t.length).fill("0"), ...t];
  return `${groups
    .slice(0, 4)
    .map((g) => g || "0")
    .join(":")}::/64`;
}

async function incrWithExpiry(key: string): Promise<number> {
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, LOGIN_ATTEMPT_WINDOW);
  return count;
}

export async function registerLoginAttempt(clientIp = "unknown"): Promise<boolean> {
  const bucket = loginBucket();
  const ipCount = await incrWithExpiry(K.loginAttempts(`ip:${clientKey(clientIp)}`, bucket));
  if (ipCount > LOGIN_ATTEMPT_MAX) return false;
  const globalCount = await incrWithExpiry(K.loginAttempts("global_failed", bucket));
  return globalCount <= LOGIN_FAILURE_GLOBAL_MAX;
}

// A successful login is not a failed guess: return the global slot registerLoginAttempt reserved.
export async function releaseLoginAttempt(): Promise<void> {
  await redis.decr(K.loginAttempts("global_failed", loginBucket()));
}

// GETDEL is atomic, so two concurrent requests can never redeem the same single-use code.
export async function consumeLoginCode(code: string): Promise<LoginGrant | null> {
  const value = await redis.getdel(K.loginCode(code));
  if (!value) return null;
  const [user, member] = value.split(":");
  const userId = Number(user);
  await redis.del(K.loginCodeByUser(userId));
  return { userId, memberId: member ? Number(member) : null };
}

// Tracks issued refresh tokens by jti so they can be revoked/rotated server-side.
export async function trackRefreshJti(jti: string, session: RefreshSession): Promise<void> {
  const value = JSON.stringify({ u: session.userId, m: session.memberId, f: session.family });
  await redis.set(K.refreshJti(jti), value, "EX", REFRESH_TTL);
}

// Consumes (deletes) a refresh jti — used for rotation: a refresh token is single-use.
// GETDEL is atomic, so a token raced by two requests is honoured exactly once. The consumed jti
// is remembered briefly, so a parallel refresh from a second tab is told apart from replay.
export async function consumeRefreshJti(jti: string): Promise<RefreshSession | null> {
  const value = await redis.getdel(K.refreshJti(jti));
  if (!value) return null;
  await redis.set(K.refreshUsed(jti), "1", "EX", REFRESH_REUSE_GRACE);
  if (/^-?\d+$/.test(value)) return { userId: Number(value), memberId: null, family: jti }; // pre-family tokens
  const { u, m, f } = JSON.parse(value) as { u: number; m: number | null; f: string };
  return { userId: u, memberId: m, family: f };
}

export async function wasRecentlyRotated(jti: string): Promise<boolean> {
  return (await redis.exists(K.refreshUsed(jti))) === 1;
}

// Ends every refresh token of a login chain (a replayed refresh token means it may be stolen).
export async function revokeRefreshFamily(family: string): Promise<void> {
  await redis.set(K.familyRevoked(family), "1", "EX", REFRESH_TTL);
}

export async function isRefreshFamilyRevoked(family: string): Promise<boolean> {
  return (await redis.exists(K.familyRevoked(family))) === 1;
}

export async function revokeRefreshJti(jti: string): Promise<void> {
  await redis.del(K.refreshJti(jti));
}
