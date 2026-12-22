import type { Pool, PoolClient } from "pg";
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
 * Parameterized Postgres store with row-level locking on order placement.
 */
export class PostgresStore implements TwiggyStore {
  constructor(private readonly pool: Pool) {}

  private async withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async createUserWithProfile(input: {
    email: string;
    passwordHash: string;
    profile: Omit<ProfileRecord, "userId" | "updatedAt">;
  }): Promise<{ user: UserRecord; profile: ProfileRecord }> {
    const email = input.email.trim().toLowerCase();
    return this.withTransaction(async (client) => {
      const existing = await client.query<{ id: string }>(
        "SELECT id FROM users WHERE email = $1",
        [email]
      );
      if (existing.rowCount && existing.rowCount > 0) {
        throw new ConflictError("Email is already registered");
      }

      const userRes = await client.query<{ id: string; email: string; password_hash: string; created_at: Date }>(
        "INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email, password_hash, created_at",
        [email, input.passwordHash]
      );
      const u = userRes.rows[0]!;

      const profRes = await client.query<{
        user_id: string;
        city: string;
        address: string;
        lat: number;
        lng: number;
        diet: ProfileRecord["diet"];
        allergens: string[];
        budget_paise: number;
        updated_at: Date;
      }>(
        `INSERT INTO profiles (user_id, city, address, lat, lng, diet, allergens, budget_paise)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING user_id, city, address, lat, lng, diet, allergens, budget_paise, updated_at`,
        [
          u.id,
          input.profile.city,
          input.profile.address,
          input.profile.location.lat,
          input.profile.location.lng,
          input.profile.diet,
          input.profile.allergens,
          input.profile.budgetPaise,
        ]
      );
      const p = profRes.rows[0]!;

      return {
        user: {
          id: u.id,
          email: u.email,
          passwordHash: u.password_hash,
          createdAt: u.created_at,
        },
        profile: {
          userId: p.user_id,
          city: p.city,
          address: p.address,
          location: { lat: p.lat, lng: p.lng },
          diet: p.diet,
          allergens: p.allergens,
          budgetPaise: p.budget_paise,
          updatedAt: p.updated_at,
        },
      };
    });
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const res = await this.pool.query<{
      id: string;
      email: string;
      password_hash: string;
      created_at: Date;
    }>("SELECT id, email, password_hash, created_at FROM users WHERE email = $1", [
      email.trim().toLowerCase(),
    ]);
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      passwordHash: row.password_hash,
      createdAt: row.created_at,
    };
  }

  async getProfile(userId: string): Promise<ProfileRecord | null> {
    const res = await this.pool.query<{
      user_id: string;
      city: string;
      address: string;
      lat: number;
      lng: number;
      diet: ProfileRecord["diet"];
      allergens: string[];
      budget_paise: number;
      updated_at: Date;
    }>(
      "SELECT user_id, city, address, lat, lng, diet, allergens, budget_paise, updated_at FROM profiles WHERE user_id = $1",
      [userId]
    );
    const p = res.rows[0];
    if (!p) return null;
    return {
      userId: p.user_id,
      city: p.city,
      address: p.address,
      location: { lat: p.lat, lng: p.lng },
      diet: p.diet,
      allergens: p.allergens,
      budgetPaise: p.budget_paise,
      updatedAt: p.updated_at,
    };
  }

  async createApiToken(input: {
    userId: string;
    tokenHash: string;
    label: string;
    expiresAt: Date;
  }): Promise<ApiTokenRecord> {
    const res = await this.pool.query<{
      id: string;
      user_id: string;
      token_hash: string;
      label: string;
      expires_at: Date;
      revoked_at: Date | null;
    }>(
      `INSERT INTO api_tokens (user_id, token_hash, label, expires_at)
       VALUES ($1, $2, $3, $4)
       RETURNING id, user_id, token_hash, label, expires_at, revoked_at`,
      [input.userId, input.tokenHash, input.label, input.expiresAt]
    );
    const r = res.rows[0]!;
    return {
      id: r.id,
      userId: r.user_id,
      tokenHash: r.token_hash,
      label: r.label,
      expiresAt: r.expires_at,
      revokedAt: r.revoked_at,
    };
  }

  async findActiveTokenByHash(tokenHash: string, now: Date): Promise<ApiTokenRecord | null> {
    const res = await this.pool.query<{
      id: string;
      user_id: string;
      token_hash: string;
      label: string;
      expires_at: Date;
      revoked_at: Date | null;
    }>(
      `SELECT id, user_id, token_hash, label, expires_at, revoked_at
       FROM api_tokens
       WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > $2`,
      [tokenHash, now]
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: r.id,
      userId: r.user_id,
      tokenHash: r.token_hash,
      label: r.label,
      expiresAt: r.expires_at,
      revokedAt: r.revoked_at,
    };
  }

  async listRestaurantsByCity(city: string): Promise<RestaurantRecord[]> {
    const res = await this.pool.query<{
      id: string;
      name: string;
      city: string;
      cuisine: string;
      lat: number;
      lng: number;
      rating: string;
      is_open: boolean;
      description: string;
    }>(
      `SELECT id, name, city, cuisine, lat, lng, rating, is_open, description
       FROM restaurants
       WHERE LOWER(city) = LOWER($1)`,
      [city.trim()]
    );
    return res.rows.map((r) => ({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      location: { lat: r.lat, lng: r.lng },
      rating: Number(r.rating),
      isOpen: r.is_open,
      description: r.description,
    }));
  }

  async getRestaurantById(id: string): Promise<RestaurantRecord | null> {
    const res = await this.pool.query<{
      id: string;
      name: string;
      city: string;
      cuisine: string;
      lat: number;
      lng: number;
      rating: string;
      is_open: boolean;
      description: string;
    }>(
      "SELECT id, name, city, cuisine, lat, lng, rating, is_open, description FROM restaurants WHERE id = $1",
      [id]
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      location: { lat: r.lat, lng: r.lng },
      rating: Number(r.rating),
      isOpen: r.is_open,
      description: r.description,
    };
  }

  async listDishesByRestaurant(restaurantId: string): Promise<DishRecord[]> {
    const res = await this.pool.query<{
      id: string;
      restaurant_id: string;
      name: string;
      price_paise: number;
      diet_tag: DishRecord["dietTag"];
      spice_level: DishRecord["spiceLevel"];
      allergens: string[] | null;
      safety_verified: boolean;
      prep_time_minutes: number;
      is_available: boolean;
    }>(
      `SELECT id, restaurant_id, name, price_paise, diet_tag, spice_level, allergens, safety_verified, prep_time_minutes, is_available
       FROM dishes
       WHERE restaurant_id = $1`,
      [restaurantId]
    );
    return res.rows.map((d) => ({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      pricePaise: d.price_paise,
      dietTag: d.diet_tag,
      spiceLevel: d.spice_level,
      allergens: d.allergens,
      safetyVerified: d.safety_verified,
      prepTimeMinutes: d.prep_time_minutes,
      isAvailable: d.is_available,
    }));
  }

  async getDishById(id: string): Promise<DishRecord | null> {
    const res = await this.pool.query<{
      id: string;
      restaurant_id: string;
      name: string;
      price_paise: number;
      diet_tag: DishRecord["dietTag"];
      spice_level: DishRecord["spiceLevel"];
      allergens: string[] | null;
      safety_verified: boolean;
      prep_time_minutes: number;
      is_available: boolean;
    }>(
      `SELECT id, restaurant_id, name, price_paise, diet_tag, spice_level, allergens, safety_verified, prep_time_minutes, is_available
       FROM dishes
       WHERE id = $1`,
      [id]
    );
    const d = res.rows[0];
    if (!d) return null;
    return {
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      pricePaise: d.price_paise,
      dietTag: d.diet_tag,
      spiceLevel: d.spice_level,
      allergens: d.allergens,
      safetyVerified: d.safety_verified,
      prepTimeMinutes: d.prep_time_minutes,
      isAvailable: d.is_available,
    };
  }

  async getCart(userId: string): Promise<CartRecord> {
    const cartRes = await this.pool.query<{ restaurant_id: string | null; version: number }>(
      "SELECT restaurant_id, version FROM carts WHERE user_id = $1",
      [userId]
    );
    if (cartRes.rowCount === 0) {
      return { userId, restaurantId: null, version: 1, items: [] };
    }
    const itemsRes = await this.pool.query<{ dish_id: string; quantity: number }>(
      "SELECT dish_id, quantity FROM cart_items WHERE user_id = $1 ORDER BY dish_id ASC",
      [userId]
    );
    return {
      userId,
      restaurantId: cartRes.rows[0]!.restaurant_id,
      version: cartRes.rows[0]!.version,
      items: itemsRes.rows.map((i) => ({ dishId: i.dish_id, quantity: i.quantity })),
    };
  }

  async upsertCartItem(input: {
    userId: string;
    restaurantId: string;
    dishId: string;
    quantity: number;
  }): Promise<CartRecord> {
    return this.withTransaction(async (client) => {
      await client.query(
        `INSERT INTO carts (user_id, restaurant_id, version)
         VALUES ($1, $2, 1)
         ON CONFLICT (user_id) DO NOTHING`,
        [input.userId, input.quantity > 0 ? input.restaurantId : null]
      );

      if (input.quantity === 0) {
        await client.query("DELETE FROM cart_items WHERE user_id = $1 AND dish_id = $2", [
          input.userId,
          input.dishId,
        ]);
      } else {
        await client.query(
          `INSERT INTO cart_items (user_id, dish_id, quantity)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id, dish_id) DO UPDATE SET quantity = EXCLUDED.quantity`,
          [input.userId, input.dishId, input.quantity]
        );
      }

      const remaining = await client.query<{ dish_id: string; quantity: number }>(
        "SELECT dish_id, quantity FROM cart_items WHERE user_id = $1 ORDER BY dish_id ASC",
        [input.userId]
      );

      const nextRestaurantId = remaining.rowCount && remaining.rowCount > 0 ? input.restaurantId : null;
      const cartUpd = await client.query<{ version: number }>(
        `UPDATE carts
         SET restaurant_id = $2, version = version + 1, updated_at = now()
         WHERE user_id = $1
         RETURNING version`,
        [input.userId, nextRestaurantId]
      );

      return {
        userId: input.userId,
        restaurantId: nextRestaurantId,
        version: cartUpd.rows[0]!.version,
        items: remaining.rows.map((i) => ({ dishId: i.dish_id, quantity: i.quantity })),
      };
    });
  }

  async clearCart(userId: string): Promise<CartRecord> {
    return this.withTransaction(async (client) => {
      await client.query("DELETE FROM cart_items WHERE user_id = $1", [userId]);
      const upd = await client.query<{ version: number }>(
        `UPDATE carts SET restaurant_id = NULL, version = version + 1, updated_at = now()
         WHERE user_id = $1 RETURNING version`,
        [userId]
      );
      return {
        userId,
        restaurantId: null,
        version: upd.rows[0]?.version ?? 1,
        items: [],
      };
    });
  }

  async createConfirmation(input: {
    userId: string;
    restaurantId: string;
    cartHash: string;
    totalPaise: number;
    etaMinutes: number;
    expiresAt: Date;
  }): Promise<ConfirmationRecord> {
    const res = await this.pool.query<{
      id: string;
      user_id: string;
      restaurant_id: string;
      cart_hash: string;
      total_paise: number;
      eta_minutes: number;
      expires_at: Date;
      used_at: Date | null;
    }>(
      `INSERT INTO confirmations (user_id, restaurant_id, cart_hash, total_paise, eta_minutes, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, user_id, restaurant_id, cart_hash, total_paise, eta_minutes, expires_at, used_at`,
      [
        input.userId,
        input.restaurantId,
        input.cartHash,
        input.totalPaise,
        input.etaMinutes,
        input.expiresAt,
      ]
    );
    const c = res.rows[0]!;
    return {
      id: c.id,
      userId: c.user_id,
      restaurantId: c.restaurant_id,
      cartHash: c.cart_hash,
      totalPaise: c.total_paise,
      etaMinutes: c.eta_minutes,
      expiresAt: c.expires_at,
      usedAt: c.used_at,
    };
  }

  async placeOrderAtomic(input: {
    userId: string;
    confirmationId: string;
    expectedCartHash: string;
    now: Date;
    items: OrderItemRecord[];
  }): Promise<OrderRecord> {
    return this.withTransaction(async (client) => {
      const confRes = await client.query<{
        id: string;
        user_id: string;
        restaurant_id: string;
        cart_hash: string;
        total_paise: number;
        eta_minutes: number;
        expires_at: Date;
        used_at: Date | null;
      }>(
        `SELECT id, user_id, restaurant_id, cart_hash, total_paise, eta_minutes, expires_at, used_at
         FROM confirmations
         WHERE id = $1 AND user_id = $2
         FOR UPDATE`,
        [input.confirmationId, input.userId]
      );

      const conf = confRes.rows[0];
      if (!conf) {
        throw new GuardrailError("CONFIRMATION_INVALID", "Confirmation ID is invalid.");
      }
      if (conf.used_at !== null) {
        throw new GuardrailError("CONFIRMATION_ALREADY_USED", "Confirmation ID has already been used.");
      }
      if (conf.expires_at.getTime() <= input.now.getTime()) {
        throw new GuardrailError("CONFIRMATION_EXPIRED", "Confirmation ID has expired. Please preview again.");
      }
      if (conf.cart_hash !== input.expectedCartHash) {
        throw new GuardrailError(
          "CART_MODIFIED_AFTER_PREVIEW",
          "Cart changed after preview. Please preview order again."
        );
      }

      await client.query("UPDATE confirmations SET used_at = $2 WHERE id = $1", [
        conf.id,
        input.now,
      ]);

      const orderRes = await client.query<{
        id: string;
        created_at: Date;
        updated_at: Date;
      }>(
        `INSERT INTO orders (user_id, restaurant_id, confirmation_id, status, total_paise, eta_minutes)
         VALUES ($1, $2, $3, 'placed', $4, $5)
         RETURNING id, created_at, updated_at`,
        [input.userId, conf.restaurant_id, conf.id, conf.total_paise, conf.eta_minutes]
      );
      const ord = orderRes.rows[0]!;

      for (const item of input.items) {
        await client.query(
          `INSERT INTO order_items (order_id, dish_id, dish_name_snapshot, unit_price_paise, quantity)
           VALUES ($1, $2, $3, $4, $5)`,
          [ord.id, item.dishId, item.dishNameSnapshot, item.unitPricePaise, item.quantity]
        );
      }

      await client.query("DELETE FROM cart_items WHERE user_id = $1", [input.userId]);
      await client.query(
        "UPDATE carts SET restaurant_id = NULL, version = version + 1, updated_at = now() WHERE user_id = $1",
        [input.userId]
      );

      return {
        id: ord.id,
        userId: input.userId,
        restaurantId: conf.restaurant_id,
        confirmationId: conf.id,
        status: "placed",
        totalPaise: conf.total_paise,
        etaMinutes: conf.eta_minutes,
        items: input.items,
        createdAt: ord.created_at,
        updatedAt: ord.updated_at,
      };
    });
  }

  async getOrderByIdForUser(orderId: string, userId: string): Promise<OrderRecord | null> {
    const res = await this.pool.query<{
      id: string;
      user_id: string;
      restaurant_id: string;
      confirmation_id: string;
      status: OrderRecord["status"];
      total_paise: number;
      eta_minutes: number;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT id, user_id, restaurant_id, confirmation_id, status, total_paise, eta_minutes, created_at, updated_at
       FROM orders WHERE id = $1 AND user_id = $2`,
      [orderId, userId]
    );
    const o = res.rows[0];
    if (!o) return null;

    const itemsRes = await this.pool.query<{
      dish_id: string;
      dish_name_snapshot: string;
      unit_price_paise: number;
      quantity: number;
    }>(
      "SELECT dish_id, dish_name_snapshot, unit_price_paise, quantity FROM order_items WHERE order_id = $1",
      [o.id]
    );

    return {
      id: o.id,
      userId: o.user_id,
      restaurantId: o.restaurant_id,
      confirmationId: o.confirmation_id,
      status: o.status,
      totalPaise: o.total_paise,
      etaMinutes: o.eta_minutes,
      items: itemsRes.rows.map((i) => ({
        dishId: i.dish_id,
        dishNameSnapshot: i.dish_name_snapshot,
        unitPricePaise: i.unit_price_paise,
        quantity: i.quantity,
      })),
      createdAt: o.created_at,
      updatedAt: o.updated_at,
    };
  }

  async cancelOrderForUser(
    orderId: string,
    userId: string,
    now: Date
  ): Promise<OrderRecord | null> {
    const existing = await this.getOrderByIdForUser(orderId, userId);
    if (!existing) return null;
    if (existing.status === "delivered" || existing.status === "cancelled") {
      throw new ConflictError(`Order cannot be cancelled in status "${existing.status}".`);
    }

    await this.pool.query(
      "UPDATE orders SET status = 'cancelled', updated_at = $3 WHERE id = $1 AND user_id = $2",
      [orderId, userId, now]
    );
    return { ...existing, status: "cancelled", updatedAt: now };
  }

  async listActiveOrders(): Promise<OrderRecord[]> {
    const res = await this.pool.query<{
      id: string;
      user_id: string;
      restaurant_id: string;
      confirmation_id: string;
      status: OrderRecord["status"];
      total_paise: number;
      eta_minutes: number;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT id, user_id, restaurant_id, confirmation_id, status, total_paise, eta_minutes, created_at, updated_at
       FROM orders
       WHERE status NOT IN ('delivered', 'cancelled')`
    );

    return res.rows.map((o) => ({
      id: o.id,
      userId: o.user_id,
      restaurantId: o.restaurant_id,
      confirmationId: o.confirmation_id,
      status: o.status,
      totalPaise: o.total_paise,
      etaMinutes: o.eta_minutes,
      items: [],
      createdAt: o.created_at,
      updatedAt: o.updated_at,
    }));
  }

  async updateOrderStatus(
    orderId: string,
    status: OrderRecord["status"],
    now: Date
  ): Promise<OrderRecord | null> {
    const res = await this.pool.query<{
      id: string;
      user_id: string;
      restaurant_id: string;
      confirmation_id: string;
      status: OrderRecord["status"];
      total_paise: number;
      eta_minutes: number;
      created_at: Date;
      updated_at: Date;
    }>(
      `UPDATE orders SET status = $2, updated_at = $3
       WHERE id = $1 AND status NOT IN ('delivered', 'cancelled')
       RETURNING id, user_id, restaurant_id, confirmation_id, status, total_paise, eta_minutes, created_at, updated_at`,
      [orderId, status, now]
    );
    const o = res.rows[0];
    if (!o) return null;
    return {
      id: o.id,
      userId: o.user_id,
      restaurantId: o.restaurant_id,
      confirmationId: o.confirmation_id,
      status: o.status,
      totalPaise: o.total_paise,
      etaMinutes: o.eta_minutes,
      items: [],
      createdAt: o.created_at,
      updatedAt: o.updated_at,
    };
  }
}
