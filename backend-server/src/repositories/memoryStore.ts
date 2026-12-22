import { randomUUID } from "node:crypto";
import { ConflictError, GuardrailError } from "../lib/errors.js";
import type {
  ApiTokenRecord,
  CartRecord,
  ConfirmationRecord,
  DishRecord,
  OrderItemRecord,
  OrderRecord,
  ProfileRecord,
  RestaurantRecord,
  TwiggyStore,
  UserRecord,
} from "./types.js";

/**
 * Deterministic, transactional in-memory store for fast unit & integration testing.
 */
export class MemoryStore implements TwiggyStore {
  private users = new Map<string, UserRecord>();
  private usersByEmail = new Map<string, UserRecord>();
  private profiles = new Map<string, ProfileRecord>();
  private tokensByHash = new Map<string, ApiTokenRecord>();
  private restaurants = new Map<string, RestaurantRecord>();
  private dishes = new Map<string, DishRecord>();
  private carts = new Map<string, CartRecord>();
  private confirmations = new Map<string, ConfirmationRecord>();
  private orders = new Map<string, OrderRecord>();

  seedRestaurant(restaurant: RestaurantRecord): void {
    this.restaurants.set(restaurant.id, { ...restaurant });
  }

  seedDish(dish: DishRecord): void {
    this.dishes.set(dish.id, {
      ...dish,
      allergens: dish.allergens ? [...dish.allergens] : null,
    });
  }

  async createUserWithProfile(input: {
    email: string;
    passwordHash: string;
    profile: Omit<ProfileRecord, "userId" | "updatedAt">;
  }): Promise<{ user: UserRecord; profile: ProfileRecord }> {
    const normalizedEmail = input.email.trim().toLowerCase();
    if (this.usersByEmail.has(normalizedEmail)) {
      throw new ConflictError("Email is already registered");
    }

    const now = new Date();
    const user: UserRecord = {
      id: randomUUID(),
      email: normalizedEmail,
      passwordHash: input.passwordHash,
      createdAt: now,
    };
    const profile: ProfileRecord = {
      ...input.profile,
      allergens: [...input.profile.allergens],
      userId: user.id,
      updatedAt: now,
    };

    this.users.set(user.id, user);
    this.usersByEmail.set(normalizedEmail, user);
    this.profiles.set(user.id, profile);
    return { user, profile };
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    return this.usersByEmail.get(email.trim().toLowerCase()) ?? null;
  }

  async getProfile(userId: string): Promise<ProfileRecord | null> {
    return this.profiles.get(userId) ?? null;
  }

  async createApiToken(input: {
    userId: string;
    tokenHash: string;
    label: string;
    expiresAt: Date;
  }): Promise<ApiTokenRecord> {
    const record: ApiTokenRecord = {
      id: randomUUID(),
      userId: input.userId,
      tokenHash: input.tokenHash,
      label: input.label,
      expiresAt: input.expiresAt,
      revokedAt: null,
    };
    this.tokensByHash.set(input.tokenHash, record);
    return record;
  }

  async findActiveTokenByHash(tokenHash: string, now: Date): Promise<ApiTokenRecord | null> {
    const record = this.tokensByHash.get(tokenHash);
    if (!record) return null;
    if (record.revokedAt !== null) return null;
    if (record.expiresAt.getTime() <= now.getTime()) return null;
    return record;
  }

  async listRestaurantsByCity(city: string): Promise<RestaurantRecord[]> {
    const target = city.trim().toLowerCase();
    return [...this.restaurants.values()].filter((r) => r.city.toLowerCase() === target);
  }

  async getRestaurantById(id: string): Promise<RestaurantRecord | null> {
    return this.restaurants.get(id) ?? null;
  }

  async listDishesByRestaurant(restaurantId: string): Promise<DishRecord[]> {
    return [...this.dishes.values()].filter((d) => d.restaurantId === restaurantId);
  }

  async getDishById(id: string): Promise<DishRecord | null> {
    return this.dishes.get(id) ?? null;
  }

  async getCart(userId: string): Promise<CartRecord> {
    const existing = this.carts.get(userId);
    if (!existing) {
      return { userId, restaurantId: null, version: 1, items: [] };
    }
    return {
      ...existing,
      items: existing.items.map((i) => ({ ...i })),
    };
  }

