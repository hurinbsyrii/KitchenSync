"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api } from "@/lib/backend/client";
import type { Account } from "@/lib/backend/types";
import { serviceRate, type Restaurant } from "./catalog";
import type {
  CartLine,
  CustomerIdentity,
  CustomerOrder,
  CustomerProfile,
  Fulfilment,
  Payment,
} from "./store";

type OrderInput = {
  fulfilment: Fulfilment;
  payment: Payment;
  address: string;
  tableNumber: string;
};
type Store = {
  ready: boolean;
  error: string;
  restaurants: Restaurant[];
  cart: CartLine[];
  orders: CustomerOrder[];
  favourites: string[];
  identity: CustomerIdentity | null;
  profile: CustomerProfile | null;
  cartCount: number;
  continueAsGuest: () => Promise<void>;
  continueWithEmail: (email: string) => Promise<void>;
  clearIdentity: () => Promise<void>;
  saveProfile: (profile: CustomerProfile) => Promise<void>;
  addItem: (
    restaurantId: string,
    itemId: string,
  ) => "added" | "different-restaurant" | "unavailable";
  changeQuantity: (id: string, delta: number) => void;
  removeItem: (id: string) => void;
  clearCart: () => void;
  toggleFavourite: (id: string) => void;
  placeOrder: (input: OrderInput) => Promise<CustomerOrder>;
  getOrder: (id: string) => CustomerOrder | undefined;
};
const CustomerContext = createContext<Store | null>(null);
const cartKey = "kitchensync-cart-v2";
function stored<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}

