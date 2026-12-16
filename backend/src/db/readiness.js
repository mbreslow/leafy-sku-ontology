import { MongoNetworkError, MongoNotConnectedError, MongoServerSelectionError } from "mongodb";
import { connectDb } from "./client.js";
import { seedEmptyDatabase } from "../seed/seedRunner.js";

export function isDatabaseConnectionError(error) {
  return error instanceof MongoNetworkError ||
    error instanceof MongoNotConnectedError ||
    error instanceof MongoServerSelectionError;
}

export function createDatabaseReadiness({
  connect = connectDb,
  initialize = seedEmptyDatabase,
  cacheMs = 5000,
} = {}) {
  let initialized = false;
  let checked = false;
  let ready = false;
  let nextCheckAt = 0;
  let pending;

  return {
    check() {
      if (pending) return pending;
      if (Date.now() < nextCheckAt) return Promise.resolve(ready);
      pending = (async () => {
        try {
          const { db, client } = await connect();
          // A separate short deadline keeps background health checks responsive without changing query limits.
          await db.command({ ping: 1 }, { timeoutMS: 3000 });
          if (!initialized) {
            if (await initialize(db, client)) console.log("[db] Auto-seeded empty demo database.");
            initialized = true;
          }
          if (!ready) console.log("[db] Demo database is ready.");
          ready = true;
        } catch (error) {
          if (!checked || ready) console.warn("[db] Demo database is unavailable:", error?.name);
          ready = false;
        } finally {
          checked = true;
          nextCheckAt = Date.now() + cacheMs;
          pending = null;
        }
        return ready;
      })();
      return pending;
    },
    invalidate() {
      nextCheckAt = 0;
    },
  };
}
