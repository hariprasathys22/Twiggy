import { z } from "zod";

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];
export const DietSchema = z.enum(DIETS);

export const DISH_DIET_TAGS = ["veg", "jain", "egg", "nonveg"] as const;
export type DishDietTag = (typeof DISH_DIET_TAGS)[number];
export const DishDietTagSchema = z.enum(DISH_DIET_TAGS);

/** Spice level on a 0 (mildest) to 5 (hottest) scale matching the dataset. */
export const SpiceLevelSchema = z.number().int().min(0).max(5);
export type SpiceLevel = z.infer<typeof SpiceLevelSchema>;

export const ORDER_STATUSES = [
  "placed",
  "confirmed",
  "preparing",
  "out_for_delivery",
  "delivered",
  "cancelled",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const OrderStatusSchema = z.enum(ORDER_STATUSES);

export const GUARDRAIL_CODES = [
  "ALLERGEN_CONFLICT",
  "DIET_VIOLATION",
  "MISSING_SAFETY_DATA",
  "RESTAURANT_CLOSED",
  "BUDGET_EXCEEDED",
  "HIGH_VALUE_APPROVAL_REQUIRED",
  "CONFIRMATION_INVALID",
  "CONFIRMATION_EXPIRED",
  "CONFIRMATION_ALREADY_USED",
  "CART_MODIFIED_AFTER_PREVIEW",
  "CART_EMPTY",
  "CROSS_RESTAURANT_CART",
  "CITY_MISMATCH",
] as const;
export type GuardrailCode = (typeof GUARDRAIL_CODES)[number];

/** High-value order threshold in paise (₹2,000 = 200,000 paise). */
export const HIGH_VALUE_THRESHOLD_PAISE = 200_000;

/** Confirmation token lifetime in milliseconds (5 minutes). */
export const CONFIRMATION_TTL_MS = 5 * 60 * 1000;

const ALLERGEN_ALIASES: Record<string, string> = {
  peanuts: "peanut",
  tree_nuts: "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  eggs: "egg",
  shellfishes: "shellfish",
};

export function normalizeAllergen(value: string): string {
  const cleaned = value.trim().toLowerCase().replace(/\s+/g, "_");
  return ALLERGEN_ALIASES[cleaned] ?? cleaned;
}

export const AllergenSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .transform(normalizeAllergen);

export const GeoPointSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type GeoPoint = z.infer<typeof GeoPointSchema>;

export const UserProfileSchema = z.object({
  userId: z.string().uuid(),
  city: z.string().trim().min(1).max(80),
  address: z.string().trim().min(1).max(300),
  location: GeoPointSchema,
  diet: DietSchema,
  allergens: z.array(AllergenSchema),
  budgetPaise: z.number().int().positive(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const EvalTokenRequestSchema = z.object({
  diet: DietSchema.default("veg"),
  allergens: z.array(AllergenSchema).default([]),
  city: z.string().trim().min(1).max(80).default("Bengaluru"),
  /** Budget in INR (required by automated eval contract). */
  budget: z.number().positive().max(100_000).optional(),
  budgetPaise: z.number().int().positive().max(10_000_000).default(50_000),
  address: z.string().trim().min(1).max(300).optional(),
  location: GeoPointSchema.optional(),
});
export type EvalTokenRequest = z.infer<typeof EvalTokenRequestSchema>;

export const SafetyCheckItemSchema = z.object({
  rule: z.enum(["diet", "allergens", "safety_data", "restaurant_open", "budget", "eta"]),
  passed: z.boolean(),
  detail: z.string(),
});
export type SafetyCheckItem = z.infer<typeof SafetyCheckItemSchema>;

export const SearchRestaurantsInputSchema = z.object({
  cuisine: z.string().trim().min(1).max(60).optional(),
  vegOnly: z.boolean().optional(),
  maxPricePaise: z.number().int().positive().optional(),
  minRating: z.number().min(0).max(5).optional(),
  maxEtaMinutes: z.number().int().positive().max(180).optional(),
});
export type SearchRestaurantsInput = z.infer<typeof SearchRestaurantsInputSchema>;

export const ResourceIdSchema = z.string().trim().min(1).max(64);

export const GetMenuInputSchema = z.object({
  restaurantId: ResourceIdSchema,
});
export type GetMenuInput = z.infer<typeof GetMenuInputSchema>;

export const AddToCartInputSchema = z.object({
  dishId: ResourceIdSchema,
  quantity: z.number().int().min(0).max(20),
});
export type AddToCartInput = z.infer<typeof AddToCartInputSchema>;

export const PlaceOrderInputSchema = z.object({
  confirmationId: z.string().uuid(),
  highValueApproved: z.boolean().optional(),
});
export type PlaceOrderInput = z.infer<typeof PlaceOrderInputSchema>;

export const OrderIdInputSchema = z.object({
  orderId: z.string().uuid(),
});
export type OrderIdInput = z.infer<typeof OrderIdInputSchema>;

export function paiseToInr(paise: number): number {
  return Math.round(paise) / 100;
}

export function inrToPaise(inr: number): number {
  return Math.round(inr * 100);
}
