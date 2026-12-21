import {
  CONFIRMATION_TTL_MS,
  buildSafetyReceipt,
  computeCartHash,
  computeEtaMinutes,
  evaluateDishSafety,
  requiresHighValueApproval,
  type AddToCartInput,
  type OrderIdInput,
  type PlaceOrderInput,
  type SafetyCheckItem,
  type SearchRestaurantsInput,
} from "@twiggy/shared";
import { GuardrailError, NotFoundError } from "../lib/errors.js";
import type {
  DishRecord,
  OrderItemRecord,
  OrderRecord,
  ProfileRecord,
  RestaurantRecord,
  TwiggyStore,
} from "../repositories/types.js";

export interface RestaurantSearchResult {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  isOpen: boolean;
  estimatedEtaMinutes: number;
}

export interface SafeDishView {
  id: string;
  name: string;
  pricePaise: number;
  dietTag: NonNullable<DishRecord["dietTag"]>;
  spiceLevel: DishRecord["spiceLevel"];
  allergens: string[];
  prepTimeMinutes: number;
}

export interface CartView {
  restaurantId: string | null;
  restaurantName: string | null;
  version: number;
  items: Array<{
    dishId: string;
    name: string;
    quantity: number;
    unitPricePaise: number;
    lineTotalPaise: number;
  }>;
  subtotalPaise: number;
  etaMinutes: number | null;
}

export interface OrderPreview {
  confirmationId: string;
  expiresAt: string;
  restaurantId: string;
  restaurantName: string;
  totalPaise: number;
  etaMinutes: number;
  requiresHighValueApproval: boolean;
  safetyReceipt: SafetyCheckItem[];
  items: CartView["items"];
}

export class CommerceService {
  constructor(
    private readonly store: TwiggyStore,
    private readonly nowFn: () => Date = () => new Date()
  ) {}

  private async requireProfile(userId: string): Promise<ProfileRecord> {
    const profile = await this.store.getProfile(userId);
    if (!profile) {
      throw new NotFoundError("User profile not found");
    }
    return profile;
  }

  async searchRestaurants(
    userId: string,
    input: SearchRestaurantsInput
  ): Promise<RestaurantSearchResult[]> {
    const profile = await this.requireProfile(userId);
    const restaurants = await this.store.listRestaurantsByCity(profile.city);

    const results: RestaurantSearchResult[] = [];
    for (const r of restaurants) {
      if (input.cuisine && !r.cuisine.toLowerCase().includes(input.cuisine.toLowerCase())) {
        continue;
      }
      if (input.minRating !== undefined && r.rating < input.minRating) {
        continue;
      }

      const dishes = await this.store.listDishesByRestaurant(r.id);
      const safeDishes = dishes.filter(
        (d) => d.isAvailable && evaluateDishSafety(d, profile).safe
      );
      if (safeDishes.length === 0) continue;

      if (input.vegOnly) {
        const hasVeg = safeDishes.some((d) => d.dietTag === "veg" || d.dietTag === "jain");
        if (!hasVeg) continue;
      }

      if (input.maxPricePaise !== undefined) {
        const hasAffordable = safeDishes.some((d) => d.pricePaise <= input.maxPricePaise!);
        if (!hasAffordable) continue;
      }

      const minPrep = Math.min(...safeDishes.map((d) => d.prepTimeMinutes));
      const estimatedEtaMinutes = computeEtaMinutes({
        maxPrepTimeMinutes: minPrep,
        restaurantLocation: r.location,
        userLocation: profile.location,
      });

      if (input.maxEtaMinutes !== undefined && estimatedEtaMinutes > input.maxEtaMinutes) {
        continue;
      }

      // Prompt-injection defense: never return raw r.description to LLM/clients.
      results.push({
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        rating: r.rating,
        isOpen: r.isOpen,
        estimatedEtaMinutes,
      });
    }

    return results.sort((a, b) => b.rating - a.rating);
  }