export function CustomerProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [favourites, setFavourites] = useState<string[]>([]);
  const [identity, setIdentity] = useState<CustomerIdentity | null>(null);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const locked = useRef(false);
  const requestId = useRef<string | null>(null);
  const refresh = useCallback(async () => {
    const results = await Promise.allSettled([
      api<Restaurant[]>("catalog"),
      api<CustomerOrder[]>("orders"),
      api<Account>("account"),
    ]);
    const [catalog, history, account] = results;
    if (catalog.status === "fulfilled") setRestaurants(catalog.value);
    if (history.status === "fulfilled") setOrders(history.value);
    if (account.status === "fulfilled") {
      const a = account.value;
      setIdentity(
        a.user
          ? { mode: "email", email: a.user.email }
          : localStorage.getItem("ks-guest-choice") === "yes"
            ? { mode: "guest" }
            : null,
      );
      setProfile(
        a.user
          ? {
              email: a.user.email,
              name: a.profile?.full_name || "",
              phone: a.profile?.phone || "",
              address: a.profile?.address || "",
            }
          : null,
      );
    }
    const failed = results.find((r) => r.status === "rejected");
    setError(
      failed?.status === "rejected"
        ? String(failed.reason?.message || "Unable to load customer data.")
        : "",
    );
    setReady(true);
  }, []);
  useEffect(() => {
    queueMicrotask(() => {
      const saved = stored<CartLine[]>(cartKey, []);
      setCart(
        Array.isArray(saved)
          ? saved.filter(
              (l) =>
                l &&
                typeof l.restaurantId === "string" &&
                typeof l.itemId === "string" &&
                Number.isInteger(l.quantity) &&
                l.quantity > 0 &&
                l.quantity <= 99,
            )
          : [],
      );
      const favourites = stored<string[]>("ks-favourites-v2", []);
      setFavourites(
        Array.isArray(favourites)
          ? favourites.filter((id) => typeof id === "string")
          : [],
      );
      void refresh();
    });
    const timer = setInterval(() => void refresh(), 20000);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);
  useEffect(() => {
    if (ready)
      try {
        localStorage.setItem(cartKey, JSON.stringify(cart));
      } catch {}
  }, [cart, ready]);
  useEffect(() => {
    if (ready)
      try {
        localStorage.setItem("ks-favourites-v2", JSON.stringify(favourites));
      } catch {}
  }, [favourites, ready]);
  async function continueAsGuest() {
    try {
      if (identity?.mode === "email") await api("auth/logout", {});
      localStorage.setItem("ks-guest-choice", "yes");
      setIdentity({ mode: "guest" });
      setProfile(null);
      await refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not sign out.");
    }
  }
  async function continueWithEmail(email: string) {
    await api("auth/email", { email: email.trim() });
  }
  async function clearIdentity() {
    await api("auth/logout", {});
    localStorage.removeItem("ks-guest-choice");
    setIdentity(null);
    setProfile(null);
    setOrders([]);
  }
  async function saveProfile(input: CustomerProfile) {
    if (identity?.mode !== "email") throw new Error("Sign in first.");
    if (input.email !== identity.email)
      throw new Error(
        "Your email address is managed by your verified account.",
      );
    await api("profile", {
      name: input.name,
      phone: input.phone,
      address: input.address,
    });
    setProfile(input);
  }
  function addItem(restaurantId: string, itemId: string) {
    if (locked.current) return "unavailable" as const;
    const r = restaurants.find((r) => r.id === restaurantId);
    if (!r?.available || !r.menu.find((m) => m.id === itemId)?.available)
      return "unavailable" as const;
    if (cart.some((l) => l.restaurantId !== restaurantId))
      return "different-restaurant" as const;
    requestId.current = null;
    setCart((current) =>
      current.some((l) => l.itemId === itemId)
        ? current.map((l) =>
            l.itemId === itemId
              ? { ...l, quantity: Math.min(99, l.quantity + 1) }
              : l,
          )
        : [...current, { restaurantId, itemId, quantity: 1 }],
    );
    return "added" as const;
  }
  function changeQuantity(itemId: string, delta: number) {
    if (locked.current) return;
    requestId.current = null;
    setCart((current) =>
      current.map((l) =>
        l.itemId === itemId
          ? { ...l, quantity: Math.max(1, Math.min(99, l.quantity + delta)) }
          : l,
      ),
    );
  }
  function removeItem(id: string) {
    if (locked.current) return;
    requestId.current = null;
    setCart((current) => current.filter((l) => l.itemId !== id));
  }
  async function placeOrder(input: OrderInput) {
    if (locked.current) throw new Error("Your order is being submitted.");
    if (!cart.length) throw new Error("Your cart is empty.");
    if (!identity) throw new Error("Choose guest access or sign in first.");
    locked.current = true;
    requestId.current ??= crypto.randomUUID();
    try {
      const { id } = await api<{ id: string }>("orders", {
        id: requestId.current,
        restaurantId: cart[0].restaurantId,
        fulfilment: input.fulfilment,
        address: input.address,
        tableNumber: input.tableNumber,
        customerName: profile?.name || "Guest",
        lines: cart.map((l) => ({ itemId: l.itemId, quantity: l.quantity })),
      });
      const history = await api<CustomerOrder[]>("orders");
      const order = history.find((o) => o.id === id);
      if (!order)
        throw new Error(
          "Order saved, but status could not be loaded. Retry to recover it.",
        );
      setOrders(history);
      setCart([]);
      requestId.current = null;
      return order;
    } finally {
      locked.current = false;
    }
  }
  const value: Store = {
    ready,
    error,
    restaurants,
    cart,
    orders,
    favourites,
    identity,
    profile,
    cartCount: cart.reduce((sum, l) => sum + l.quantity, 0),
    continueAsGuest,
    continueWithEmail,
    clearIdentity,
    saveProfile,
    addItem,
    changeQuantity,
    removeItem,
    clearCart: () => {
      if (!locked.current) {
        requestId.current = null;
        setCart([]);
      }
    },
    toggleFavourite: (id) =>
      setFavourites((current) =>
        current.includes(id)
          ? current.filter((v) => v !== id)
          : [...current, id],
      ),
    placeOrder,
    getOrder: (id) => orders.find((o) => o.id === id),
  };
  return (
    <CustomerContext.Provider value={value}>
      {children}
    </CustomerContext.Provider>
  );
}
export function useCustomer() {
  const value = useContext(CustomerContext);
  if (!value) throw new Error("CustomerProvider is missing.");
  return value;
}
export function getCartDetails(cart: CartLine[], restaurants: Restaurant[]) {
  const restaurant = restaurants.find((r) => r.id === cart[0]?.restaurantId);
  const lines = cart.flatMap((line) => {
    const item = restaurant?.menu.find((m) => m.id === line.itemId);
    return item ? [{ ...line, item }] : [];
  });
  const subtotalCents = lines.reduce(
    (sum, l) => sum + l.item.priceCents * l.quantity,
    0,
  );
  return {
    restaurant,
    lines,
    subtotalCents,
    serviceCents: Math.round(subtotalCents * serviceRate),
  };
}
