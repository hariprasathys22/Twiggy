import assert from "node:assert/strict";
import test from "node:test";
import {
  constantTimeEquals,
  generateBearerToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from "../src/lib/crypto.js";
import { redactSecrets } from "../src/lib/logger.js";

test("password hashing and verification round-trip", async () => {
  const hash = await hashPassword("super-secret-pass-123");
  assert.ok(hash.startsWith("scrypt:"));
  assert.equal(await verifyPassword("super-secret-pass-123", hash), true);
  assert.equal(await verifyPassword("wrong-password", hash), false);
});

test("bearer token generation and keyed HMAC hashing", () => {
  const token = generateBearerToken();
  assert.ok(token.startsWith("twg_"));
  assert.ok(token.length >= 40);

  const pepper = "test-pepper-at-least-32-characters-long";
  const digest1 = hashToken(token, pepper);
  const digest2 = hashToken(token, pepper);
  assert.equal(digest1, digest2);
  assert.notEqual(digest1, token);
  assert.equal(constantTimeEquals(digest1, digest2), true);
});

test("logger redacts sensitive keys, bearer tokens, and postgres URLs", () => {
  const redacted = redactSecrets({
    authorization: "Bearer twg_secret_token_12345",
    apiKey: "nvapi-123456",
    nested: {
      password: "mypassword",
      msg: "Failed connecting to postgres://user:pass@host/db with Bearer abcdef12345",
    },
  }) as Record<string, unknown>;

  assert.equal(redacted.authorization, "[REDACTED]");
  assert.equal(redacted.apiKey, "[REDACTED]");
  const nested = redacted.nested as Record<string, unknown>;
  assert.equal(nested.password, "[REDACTED]");
  assert.equal(
    nested.msg,
    "Failed connecting to postgres://[REDACTED] with Bearer [REDACTED]"
  );
});
