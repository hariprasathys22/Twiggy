import { EvalTokenRequestSchema } from "@twiggy/shared";
import { Router } from "express";
import type { AppEnv } from "../config/env.js";
import { constantTimeEquals } from "../lib/crypto.js";
import { ForbiddenError } from "../lib/errors.js";
import type { AuthService } from "../services/authService.js";

export function createEvalRouter(authService: AuthService, env: AppEnv): Router {
  const router = Router();

  router.post("/token", async (req, res, next) => {
    try {
      if (!env.EVAL_ENDPOINT_ENABLED) {
        throw new ForbiddenError("Eval token endpoint is disabled");
      }

      if (env.EVAL_ADMIN_KEY) {
        const providedKey = req.header("x-eval-key") ?? "";
        if (!constantTimeEquals(providedKey, env.EVAL_ADMIN_KEY)) {
          throw new ForbiddenError("Invalid or missing X-Eval-Key");
        }
      }

      const parsed = EvalTokenRequestSchema.parse(req.body ?? {});
      const result = await authService.createEvalUserAndToken(parsed);
      res.status(201).json({
        userId: result.userId,
        token: result.token,
        expiresAt: result.expiresAt.toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
