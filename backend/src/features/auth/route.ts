import { Elysia, t } from "elysia";
import { login, refresh, logout } from "./service";

// X-Forwarded-For is client-controlled unless a proxy we trust overwrites it. Vercel does, so it
// is trusted there (VERCEL=1 is set automatically) or when TRUST_PROXY=true; anywhere else a
// client could rotate fake IPs to dodge the per-IP login limit, so use Bun's socket address.
const trustProxy = () => process.env.TRUST_PROXY === "true" || process.env.VERCEL === "1";

export function clientIp(
  request: Request,
  server: { requestIP(req: Request): { address: string } | null } | null,
): string {
  if (trustProxy()) {
    const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded;
  }
  return server?.requestIP(request)?.address || "unknown";
}

export const authRoute = new Elysia({ prefix: "/auth" })
  .post(
    "/login",
    async ({ body, set, request, server }) => {
      const result = await login(body.code, clientIp(request, server));
      if (result === "RATE_LIMITED") {
        set.status = 429;
        return {
          code: "RATE_LIMITED",
          message: "terlalu banyak percobaan, coba lagi sebentar lagi",
        };
      }
      if (!result) {
        set.status = 401;
        return { code: "INVALID_CODE", message: "kode login salah atau sudah kadaluarsa" };
      }
      return result;
    },
    { body: t.Object({ code: t.String() }) },
  )

  .post(
    "/refresh",
    async ({ body, set }) => {
      const tokens = await refresh(body.refreshToken);
      if (!tokens) {
        set.status = 401;
        return { code: "INVALID_TOKEN", message: "refresh token tidak valid atau sudah dipakai" };
      }
      return tokens;
    },
    { body: t.Object({ refreshToken: t.String() }) },
  )

  .post(
    "/logout",
    async ({ body }) => {
      await logout(body.refreshToken);
      return { ok: true };
    },
    { body: t.Object({ refreshToken: t.String() }) },
  );
