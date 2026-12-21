import { Pool } from "pg";
import { logger } from "../lib/logger.js";

export function createDbPool(databaseUrl: string): Pool {
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 15,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 10_000,
  });

  pool.on("error", (err) => {
    logger.error("postgres_pool_error", { error: err });
  });

  return pool;
}

export async function checkDbHealth(pool: Pool): Promise<boolean> {
  try {
    await pool.query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}
