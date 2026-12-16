import { createApp } from "./app.js";
import { getConfig } from "./config.js";
import { closeDb } from "./db/client.js";
import { createDatabaseReadiness } from "./db/readiness.js";

const { port, host } = getConfig();
const readiness = createDatabaseReadiness();
const server = createApp({ readiness }).listen(port, host, () => {
  console.log(`[api] Listening on http://${host}:${port}`);
  void readiness.check();
});

const shutdown = () => {
  server.close(async () => {
    await closeDb().catch(() => {});
    process.exit(0);
  });
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
