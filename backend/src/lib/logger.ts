import pino from "pino";

function jakartaTime() {
  return `,"time":"${new Date().toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  })}"`;
}

// Second layer behind telegram.ts's tgFetch: never let a bot token (in a Telegram URL, e.g.
// ".../bot123456:AAH.../getFile") reach a log line through an error's message, stack or props.
const BOT_TOKEN_IN_TEXT = /bot\d+:[A-Za-z0-9_-]+/g;
const redactTokens = (v: unknown): unknown =>
  typeof v === "string" ? v.replace(BOT_TOKEN_IN_TEXT, "bot<redacted>") : v;

export function errSerializer(err: Error) {
  const out = pino.stdSerializers.err(err) as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(out)) out[k] = redactTokens(v);
  return out;
}

export const logger = pino({
  timestamp: jakartaTime,
  formatters: {
    level: (label) => ({ level: label }),
  },
  serializers: {
    err: errSerializer,
  },
});
