import { closeDb, connectDb } from "../db/client.js";
import { waitForSearchIndexes } from "../db/schema.js";
import { runIndexes } from "../seed/seedRunner.js";

async function main() {
  const { db, source } = await connectDb({ allowMemoryFallback: true });
  const result = await runIndexes(db);
  console.log(`[indexes] Ensured schema validators and indexes (${source}):`, result);

  let last = "";
  const waitResult = await waitForSearchIndexes(db, {
    onStatus: ({ collection, name, status }) => {
      const line = `${collection}.${name}: ${status}`;
      if (line !== last) console.log(`[indexes] search index ${line}`);
      last = line;
    },
  });
  console.log("[indexes] search indexes:", waitResult);
  await closeDb();
}

main().catch(async (err) => {
  console.error("[indexes] Error:", err);
  await closeDb().catch(() => {});
  process.exit(1);
});
