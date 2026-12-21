import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);
const SCRYPT_KEY_LEN = 64;

/**
 * Hashes a password with a random 16-byte salt using scrypt.
 * Format: scrypt:<saltHex>:<derivedHex>
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scryptAsync(password, salt, SCRYPT_KEY_LEN)) as Buffer;
  return `scrypt:${salt}:${derived.toString("hex")}`;
}

/**
 * Constant-time password verification.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const salt = parts[1];
  const expectedHex = parts[2];
  if (!salt || !expectedHex) return false;

  const expectedBuf = Buffer.from(expectedHex, "hex");
  const derived = (await scryptAsync(password, salt, expectedBuf.length)) as Buffer;
  if (derived.length !== expectedBuf.length) return false;
  return timingSafeEqual(derived, expectedBuf);
}

/**
 * Generates a high-entropy bearer token (256-bit) for API / MCP auth.
 */
export function generateBearerToken(): string {
  return `twg_${randomBytes(32).toString("base64url")}`;
}

/**
 * Computes a keyed HMAC-SHA256 digest for storing bearer tokens safely.
 * Raw tokens are never persisted or logged.
 */
export function hashToken(rawToken: string, pepper: string): string {
  return createHmac("sha256", pepper).update(rawToken).digest("hex");
}

/**
 * Constant-time string comparison for admin keys or digests.
 */
export function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
