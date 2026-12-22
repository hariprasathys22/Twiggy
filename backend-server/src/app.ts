import cors from "cors";
import express from "express";
import helmet from "helmet";
import type { AppEnv } from "./config/env.js";
import { NotFoundError } from "./lib/errors.js";
import { requireAuth } from "./middleware/auth.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { createRateLimiter } from "./middleware/rateLimit.js";
import { requestContext } from "./middleware/requestContext.js";
import type { TwiggyStore } from "./repositories/types.js";
import { createAuthRouter } from "./routes/auth.js";
import { createCommerceRouter } from "./routes/commerce.js";
import { createEvalRouter } from "./routes/eval.js";
import { createHealthRouter } from "./routes/health.js";
import { createMcpRouter } from "./routes/mcp.js";
import { AuthService } from "./services/authService.js";
import { CommerceService } from "./services/commerceService.js";

export interface AppDependencies {
  env: AppEnv;
  store: TwiggyStore;
  checkReady: () => Promise<boolean>;
  nowFn?: () => Date;
}

export function createApp(deps: AppDependencies): express.Express {
  const app = express();
  app.disable("x-powered-by");

  const allowedOrigins = deps.env.CORS_ORIGIN.split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(helmet());
  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id", "X-Eval-Key"],
    })
  );
  app.use(express.json({ limit: "100kb" }));
  app.use(requestContext);

  const authService = new AuthService(deps.store, deps.env.TOKEN_PEPPER, deps.nowFn);
  const commerceService = new CommerceService(deps.store, deps.nowFn);

  const authRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    keyPrefix: "auth",
  });
  const apiRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 120,
    keyPrefix: "api",
  });

  app.use("/", createHealthRouter(deps.checkReady));
  app.use("/api/auth", authRateLimiter, createAuthRouter(authService));
  app.use("/api/eval", authRateLimiter, createEvalRouter(authService, deps.env));
  app.use("/mcp", apiRateLimiter, requireAuth(authService), createMcpRouter(commerceService));
  app.use("/api", apiRateLimiter, requireAuth(authService), createCommerceRouter(commerceService));

  app.use((_req, _res, next) => {
    next(new NotFoundError("Route not found"));
  });

  app.use(errorHandler);

  return app;
}
