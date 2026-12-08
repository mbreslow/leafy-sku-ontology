import { closeDb, connectDb } from "../db/client.js";
import { runSeed } from "../seed/seedRunner.js";

async function main() {
  const { db, source } = await connectDb({ allowMemoryFallback: true });
  const result = await runSeed(db, { reset: true });
  console.log(`[seed] Seeded database (${source}):`, result);
  await closeDb();
}

main().catch(async (err) => {
  console.error("[seed] Error:", err);
  await closeDb().catch(() => {});
  process.exit(1);
});
