import "dotenv/config";
import { app } from "./app";

// Every route takes a small JSON body (the largest is a Telegram webhook update). Bun's default
// limit is 128 MB, which would let an unauthenticated client make the server buffer and parse huge
// bodies before the webhook secret or login rate limit is checked. (Vercel caps bodies itself.)
const MAX_REQUEST_BODY_BYTES = 1024 * 1024;

app.listen({ port: Number(process.env.PORT ?? 3000), maxRequestBodySize: MAX_REQUEST_BODY_BYTES });
console.log(`ready on http://localhost:${app.server?.port}`);
