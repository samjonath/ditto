import { createApp } from "./app.js";
import { config } from "./config.js";
import { pool } from "./db/client.js";
import { migrate } from "./db/migrate.js";
import { startWorker } from "./ingest/worker.js";

await migrate();
const app = createApp();
const server = app.listen(config.PORT, () => {
  console.log(`[api] listening on :${config.PORT}`);
});
const stopWorker = config.RUN_WORKER ? startWorker() : () => {};

const shutdown = (signal: string) => {
  console.log(`[api] ${signal} received, shutting down`);
  stopWorker();
  server.close(() => {
    void pool.end().then(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 10_000).unref();
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
