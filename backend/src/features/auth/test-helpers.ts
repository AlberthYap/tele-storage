import { redis } from "../../lib/redis";

// login_code/refresh jti keys don't embed the userId in the key name (only in the value),
// so cleanup has to check values rather than just pattern-matching key names.
export async function cleanupAuthKeysForUser(userId: number): Promise<void> {
  const codeKeys = await redis.keys("auth:login_code:*");
  const refreshKeys = await redis.keys("auth:refresh:*");
  const valueMatched: string[] = [];
  for (const key of [...codeKeys, ...refreshKeys]) {
    const val = (await redis.get(key)) ?? "";
    // Code values are "<userId>" or "<userId>:<memberId>"; refresh values are JSON {"u":userId,...}.
    const owner = val.startsWith("{")
      ? String((JSON.parse(val) as { u: number }).u)
      : val.split(":")[0];
    if (owner === String(userId)) valueMatched.push(key);
  }
  const direct = await redis.keys(`auth:*${userId}*`); // login_code_by_user, cooldown
  const all = [...new Set([...valueMatched, ...direct])];
  if (all.length > 0) await redis.del(...all);
}

export async function cleanupLoginAttemptCounter(): Promise<void> {
  const keys = await redis.keys("auth:login_attempts:*");
  if (keys.length > 0) await redis.del(...keys);
}

// verifyAccessToken/refresh/login require the user to be in AUTHORIZED_CHAT_IDS. Adds the fake
// test users for the duration of a test file; call the returned function in afterAll.
export function allowTestUsers(...userIds: number[]): () => void {
  const saved = process.env.AUTHORIZED_CHAT_IDS;
  process.env.AUTHORIZED_CHAT_IDS = [saved ?? "", ...userIds].filter(Boolean).join(",");
  return () => {
    if (saved === undefined) delete process.env.AUTHORIZED_CHAT_IDS;
    else process.env.AUTHORIZED_CHAT_IDS = saved;
  };
}
