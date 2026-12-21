import type { NextFunction, Request, Response } from "express";
import { RateLimitError } from "../lib/errors.js";

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Lightweight in-memory fixed-window rate limiter with bounded map size.
 */
export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
}) {
  const buckets = new Map<string, Bucket>();
  const MAX_BUCKETS = 10_000;

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    const now = Date.now();
    const subject = req.auth?.userId ?? req.ip ?? "unknown";
    const key = `${options.keyPrefix}:${subject}`;

    if (buckets.size > MAX_BUCKETS) {
      for (const [k, b] of buckets) {
        if (b.resetAt <= now) buckets.delete(k);
      }
      if (buckets.size > MAX_BUCKETS) {
        buckets.clear();
      }
    }

    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      res.setHeader("X-RateLimit-Remaining", String(options.maxRequests - 1));
      return next();
    }

    if (existing.count >= options.maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSeconds));
      return next(new RateLimitError(retryAfterSeconds));
    }

    existing.count += 1;
    res.setHeader("X-RateLimit-Remaining", String(options.maxRequests - existing.count));
    next();
  };
}
