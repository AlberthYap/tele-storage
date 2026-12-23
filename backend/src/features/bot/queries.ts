import { lt } from "drizzle-orm";
import { db } from "../../shared/db";
import { seenUpdates } from "./schema";

const SEEN_UPDATE_RETENTION_DAYS = 7; // Telegram stops redelivering an update long before this
const PRUNE_PROBABILITY = 0.01; // serverless: no cron, so prune opportunistically on ~1% of updates

// Claims an update in a single statement: true = first delivery (process it), false = duplicate.
// A separate check-then-insert would let two concurrent redeliveries both pass the check.
export async function claimUpdate(updateId: number): Promise<boolean> {
  const rows = await db
    .insert(seenUpdates)
    .values({ updateId })
    .onConflictDoNothing()
    .returning({ updateId: seenUpdates.updateId });

  if (Math.random() < PRUNE_PROBABILITY) {
    const cutoff = new Date(Date.now() - SEEN_UPDATE_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    await db.delete(seenUpdates).where(lt(seenUpdates.at, cutoff));
  }

  return rows.length > 0;
}
