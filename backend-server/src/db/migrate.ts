import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "../config/env.js";
import { loadProjectEnv } from "../config/loadDotenv.js";
import { logger } from "../lib/logger.js";
import { createDbPool } from "./pool.js";

async function migrate(): Promise<void> {
  loadProjectEnv();
  const env = loadEnv();
  if (!env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required to run migrations");
  }

  const currentDir = dirname(fileURLToPath(import.meta.url));
  const schemaPath = resolve(currentDir, "schema.sql");
  const sql = readFileSync(schemaPath, "utf8");

  const pool = createDbPool(env.DATABASE_URL);
  try {
    await pool.query(sql);
    logger.info("database_migration_complete");
  } finally {
    await pool.end();
  }
}

migrate().catch((err) => {
  logger.error("database_migration_failed", { error: err });
  process.exit(1);
});
