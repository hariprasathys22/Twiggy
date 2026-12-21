import {
  AddToCartInputSchema,
  GetMenuInputSchema,
  OrderIdInputSchema,
  PlaceOrderInputSchema,
  SearchRestaurantsInputSchema,
} from "@twiggy/shared";
import { Router } from "express";
import type { CommerceService } from "../services/commerceService.js";

export function createCommerceRouter(commerceService: CommerceService): Router {
  const router = Router();

  router.get("/restaurants", async (req, res, next) => {
    try {
      const query = SearchRestaurantsInputSchema.parse({
        cuisine: req.query.cuisine,
        vegOnly: req.query.vegOnly === "true" ? true : undefined,
        maxPricePaise: req.query.maxPricePaise ? Number(req.query.maxPricePaise) : undefined,
        minRating: req.query.minRating ? Number(req.query.minRating) : undefined,
        maxEtaMinutes: req.query.maxEtaMinutes ? Number(req.query.maxEtaMinutes) : undefined,
      });
      const restaurants = await commerceService.searchRestaurants(req.auth!.userId, query);
      res.status(200).json({ restaurants });
    } catch (err) {
      next(err);
    }
  });

  router.get("/restaurants/:restaurantId/menu", async (req, res, next) => {
    try {
      const { restaurantId } = GetMenuInputSchema.parse({
        restaurantId: req.params.restaurantId,
      });
      const menu = await commerceService.getSafeMenu(req.auth!.userId, restaurantId);
      res.status(200).json(menu);
    } catch (err) {
      next(err);
    }
  });

  router.get("/cart", async (req, res, next) => {
    try {
      const cart = await commerceService.viewCart(req.auth!.userId);
      res.status(200).json({ cart });
    } catch (err) {
      next(err);
    }
  });

  router.post("/cart/items", async (req, res, next) => {
    try {
      const input = AddToCartInputSchema.parse(req.body);
      const cart = await commerceService.addToCart(req.auth!.userId, input);
      res.status(200).json({ cart });
    } catch (err) {
      next(err);
    }
  });

  router.post("/orders/preview", async (req, res, next) => {
    try {
      const preview = await commerceService.previewOrder(req.auth!.userId);
      res.status(200).json({ preview });
    } catch (err) {
      next(err);
    }
  });

  router.post("/orders", async (req, res, next) => {
    try {
      const input = PlaceOrderInputSchema.parse(req.body);
      const order = await commerceService.placeOrder(req.auth!.userId, input);
      res.status(201).json({ order });
    } catch (err) {
      next(err);
    }
  });

  router.get("/orders/:orderId", async (req, res, next) => {
    try {
      const input = OrderIdInputSchema.parse({ orderId: req.params.orderId });
      const order = await commerceService.trackOrder(req.auth!.userId, input);
      res.status(200).json({ order });
    } catch (err) {
      next(err);
    }
  });

  router.post("/orders/:orderId/cancel", async (req, res, next) => {
    try {
      const input = OrderIdInputSchema.parse({ orderId: req.params.orderId });
      const order = await commerceService.cancelOrder(req.auth!.userId, input);
      res.status(200).json({ order });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
