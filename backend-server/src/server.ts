import { loadProjectEnv } from "./config/loadDotenv.js";
loadProjectEnv();
import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";
import { checkDbHealth, createDbPool } from "./db/pool.js";
import { logger } from "./lib/logger.js";
import { MemoryStore } from "./repositories/memoryStore.js";
import { PostgresStore } from "./repositories/postgresStore.js";
import { OrderSimulator } from "./services/orderSimulator.js";

async function main(): Promise<void> {
  const env = loadEnv();

  const pool = env.DATABASE_URL ? createDbPool(env.DATABASE_URL) : null;
  if (!pool && env.NODE_ENV === "production") {
    throw new Error("DATABASE_URL is required in production");
  }

  const store = pool ? new PostgresStore(pool) : new MemoryStore();
  if (!pool) {
    logger.warn("database_url_missing_using_memory_store", {
      nodeEnv: env.NODE_ENV,
    });
  }

  const app = createApp({
    env,
    store,
    checkReady: async () => (pool ? checkDbHealth(pool) : true),
  });

  const simulator = new OrderSimulator(store);
  simulator.start();

  const server = app.listen(env.PORT, () => {
    logger.info("server_started", {
      port: env.PORT,
      nodeEnv: env.NODE_ENV,
      storage: pool ? "postgres" : "memory",
    });
  });

  const shutdown = async (signal: string) => {
    logger.info("shutdown_initiated", { signal });
    simulator.stop();
    server.close(async () => {
      if (pool) {
        await pool.end();
      }
      logger.info("shutdown_complete");
      process.exit(0);
    });
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  logger.error("fatal_startup_error", { error: err });
  process.exit(1);
});
