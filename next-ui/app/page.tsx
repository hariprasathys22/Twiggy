"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import {
  AlertTriangle,
  CheckCircle2,
  ChefHat,
  Clock,
  Loader2,
  LogIn,
  LogOut,
  Minus,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  User,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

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

export default function GeniePage() {
  const [city, setCity] = useState<string>("Bengaluru");
  const [diet, setDiet] = useState<(typeof DIETS)[number]>("veg");
  const [allergens, setAllergens] = useState<string[]>(["peanut"]);
  const [budgetInr, setBudgetInr] = useState<number>(500);

  const [token, setToken] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authEmail, setAuthEmail] = useState<string>("");
  const [authPassword, setAuthPassword] = useState<string>("");
  const [authAddress, setAuthAddress] = useState<string>("MG Road, Bengaluru");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState<boolean>(false);

  const [sessionLoading, setSessionLoading] = useState<boolean>(false);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [cart, setCart] = useState<CartState | null>(null);
  const [preview, setPreview] = useState<OrderPreviewState | null>(null);
  const [highValueChecked, setHighValueChecked] = useState<boolean>(false);
  const [activeOrder, setActiveOrder] = useState<OrderState | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<boolean>(false);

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
        // ignore transient poll errors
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

  const createSession = useCallback(async () => {
    setSessionLoading(true);
    setSessionError(null);
    setPreview(null);
    setActiveOrder(null);
    setActionError(null);
    try {
      const res = await fetch(`${API_URL}/api/eval/token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          city,
          diet,
          allergens,
          budgetPaise: Math.max(100, Math.round(budgetInr * 100)),
        }),
      });
      const data = (await res.json()) as { token?: string; error?: { message: string } };
      if (!res.ok || !data.token) {
        throw new Error(data.error?.message || "Failed to initialize session");
      }
      setToken(data.token);
      await refreshCart(data.token);
    } catch (err) {
      setSessionError(err instanceof Error ? err.message : "Failed to connect to API");
    } finally {
      setSessionLoading(false);
    }
  }, [allergens, budgetInr, city, diet, refreshCart]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const savedToken =
          typeof window !== "undefined" ? window.localStorage.getItem("twiggy_token") : null;
        const savedEmail =
          typeof window !== "undefined" ? window.localStorage.getItem("twiggy_email") : null;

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
            if (!cancelled) {
              setToken(savedToken);
              setUserEmail(savedEmail);
              setCity(meData.profile.city);
              setDiet(meData.profile.diet);
              setAllergens(meData.profile.allergens);
              setBudgetInr(Math.round(meData.profile.budgetPaise / 100));
            }
            return;
          }
          window.localStorage.removeItem("twiggy_token");
          window.localStorage.removeItem("twiggy_email");
        }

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
        const data = (await res.json()) as { token?: string; error?: { message: string } };
        if (!cancelled && res.ok && data.token) {
          setToken(data.token);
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
      await refreshCart(data.token);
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
    void createSession();
  };

  const submitPrompt = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || !token || isStreaming) return;
    setInput("");
    void sendMessage({ text: trimmed });
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col">
      {/* Top Profile & Guardrail Bar */}
      <header className="border-b border-zinc-800 bg-zinc-900/80 backdrop-blur px-4 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <ChefHat className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight flex items-center gap-1.5">
                Twiggy Genie
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  Guardrails Active
                </span>
              </h1>
              <p className="text-xs text-zinc-400">
                The model proposes, the code decides.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="bg-zinc-950 border border-zinc-700 rounded-md px-2.5 py-1.5 text-zinc-200"
              aria-label="City"
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={diet}
              onChange={(e) => setDiet(e.target.value as (typeof DIETS)[number])}
              className="bg-zinc-950 border border-zinc-700 rounded-md px-2.5 py-1.5 text-zinc-200"
              aria-label="Diet"
            >
              {DIETS.map((d) => (
                <option key={d} value={d}>
                  Diet: {d}
                </option>
              ))}
            </select>

            <label className="flex items-center gap-1.5 bg-zinc-950 border border-zinc-700 rounded-md px-2.5 py-1">
              <span className="text-zinc-400">Budget ₹</span>
              <input
                type="number"
                min={50}
                max={20000}
                value={budgetInr}
                onChange={(e) => setBudgetInr(Number(e.target.value) || 300)}
                className="w-16 bg-transparent text-zinc-100 focus:outline-none"
              />
            </label>

            <button
              type="button"
              onClick={() => {
                setMessages([]);
                void createSession();
              }}
              disabled={sessionLoading}
              className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-medium transition"
            >
              {sessionLoading ? "Applying..." : "Apply Profile"}
            </button>

            {userEmail ? (
              <div className="flex items-center gap-1.5 pl-2 border-l border-zinc-800">
                <span className="text-zinc-300 flex items-center gap-1">
                  <User className="h-3.5 w-3.5 text-emerald-400" />
                  {userEmail}
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="px-2.5 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center gap-1"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  setAuthModalOpen(true);
                }}
                className="px-3 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 font-medium flex items-center gap-1.5 transition"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In / Register
              </button>
            )}
          </div>
        </div>

        {/* Allergens strip */}
        <div className="max-w-7xl mx-auto mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-zinc-400 mr-1">Allergens:</span>
          {ALLERGENS.map((a) => {
            const active = allergens.includes(a);
            return (
              <button
                key={a}
                type="button"
                onClick={() => toggleAllergen(a)}
                className={`px-2 py-0.5 rounded-full border transition ${
                  active
                    ? "bg-rose-500/20 border-rose-500/50 text-rose-300"
                    : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-700"
                }`}
              >
                {a}
              </button>
            );
          })}
          {sessionError && (
            <span className="ml-auto text-rose-400 flex items-center gap-1">
              <AlertTriangle className="h-3.5 w-3.5" />
              {sessionError}
            </span>
          )}
        </div>
      </header>

      {/* Main 2-column layout */}
      <main className="flex-1 max-w-7xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-4 p-4">
        {/* Chat Column */}
        <section className="lg:col-span-8 flex flex-col bg-zinc-900/50 border border-zinc-800 rounded-xl overflow-hidden min-h-[70vh]">
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 && (
              <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4">
                <Sparkles className="h-8 w-8 text-emerald-400 mb-3" />
                <h2 className="text-lg font-medium text-zinc-100">
                  What are you craving in {city}?
                </h2>
                <p className="text-sm text-zinc-400 mt-1 max-w-md">
                  Every dish is verified against your <strong className="text-zinc-200">{diet}</strong> diet
                  {allergens.length > 0 ? ` and excludes ${allergens.join(", ")}` : ""}.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {[
                    "Order something spicy under ₹300 that arrives in 30 minutes",
                    "Show me top rated restaurants nearby",
                    "Find a quick lunch under ₹250",
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => submitPrompt(prompt)}
                      className="text-xs px-3 py-2 rounded-lg bg-zinc-800/80 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 transition text-left"
                    >
                      {prompt}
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
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                Genie is thinking...
              </div>
            )}

            {error && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                Chat error: {error.message}
              </div>
            )}
          </div>

          {/* Chat Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitPrompt(input);
            }}
            className="border-t border-zinc-800 p-3 bg-zinc-900/90 flex gap-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                token ? "Ask Genie to find dishes, edit cart, or preview order..." : "Connecting..."
              }
              disabled={!token || isStreaming}
              className="flex-1 bg-zinc-950 border border-zinc-700 rounded-lg px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={!token || isStreaming || !input.trim()}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-medium flex items-center gap-1.5 transition"
            >
              <Send className="h-4 w-4" />
              Send
            </button>
          </form>
        </section>

        {/* Live Cart, Safety Receipt & Order Tracker */}
        <aside className="lg:col-span-4 space-y-4">
          {actionError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-start gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{actionError}</span>
            </div>
          )}

          {/* Cart Card */}
          <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <ShoppingBag className="h-4 w-4 text-emerald-400" />
                Live Cart
              </h2>
              {cart?.etaMinutes && (
                <span className="text-xs text-zinc-400 flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  {cart.etaMinutes} min
                </span>
              )}
            </div>

            {!cart || cart.items.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 text-center">
                Your cart is empty. Ask Genie to add safe dishes!
              </p>
            ) : (
              <>
                <p className="text-xs text-zinc-400 mb-2">{cart.restaurantName}</p>
                <ul className="space-y-2 divide-y divide-zinc-800/70">
                  {cart.items.map((item) => (
                    <li key={item.dishId} className="pt-2 first:pt-0 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-zinc-200 truncate">{item.name}</p>
                        <p className="text-[11px] text-zinc-400">
                          {formatInr(item.unitPricePaise)} × {item.quantity} ={" "}
                          {formatInr(item.lineTotalPaise)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleUpdateQty(item.dishId, item.quantity - 1)}
                          className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                          aria-label="Decrease quantity"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleUpdateQty(item.dishId, item.quantity + 1)}
                          className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                          aria-label="Increase quantity"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleUpdateQty(item.dishId, 0)}
                          className="p-1 rounded bg-zinc-800 hover:bg-rose-900/50 text-zinc-400 hover:text-rose-300"
                          aria-label="Remove item"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="mt-4 pt-3 border-t border-zinc-800 flex items-center justify-between">
                  <span className="text-xs text-zinc-400">Subtotal</span>
                  <span className="text-sm font-semibold">{formatInr(cart.subtotalPaise)}</span>
                </div>

                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handlePreviewOrder()}
                  className="mt-3 w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-medium transition"
                >
                  Preview Order & Run Safety Checks
                </button>
              </>
            )}
          </div>

          {/* Safety Receipt & Confirmation Card */}
          {preview && (
            <div className="bg-emerald-950/20 border border-emerald-500/30 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-emerald-300 flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4" />
                  Safety Receipt
                </h3>
                <span className="text-xs text-zinc-400">{formatInr(preview.totalPaise)}</span>
              </div>

              <ul className="space-y-1.5">
                {preview.safetyReceipt.map((check) => (
                  <li key={check.rule} className="text-xs flex items-start gap-2 text-zinc-300">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{check.detail}</span>
                  </li>
                ))}
              </ul>

              {preview.requiresHighValueApproval && (
                <label className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={highValueChecked}
                    onChange={(e) => setHighValueChecked(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    This order is above ₹2,000 ({formatInr(preview.totalPaise)}). Check to
                    explicitly approve placing it.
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
                className="w-full py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 font-semibold text-xs transition"
              >
                Confirm & Place Order
              </button>
            </div>
          )}

          {/* Active Order Tracker */}
          {activeOrder && (
            <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Order Status</h3>
                <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 uppercase tracking-wide">
                  {activeOrder.status.replace(/_/g, " ")}
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                Total: {formatInr(activeOrder.totalPaise)} • ETA {activeOrder.etaMinutes} min
              </p>
              {activeOrder.status !== "delivered" && activeOrder.status !== "cancelled" && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleCancelOrder(activeOrder.id)}
                  className="mt-2 w-full py-1.5 rounded-lg bg-zinc-800 hover:bg-rose-900/50 text-zinc-300 hover:text-rose-200 text-xs flex items-center justify-center gap-1 transition"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Cancel Order
                </button>
              )}
            </div>
          )}
        </aside>
      </main>

      {/* Sign In / Register Modal */}
      {authModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">
                {authMode === "login" ? "Sign in to Twiggy" : "Create Twiggy Account"}
              </h2>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                className="p-1 rounded-md text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-950 rounded-lg border border-zinc-800 text-xs">
              <button
                type="button"
                onClick={() => {
                  setAuthMode("login");
                  setAuthError(null);
                }}
                className={`py-1.5 rounded-md font-medium transition ${
                  authMode === "login"
                    ? "bg-emerald-600 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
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
                className={`py-1.5 rounded-md font-medium transition ${
                  authMode === "register"
                    ? "bg-emerald-600 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Register
              </button>
            </div>

            <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-3 text-xs">
              <div>
                <label className="block text-zinc-400 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-zinc-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-zinc-400 mb-1">Password (min 8 chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-zinc-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              {authMode === "register" && (
                <div>
                  <label className="block text-zinc-400 mb-1">
                    Delivery Address (uses your selected City, Diet, Allergens & Budget)
                  </label>
                  <input
                    type="text"
                    required
                    value={authAddress}
                    onChange={(e) => setAuthAddress(e.target.value)}
                    placeholder="12th Main, Indiranagar"
                    className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              {authError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-medium transition"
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
              className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap ${
                isUser
                  ? "bg-emerald-600 text-white"
                  : "bg-zinc-800/90 text-zinc-100 border border-zinc-700/60"
              }`}
            >
              {part.text}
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
            <div key={idx} className="max-w-[90%] w-full space-y-2">
              <details
                className={`rounded-lg border px-3 py-2 text-xs ${
                  blockedError
                    ? "bg-rose-950/30 border-rose-500/40 text-rose-200"
                    : "bg-zinc-950/70 border-zinc-800 text-zinc-300"
                }`}
              >
                <summary className="cursor-pointer flex items-center gap-2 font-mono">
                  {blockedError ? (
                    <ShieldAlert className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                  ) : (
                    <Wrench className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  )}
                  <span>{toolName}</span>
                  {blockedError && (
                    <span className="ml-auto px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px]">
                      BLOCKED: {blockedError.code}
                    </span>
                  )}
                </summary>
                <pre className="mt-2 text-[11px] overflow-x-auto text-zinc-400">
                  {JSON.stringify(output ?? part, null, 2)}
                </pre>
              </details>

              {toolName === "preview_order" && previewData && (
                <div className="p-3 rounded-lg bg-emerald-950/25 border border-emerald-500/30 text-xs space-y-2">
                  <div className="flex items-center justify-between font-medium text-emerald-300">
                    <span>Order Preview • {previewData.restaurantName}</span>
                    <span>{formatInr(previewData.totalPaise)}</span>
                  </div>
                  {!previewData.requiresHighValueApproval && (
                    <button
                      type="button"
                      onClick={() =>
                        onPlaceOrderFromPreview(previewData.confirmationId, false)
                      }
                      className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                    >
                      Confirm & Place Order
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