  async upsertCartItem(input: {
    userId: string;
    restaurantId: string;
    dishId: string;
    quantity: number;
  }): Promise<CartRecord> {
    const cart = await this.getCart(input.userId);
    const items = [...cart.items];

    if (input.quantity === 0) {
      const nextItems = items.filter((i) => i.dishId !== input.dishId);
      const next: CartRecord = {
        userId: input.userId,
        restaurantId: nextItems.length === 0 ? null : cart.restaurantId,
        version: cart.version + 1,
        items: nextItems,
      };
      this.carts.set(input.userId, next);
      return next;
    }

    const idx = items.findIndex((i) => i.dishId === input.dishId);
    if (idx >= 0) {
      items[idx] = { dishId: input.dishId, quantity: input.quantity };
    } else {
      items.push({ dishId: input.dishId, quantity: input.quantity });
    }

    const next: CartRecord = {
      userId: input.userId,
      restaurantId: input.restaurantId,
      version: cart.version + 1,
      items,
    };
    this.carts.set(input.userId, next);
    return next;
  }

  async clearCart(userId: string): Promise<CartRecord> {
    const current = await this.getCart(userId);
    const cleared: CartRecord = {
      userId,
      restaurantId: null,
      version: current.version + 1,
      items: [],
    };
    this.carts.set(userId, cleared);
    return cleared;
  }

  async createConfirmation(input: {
    userId: string;
    restaurantId: string;
    cartHash: string;
    totalPaise: number;
    etaMinutes: number;
    expiresAt: Date;
  }): Promise<ConfirmationRecord> {
    const record: ConfirmationRecord = {
      id: randomUUID(),
      ...input,
      usedAt: null,
    };
    this.confirmations.set(record.id, record);
    return record;
  }

  async placeOrderAtomic(input: {
    userId: string;
    confirmationId: string;
    expectedCartHash: string;
    now: Date;
    items: OrderItemRecord[];
  }): Promise<OrderRecord> {
    const conf = this.confirmations.get(input.confirmationId);
    if (!conf || conf.userId !== input.userId) {
      throw new GuardrailError("CONFIRMATION_INVALID", "Confirmation ID is invalid.");
    }
    if (conf.usedAt !== null) {
      throw new GuardrailError("CONFIRMATION_ALREADY_USED", "Confirmation ID has already been used.");
    }
    if (conf.expiresAt.getTime() <= input.now.getTime()) {
      throw new GuardrailError("CONFIRMATION_EXPIRED", "Confirmation ID has expired. Please preview again.");
    }
    if (conf.cartHash !== input.expectedCartHash) {
      throw new GuardrailError(
        "CART_MODIFIED_AFTER_PREVIEW",
        "Cart changed after preview. Please preview order again."
      );
    }

    conf.usedAt = input.now;

    const order: OrderRecord = {
      id: randomUUID(),
      userId: input.userId,
      restaurantId: conf.restaurantId,
      confirmationId: conf.id,
      status: "placed",
      totalPaise: conf.totalPaise,
      etaMinutes: conf.etaMinutes,
      items: input.items.map((i) => ({ ...i })),
      createdAt: input.now,
      updatedAt: input.now,
    };
    this.orders.set(order.id, order);

    await this.clearCart(input.userId);
    return order;
  }

  async getOrderByIdForUser(orderId: string, userId: string): Promise<OrderRecord | null> {
    const order = this.orders.get(orderId);
    if (!order || order.userId !== userId) return null;
    return { ...order, items: order.items.map((i) => ({ ...i })) };
  }

  async cancelOrderForUser(
    orderId: string,
    userId: string,
    now: Date
  ): Promise<OrderRecord | null> {
    const order = this.orders.get(orderId);
    if (!order || order.userId !== userId) return null;
    if (order.status === "delivered" || order.status === "cancelled") {
      throw new ConflictError(`Order cannot be cancelled in status "${order.status}".`);
    }
    order.status = "cancelled";
    order.updatedAt = now;
    return { ...order, items: order.items.map((i) => ({ ...i })) };
  }

  async listActiveOrders(): Promise<OrderRecord[]> {
    return [...this.orders.values()]
      .filter((o) => o.status !== "delivered" && o.status !== "cancelled")
      .map((o) => ({ ...o, items: o.items.map((i) => ({ ...i })) }));
  }

  async updateOrderStatus(
    orderId: string,
    status: OrderRecord["status"],
    now: Date
  ): Promise<OrderRecord | null> {
    const order = this.orders.get(orderId);
    if (!order) return null;
    order.status = status;
    order.updatedAt = now;
    return { ...order, items: order.items.map((i) => ({ ...i })) };
  }
}
