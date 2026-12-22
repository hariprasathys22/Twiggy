"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Clock,
  Flame,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  Minus,
  Plus,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  User,
  UtensilsCrossed,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Pune: { lat: 18.5204, lng: 73.8567 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
};

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"] as const;
const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
const ALLERGENS = ["peanut", "dairy", "gluten", "soy", "egg", "shellfish", "tree_nut"] as const;
const CUISINE_FILTERS = [
  "All",
  "South Indian",
  "North Indian",
  "Biryani",
  "Chinese",
  "Street Food",
  "Fast Food",
] as const;

interface RestaurantItem {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  isOpen: boolean;
  estimatedEtaMinutes: number;
}

interface SafeDishItem {
  id: string;
  name: string;
  pricePaise: number;
  dietTag: "veg" | "jain" | "egg" | "nonveg";
  spiceLevel: number;
  allergens: string[];
  prepTimeMinutes: number;
}

interface CartItem {
  dishId: string;
  name: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}

interface CartState {
  restaurantId: string | null;
  restaurantName: string | null;
  version: number;
  items: CartItem[];
  subtotalPaise: number;
  etaMinutes: number | null;
}

interface SafetyCheck {
  rule: string;
  passed: boolean;
  detail: string;
}

interface OrderPreviewState {
  confirmationId: string;
  expiresAt: string;
  restaurantId: string;
  restaurantName: string;
  totalPaise: number;
  etaMinutes: number;
  requiresHighValueApproval: boolean;
  safetyReceipt: SafetyCheck[];
  items: CartItem[];
}

interface OrderState {
  id: string;
  status: string;
  totalPaise: number;
  etaMinutes: number;
  updatedAt: string;
}

function formatInr(paise: number): string {
  return `₹${(paise / 100).toFixed(0)}`;
}

function getCuisineVisual(cuisine: string): { gradient: string; emoji: string } {
  const c = cuisine.toLowerCase();
  if (c.includes("south")) return { gradient: "from-amber-400/25 via-[#ffbf69]/30 to-orange-200/40", emoji: "🥞" };
  if (c.includes("biryani")) return { gradient: "from-orange-400/25 via-[#ff9f1c]/25 to-amber-200/40", emoji: "🍚" };
  if (c.includes("chinese")) return { gradient: "from-rose-400/20 via-[#ffbf69]/25 to-amber-100/40", emoji: "🥢" };
  if (c.includes("street") || c.includes("chaat")) return { gradient: "from-[#2ec4b6]/20 via-[#cbf3f0]/50 to-amber-100/30", emoji: "🌮" };
  if (c.includes("north")) return { gradient: "from-[#ff9f1c]/25 via-[#ffbf69]/30 to-yellow-100/40", emoji: "🍛" };
  return { gradient: "from-[#cbf3f0]/60 via-[#ffbf69]/25 to-amber-100/40", emoji: "🍽️" };
}

const DIET_BADGE_STYLES: Record<SafeDishItem["dietTag"], string> = {
  veg: "bg-emerald-50 text-emerald-700 border-emerald-200",
  jain: "bg-[#cbf3f0] text-[#0f766e] border-[#2ec4b6]/50",
  egg: "bg-[#ffbf69]/25 text-amber-900 border-[#ff9f1c]/40",
  nonveg: "bg-rose-50 text-rose-700 border-rose-200",
};

