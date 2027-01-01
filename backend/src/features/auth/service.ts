import {
  createLoginCode,
  consumeLoginCode,
  registerLoginAttempt,
  releaseLoginAttempt,
  trackRefreshJti,
  consumeRefreshJti,
  revokeRefreshJti,
  wasRecentlyRotated,
  revokeRefreshFamily,
  isRefreshFamilyRevoked,
  type CreateLoginCodeResult,
  type RefreshSession,
} from "./session";
import { signToken, verifyToken } from "./jwt";
import { isAuthorized } from "../../lib/authorized";
import { isChatMember } from "../../lib/telegram";
import { logger } from "../../lib/logger";

const ACCESS_TTL = "15m";
const REFRESH_TTL = "30d";

export type TokenPair = { accessToken: string; refreshToken: string };

// In a group (negative chat id) pass the Telegram user who asked, so the session follows their
// membership rather than living as long as the group stays on the allowlist.
export async function issueLoginCode(
  userId: number,
  memberId: number | null = null,
): Promise<CreateLoginCodeResult> {
  return createLoginCode(userId, userId < 0 ? memberId : null);
}

async function issueTokenPair(session: RefreshSession): Promise<TokenPair> {
  const jti = crypto.randomUUID();
  const [accessToken, refreshToken] = await Promise.all([
    signToken(session.userId, "access", ACCESS_TTL),
    signToken(session.userId, "refresh", REFRESH_TTL, jti, session.family),
  ]);
  await trackRefreshJti(jti, session);

  return {
    accessToken,
    refreshToken,
  };
}

// A group session stays valid only while the member who logged in is still in the group. Any
// error (Telegram unreachable, user unknown) counts as "not a member": fail closed.
async function memberStillInGroup(session: RefreshSession): Promise<boolean> {
  if (session.userId >= 0 || session.memberId === null) return true;
  try {
    return await isChatMember(session.userId, session.memberId);
  } catch (err) {
    logger.warn({ err, chatId: session.userId }, "getChatMember failed; refusing refresh");
    return false;
  }
}

export async function login(
  code: string,
  clientIp?: string,
): Promise<TokenPair | "RATE_LIMITED" | null> {
  const allowed = await registerLoginAttempt(clientIp);
  if (!allowed) return "RATE_LIMITED";
  const grant = await consumeLoginCode(code);
  if (!grant) return null; // the slot registerLoginAttempt reserved stays counted as a failure
  await releaseLoginAttempt();
  if (!isAuthorized(grant.userId)) return null;

  return issueTokenPair({ ...grant, family: crypto.randomUUID() });
}

// Rotation: the presented refresh token is consumed (single-use) and a fresh pair is issued.
// Presenting a token that was already rotated (outside a short grace for a parallel refresh from
// another tab) means two parties hold the chain: revoke the whole family, so a stolen token can't
// keep a session alive that outlives the owner's logout.
export async function refresh(refreshToken: string): Promise<TokenPair | null> {
  let payload: { userId: number; jti: string | undefined; family: string | undefined };
  try {
    payload = await verifyToken(refreshToken, "refresh");
  } catch {
    return null;
  }
  if (!payload.jti) return null;
  const session = await consumeRefreshJti(payload.jti);
  if (!session) {
    if (payload.family && !(await wasRecentlyRotated(payload.jti))) {
      await revokeRefreshFamily(payload.family);
    }
    return null; // already used or revoked
  }
  if (await isRefreshFamilyRevoked(session.family)) return null;
  // A chat removed from AUTHORIZED_CHAT_IDS must not keep its session alive by rotating.
  if (!isAuthorized(session.userId)) return null;
  if (!(await memberStillInGroup(session))) return null;

  return issueTokenPair(session);
}

export async function logout(refreshToken: string): Promise<void> {
  try {
    const { jti } = await verifyToken(refreshToken, "refresh");
    if (jti) await revokeRefreshJti(jti);
  } catch {
    // already invalid/expired — nothing to revoke
  }
}

export async function verifyAccessToken(token: string): Promise<number | null> {
  try {
    const { userId } = await verifyToken(token, "access");

    // Checked on every request, so removing a chat from the allowlist cuts off its dashboard
    // access immediately instead of when its 30-day refresh chain runs out.
    return isAuthorized(userId) ? userId : null;
  } catch {
    return null;
  }
}
