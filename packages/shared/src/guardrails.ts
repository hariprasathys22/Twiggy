import { createHash } from "node:crypto";
import {
  HIGH_VALUE_THRESHOLD_PAISE,
  type Diet,
  type DishDietTag,
  type GeoPoint,
  type GuardrailCode,
  type SafetyCheckItem,
} from "./schemas.js";

export interface DishSafetySubject {
  id: string;
  name: string;
  dietTag: DishDietTag | null | undefined;
  allergens: readonly string[] | null | undefined;
  safetyVerified: boolean;
  isAvailable: boolean;
}

export interface ProfileSafetySubject {
  diet: Diet;
  allergens: readonly string[];
}

export interface DishSafetyVerdict {
  safe: boolean;
  code?: GuardrailCode;
  reason?: string;
}

/**
 * Diet compatibility matrix:
 * - veg: only veg or jain dishes
 * - jain: only jain dishes
 * - eggetarian: veg, jain, or egg dishes
 * - nonveg: all dishes
 */
const ALLOWED_DISH_TAGS_BY_DIET: Record<Diet, ReadonlySet<DishDietTag>> = {
  veg: new Set<DishDietTag>(["veg", "jain"]),
  jain: new Set<DishDietTag>(["jain"]),
  eggetarian: new Set<DishDietTag>(["veg", "jain", "egg"]),
  nonveg: new Set<DishDietTag>(["veg", "jain", "egg", "nonveg"]),
};

/**
 * Deterministic safety gate for a single dish against a user's profile.
 * Missing safety metadata fails closed (rejected).
 */
export function evaluateDishSafety(
  dish: DishSafetySubject,
  profile: ProfileSafetySubject
): DishSafetyVerdict {
  if (!dish.safetyVerified || !dish.dietTag || !Array.isArray(dish.allergens)) {
    return {
      safe: false,
      code: "MISSING_SAFETY_DATA",
      reason: `Dish "${dish.name}" is missing verified diet or allergen metadata.`,
    };
  }

  const allowedTags = ALLOWED_DISH_TAGS_BY_DIET[profile.diet];
  if (!allowedTags.has(dish.dietTag)) {
    return {
      safe: false,
      code: "DIET_VIOLATION",
      reason: `Dish "${dish.name}" (${dish.dietTag}) is incompatible with ${profile.diet} diet.`,
    };
  }

  const userAllergens = new Set(profile.allergens.map((a) => a.trim().toLowerCase()));
  const conflictingAllergens = dish.allergens
    .map((a) => a.trim().toLowerCase())
    .filter((a) => userAllergens.has(a));

  if (conflictingAllergens.length > 0) {
    return {
      safe: false,
      code: "ALLERGEN_CONFLICT",
      reason: `Dish "${dish.name}" contains allergen(s): ${conflictingAllergens.join(", ")}.`,
    };
  }

  return { safe: true };
}

/**
 * Canonical SHA-256 hash of a cart's contents and version.
 * Any mutation to restaurant, items, quantities, or version invalidates prior confirmations.
 */
export function computeCartHash(params: {
  userId: string;
  restaurantId: string;
  version: number;
  items: ReadonlyArray<{ dishId: string; quantity: number; unitPricePaise: number }>;
}): string {
  const sortedItems = [...params.items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((item) => `${item.dishId}:${item.quantity}:${item.unitPricePaise}`);

  const payload = `${params.userId}|${params.restaurantId}|v${params.version}|${sortedItems.join(",")}`;
  return createHash("sha256").update(payload).digest("hex");
}

/** Haversine distance in kilometers between two coordinates. */
export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * ETA = longest prep time in cart + distance-based travel time (~3 min/km, min 8 min).
 */
export function computeEtaMinutes(params: {
  maxPrepTimeMinutes: number;
  restaurantLocation: GeoPoint;
  userLocation: GeoPoint;
}): number {
  const distanceKm = haversineKm(params.restaurantLocation, params.userLocation);
  const travelMinutes = Math.max(8, Math.ceil(distanceKm * 3));
  return params.maxPrepTimeMinutes + travelMinutes;
}

export function requiresHighValueApproval(totalPaise: number): boolean {
  return totalPaise > HIGH_VALUE_THRESHOLD_PAISE;
}

export function buildSafetyReceipt(params: {
  dietPassed: boolean;
  allergensPassed: boolean;
  safetyDataPassed: boolean;
  restaurantOpen: boolean;
  totalPaise: number;
  budgetPaise: number;
  etaMinutes: number;
  maxEtaMinutes?: number;
}): SafetyCheckItem[] {
  const budgetPassed = params.totalPaise <= params.budgetPaise;
  const etaPassed =
    params.maxEtaMinutes === undefined || params.etaMinutes <= params.maxEtaMinutes;

  return [
    {
      rule: "safety_data",
      passed: params.safetyDataPassed,
      detail: params.safetyDataPassed
        ? "All dishes have verified diet and allergen metadata"
        : "One or more dishes lack verified safety metadata",
    },
    {
      rule: "diet",
      passed: params.dietPassed,
      detail: params.dietPassed
        ? "All dishes match dietary preference"
        : "Dietary preference violation detected",
    },
    {
      rule: "allergens",
      passed: params.allergensPassed,
      detail: params.allergensPassed
        ? "Zero allergen conflicts"
        : "Allergen conflict detected",
    },
    {
      rule: "restaurant_open",
      passed: params.restaurantOpen,
      detail: params.restaurantOpen ? "Restaurant is currently open" : "Restaurant is closed",
    },
    {
      rule: "budget",
      passed: budgetPassed,
      detail: budgetPassed
        ? `Total ₹${(params.totalPaise / 100).toFixed(2)} is within ₹${(params.budgetPaise / 100).toFixed(2)} budget`
        : `Total ₹${(params.totalPaise / 100).toFixed(2)} exceeds ₹${(params.budgetPaise / 100).toFixed(2)} budget`,
    },
    {
      rule: "eta",
      passed: etaPassed,
      detail: `Estimated delivery in ${params.etaMinutes} min`,
    },
  ];
}
