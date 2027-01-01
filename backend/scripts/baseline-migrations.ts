// One-time bridge for databases that were set up with `drizzle-kit push`, so they have no
// migration journal. `drizzle-kit migrate` would otherwise replay 0000 and fail on
// "relation already exists".
//
// It checks which migrations the live schema already reflects and records them in
// drizzle.__drizzle_migrations exactly like drizzle's migrator does (sha256 of the SQL file,
// created_at = journal "when"). `bun run db:migrate` then applies only what is missing.
//
// Usage: DATABASE_URL=... bun run db:baseline   (no-op if the journal already has rows)
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";

type JournalEntry = { idx: number; when: number; tag: string };

const dir = join(import.meta.dir, "..", "drizzle");
const journal = JSON.parse(readFileSync(join(dir, "meta", "_journal.json"), "utf8")) as {
  entries: JournalEntry[];
};

const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });

async function hasTable(name: string) {
  const rows = await sql`select 1 from information_schema.tables
    where table_schema = 'public' and table_name = ${name}`;
  return rows.length > 0;
}

async function hasColumn(table: string, column: string) {
  const rows = await sql`select 1 from information_schema.columns
    where table_schema = 'public' and table_name = ${table} and column_name = ${column}`;
  return rows.length > 0;
}

async function hasIndex(name: string) {
  const rows =
    await sql`select 1 from pg_indexes where schemaname = 'public' and indexname = ${name}`;
  return rows.length > 0;
}

// How to tell each migration is already in the schema. A new migration needs a new entry here
// only if some database might still be push-managed when it lands.
const applied: Record<string, () => Promise<boolean>> = {
  "0000_petite_loa": () => hasTable("files"),
  "0001_files_thumb_and_per_user_dedupe": async () =>
    (await hasColumn("files", "thumb_file_id")) &&
    (await hasIndex("files_user_file_unique_id_uidx")),
  "0002_files_preview": () => hasColumn("files", "preview"),
};

async function baseline() {
  // Record the leading run of migrations the schema already has; stop at the first gap so
  // `migrate` applies everything from there on, in order.
  for (const entry of journal.entries) {
    const check = applied[entry.tag];
    if (!check || !(await check())) {
      console.log(`pending from ${entry.tag}`);
      break;
    }
    const query = readFileSync(join(dir, `${entry.tag}.sql`), "utf8");
    const hash = createHash("sha256").update(query).digest("hex");
    await sql`insert into drizzle.__drizzle_migrations (hash, created_at)
    values (${hash}, ${entry.when})`;
    console.log(`baselined ${entry.tag}`);
  }
}

try {
  await sql`create schema if not exists drizzle`;
  await sql`create table if not exists drizzle.__drizzle_migrations (
    id serial primary key, hash text not null, created_at bigint)`;
  const [{ count }] = await sql<{ count: number }[]>`
    select count(*)::int as count from drizzle.__drizzle_migrations`;
  if (count > 0) {
    console.log(`journal already has ${count} row(s); nothing to do`);
  } else {
    await baseline();
  }
} finally {
  await sql.end();
}
