import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

/**
 * Loads .env.local and .env from the monorepo root (or backend-server/) without
 * overriding already-set environment variables.
 */
export function loadProjectEnv(): void {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(currentDir, "../../..");
  const backendRoot = resolve(currentDir, "../..");

  const candidates = [
    resolve(repoRoot, ".env.local"),
    resolve(repoRoot, ".env"),
    resolve(backendRoot, ".env.local"),
    resolve(backendRoot, ".env"),
  ];

  for (const filePath of candidates) {
    if (existsSync(filePath)) {
      dotenv.config({ path: filePath, override: false });
    }
  }
}
