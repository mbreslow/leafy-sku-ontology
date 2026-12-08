import { closeDb, connectDb } from "../db/client.js";
import { runIndexes } from "../seed/seedRunner.js";

async function main() {
  const { db, source } = await connectDb({ allowMemoryFallback: true });
  const result = await runIndexes(db);
  console.log(`[indexes] Ensured schema validators and indexes (${source}):`, result);
  await closeDb();
}

main().catch(async (err) => {
  console.error("[indexes] Error:", err);
  await closeDb().catch(() => {});
  process.exit(1);
});
