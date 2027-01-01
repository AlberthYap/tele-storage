import { SignJWT, jwtVerify } from "jose";

export type TokenType = "access" | "refresh";

// Fail loudly instead of signing tokens with an empty/guessable key when the env var is missing.
const secretKey = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("JWT_SECRET is missing or too short (generate one with: openssl rand -hex 32)");
  }
  return new TextEncoder().encode(secret);
};

export async function signToken(
  userId: number,
  type: TokenType,
  expiresIn: string,
  jti?: string,
  family?: string,
): Promise<string> {
  let jwt = new SignJWT({ sub: String(userId), type, ...(family ? { fam: family } : {}) })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expiresIn);
  if (jti) jwt = jwt.setJti(jti);
  return jwt.sign(secretKey());
}

export async function verifyToken(
  token: string,
  expectedType: TokenType,
): Promise<{ userId: number; jti: string | undefined; family: string | undefined }> {
  const { payload } = await jwtVerify(token, secretKey());
  if (payload.type !== expectedType) throw new Error("unexpected token type");
  const family = typeof payload.fam === "string" ? payload.fam : undefined;
  return { userId: Number(payload.sub), jti: payload.jti, family };
}
