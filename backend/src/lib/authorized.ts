// AUTHORIZED_CHAT_IDS is the allowlist of chats (private users and groups) that may use the bot
// and the web dashboard. Read on every call so removing an id takes effect without a restart.
export const isAuthorized = (chatId: number): boolean =>
  (process.env.AUTHORIZED_CHAT_IDS ?? "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter(Boolean)
    .includes(chatId);
