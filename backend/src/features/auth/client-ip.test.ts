import { describe, test, expect, afterEach } from "bun:test";
import { clientIp } from "./route";

const server = { requestIP: () => ({ address: "10.0.0.5" }) };
const mkReq = (xff?: string) =>
  new Request("http://localhost/auth/login", xff ? { headers: { "x-forwarded-for": xff } } : {});

const saved = { TRUST_PROXY: process.env.TRUST_PROXY, VERCEL: process.env.VERCEL };
afterEach(() => {
  // Assigning undefined would store the string "undefined", so delete unset keys instead.
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("clientIp", () => {
  test("ignores a client-supplied X-Forwarded-For when no trusted proxy is configured", () => {
    delete process.env.TRUST_PROXY;
    delete process.env.VERCEL;
    expect(clientIp(mkReq("1.2.3.4"), server)).toBe("10.0.0.5");
  });

  test("uses the first X-Forwarded-For hop behind a trusted proxy", () => {
    process.env.TRUST_PROXY = "true";
    expect(clientIp(mkReq("1.2.3.4, 10.0.0.1"), server)).toBe("1.2.3.4");
  });

  test("trusts X-Forwarded-For on Vercel", () => {
    delete process.env.TRUST_PROXY;
    process.env.VERCEL = "1";
    expect(clientIp(mkReq("5.6.7.8"), server)).toBe("5.6.7.8");
  });

  test("falls back to 'unknown' without a socket address", () => {
    delete process.env.TRUST_PROXY;
    delete process.env.VERCEL;
    expect(clientIp(mkReq(), null)).toBe("unknown");
  });
});