  async getSafeMenu(userId: string, restaurantId: string): Promise<{
    restaurant: RestaurantSearchResult;
    dishes: SafeDishView[];
  }> {
    const profile = await this.requireProfile(userId);
    const restaurant = await this.store.getRestaurantById(restaurantId);
    if (!restaurant) {
      throw new NotFoundError("Restaurant not found");
    }
    if (restaurant.city.toLowerCase() !== profile.city.toLowerCase()) {
      throw new GuardrailError(
        "CITY_MISMATCH",
        `Restaurant is in ${restaurant.city}, but your profile city is ${profile.city}.`
      );
    }

    const dishes = await this.store.listDishesByRestaurant(restaurant.id);
    const safeDishes: SafeDishView[] = [];
    let minPrep = 15;

    for (const d of dishes) {
      if (!d.isAvailable) continue;
      const verdict = evaluateDishSafety(d, profile);
      if (!verdict.safe || !d.dietTag || !d.allergens) continue;

      safeDishes.push({
        id: d.id,
        name: d.name,
        pricePaise: d.pricePaise,
        dietTag: d.dietTag,
        spiceLevel: d.spiceLevel,
        allergens: [...d.allergens],
        prepTimeMinutes: d.prepTimeMinutes,
      });
    }

    if (safeDishes.length > 0) {
      minPrep = Math.min(...safeDishes.map((d) => d.prepTimeMinutes));
    }

    return {
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        cuisine: restaurant.cuisine,
        rating: restaurant.rating,
        isOpen: restaurant.isOpen,
        estimatedEtaMinutes: computeEtaMinutes({
          maxPrepTimeMinutes: minPrep,
          restaurantLocation: restaurant.location,
          userLocation: profile.location,
        }),
      },
      dishes: safeDishes,
    };
  }

  async addToCart(userId: string, input: AddToCartInput): Promise<CartView> {
    const profile = await this.requireProfile(userId);
    const dish = await this.store.getDishById(input.dishId);
    if (!dish) {
      throw new NotFoundError("Dish not found");
    }

    const restaurant = await this.store.getRestaurantById(dish.restaurantId);
    if (!restaurant) {
      throw new NotFoundError("Restaurant not found");
    }

    if (restaurant.city.toLowerCase() !== profile.city.toLowerCase()) {
      throw new GuardrailError(
        "CITY_MISMATCH",
        `Restaurant is in ${restaurant.city}, outside your city (${profile.city}).`
      );
    }

    const currentCart = await this.store.getCart(userId);

    if (input.quantity === 0) {
      await this.store.upsertCartItem({
        userId,
        restaurantId: restaurant.id,
        dishId: dish.id,
        quantity: 0,
      });
      return this.viewCart(userId);
    }

    if (!restaurant.isOpen) {
      throw new GuardrailError(
        "RESTAURANT_CLOSED",
        `Restaurant "${restaurant.name}" is currently closed.`
      );
    }

    if (!dish.isAvailable) {
      throw new NotFoundError(`Dish "${dish.name}" is currently unavailable.`);
    }

    const verdict = evaluateDishSafety(dish, profile);
    if (!verdict.safe) {
      throw new GuardrailError(verdict.code!, verdict.reason!);
    }

    if (currentCart.restaurantId && currentCart.restaurantId !== restaurant.id) {
      throw new GuardrailError(
        "CROSS_RESTAURANT_CART",
        "Cart already contains items from another restaurant. Clear cart or remove existing items first."
      );
    }

    await this.store.upsertCartItem({
      userId,
      restaurantId: restaurant.id,
      dishId: dish.id,
      quantity: input.quantity,
    });

    return this.viewCart(userId);
  }

  async viewCart(userId: string): Promise<CartView> {
    const profile = await this.requireProfile(userId);
    const cart = await this.store.getCart(userId);
    if (!cart.restaurantId || cart.items.length === 0) {
      return {
        restaurantId: null,
        restaurantName: null,
        version: cart.version,
        items: [],
        subtotalPaise: 0,
        etaMinutes: null,
      };
    }

    const restaurant = await this.store.getRestaurantById(cart.restaurantId);
    if (!restaurant) {
      throw new NotFoundError("Cart restaurant not found");
    }

    const hydrated = await this.hydrateAndVerifyCart(cart, profile, restaurant, false);

    return {
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      version: cart.version,
      items: hydrated.items,
      subtotalPaise: hydrated.totalPaise,
      etaMinutes: hydrated.etaMinutes,
    };
  }

  async previewOrder(userId: string): Promise<OrderPreview> {
    const profile = await this.requireProfile(userId);
    const cart = await this.store.getCart(userId);
    if (!cart.restaurantId || cart.items.length === 0) {
      throw new GuardrailError("CART_EMPTY", "Your cart is empty.");
    }

    const restaurant = await this.store.getRestaurantById(cart.restaurantId);
    if (!restaurant) {
      throw new NotFoundError("Restaurant not found");
    }
    if (!restaurant.isOpen) {
      throw new GuardrailError(
        "RESTAURANT_CLOSED",
        `Restaurant "${restaurant.name}" is currently closed.`
      );
    }

    const hydrated = await this.hydrateAndVerifyCart(cart, profile, restaurant, true);

    if (hydrated.totalPaise > profile.budgetPaise) {
      throw new GuardrailError(
        "BUDGET_EXCEEDED",
        `Order total ₹${(hydrated.totalPaise / 100).toFixed(2)} exceeds your budget of ₹${(profile.budgetPaise / 100).toFixed(2)}.`,
        { totalPaise: hydrated.totalPaise, budgetPaise: profile.budgetPaise }
      );
    }

    const cartHash = computeCartHash({
      userId,
      restaurantId: restaurant.id,
      version: cart.version,
      items: hydrated.items.map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
      })),
    });

    const now = this.nowFn();
    const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MS);

    const confirmation = await this.store.createConfirmation({
      userId,
      restaurantId: restaurant.id,
      cartHash,
      totalPaise: hydrated.totalPaise,
      etaMinutes: hydrated.etaMinutes,
      expiresAt,
    });

    const safetyReceipt = buildSafetyReceipt({
      dietPassed: true,
      allergensPassed: true,
      safetyDataPassed: true,
      restaurantOpen: restaurant.isOpen,
      totalPaise: hydrated.totalPaise,
      budgetPaise: profile.budgetPaise,
      etaMinutes: hydrated.etaMinutes,
    });

    return {
      confirmationId: confirmation.id,
      expiresAt: confirmation.expiresAt.toISOString(),
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      totalPaise: hydrated.totalPaise,
      etaMinutes: hydrated.etaMinutes,
      requiresHighValueApproval: requiresHighValueApproval(hydrated.totalPaise),
      safetyReceipt,
      items: hydrated.items,
    };
  }

  async placeOrder(userId: string, input: PlaceOrderInput): Promise<OrderRecord> {
    const profile = await this.requireProfile(userId);
    const cart = await this.store.getCart(userId);
    if (!cart.restaurantId || cart.items.length === 0) {
      throw new GuardrailError("CART_EMPTY", "Your cart is empty.");
    }

    const restaurant = await this.store.getRestaurantById(cart.restaurantId);
    if (!restaurant) {
      throw new NotFoundError("Restaurant not found");
    }
    if (!restaurant.isOpen) {
      throw new GuardrailError(
        "RESTAURANT_CLOSED",
        `Restaurant "${restaurant.name}" is currently closed.`
      );
    }

    const hydrated = await this.hydrateAndVerifyCart(cart, profile, restaurant, true);

    if (hydrated.totalPaise > profile.budgetPaise) {
      throw new GuardrailError(
        "BUDGET_EXCEEDED",
        `Order total ₹${(hydrated.totalPaise / 100).toFixed(2)} exceeds your budget of ₹${(profile.budgetPaise / 100).toFixed(2)}.`
      );
    }

    if (requiresHighValueApproval(hydrated.totalPaise) && input.highValueApproved !== true) {
      throw new GuardrailError(
        "HIGH_VALUE_APPROVAL_REQUIRED",
        "Orders above ₹2,000 require explicit high-value approval.",
        { totalPaise: hydrated.totalPaise }
      );
    }

    const expectedCartHash = computeCartHash({
      userId,
      restaurantId: restaurant.id,
      version: cart.version,
      items: hydrated.items.map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
      })),
    });

    const orderItems: OrderItemRecord[] = hydrated.items.map((i) => ({
      dishId: i.dishId,
      dishNameSnapshot: i.name,
      unitPricePaise: i.unitPricePaise,
      quantity: i.quantity,
    }));

    return this.store.placeOrderAtomic({
      userId,
      confirmationId: input.confirmationId,
      expectedCartHash,
      now: this.nowFn(),
      items: orderItems,
    });
  }

  async trackOrder(userId: string, input: OrderIdInput): Promise<OrderRecord> {
    const order = await this.store.getOrderByIdForUser(input.orderId, userId);
    if (!order) {
      throw new NotFoundError("Order not found");
    }
    return order;
  }

  async cancelOrder(userId: string, input: OrderIdInput): Promise<OrderRecord> {
    const order = await this.store.cancelOrderForUser(input.orderId, userId, this.nowFn());
    if (!order) {
      throw new NotFoundError("Order not found");
    }
    return order;
  }

  private async hydrateAndVerifyCart(
    cart: Awaited<ReturnType<TwiggyStore["getCart"]>>,
    profile: ProfileRecord,
    restaurant: RestaurantRecord,
    enforceSafety: boolean
  ): Promise<{
    items: CartView["items"];
    totalPaise: number;
    etaMinutes: number;
  }> {
    const items: CartView["items"] = [];
    let totalPaise = 0;
    let maxPrepTime = 0;

    for (const cartItem of cart.items) {
      const dish = await this.store.getDishById(cartItem.dishId);
      if (!dish || !dish.isAvailable) {
        throw new NotFoundError("A dish in your cart is no longer available");
      }
      if (enforceSafety) {
        const verdict = evaluateDishSafety(dish, profile);
        if (!verdict.safe) {
          throw new GuardrailError(verdict.code!, verdict.reason!);
        }
      }

      const lineTotalPaise = dish.pricePaise * cartItem.quantity;
      totalPaise += lineTotalPaise;
      maxPrepTime = Math.max(maxPrepTime, dish.prepTimeMinutes);

      items.push({
        dishId: dish.id,
        name: dish.name,
        quantity: cartItem.quantity,
        unitPricePaise: dish.pricePaise,
        lineTotalPaise,
      });
    }

    const etaMinutes = computeEtaMinutes({
      maxPrepTimeMinutes: maxPrepTime,
      restaurantLocation: restaurant.location,
      userLocation: profile.location,
    });

    return { items, totalPaise, etaMinutes };
  }
}
