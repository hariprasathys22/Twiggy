type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_PATTERN =
  /^(authorization|cookie|set-cookie|token|access_token|refresh_token|password|password_hash|token_hash|secret|pepper|api_?key|apikey|database_url|x-eval-key)$/i;

const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const POSTGRES_URL_PATTERN = /postgres(?:ql)?:\/\/[^\s"']+/gi;

/**
 * Recursively redacts secrets from log metadata before serialization.
 */
export function redactSecrets(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[Truncated]";
  if (value === null || value === undefined) return value;

  if (typeof value === "string") {
    return value
      .replace(BEARER_PATTERN, "Bearer [REDACTED]")
      .replace(POSTGRES_URL_PATTERN, "postgres://[REDACTED]");
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactSecrets(item, depth + 1));
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactSecrets(value.message, depth + 1),
    };
  }

  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactSecrets(v, depth + 1);
      }
    }
    return out;
  }

  return value;
}

export class Logger {
  private readonly minWeight: number;

  constructor(level: LogLevel = "info") {
    this.minWeight = LEVEL_WEIGHT[level];
  }

  private emit(level: LogLevel, msg: string, meta?: Record<string, unknown>): void {
    if (LEVEL_WEIGHT[level] < this.minWeight) return;
    const entry = {
      ts: new Date().toISOString(),
      level,
      msg,
      ...(meta ? (redactSecrets(meta) as Record<string, unknown>) : {}),
    };
    const line = JSON.stringify(entry);
    if (level === "error") {
      process.stderr.write(line + "\n");
    } else {
      process.stdout.write(line + "\n");
    }
  }

  debug(msg: string, meta?: Record<string, unknown>): void {
    this.emit("debug", msg, meta);
  }
  info(msg: string, meta?: Record<string, unknown>): void {
    this.emit("info", msg, meta);
  }
  warn(msg: string, meta?: Record<string, unknown>): void {
    this.emit("warn", msg, meta);
  }
  error(msg: string, meta?: Record<string, unknown>): void {
    this.emit("error", msg, meta);
  }
}

export const logger = new Logger((process.env.LOG_LEVEL as LogLevel) || "info");
