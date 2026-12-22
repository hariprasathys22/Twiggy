import type {
  Diet,
  DishDietTag,
  GeoPoint,
  OrderStatus,
  SpiceLevel,
} from "@twiggy/shared";

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  createdAt: Date;
}

export interface ProfileRecord {
  userId: string;
  city: string;
  address: string;
  location: GeoPoint;
  diet: Diet;
  allergens: string[];
  budgetPaise: number;
  updatedAt: Date;
}

export interface ApiTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  label: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

export interface RestaurantRecord {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  location: GeoPoint;
  rating: number;
  openHours?: string;
  isOpen: boolean;
  priceBand?: number;
  /** Internal only: never returned directly to LLM tools to prevent prompt injection. */
  description: string;
}

export interface DishRecord {
  id: string;
  restaurantId: string;
  name: string;
  pricePaise: number;
  dietTag: DishDietTag | null;
  spiceLevel: SpiceLevel;
  allergens: string[] | null;
  safetyVerified: boolean;
  prepTimeMinutes: number;
  rating?: number;
  isAvailable: boolean;
}

export interface CartItemRecord {
  dishId: string;
  quantity: number;
}

export interface CartRecord {
  userId: string;
  restaurantId: string | null;
  version: number;
  items: CartItemRecord[];
}

export interface ConfirmationRecord {
  id: string;
  userId: string;
  restaurantId: string;
  cartHash: string;
  totalPaise: number;
  etaMinutes: number;
  expiresAt: Date;
  usedAt: Date | null;
}

export interface OrderItemRecord {
  dishId: string;
  dishNameSnapshot: string;
  unitPricePaise: number;
  quantity: number;
}

export interface OrderRecord {
  id: string;
  userId: string;
  restaurantId: string;
  confirmationId: string;
  status: OrderStatus;
  totalPaise: number;
  etaMinutes: number;
  items: OrderItemRecord[];
  createdAt: Date;
  updatedAt: Date;
}

export interface TwiggyStore {
  createUserWithProfile(input: {
    email: string;
    passwordHash: string;
    profile: Omit<ProfileRecord, "userId" | "updatedAt">;
  }): Promise<{ user: UserRecord; profile: ProfileRecord }>;

  findUserByEmail(email: string): Promise<UserRecord | null>;
  getProfile(userId: string): Promise<ProfileRecord | null>;

  createApiToken(input: {
    userId: string;
    tokenHash: string;
    label: string;
    expiresAt: Date;
  }): Promise<ApiTokenRecord>;
  findActiveTokenByHash(tokenHash: string, now: Date): Promise<ApiTokenRecord | null>;

  listRestaurantsByCity(city: string): Promise<RestaurantRecord[]>;
  getRestaurantById(id: string): Promise<RestaurantRecord | null>;
  listDishesByRestaurant(restaurantId: string): Promise<DishRecord[]>;
  getDishById(id: string): Promise<DishRecord | null>;

  getCart(userId: string): Promise<CartRecord>;
  upsertCartItem(input: {
    userId: string;
    restaurantId: string;
    dishId: string;
    quantity: number;
  }): Promise<CartRecord>;
  clearCart(userId: string): Promise<CartRecord>;

  createConfirmation(input: {
    userId: string;
    restaurantId: string;
    cartHash: string;
    totalPaise: number;
    etaMinutes: number;
    expiresAt: Date;
  }): Promise<ConfirmationRecord>;

  placeOrderAtomic(input: {
    userId: string;
    confirmationId: string;
    expectedCartHash: string;
    now: Date;
    items: OrderItemRecord[];
  }): Promise<OrderRecord>;

  getOrderByIdForUser(orderId: string, userId: string): Promise<OrderRecord | null>;
  cancelOrderForUser(orderId: string, userId: string, now: Date): Promise<OrderRecord | null>;
  listActiveOrders(): Promise<OrderRecord[]>;
  updateOrderStatus(orderId: string, status: OrderStatus, now: Date): Promise<OrderRecord | null>;
}
