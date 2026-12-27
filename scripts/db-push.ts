import "dotenv/config";
import { readFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";

/**
 * Apply the local SQLite schema without a native Prisma schema-engine download.
 * Runtime queries still go through the generated Prisma 7 client. For hosted
 * Postgres/libSQL deployments, use your provider's normal migration workflow.
 */
async function main() {
  const url = process.env.DATABASE_URL ?? "file:./prisma/dev.db";
  if (!url.startsWith("file:")) {
    throw new Error("scripts/db-push.ts is for local file: SQLite URLs. Use your provider's migrations for remote databases.");
  }
  const reset = process.argv.includes("--reset");
  const filename = url.slice("file:".length);
  const absolutePath = path.resolve(process.cwd(), filename);
  if (reset) {
    for (const suffix of ["", "-journal", "-wal", "-shm"]) {
      try {
        unlinkSync(absolutePath + suffix);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
  }

  const client = createClient({ url });
  try {
    const sql = readFileSync(path.join(process.cwd(), "prisma", "schema.sql"), "utf8");
    await client.executeMultiple(sql);
    // Additive, idempotent migration for databases created before chat
    // confirmation stages were stored server-side. Fresh databases already
    // include this column in schema.sql.
    const confirmationColumns = await client.execute('PRAGMA table_info("Confirmation")');
    const hasFirstConfirmedAt = confirmationColumns.rows.some((row) => row.name === "firstConfirmedAt");
    if (!hasFirstConfirmedAt) {
      await client.execute('ALTER TABLE "Confirmation" ADD COLUMN "firstConfirmedAt" DATETIME');
    }
    const tables = await client.execute("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name");
    console.log(`SQLite schema ready at ${absolutePath} (${tables.rows.length} tables).`);
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
