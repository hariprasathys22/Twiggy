import { Router } from "express";

export function createHealthRouter(checkReady: () => Promise<boolean>): Router {
  const router = Router();

  router.get("/healthz", (_req, res) => {
    res.status(200).json({ status: "ok" });
  });

  router.get("/readyz", async (_req, res) => {
    const ready = await checkReady();
    if (!ready) {
      res.status(503).json({ status: "unavailable" });
      return;
    }
    res.status(200).json({ status: "ready" });
  });

  return router;
}
