import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  ResourceIdSchema,
  inrToPaise,
  paiseToInr,
} from "@twiggy/shared";
import { z } from "zod";
import { AppError, GuardrailError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import type { CommerceService } from "../services/commerceService.js";

function okResult(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
  };
}

function errorResult(err: unknown) {
  if (err instanceof AppError) {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify({
            error: {
              code: err.code,
              message: err.message,
              ...(err.details ? { details: err.details } : {}),
            },
          }),
        },
      ],
    };
  }

  logger.error("mcp_tool_unhandled_error", {
    error: err instanceof Error ? err : { message: String(err) },
  });
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({
          error: {
            code: "INTERNAL_ERROR",
            message: "Tool execution failed",
          },
        }),
      },
    ],
  };
}

/**
 * Creates a user-scoped MCP server instance.
 * User identity is always bound from the verified bearer token, never from tool args.
 */
export function createTwiggyMcpServer(deps: {
  userId: string;
  commerceService: CommerceService;
}): McpServer {
  const { userId, commerceService } = deps;

  const server = new McpServer({
    name: "twiggy-genie",
    version: "0.1.0",
  });

  server.registerTool(
    "search_restaurants",
    {
      description:
        "Search open and closed restaurants in the user's city with safe dishes matching their profile.",
      inputSchema: {
        cuisine: z.string().trim().min(1).max(60).optional(),
        veg: z.boolean().optional(),
        max_price: z.number().positive().optional().describe("Maximum dish price in INR"),
        min_rating: z.number().min(0).max(5).optional(),
        max_eta: z.number().int().positive().max(180).optional().describe("Maximum ETA in minutes"),
      },
    },
    async (args) => {
      try {
        const restaurants = await commerceService.searchRestaurants(userId, {
          cuisine: args.cuisine,
          vegOnly: args.veg,
          maxPricePaise: args.max_price !== undefined ? inrToPaise(args.max_price) : undefined,
          minRating: args.min_rating,
          maxEtaMinutes: args.max_eta,
        });
        return okResult({ restaurants });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "get_menu",
    {
      description:
        "Get dishes from a restaurant that are verified safe for the user's diet and allergens.",
      inputSchema: {
        restaurant_id: ResourceIdSchema,
      },
    },
    async (args) => {
      try {
        const menu = await commerceService.getSafeMenu(userId, args.restaurant_id);
        return okResult({
          restaurant: menu.restaurant,
          dishes: menu.dishes.map((d) => ({
            id: d.id,
            name: d.name,
            price_inr: paiseToInr(d.pricePaise),
            diet_tag: d.dietTag,
            spice_level: d.spiceLevel,
            allergens: d.allergens,
            prep_time_minutes: d.prepTimeMinutes,
          })),
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "add_to_cart",
    {
      description:
        "Add or update a dish quantity in the user's cart (quantity 0 removes the dish). Enforces diet, allergen, and open-restaurant guardrails.",
      inputSchema: {
        dish_id: ResourceIdSchema,
        quantity: z.number().int().min(0).max(20),
      },
    },
    async (args) => {
      try {
        const cart = await commerceService.addToCart(userId, {
          dishId: args.dish_id,
          quantity: args.quantity,
        });
        return okResult({
          restaurant_id: cart.restaurantId,
          restaurant_name: cart.restaurantName,
          version: cart.version,
          items: cart.items.map((i) => ({
            dish_id: i.dishId,
            name: i.name,
            quantity: i.quantity,
            unit_price_inr: paiseToInr(i.unitPricePaise),
            line_total_inr: paiseToInr(i.lineTotalPaise),
          })),
          subtotal_inr: paiseToInr(cart.subtotalPaise),
          eta_minutes: cart.etaMinutes,
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "view_cart",
    {
      description: "View the current user's cart items, subtotal, and estimated delivery time.",
      inputSchema: {},
    },
    async () => {
      try {
        const cart = await commerceService.viewCart(userId);
        return okResult({
          restaurant_id: cart.restaurantId,
          restaurant_name: cart.restaurantName,
          version: cart.version,
          items: cart.items.map((i) => ({
            dish_id: i.dishId,
            name: i.name,
            quantity: i.quantity,
            unit_price_inr: paiseToInr(i.unitPricePaise),
            line_total_inr: paiseToInr(i.lineTotalPaise),
          })),
          subtotal_inr: paiseToInr(cart.subtotalPaise),
          eta_minutes: cart.etaMinutes,
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "preview_order",
    {
      description:
        "Validate all safety/budget guardrails on the cart and generate a single-use expiring confirmation_id.",
      inputSchema: {},
    },
    async () => {
      try {
        const preview = await commerceService.previewOrder(userId);
        return okResult({
          confirmation_id: preview.confirmationId,
          expires_at: preview.expiresAt,
          restaurant_id: preview.restaurantId,
          restaurant_name: preview.restaurantName,
          total_inr: paiseToInr(preview.totalPaise),
          eta_minutes: preview.etaMinutes,
          requires_high_value_approval: preview.requiresHighValueApproval,
          safety_receipt: preview.safetyReceipt,
          items: preview.items.map((i) => ({
            dish_id: i.dishId,
            name: i.name,
            quantity: i.quantity,
            unit_price_inr: paiseToInr(i.unitPricePaise),
            line_total_inr: paiseToInr(i.lineTotalPaise),
          })),
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "place_order",
    {
      description:
        "Place an order using a valid, unexpired confirmation_id from preview_order. Orders above ₹2,000 require explicit user approval.",
      inputSchema: {
        confirmation_id: z.string().uuid(),
      },
    },
    async (args) => {
      try {
        const order = await commerceService.placeOrder(userId, {
          confirmationId: args.confirmation_id,
        });
        return okResult({
          order_id: order.id,
          status: order.status,
          total_inr: paiseToInr(order.totalPaise),
          eta_minutes: order.etaMinutes,
        });
      } catch (err) {
        if (
          err instanceof GuardrailError &&
          err.guardrailCode === "HIGH_VALUE_APPROVAL_REQUIRED" &&
          server.server.getClientCapabilities()?.elicitation
        ) {
          try {
            const totalPaise = Number(err.details?.totalPaise ?? 0);
            const elicitation = await server.server.elicitInput({
              message: `This order totals ₹${paiseToInr(totalPaise).toFixed(2)}, which is above ₹2,000. Do you approve placing this order?`,
              requestedSchema: {
                type: "object",
                properties: {
                  approve: {
                    type: "boolean",
                    title: "Approve high-value order",
                  },
                },
                required: ["approve"],
              },
            });

            if (
              elicitation.action === "accept" &&
              elicitation.content &&
              elicitation.content.approve === true
            ) {
              const approvedOrder = await commerceService.placeOrder(userId, {
                confirmationId: args.confirmation_id,
                highValueApproved: true,
              });
              return okResult({
                order_id: approvedOrder.id,
                status: approvedOrder.status,
                total_inr: paiseToInr(approvedOrder.totalPaise),
                eta_minutes: approvedOrder.etaMinutes,
              });
            }
          } catch (elicitErr) {
            return errorResult(elicitErr);
          }
        }
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "track_order",
    {
      description: "Track the status and items of an order belonging to the authenticated user.",
      inputSchema: {
        order_id: z.string().uuid(),
      },
    },
    async (args) => {
      try {
        const order = await commerceService.trackOrder(userId, {
          orderId: args.order_id,
        });
        return okResult({
          order_id: order.id,
          restaurant_id: order.restaurantId,
          status: order.status,
          total_inr: paiseToInr(order.totalPaise),
          eta_minutes: order.etaMinutes,
          items: order.items.map((i) => ({
            dish_id: i.dishId,
            name: i.dishNameSnapshot,
            quantity: i.quantity,
            unit_price_inr: paiseToInr(i.unitPricePaise),
          })),
          updated_at: order.updatedAt.toISOString(),
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "cancel_order",
    {
      description: "Cancel an active order belonging to the authenticated user.",
      inputSchema: {
        order_id: z.string().uuid(),
      },
    },
    async (args) => {
      try {
        const order = await commerceService.cancelOrder(userId, {
          orderId: args.order_id,
        });
        return okResult({
          order_id: order.id,
          status: order.status,
          updated_at: order.updatedAt.toISOString(),
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  return server;
}
