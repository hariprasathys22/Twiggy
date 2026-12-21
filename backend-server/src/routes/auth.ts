import { AllergenSchema, DietSchema, GeoPointSchema } from "@twiggy/shared";
import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import type { AuthService } from "../services/authService.js";

const RegisterBodySchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(128),
  city: z.string().trim().min(1).max(80),
  address: z.string().trim().min(1).max(300),
  location: GeoPointSchema,
  diet: DietSchema,
  allergens: z.array(AllergenSchema).default([]),
  budgetPaise: z.number().int().positive().max(10_000_000),
});

const LoginBodySchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(128),
});

export function createAuthRouter(authService: AuthService): Router {
  const router = Router();

  router.post("/register", async (req, res, next) => {
    try {
      const body = RegisterBodySchema.parse(req.body);
      const result = await authService.register({
        email: body.email,
        password: body.password,
        profile: {
          city: body.city,
          address: body.address,
          location: body.location,
          diet: body.diet,
          allergens: body.allergens,
          budgetPaise: body.budgetPaise,
        },
      });
      res.status(201).json({
        userId: result.userId,
        token: result.token,
        expiresAt: result.expiresAt.toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/login", async (req, res, next) => {
    try {
      const body = LoginBodySchema.parse(req.body);
      const result = await authService.login(body);
      res.status(200).json({
        userId: result.userId,
        token: result.token,
        expiresAt: result.expiresAt.toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/me", requireAuth(authService), async (req, res, next) => {
    try {
      const profile = await authService.getProfile(req.auth!.userId);
      res.status(200).json({ profile });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
