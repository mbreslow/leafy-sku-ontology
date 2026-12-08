import { closeDb, connectDb, startPersistentLocalDaemon, stopLocalDaemonCleanup } from "../db/client.js";
import { runSeed } from "../seed/seedRunner.js";

async function main() {
  const { uri, memoryReplSet } = await startPersistentLocalDaemon();
  console.log(`[db] Local MongoDB replica set running at ${uri}`);

  const { db } = await connectDb();
  const count = await db.collection("taxonomy_nodes").countDocuments();
  if (count === 0) {
    const summary = await runSeed(db, { reset: true });
    console.log("[db] Initialized seed state:", summary);
  }

  const shutdown = async () => {
    console.log("\n[db] Shutting down local MongoDB replica set...");
    await closeDb();
    await memoryReplSet.stop().catch(() => {});
    stopLocalDaemonCleanup();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[db] Failed to start:", err);
  stopLocalDaemonCleanup();
  process.exit(1);
});
