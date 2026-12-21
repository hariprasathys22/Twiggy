import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  CORS_ORIGIN: z.string().min(1).default("http://localhost:3000"),
  DATABASE_URL: z.string().url().optional(),
  TOKEN_PEPPER: z
    .string()
    .min(32, "TOKEN_PEPPER must be at least 32 characters")
    .default("dev-only-insecure-pepper-replace-in-prod-32chars"),
  EVAL_ENDPOINT_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  EVAL_ADMIN_KEY: z.string().min(16).optional(),
});

export type AppEnv = z.infer<typeof EnvSchema>;

let cachedEnv: AppEnv | null = null;

/**
 * Validates and freezes environment configuration at startup.
 * Fails fast in production if DATABASE_URL or a non-default TOKEN_PEPPER is missing.
 */
export function loadEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  if (cachedEnv && raw === process.env) {
    return cachedEnv;
  }

  const parsed = EnvSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n- ${issues.join("\n- ")}`);
  }

  const env = parsed.data;
  if (env.NODE_ENV === "production") {
    if (!env.DATABASE_URL) {
      throw new Error("Invalid environment configuration: DATABASE_URL is required in production");
    }
    if (env.TOKEN_PEPPER.startsWith("dev-only-")) {
      throw new Error("Invalid environment configuration: TOKEN_PEPPER must be overridden in production");
    }
  }

  if (raw === process.env) {
    cachedEnv = env;
  }
  return env;
}

export function resetEnvCacheForTests(): void {
  cachedEnv = null;
}
