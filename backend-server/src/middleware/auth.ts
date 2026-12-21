import type { NextFunction, Request, Response } from "express";
import { AuthError } from "../lib/errors.js";
import type { AuthService } from "../services/authService.js";

/**
 * Extracts and verifies the Bearer token, binding req.auth.userId from the token record.
 * Never accepts user_id from request body, query, or tool arguments.
 */
export function requireAuth(authService: AuthService) {
  return async function authMiddleware(
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const header = req.header("authorization");
      if (!header || !header.startsWith("Bearer ")) {
        throw new AuthError("Missing or malformed Authorization Bearer header");
      }

      const rawToken = header.slice("Bearer ".length).trim();
      if (!rawToken || rawToken.length < 16 || rawToken.length > 256) {
        throw new AuthError("Invalid bearer token format");
      }

      const auth = await authService.verifyBearerToken(rawToken);
      if (!auth) {
        throw new AuthError("Invalid or expired bearer token");
      }

      req.auth = auth;
      next();
    } catch (err) {
      next(err);
    }
  };
}