export default function TwiggyApp() {
  // Active user profile
  const [city, setCity] = useState<string>("Bengaluru");
  const [diet, setDiet] = useState<(typeof DIETS)[number]>("veg");
  const [allergens, setAllergens] = useState<string[]>(["peanut"]);
  const [budgetInr, setBudgetInr] = useState<number>(500);

  // Auth & session
  const [token, setToken] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [prefsOpen, setPrefsOpen] = useState<boolean>(false);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authEmail, setAuthEmail] = useState<string>("");
  const [authPassword, setAuthPassword] = useState<string>("");
  const [authAddress, setAuthAddress] = useState<string>("MG Road, Bengaluru");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [sessionLoading, setSessionLoading] = useState<boolean>(false);
  const [sessionError, setSessionError] = useState<string | null>(null);

  // Storefront state
  const [restaurants, setRestaurants] = useState<RestaurantItem[]>([]);
  const [restaurantsLoading, setRestaurantsLoading] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [cuisineFilter, setCuisineFilter] = useState<string>("All");
  const [openOnly, setOpenOnly] = useState<boolean>(true);
  const [selectedRestaurant, setSelectedRestaurant] = useState<RestaurantItem | null>(null);
  const [menuDishes, setMenuDishes] = useState<SafeDishItem[]>([]);
  const [menuLoading, setMenuLoading] = useState<boolean>(false);

  // Cart & Order drawer state
  const [cartOpen, setCartOpen] = useState<boolean>(false);
  const [cart, setCart] = useState<CartState | null>(null);
  const [preview, setPreview] = useState<OrderPreviewState | null>(null);
  const [highValueChecked, setHighValueChecked] = useState<boolean>(false);
  const [activeOrder, setActiveOrder] = useState<OrderState | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<boolean>(false);

  // Mobile Genie drawer
  const [mobileGenieOpen, setMobileGenieOpen] = useState<boolean>(false);
  const [input, setInput] = useState<string>("");

  const refreshCart = useCallback(
    async (authToken?: string | null) => {
      const t = authToken ?? token;
      if (!t) return;
      try {
        const res = await fetch(`${API_URL}/api/cart`, {
          headers: { Authorization: `Bearer ${t}` },
        });
        if (res.ok) {
          const data = (await res.json()) as { cart: CartState };
          setCart(data.cart);
        }
      } catch {
        // ignore
      }
    },
    [token]
  );

  const loadRestaurants = useCallback(
    async (authToken?: string | null) => {
      const t = authToken ?? token;
      if (!t) return;
      setRestaurantsLoading(true);
      try {
        const res = await fetch(`${API_URL}/api/restaurants`, {
          headers: { Authorization: `Bearer ${t}` },
        });
        if (res.ok) {
          const data = (await res.json()) as { restaurants: RestaurantItem[] };
          setRestaurants(data.restaurants);
        }
      } catch {
        // ignore
      } finally {
        setRestaurantsLoading(false);
      }
    },
    [token]
  );

  const openRestaurantMenu = useCallback(
    async (restaurant: RestaurantItem) => {
      if (!token) return;
      setSelectedRestaurant(restaurant);
      setMenuLoading(true);
      setActionError(null);
      try {
        const res = await fetch(
          `${API_URL}/api/restaurants/${encodeURIComponent(restaurant.id)}/menu`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (res.ok) {
          const data = (await res.json()) as { dishes: SafeDishItem[] };
          setMenuDishes(data.dishes);
        }
      } catch {
        // ignore
      } finally {
        setMenuLoading(false);
      }
    },
    [token]
  );

  const refreshOrder = useCallback(
    async (orderId: string, authToken?: string | null) => {
      const t = authToken ?? token;
      if (!t) return;
      try {
        const res = await fetch(`${API_URL}/api/orders/${encodeURIComponent(orderId)}`, {
          headers: { Authorization: `Bearer ${t}` },
        });
        if (res.ok) {
          const data = (await res.json()) as { order: OrderState };
          setActiveOrder(data.order);
        }
      } catch {
        // ignore
      }
    },
    [token]
  );

  const applyPreferences = useCallback(
    async (next: {
      city: string;
      diet: (typeof DIETS)[number];
      allergens: string[];
      budgetInr: number;
    }) => {
      setSessionLoading(true);
      setSessionError(null);
      setPreview(null);
      setActiveOrder(null);
      setActionError(null);
      setSelectedRestaurant(null);
      try {
        const res = await fetch(`${API_URL}/api/eval/token`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            city: next.city,
            diet: next.diet,
            allergens: next.allergens,
            budgetPaise: Math.max(100, Math.round(next.budgetInr * 100)),
          }),
        });
        const data = (await res.json()) as { token?: string; error?: { message: string } };
        if (!res.ok || !data.token) {
          throw new Error(data.error?.message || "Failed to update preferences");
        }
        setToken(data.token);
        setPrefsOpen(false);
        await Promise.all([refreshCart(data.token), loadRestaurants(data.token)]);
      } catch (err) {
        setSessionError(err instanceof Error ? err.message : "Failed to connect to API");
      } finally {
        setSessionLoading(false);
      }
    },
    [loadRestaurants, refreshCart]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const savedToken =
          typeof window !== "undefined" ? window.localStorage.getItem("twiggy_token") : null;
        const savedEmail =
          typeof window !== "undefined" ? window.localStorage.getItem("twiggy_email") : null;

        let activeToken: string | null = null;

        if (savedToken) {
          const meRes = await fetch(`${API_URL}/api/auth/me`, {
            headers: { Authorization: `Bearer ${savedToken}` },
          });
          if (meRes.ok) {
            const meData = (await meRes.json()) as {
              profile: {
                city: string;
                diet: (typeof DIETS)[number];
                allergens: string[];
                budgetPaise: number;
              };
            };
            activeToken = savedToken;
            if (!cancelled) {
              setToken(savedToken);
              setUserEmail(savedEmail);
              setCity(meData.profile.city);
              setDiet(meData.profile.diet);
              setAllergens(meData.profile.allergens);
              setBudgetInr(Math.round(meData.profile.budgetPaise / 100));
            }
          } else {
            window.localStorage.removeItem("twiggy_token");
            window.localStorage.removeItem("twiggy_email");
          }
        }

        if (!activeToken) {
          const res = await fetch(`${API_URL}/api/eval/token`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              city: "Bengaluru",
              diet: "veg",
              allergens: ["peanut"],
              budgetPaise: 50_000,
            }),
          });
          const data = (await res.json()) as { token?: string };
          if (res.ok && data.token) {
            activeToken = data.token;
            if (!cancelled) setToken(data.token);
          }
        }

        if (activeToken && !cancelled) {
          const [restRes, cartRes] = await Promise.all([
            fetch(`${API_URL}/api/restaurants`, {
              headers: { Authorization: `Bearer ${activeToken}` },
            }),
            fetch(`${API_URL}/api/cart`, {
              headers: { Authorization: `Bearer ${activeToken}` },
            }),
          ]);
          if (!cancelled && restRes.ok) {
            const rData = (await restRes.json()) as { restaurants: RestaurantItem[] };
            setRestaurants(rData.restaurants);
          }
          if (!cancelled && cartRes.ok) {
            const cData = (await cartRes.json()) as { cart: CartState };
            setCart(cData.cart);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setSessionError(err instanceof Error ? err.message : "Failed to connect to API");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!activeOrder || activeOrder.status === "delivered" || activeOrder.status === "cancelled") {
      return;
    }
    const id = setInterval(() => {
      void refreshOrder(activeOrder.id);
    }, 5000);
    return () => clearInterval(id);
  }, [activeOrder, refreshOrder]);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        headers: (): Record<string, string> =>
          token ? { Authorization: `Bearer ${token}` } : {},
      }),
    [token]
  );

  const { messages, sendMessage, status, error, setMessages } = useChat({
    transport,
    onFinish: () => {
      void refreshCart();
    },
  });

  const isStreaming = status === "submitted" || status === "streaming";

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleCityChange = (newCity: string) => {
    setCity(newCity);
    setMessages([]);
    void applyPreferences({ city: newCity, diet, allergens, budgetInr });
  };

  const handleUpdateQty = async (dishId: string, quantity: number) => {
    if (!token) return;
    setActionBusy(true);
    setActionError(null);
    setPreview(null);
    try {
      const res = await fetch(`${API_URL}/api/cart/items`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ dishId, quantity }),
      });
      const data = (await res.json()) as { cart?: CartState; error?: { message: string } };
      if (!res.ok) {
        throw new Error(data.error?.message || "Failed to update cart");
      }
      if (data.cart) setCart(data.cart);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Cart update failed");
      setCartOpen(true);
    } finally {
      setActionBusy(false);
    }
  };

  const handlePreviewOrder = async () => {
    if (!token) return;
    setActionBusy(true);
    setActionError(null);
    setHighValueChecked(false);
    try {
      const res = await fetch(`${API_URL}/api/orders/preview`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as {
        preview?: OrderPreviewState;
        error?: { message: string };
      };
      if (!res.ok || !data.preview) {
        throw new Error(data.error?.message || "Preview failed");
      }
      setPreview(data.preview);
      setCartOpen(true);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Preview failed");
    } finally {
      setActionBusy(false);
    }
  };

  const handlePlaceOrder = async (confirmationId: string, highValueApproved: boolean) => {
    if (!token) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`${API_URL}/api/orders`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ confirmationId, highValueApproved }),
      });
      const data = (await res.json()) as { order?: OrderState; error?: { message: string } };
      if (!res.ok || !data.order) {
        throw new Error(data.error?.message || "Order placement failed");
      }
      setActiveOrder(data.order);
      setPreview(null);
      setCartOpen(true);
      await refreshCart();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Order failed");
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    if (!token) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`${API_URL}/api/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { order?: OrderState; error?: { message: string } };
      if (!res.ok || !data.order) {
        throw new Error(data.error?.message || "Cancel failed");
      }
      setActiveOrder(data.order);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Cancel failed");
    } finally {
      setActionBusy(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const endpoint = authMode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        authMode === "login"
          ? { email: authEmail, password: authPassword }
          : {
              email: authEmail,
              password: authPassword,
              city,
              address: authAddress || `${city} Center`,
              location: CITY_COORDS[city] ?? CITY_COORDS.Bengaluru,
              diet,
              allergens,
              budgetPaise: Math.max(100, Math.round(budgetInr * 100)),
            };

      const res = await fetch(`${API_URL}${endpoint}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        token?: string;
        error?: { message: string };
      };
      if (!res.ok || !data.token) {
        throw new Error(data.error?.message || "Authentication failed");
      }

      window.localStorage.setItem("twiggy_token", data.token);
      window.localStorage.setItem("twiggy_email", authEmail);
      setToken(data.token);
      setUserEmail(authEmail);
      setAuthModalOpen(false);
      setAuthPassword("");
      setMessages([]);
      setPreview(null);
      setActiveOrder(null);
      setSelectedRestaurant(null);
      await Promise.all([refreshCart(data.token), loadRestaurants(data.token)]);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = () => {
    window.localStorage.removeItem("twiggy_token");
    window.localStorage.removeItem("twiggy_email");
    setUserEmail(null);
    setMessages([]);
    void applyPreferences({ city, diet, allergens, budgetInr });
  };

  const submitPrompt = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || !token || isStreaming) return;
    setInput("");
    void sendMessage({ text: trimmed });
  };

  const filteredRestaurants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return restaurants.filter((r) => {
      if (openOnly && !r.isOpen) return false;
      if (cuisineFilter !== "All" && !r.cuisine.toLowerCase().includes(cuisineFilter.toLowerCase())) {
        return false;
      }
      if (q && !r.name.toLowerCase().includes(q) && !r.cuisine.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [cuisineFilter, openOnly, restaurants, searchQuery]);

  const cartQtyByDish = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cart?.items ?? []) {
      map.set(item.dishId, item.quantity);
    }
    return map;
  }, [cart]);

  const totalCartItems = useMemo(
    () => (cart?.items ?? []).reduce((sum, i) => sum + i.quantity, 0),
    [cart]
  );

  const geniePanelContent = (
    <div className="flex flex-col h-full bg-white">
      {/* Genie Header + Active Profile Pill */}
      <div className="px-4 py-3.5 bg-gradient-to-r from-[#cbf3f0]/70 via-[#cbf3f0]/40 to-white border-b border-[#2ec4b6]/25">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-xl bg-[#2ec4b6] flex items-center justify-center text-white shadow-xs">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#182026] leading-tight">
                Twiggy Genie
              </h2>
              <p className="text-[11px] text-[#0f766e] font-medium">
                AI Ordering Concierge
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPrefsOpen(true)}
            className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/90 border border-[#2ec4b6]/40 text-[#0f766e] hover:bg-[#cbf3f0]/50 transition"
          >
            Edit Rules
          </button>
        </div>

        {/* Shows clearly that Genie uses the active profile */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="px-2 py-0.5 rounded-md bg-white/90 border border-[#2ec4b6]/30 text-[#0f766e] font-semibold capitalize">
            {diet}
          </span>
          {allergens.length > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 font-medium">
              No {allergens.join(", ")}
            </span>
          )}
          <span className="px-2 py-0.5 rounded-md bg-white/90 border border-slate-200 text-slate-700 font-medium">
            ≤ ₹{budgetInr}
          </span>
          <span className="px-2 py-0.5 rounded-md bg-white/90 border border-slate-200 text-slate-600">
            {city}
          </span>
        </div>
      </div>

      {/* Chat Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#fffcf7]/70">
        {messages.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center py-6 px-2">
            <div className="h-12 w-12 rounded-2xl bg-[#cbf3f0] flex items-center justify-center text-[#0f766e] mb-3 shadow-2xs">
              <Sparkles className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-bold text-[#182026]">
              Tell Genie what you’re craving
            </h3>
            <p className="text-xs text-slate-500 mt-1 max-w-xs leading-relaxed">
              Genie searches menus, filters out allergens automatically, builds your cart, and asks before placing any order.
            </p>
            <div className="mt-4 flex flex-col w-full gap-2">
              {[
                "Order something spicy under ₹300 that arrives in 30 minutes",
                "Show me top rated restaurants nearby",
                "Find a quick lunch under ₹250",
              ].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => submitPrompt(prompt)}
                  className="text-xs px-3.5 py-2.5 rounded-xl bg-white hover:bg-[#cbf3f0]/35 border border-slate-200 hover:border-[#2ec4b6] text-[#182026] font-medium transition text-left shadow-2xs"
                >
                  “{prompt}”
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <MessageBubble
            key={msg.id}
            message={msg}
            onPlaceOrderFromPreview={(cid, highVal) => void handlePlaceOrder(cid, highVal)}
          />
        ))}

        {isStreaming && (
          <div className="flex items-center gap-2 text-xs text-[#0f766e] font-medium">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2ec4b6]" />
            Genie is checking menus &amp; safety rules...
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
            {error.message}
          </div>
        )}
      </div>

      {/* Chat Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitPrompt(input);
        }}
        className="border-t border-slate-200 p-3 bg-white flex gap-2"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={token ? "Ask Genie (e.g. spicy veg under ₹300)..." : "Connecting..."}
          disabled={!token || isStreaming}
          className="flex-1 bg-[#fffcf7] border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-[#182026] placeholder:text-slate-400 focus:outline-none focus:border-[#2ec4b6]"
        />
        <button
          type="submit"
          disabled={!token || isStreaming || !input.trim()}
          className="px-4 py-2.5 rounded-xl bg-[#2ec4b6] hover:bg-[#25ada0] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition"
        >
          <Send className="h-3.5 w-3.5" />
          Send
        </button>
      </form>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#fffcf7] text-[#182026] flex flex-col">
      {/* Consumer Navbar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200/80 shadow-2xs">
        <div className="max-w-[1440px] mx-auto px-4 lg:px-6 h-16 flex items-center justify-between gap-3">
          {/* Brand + Location */}
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setSelectedRestaurant(null)}
              className="flex items-center gap-2.5 text-left"
            >
              <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-[#ff9f1c] to-[#ffbf69] flex items-center justify-center text-white shadow-sm">
                <UtensilsCrossed className="h-4.5 w-4.5" />
              </div>
              <span className="text-xl font-extrabold tracking-tight text-[#182026]">
                twiggy
              </span>
            </button>

            <div className="hidden sm:flex items-center gap-1.5 bg-[#fffcf7] border border-slate-200 hover:border-[#ff9f1c] rounded-full px-3 py-1.5 text-xs transition">
              <MapPin className="h-3.5 w-3.5 text-[#ff9f1c]" />
              <select
                value={city}
                onChange={(e) => handleCityChange(e.target.value)}
                disabled={sessionLoading}
                className="bg-transparent font-semibold text-[#182026] focus:outline-none cursor-pointer"
                aria-label="City"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Search Bar */}
          <div className="hidden md:flex flex-1 max-w-md relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search restaurants or cuisines..."
              className="w-full pl-10 pr-4 py-2 text-xs bg-[#fffcf7] border border-slate-200 rounded-full focus:outline-none focus:border-[#ff9f1c] transition"
            />
          </div>

          {/* Right Controls: Preferences + Account + Cart */}
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setPrefsOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-[#cbf3f0]/70 hover:bg-[#cbf3f0] border border-[#2ec4b6]/40 text-[#0f766e] font-semibold transition"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#2ec4b6]" />
              <span className="capitalize">{diet}</span>
              <span className="hidden sm:inline text-[#0f766e]/80">
                {allergens.length > 0 ? `• No ${allergens[0]}${allergens.length > 1 ? ` +${allergens.length - 1}` : ""}` : ""} • ≤₹{budgetInr}
              </span>
              <ChevronDown className="h-3 w-3" />
            </button>

            {userEmail ? (
              <button
                type="button"
                onClick={handleSignOut}
                title={`Signed in as ${userEmail} (click to sign out)`}
                className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold transition"
              >
                <User className="h-3.5 w-3.5 text-[#2ec4b6]" />
                <span className="hidden lg:inline max-w-[110px] truncate">{userEmail}</span>
                <LogOut className="h-3.5 w-3.5 text-slate-400" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  setAuthModalOpen(true);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white hover:bg-slate-50 border border-slate-200 text-[#182026] font-semibold transition"
              >
                <LogIn className="h-3.5 w-3.5 text-[#ff9f1c]" />
                <span className="hidden sm:inline">Sign In</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#ff9f1c] hover:bg-[#e88e12] text-white font-bold shadow-xs transition"
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span>
                {totalCartItems > 0
                  ? `${totalCartItems} • ${formatInr(cart?.subtotalPaise ?? 0)}`
                  : "Cart"}
              </span>
            </button>
          </div>
        </div>
      </header>

      {sessionError && (
        <div className="bg-rose-50 border-b border-rose-200 px-4 py-2 text-xs text-rose-700 flex items-center justify-center gap-2">
          <AlertTriangle className="h-4 w-4" />
          <span>{sessionError}</span>
        </div>
      )}

      {/* Main Layout: Left Storefront + Right Persistent Genie Sidebar */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 p-4 lg:p-6">
        {/* LEFT: Food Discovery & Menus */}
        <section className="lg:col-span-7 xl:col-span-8 space-y-5">
          {!selectedRestaurant && (
            <>
              {/* Hero Banner */}
              <div className="rounded-3xl bg-gradient-to-r from-[#ff9f1c] via-[#ffaf40] to-[#ffbf69] p-6 text-white shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1.5 max-w-lg">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-white/20 backdrop-blur">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    100% Allergen &amp; Diet Guarded
                  </span>
                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                    Great food in {city}, tailored to you.
                  </h1>
                  <p className="text-xs sm:text-sm text-white/90">
                    Every dish you see is verified safe for your <strong className="underline decoration-white/60">{diet}</strong> profile.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileGenieOpen(true)}
                  className="lg:hidden self-start px-4 py-2.5 rounded-xl bg-white text-[#182026] text-xs font-bold shadow-sm flex items-center gap-1.5"
                >
                  <Sparkles className="h-4 w-4 text-[#2ec4b6]" />
                  Ask Genie AI
                </button>
              </div>

              {/* Cuisine Filter Pills + Open Now */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {CUISINE_FILTERS.map((c) => {
                    const active = cuisineFilter === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setCuisineFilter(c)}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
                          active
                            ? "bg-[#182026] text-white shadow-2xs"
                            : "bg-white border border-slate-200 text-slate-600 hover:border-[#ff9f1c]"
                        }`}
                      >
                        {c}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setOpenOnly((v) => !v)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                    openOnly
                      ? "bg-[#cbf3f0] border-[#2ec4b6] text-[#0f766e]"
                      : "bg-white border-slate-200 text-slate-500"
                  }`}
                >
                  {openOnly ? "✓ Open Now" : "Show All"}
                </button>
              </div>
            </>
          )}

          {selectedRestaurant ? (
            /* Menu View */
            <div className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 shadow-xs space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedRestaurant(null)}
                    className="p-2.5 rounded-xl bg-[#fffcf7] border border-slate-200 hover:border-[#ff9f1c] text-slate-700 transition"
                    aria-label="Back to restaurants"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-xl font-extrabold text-[#182026]">
                        {selectedRestaurant.name}
                      </h2>
                      <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-[#ffbf69]/30 text-amber-900 flex items-center gap-1">
                        <Star className="h-3 w-3 fill-[#ff9f1c] text-[#ff9f1c]" />
                        {selectedRestaurant.rating.toFixed(1)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {selectedRestaurant.cuisine} • {selectedRestaurant.estimatedEtaMinutes} min delivery •{" "}
                      <span className="text-[#0f766e] font-semibold">
                        Filtered for {diet}
                        {allergens.length > 0 ? ` (no ${allergens.join(", ")})` : ""}
                      </span>
                    </p>
                  </div>
                </div>

                {!selectedRestaurant.isOpen && (
                  <span className="text-xs font-semibold px-3 py-1 rounded-full bg-slate-100 text-slate-600">
                    Currently Closed
                  </span>
                )}
              </div>

              {menuLoading ? (
                <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-500">
                  <Loader2 className="h-5 w-5 animate-spin text-[#ff9f1c]" />
                  Loading verified-safe menu...
                </div>
              ) : menuDishes.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  No dishes at this restaurant match your current diet and allergen settings.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {menuDishes.map((dish) => {
                    const qty = cartQtyByDish.get(dish.id) ?? 0;
                    return (
                      <div
                        key={dish.id}
                        className="border border-slate-200/90 hover:border-[#ffbf69] rounded-2xl p-4 bg-[#fffcf7]/70 hover:bg-white flex flex-col justify-between gap-3 transition"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-bold text-[#182026] leading-snug">
                              {dish.name}
                            </h3>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border uppercase shrink-0 ${DIET_BADGE_STYLES[dish.dietTag]}`}
                            >
                              {dish.dietTag}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
                            <span className="flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5 text-[#2ec4b6]" />
                              {dish.prepTimeMinutes}m prep
                            </span>
                            {dish.spiceLevel >= 3 && (
                              <span className="flex items-center gap-0.5 text-[#ff9f1c] font-semibold">
                                <Flame className="h-3.5 w-3.5" />
                                Spice {dish.spiceLevel}/5
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-2.5 border-t border-slate-100">
                          <span className="text-base font-extrabold text-[#182026]">
                            {formatInr(dish.pricePaise)}
                          </span>

                          {qty > 0 ? (
                            <div className="flex items-center gap-1.5 bg-white border-2 border-[#ff9f1c] rounded-xl px-1.5 py-0.5 shadow-2xs">
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => void handleUpdateQty(dish.id, qty - 1)}
                                className="p-1 text-[#ff9f1c] hover:bg-[#ffbf69]/20 rounded-lg"
                                aria-label="Decrease"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="text-xs font-extrabold w-5 text-center">{qty}</span>
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => void handleUpdateQty(dish.id, qty + 1)}
                                className="p-1 text-[#ff9f1c] hover:bg-[#ffbf69]/20 rounded-lg"
                                aria-label="Increase"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={actionBusy || !selectedRestaurant.isOpen}
                              onClick={() => void handleUpdateQty(dish.id, 1)}
                              className="px-4 py-1.5 rounded-xl bg-[#ff9f1c] hover:bg-[#e88e12] disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold shadow-2xs transition"
                            >
                              + Add
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            /* Restaurant Cards Grid */
            <div>
              {restaurantsLoading ? (
                <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-500">
                  <Loader2 className="h-5 w-5 animate-spin text-[#ff9f1c]" />
                  Finding safe restaurants in {city}...
                </div>
              ) : filteredRestaurants.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-3xl py-14 text-center text-sm text-slate-500">
                  No restaurants match your current search or filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                  {filteredRestaurants.map((r) => {
                    const visual = getCuisineVisual(r.cuisine);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => void openRestaurantMenu(r)}
                        className="text-left bg-white border border-slate-200/90 hover:border-[#ff9f1c] rounded-2xl overflow-hidden shadow-2xs hover:shadow-md transition group flex flex-col"
                      >
                        {/* Visual Banner */}
                        <div
                          className={`h-24 bg-gradient-to-br ${visual.gradient} p-3.5 flex items-start justify-between relative`}
                        >
                          <span className="text-3xl drop-shadow-xs">{visual.emoji}</span>
                          <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-white/95 text-[#182026] shadow-2xs flex items-center gap-1">
                            <Star className="h-3 w-3 fill-[#ff9f1c] text-[#ff9f1c]" />
                            {r.rating.toFixed(1)}
                          </span>
                          <span className="absolute bottom-2.5 left-3.5 text-[11px] font-bold px-2 py-0.5 rounded-md bg-white/90 text-slate-700 flex items-center gap-1 shadow-2xs">
                            <Clock className="h-3 w-3 text-[#2ec4b6]" />
                            {r.estimatedEtaMinutes} min
                          </span>
                        </div>

                        <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-bold text-[#182026] group-hover:text-[#ff9f1c] transition truncate">
                              {r.name}
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">{r.cuisine}</p>
                          </div>
                          <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px]">
                            <span className="text-[#0f766e] font-semibold">
                              Safe menu ready
                            </span>
                            <span
                              className={`font-bold ${
                                r.isOpen ? "text-[#ff9f1c]" : "text-slate-400"
                              }`}
                            >
                              {r.isOpen ? "Order →" : "Closed"}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* RIGHT: Persistent Genie AI Sidebar (Desktop) */}
        <aside className="hidden lg:block lg:col-span-5 xl:col-span-4">
          <div className="sticky top-22 h-[calc(100vh-7rem)] rounded-3xl overflow-hidden border border-[#2ec4b6]/40 shadow-sm">
            {geniePanelContent}
          </div>
        </aside>
      </main>

      {/* Mobile Floating Bottom Bar */}
      <div className="lg:hidden sticky bottom-3 z-20 px-4 flex justify-center gap-2 pointer-events-none">
        <button
          type="button"
          onClick={() => setMobileGenieOpen(true)}
          className="pointer-events-auto px-4 py-3 rounded-full bg-[#2ec4b6] text-white text-xs font-bold shadow-lg flex items-center gap-1.5"
        >
          <Sparkles className="h-4 w-4" />
          Ask Genie
        </button>
        {totalCartItems > 0 && (
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="pointer-events-auto px-4 py-3 rounded-full bg-[#ff9f1c] text-white text-xs font-bold shadow-lg flex items-center gap-1.5"
          >
            <ShoppingBag className="h-4 w-4" />
            {totalCartItems} • {formatInr(cart?.subtotalPaise ?? 0)}
          </button>
        )}
      </div>

      {/* Mobile Genie Drawer */}
      {mobileGenieOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-md h-full bg-white flex flex-col relative">
            <button
              type="button"
              onClick={() => setMobileGenieOpen(false)}
              className="absolute top-3 right-3 z-10 p-1.5 rounded-full bg-white/90 border border-slate-200 text-slate-600"
              aria-label="Close Genie"
            >
              <X className="h-4 w-4" />
            </button>
            {geniePanelContent}
          </div>
        </div>
      )}

      {/* Slide-over Cart & Checkout Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-md h-full bg-[#fffcf7] border-l border-slate-200 flex flex-col shadow-2xl">
            <div className="px-5 py-4 bg-white border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="h-5 w-5 text-[#ff9f1c]" />
                <h2 className="text-base font-extrabold text-[#182026]">Cart &amp; Checkout</h2>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="Close Cart"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {actionError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{actionError}</span>
                </div>
              )}

              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
                {!cart || cart.items.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">
                    Your cart is empty. Add dishes from a restaurant or ask Genie!
                  </p>
                ) : (
                  <>
                    <div className="flex items-center justify-between mb-3">
                      <p className="text-xs font-bold text-[#ff9f1c]">{cart.restaurantName}</p>
                      {cart.etaMinutes && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#cbf3f0] text-[#0f766e] flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {cart.etaMinutes} min
                        </span>
                      )}
                    </div>

                    <ul className="space-y-3 divide-y divide-slate-100">
                      {cart.items.map((item) => (
                        <li
                          key={item.dishId}
                          className="pt-3 first:pt-0 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#182026] truncate">{item.name}</p>
                            <p className="text-[11px] text-slate-500">
                              {formatInr(item.unitPricePaise)} × {item.quantity} ={" "}
                              <strong className="text-[#182026]">
                                {formatInr(item.lineTotalPaise)}
                              </strong>
                            </p>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => void handleUpdateQty(item.dishId, item.quantity - 1)}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-[#ffbf69]/30 text-slate-700"
                              aria-label="Decrease"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => void handleUpdateQty(item.dishId, item.quantity + 1)}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-[#ffbf69]/30 text-slate-700"
                              aria-label="Increase"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => void handleUpdateQty(item.dishId, 0)}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-500 hover:text-rose-600"
                              aria-label="Remove"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>

                    <div className="mt-4 pt-3 border-t border-slate-200 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-500">Subtotal</span>
                      <span className="text-lg font-extrabold text-[#182026]">
                        {formatInr(cart.subtotalPaise)}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handlePreviewOrder()}
                      className="mt-3 w-full py-2.5 rounded-xl bg-[#ff9f1c] hover:bg-[#e88e12] disabled:opacity-50 text-white text-xs font-bold shadow-xs transition"
                    >
                      Preview Order &amp; Run Safety Checks
                    </button>
                  </>
                )}
              </div>

              {preview && (
                <div className="bg-[#cbf3f0]/45 border border-[#2ec4b6] rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#0f766e] flex items-center gap-1.5">
                      <ShieldCheck className="h-4 w-4 text-[#2ec4b6]" />
                      Safety Receipt
                    </h3>
                    <span className="text-sm font-extrabold text-[#182026]">
                      {formatInr(preview.totalPaise)}
                    </span>
                  </div>

                  <ul className="space-y-1.5">
                    {preview.safetyReceipt.map((check) => (
                      <li key={check.rule} className="text-xs flex items-start gap-2 text-slate-700">
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#2ec4b6] shrink-0 mt-0.5" />
                        <span>{check.detail}</span>
                      </li>
                    ))}
                  </ul>

                  {preview.requiresHighValueApproval && (
                    <label className="flex items-start gap-2 p-2.5 rounded-xl bg-[#ffbf69]/30 border border-[#ff9f1c] text-xs text-amber-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={highValueChecked}
                        onChange={(e) => setHighValueChecked(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>
                        Order exceeds ₹2,000 ({formatInr(preview.totalPaise)}). Check to approve.
                      </span>
                    </label>
                  )}

                  <button
                    type="button"
                    disabled={
                      actionBusy || (preview.requiresHighValueApproval && !highValueChecked)
                    }
                    onClick={() =>
                      void handlePlaceOrder(preview.confirmationId, highValueChecked)
                    }
                    className="w-full py-2.5 rounded-xl bg-[#2ec4b6] hover:bg-[#25ada0] disabled:opacity-50 text-white font-bold text-xs shadow-xs transition"
                  >
                    Confirm &amp; Place Order
                  </button>
                </div>
              )}

              {activeOrder && (
                <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#182026]">Live Order Status</h3>
                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#cbf3f0] text-[#0f766e] uppercase tracking-wide">
                      {activeOrder.status.replace(/_/g, " ")}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Total: <strong>{formatInr(activeOrder.totalPaise)}</strong> • ETA{" "}
                    {activeOrder.etaMinutes} min
                  </p>
                  {activeOrder.status !== "delivered" &&
                    activeOrder.status !== "cancelled" && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleCancelOrder(activeOrder.id)}
                        className="w-full py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold text-xs flex items-center justify-center gap-1 transition"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Cancel Order
                      </button>
                    )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Taste & Safety Preferences Modal */}
      {prefsOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-3xl p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-[#182026]">
                  Taste &amp; Safety Preferences
                </h2>
                <p className="text-xs text-slate-500">
                  Both the storefront and Genie AI enforce these rules automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPrefsOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-600 font-bold mb-1.5">City</label>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full bg-[#fffcf7] border border-slate-200 rounded-xl px-3 py-2.5 font-semibold text-[#182026]"
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1.5">Dietary Preference</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {DIETS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDiet(d)}
                      className={`py-2 rounded-xl border font-semibold capitalize transition ${
                        diet === d
                          ? "bg-[#2ec4b6] border-[#2ec4b6] text-white"
                          : "bg-[#fffcf7] border-slate-200 text-slate-600 hover:border-[#2ec4b6]"
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1.5">Exclude Allergens</label>
                <div className="flex flex-wrap gap-1.5">
                  {ALLERGENS.map((a) => {
                    const active = allergens.includes(a);
                    return (
                      <button
                        key={a}
                        type="button"
                        onClick={() => toggleAllergen(a)}
                        className={`px-3 py-1.5 rounded-full border font-semibold transition ${
                          active
                            ? "bg-rose-50 border-rose-300 text-rose-700"
                            : "bg-[#fffcf7] border-slate-200 text-slate-600 hover:border-[#ff9f1c]"
                        }`}
                      >
                        {active ? `✕ ${a}` : a}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1.5">
                  Max Order Budget: <span className="text-[#ff9f1c]">₹{budgetInr}</span>
                </label>
                <input
                  type="range"
                  min={150}
                  max={5000}
                  step={50}
                  value={budgetInr}
                  onChange={(e) => setBudgetInr(Number(e.target.value))}
                  className="w-full accent-[#ff9f1c]"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={sessionLoading}
              onClick={() => {
                setMessages([]);
                void applyPreferences({ city, diet, allergens, budgetInr });
              }}
              className="w-full py-2.5 rounded-xl bg-[#ff9f1c] hover:bg-[#e88e12] disabled:opacity-50 text-white text-xs font-bold shadow-xs transition"
            >
              {sessionLoading ? "Updating..." : "Save Preferences"}
            </button>
          </div>
        </div>
      )}

      {/* Sign In / Register Modal */}
      {authModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-3xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-[#182026]">
                {authMode === "login" ? "Sign in to Twiggy" : "Create Twiggy Account"}
              </h2>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-[#fffcf7] rounded-xl border border-slate-200 text-xs">
              <button
                type="button"
                onClick={() => {
                  setAuthMode("login");
                  setAuthError(null);
                }}
                className={`py-2 rounded-lg font-semibold transition ${
                  authMode === "login"
                    ? "bg-[#ff9f1c] text-white"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode("register");
                  setAuthError(null);
                }}
                className={`py-2 rounded-lg font-semibold transition ${
                  authMode === "register"
                    ? "bg-[#ff9f1c] text-white"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                Register
              </button>
            </div>

            <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-600 font-semibold mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full bg-[#fffcf7] border border-slate-200 rounded-xl px-3.5 py-2.5 text-[#182026] focus:outline-none focus:border-[#ff9f1c]"
                />
              </div>

              <div>
                <label className="block text-slate-600 font-semibold mb-1">
                  Password (min 8 chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-[#fffcf7] border border-slate-200 rounded-xl px-3.5 py-2.5 text-[#182026] focus:outline-none focus:border-[#ff9f1c]"
                />
              </div>

              {authMode === "register" && (
                <div>
                  <label className="block text-slate-600 font-semibold mb-1">
                    Delivery Address
                  </label>
                  <input
                    type="text"
                    required
                    value={authAddress}
                    onChange={(e) => setAuthAddress(e.target.value)}
                    placeholder="12th Main, Indiranagar"
                    className="w-full bg-[#fffcf7] border border-slate-200 rounded-xl px-3.5 py-2.5 text-[#182026] focus:outline-none focus:border-[#ff9f1c]"
                  />
                </div>
              )}

              {authError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="w-full py-2.5 rounded-xl bg-[#ff9f1c] hover:bg-[#e88e12] disabled:opacity-50 text-white font-bold transition"
              >
                {authBusy
                  ? "Please wait..."
                  : authMode === "login"
                  ? "Sign In"
                  : "Create Account"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function FormattedText({ text }: { text: string }) {
  return (
    <div className="space-y-2 [&_p]:leading-relaxed [&_ul]:list-disc [&_ul]:pl-4 [&_ul]:space-y-1 [&_ol]:list-decimal [&_ol]:pl-4 [&_ol]:space-y-1 [&_strong]:font-bold">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          table: ({ children }) => (
            <div className="overflow-x-auto my-2 rounded-xl border border-slate-200 bg-[#fffcf7]">
              <table className="w-full text-left border-collapse text-[11px]">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-[#cbf3f0]/50 text-[#0f766e] font-bold">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="px-2.5 py-1.5 border-b border-slate-200 whitespace-nowrap">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="px-2.5 py-1.5 border-b border-slate-100 text-slate-700">
              {children}
            </td>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

function MessageBubble({
  message,
  onPlaceOrderFromPreview,
}: {
  message: UIMessage;
  onPlaceOrderFromPreview: (confirmationId: string, highValueApproved: boolean) => void;
}) {
  const isUser = message.role === "user";

  return (
    <div className={`flex flex-col gap-2 ${isUser ? "items-end" : "items-start"}`}>
      {message.parts.map((part, idx) => {
        if (part.type === "text") {
          if (!part.text.trim()) return null;
          return (
            <div
              key={idx}
              className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                isUser
                  ? "bg-[#ff9f1c] text-white font-semibold shadow-2xs"
                  : "bg-white text-[#182026] border border-slate-200/80 shadow-2xs"
              }`}
            >
              <FormattedText text={part.text} />
            </div>
          );
        }

        if (part.type.startsWith("tool-")) {
          const toolName = part.type.slice("tool-".length);
          const output =
            "output" in part ? (part.output as Record<string, unknown> | undefined) : undefined;
          const blockedError = output?.error as { code?: string; message?: string } | undefined;
          const previewData = output?.preview as OrderPreviewState | undefined;

          return (
            <div key={idx} className="max-w-[95%] w-full space-y-2">
              <details
                className={`rounded-xl border px-3 py-1.5 text-[11px] ${
                  blockedError
                    ? "bg-rose-50 border-rose-200 text-rose-800"
                    : "bg-[#cbf3f0]/40 border-[#2ec4b6]/40 text-[#0f766e]"
                }`}
              >
                <summary className="cursor-pointer flex items-center gap-2 font-mono font-medium">
                  {blockedError ? (
                    <ShieldAlert className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                  ) : (
                    <Wrench className="h-3.5 w-3.5 text-[#2ec4b6] shrink-0" />
                  )}
                  <span>{toolName}</span>
                  {blockedError && (
                    <span className="ml-auto px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                      BLOCKED: {blockedError.code}
                    </span>
                  )}
                </summary>
                <pre className="mt-2 text-[10px] overflow-x-auto text-slate-600">
                  {JSON.stringify(output ?? part, null, 2)}
                </pre>
              </details>

              {toolName === "preview_order" && previewData && (
                <div className="p-3 rounded-xl bg-[#cbf3f0]/50 border border-[#2ec4b6] text-xs space-y-2">
                  <div className="flex items-center justify-between font-bold text-[#0f766e]">
                    <span>Order Preview • {previewData.restaurantName}</span>
                    <span className="text-[#182026]">{formatInr(previewData.totalPaise)}</span>
                  </div>
                  {!previewData.requiresHighValueApproval && (
                    <button
                      type="button"
                      onClick={() =>
                        onPlaceOrderFromPreview(previewData.confirmationId, false)
                      }
                      className="px-3.5 py-1.5 rounded-lg bg-[#ff9f1c] hover:bg-[#e88e12] text-white font-bold shadow-2xs transition"
                    >
                      Confirm &amp; Place Order
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        }

        return null;
      })}
    </div>
  );
}
