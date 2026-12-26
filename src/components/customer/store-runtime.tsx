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
import { useRouter, useSearchParams } from "next/navigation";
import { api, BackendRequestError } from "@/lib/backend/client";
import type { CustomerTable } from "@/lib/backend/types";
import type {
  CheckoutPaymentMethod,
  DiningBill,
} from "@/lib/restaurant-payment";
import {
  customerVisitHeader,
  customerVisitKey,
  newGuestVisit,
  phoneVisit,
  readCustomerVisit,
  readVisitCart,
  saveVisitCart,
  visitCartKey,
  type CustomerVisit,
} from "@/lib/customer-visit";
import { customerPhoneKey } from "./phone";
import { calculateOrderCharges } from "@/lib/restaurant-charges";
import { type Restaurant, type RestaurantReview } from "./catalog";
import type {
  CartLine,
  CustomerIdentity,
  CustomerOrder,
  CustomerProfile,
  Fulfilment,
} from "./store";

type OrderInput = {
  fulfilment: Fulfilment;
  address: string;
  tableNumber: string;
};
type Store = {
  ready: boolean;
  error: string;
  restaurants: Restaurant[];
  table: CustomerTable | null;
  tableCode: string | null;
  tableError: string;
  tableAccess: boolean;
  verifyTablePin: (pin: string) => Promise<void>;
  cart: CartLine[];
  orders: CustomerOrder[];
  completedVisitOrders: CustomerOrder[];
  finishVisit: () => void;
  favourites: string[];
  identity: CustomerIdentity | null;
  profile: CustomerProfile | null;
  cartCount: number;
  continueAsGuest: () => Promise<void>;
  continueWithPhone: (phone: string) => Promise<void>;
  continueWithEmail: (email: string) => Promise<{ message: string }>;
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
  startTableBill: (
    visitId: string,
    method: CheckoutPaymentMethod,
  ) => Promise<DiningBill>;
  submitReview: (
    orderId: string,
    itemId: string | null,
    rating: number,
    comment: string,
  ) => Promise<void>;
  getOrder: (id: string) => CustomerOrder | undefined;
};
const CustomerContext = createContext<Store | null>(null);
const tableVisitKey = "ks-dining-table-visit";
function stored<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}
export function CustomerProvider({ children }: { children: ReactNode }) {
  const code = useSearchParams().get("table");
  const tableCode =
    code === null
      ? null
      : /^[0-9a-f-]{36}$/i.test(code)
        ? code.toLowerCase()
        : "invalid";
  return (
    <CustomerSession key={tableCode ?? ""} tableCode={tableCode}>
      {children}
    </CustomerSession>
  );
}

function CustomerSession({
  children,
  tableCode,
}: {
  children: ReactNode;
  tableCode: string | null;
}) {
  const router = useRouter();
  const [visit, setVisit] = useState<CustomerVisit | null>(null);
  const visitRef = useRef<CustomerVisit | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [table, setTable] = useState<Store["table"]>(null);
  const tableRef = useRef<Store["table"]>(null);
  const [tableError, setTableError] = useState("");
  const [tableAccessGrant, setTableAccessGrant] = useState<{
    visitId: string;
    token: string;
  } | null>(null);
  const tableAccess =
    !!table?.visitId &&
    tableAccessGrant?.visitId === table.visitId &&
    tableAccessGrant.token === visit?.token;
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [completedVisitOrders, setCompletedVisitOrders] = useState<
    CustomerOrder[]
  >([]);
  const [favourites, setFavourites] = useState<string[]>([]);
  const [identity, setIdentity] = useState<CustomerIdentity | null>(null);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const locked = useRef(false);
  const orderRevision = useRef(0);
  const request = useRef<{ id: string; payload: string } | null>(null);
  async function startTableBill(
    visitId: string,
    method: CheckoutPaymentMethod,
  ) {
    const visit = visitRef.current;
    if (!visit) throw new Error("Your customer visit has ended.");
    return api<DiningBill>("table/bill", { visitId, method }, undefined, {
      [customerVisitHeader]: visit.token,
    });
  }
  const endTableVisit = useCallback(
    (current: CustomerVisit) => {
      if (current !== visitRef.current || locked.current) return;
      // Phone carts and order capabilities remain available for the next login.
      if (current.mode === "guest")
        sessionStorage.removeItem(visitCartKey(current));
      sessionStorage.removeItem(customerVisitKey);
      sessionStorage.removeItem(customerPhoneKey);
      sessionStorage.removeItem("ks-customer-entry-v2");
      visitRef.current = null;
      request.current = null;
      setVisit(null);
      setTableAccessGrant(null);
      setIdentity(null);
      setProfile(null);
      setCart([]);
      setOrders([]);
      setCompletedVisitOrders([]);
      const currentTable = tableRef.current;
      if (currentTable)
        router.replace(
          tableHref(
            `/customer/restaurants/${currentTable.restaurantId}`,
            tableCode,
          ),
        );
    },
    [router, tableCode],
  );
  const refresh = useCallback(async () => {
    const current = visitRef.current;
    const revision = orderRevision.current;
    const results = await Promise.allSettled([
      api<Restaurant[]>("catalog"),
      current
        ? api<CustomerOrder[]>("orders", undefined, undefined, {
            [customerVisitHeader]: current.token,
          })
        : Promise.resolve([] as CustomerOrder[]),
    ]);
    // Discard responses from a visit that was replaced while loading.
    if (current !== visitRef.current) return;
    const [catalog, history] = results;
    if (
      history.status === "fulfilled" &&
      revision === orderRevision.current &&
      !locked.current
    ) {
      const currentTable = tableRef.current;
      const tableOrders = history.value.filter(
        (order) =>
          order.fulfilment === "dine-in" &&
          order.restaurantId === currentTable?.restaurantId &&
          order.tableNumber === currentTable?.label &&
          (currentTable.visitId == null ||
            order.tableVisitId === currentTable.visitId),
      );
      // A completed order must not end a visit with another order still open.
      const allFinished = tableOrders.every((order) =>
        ["COMPLETED", "REJECTED", "CANCELLED"].includes(order.status),
      );
      setCompletedVisitOrders(
        current && currentTable && allFinished
          ? tableOrders.filter(
              (order) =>
                order.status === "COMPLETED" &&
                (current.mode === "guest" ||
                  !current.completedOrderIds?.includes(order.id)),
            )
          : [],
      );
      setOrders(history.value);
    }
    if (catalog.status === "fulfilled") setRestaurants(catalog.value);
    const failed = results.find((r) => r.status === "rejected");
    setError(
      failed?.status === "rejected"
        ? String(failed.reason?.message || "Unable to load customer data.")
        : "",
    );
    setReady(true);
  }, []);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const saved = readCustomerVisit();
      visitRef.current = saved;
      setVisit(saved);
      setIdentity(
        saved?.mode === "phone"
          ? { mode: "phone", phone: saved.phone }
          : saved
            ? { mode: "guest" }
            : null,
      );
      setCart(saved ? readVisitCart(saved) : []);
      const favourites = stored<string[]>("ks-favourites-v2", []);
      setFavourites(
        Array.isArray(favourites)
          ? favourites.filter((id) => typeof id === "string")
          : [],
      );
      void refresh();
    });
    // Refresh both kitchen availability and table completion on open screens.
    const timer = setInterval(() => void refresh(), 5000);
    const onFocus = () => void refresh();
    const onStorage = (event: StorageEvent) => {
      if (event.key === "ks-catalog-sync") void refresh();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("storage", onStorage);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("storage", onStorage);
    };
  }, [refresh]);
  useEffect(() => {
    if (!tableCode) return;
    let active = true;
    let loading = false;
    async function refreshTable() {
      if (loading || locked.current) return;
      loading = true;
      try {
        const token = visitRef.current?.token;
        const next = await api<CustomerTable>(
          `table?code=${tableCode}`,
          undefined,
          undefined,
          token ? { [customerVisitHeader]: token } : undefined,
        );
        if (!active || locked.current) return;
        const previous = tableRef.current;
        tableRef.current = next;
        if (next.visitId) {
          const key = `${tableCode}:${next.visitId}`;
          const last =
            sessionStorage.getItem(tableVisitKey) ??
            (previous?.visitId ? `${tableCode}:${previous.visitId}` : null);
          const current = visitRef.current;
          if (last && last !== key && current) endTableVisit(current);
          sessionStorage.setItem(tableVisitKey, key);
          if (next.accessGranted && token && token === visitRef.current?.token)
            setTableAccessGrant({ visitId: next.visitId, token });
        }
        setTable(next);
        setTableError("");
        if (!previous || previous.visitId !== next.visitId) void refresh();
      } catch (error) {
        if (
          active &&
          (!tableRef.current ||
            (error instanceof BackendRequestError && error.status === 404))
        ) {
          tableRef.current = null;
          setTable(null);
          setTableError(
            error instanceof Error
              ? error.message
              : "Could not load this table.",
          );
        }
      } finally {
        loading = false;
      }
    }
    void refreshTable();
    const timer = setInterval(() => void refreshTable(), 5000);
    const onFocus = () => void refreshTable();
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [tableCode, refresh, endTableVisit, visit?.token]);
  useEffect(() => {
    if (ready && visit)
      try {
        saveVisitCart(visit, cart);
      } catch {}
  }, [cart, ready, visit]);
  useEffect(() => {
    if (visit?.mode !== "phone") return;
    const current = visit;
    const onStorage = (event: StorageEvent) => {
      if (
        event.storageArea === localStorage &&
        event.key === visitCartKey(current)
      )
        setCart(readVisitCart(current));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [visit]);
  useEffect(() => {
    if (ready)
      try {
        localStorage.setItem("ks-favourites-v2", JSON.stringify(favourites));
      } catch {}
  }, [favourites, ready]);
  async function activateVisit(next: CustomerVisit) {
    if (locked.current) throw new Error("Wait until your order is submitted.");
    const previous = visitRef.current;
    if (previous?.mode === "phone") saveVisitCart(previous, cart);
    else if (previous) sessionStorage.removeItem(visitCartKey(previous));
    sessionStorage.setItem(customerVisitKey, JSON.stringify(next));
    if (next.mode === "phone")
      sessionStorage.setItem(customerPhoneKey, next.phone);
    else sessionStorage.removeItem(customerPhoneKey);
    visitRef.current = next;
    request.current = null;
    setVisit(next);
    setIdentity(
      next.mode === "phone"
        ? { mode: "phone", phone: next.phone }
        : { mode: "guest" },
    );
    setProfile(null);
    setCart(readVisitCart(next));
    setOrders([]);
    setCompletedVisitOrders([]);
    setError("");
    await refresh();
  }
  async function continueAsGuest() {
    // Each explicit guest entry gets an entirely new cart and order capability.
    await activateVisit(newGuestVisit());
  }
  async function continueWithPhone(phone: string) {
    const next = phoneVisit(phone);
    const history = await api<CustomerOrder[]>("orders", undefined, undefined, {
      [customerVisitHeader]: next.token,
    });
    // Restored completed orders belong to earlier visits, so they must not
    // immediately sign the customer out again. Persist this across reloads.
    await activateVisit({
      ...next,
      completedOrderIds: history
        .filter(
          (order) =>
            order.status === "COMPLETED" && order.paymentStatus !== "UNPAID",
        )
        .map((order) => order.id),
    });
  }
  async function continueWithEmail(email: string) {
    return api<{ message: string }>("auth/email", { email: email.trim() });
  }
  async function verifyTablePin(pin: string) {
    const current = visitRef.current;
    const visitId = tableRef.current?.visitId;
    if (!current || !tableCode || !visitId)
      throw new Error("Ask staff to seat your party before entering a PIN.");
    await api("table/access", { tableId: tableCode, visitId, pin }, undefined, {
      [customerVisitHeader]: current.token,
    });
    if (visitRef.current !== current || tableRef.current?.visitId !== visitId)
      throw new Error(
        "This table visit has changed. Ask staff for the current PIN.",
      );
    setTableAccessGrant({ visitId, token: current.token });
  }
  async function clearIdentity() {
    if (locked.current) throw new Error("Wait until your order is submitted.");
    const current = visitRef.current;
    if (current?.mode === "phone") saveVisitCart(current, cart);
    else if (current) sessionStorage.removeItem(visitCartKey(current));
    sessionStorage.removeItem(customerVisitKey);
    sessionStorage.removeItem(customerPhoneKey);
    sessionStorage.removeItem("ks-customer-entry-v2");
    visitRef.current = null;
    request.current = null;
    setVisit(null);
    setTableAccessGrant(null);
    setIdentity(null);
    setProfile(null);
    setCart([]);
    setOrders([]);
    setCompletedVisitOrders([]);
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
    if (locked.current || (tableCode && table?.restaurantId !== restaurantId))
      return "unavailable" as const;
    const r = restaurants.find((r) => r.id === restaurantId);
    const item = r?.menu.find((m) => m.id === itemId);
    const inCart = cart.find((line) => line.itemId === itemId)?.quantity ?? 0;
    if (
      !r?.available ||
      !item?.available ||
      (item.remainingQuantity !== undefined &&
        inCart >= item.remainingQuantity) ||
      inCart >= 99
    )
      return "unavailable" as const;
    if (cart.some((l) => l.restaurantId !== restaurantId))
      return "different-restaurant" as const;
    setCart((current) =>
      current.some((l) => l.itemId === itemId)
        ? current.map((l) =>
            l.itemId === itemId
              ? {
                  ...l,
                  quantity: Math.min(
                    99,
                    item.remainingQuantity ?? 99,
                    l.quantity + 1,
                  ),
                }
              : l,
          )
        : [...current, { restaurantId, itemId, quantity: 1 }],
    );
    return "added" as const;
  }
  function changeQuantity(itemId: string, delta: number) {
    if (locked.current) return;
    const item = restaurants
      .find((restaurant) => restaurant.id === cart[0]?.restaurantId)
      ?.menu.find((menuItem) => menuItem.id === itemId);
    if (delta > 0 && !item?.available) return;
    setCart((current) =>
      current.map((l) =>
        l.itemId === itemId
          ? {
              ...l,
              quantity: Math.max(
                1,
                Math.min(99, item?.remainingQuantity ?? 99, l.quantity + delta),
              ),
            }
          : l,
      ),
    );
  }
  function removeItem(id: string) {
    if (locked.current) return;
    setCart((current) => current.filter((l) => l.itemId !== id));
  }
  async function placeOrder(input: OrderInput) {
    if (locked.current) throw new Error("Your order is being submitted.");
    if (!cart.length) throw new Error("Your cart is empty.");
    const current = visitRef.current;
    if (!current)
      throw new Error("Choose guest access or a phone number first.");
    const headers = { [customerVisitHeader]: current.token };
    if (tableCode && table?.restaurantId !== cart[0].restaurantId)
      throw new Error("Scan the QR code at your table again.");
    if (tableCode && table?.visitId === null)
      throw new Error("Ask staff to seat your party before placing an order.");
    if (table?.pinRequired && !tableAccess)
      throw new Error("Enter the table PIN before placing an order.");
    if (!identity && !tableCode)
      throw new Error("Choose guest access or sign in first.");
    const restaurant = restaurants.find(
      (entry) => entry.id === cart[0].restaurantId,
    );
    if (!restaurant?.available)
      throw new Error("Kitchen closed. Please wait until the kitchen reopens.");
    for (const line of cart) {
      const item = restaurant.menu.find((item) => item.id === line.itemId);
      if (!item?.available)
        throw new Error(
          "An item in your cart is temporarily unavailable. Please update your cart.",
        );
      const remaining = item.remainingQuantity;
      if (remaining !== undefined && line.quantity > remaining)
        throw new Error(
          "A menu item has fewer portions remaining than your cart requests. Please update your cart.",
        );
    }
    const data = {
      restaurantId: cart[0].restaurantId,
      fulfilment: input.fulfilment,
      address: input.address,
      tableNumber: input.tableNumber,
      tableCode: tableCode ?? undefined,
      tableVisitId: tableCode ? (table?.visitId ?? undefined) : undefined,
      customerName: profile?.name || "Guest",
      lines: cart.map((l) => ({ itemId: l.itemId, quantity: l.quantity })),
    };
    const payload = JSON.stringify(data);
    if (request.current?.payload !== payload)
      request.current = { id: crypto.randomUUID(), payload };
    locked.current = true;
    orderRevision.current++;
    try {
      const { id } = await api<{ id: string }>(
        "orders",
        {
          id: request.current.id,
          ...data,
        },
        undefined,
        headers,
      );
      const history = await api<CustomerOrder[]>(
        "orders",
        undefined,
        undefined,
        headers,
      );
      const order = history.find((o) => o.id === id);
      if (!order)
        throw new Error(
          "Order saved, but status could not be loaded. Retry to recover it.",
        );
      setOrders(history);
      void api<Restaurant[]>("catalog")
        .then(setRestaurants)
        .catch(() => {});
      try {
        saveVisitCart(current, []);
      } catch {}
      setCart([]);
      request.current = null;
      return order;
    } catch (error) {
      // A kitchen may have closed after the last catalog refresh.
      void api<Restaurant[]>("catalog")
        .then(setRestaurants)
        .catch(() => {});
      throw error;
    } finally {
      locked.current = false;
    }
  }
  async function submitReview(
    orderId: string,
    itemId: string | null,
    rating: number,
    comment: string,
  ) {
    const current = visitRef.current;
    if (!current)
      throw new Error("Choose guest access or a phone number first.");
    const review = await api<RestaurantReview>(
      "reviews",
      {
        orderId,
        itemId,
        rating,
        comment: comment.trim(),
      },
      undefined,
      { [customerVisitHeader]: current.token },
    );
    const restaurantId =
      orders.find((order) => order.id === orderId)?.restaurantId ??
      completedVisitOrders.find((order) => order.id === orderId)?.restaurantId;
    const applyReview = (list: CustomerOrder[]) =>
      list.map((order) => {
        if (order.id !== orderId) return order;
        if (!itemId) return { ...order, review };
        return {
          ...order,
          lines: order.lines.map((line) =>
            line.itemId === itemId ? { ...line, review } : line,
          ),
        };
      });
    setOrders(applyReview);
    setCompletedVisitOrders(applyReview);
    if (restaurantId) {
      setRestaurants((current) =>
        current.map((restaurant) => {
          if (restaurant.id !== restaurantId) return restaurant;
          const count = restaurant.reviews + 1;
          return {
            ...restaurant,
            reviews: count,
            rating:
              Math.round(
                ((restaurant.rating * restaurant.reviews + rating) / count) *
                  10,
              ) / 10,
            reviewEntries: [review, ...(restaurant.reviewEntries ?? [])].slice(
              0,
              10,
            ),
            menu: restaurant.menu.map((item) => {
              if (!itemId || item.id !== itemId) return item;
              const itemCount = (item.reviews ?? 0) + 1;
              return {
                ...item,
                reviews: itemCount,
                rating:
                  Math.round(
                    (((item.rating ?? 0) * (item.reviews ?? 0) + rating) /
                      itemCount) *
                      10,
                  ) / 10,
                reviewEntries: [review, ...(item.reviewEntries ?? [])].slice(
                  0,
                  10,
                ),
              };
            }),
          };
        }),
      );
    }
    await refresh();
  }
  const value: Store = {
    ready,
    error,
    restaurants,
    table,
    tableCode,
    tableError,
    tableAccess,
    verifyTablePin,
    cart,
    orders,
    completedVisitOrders,
    finishVisit: () => {
      const visit = visitRef.current;
      const bill = tableRef.current?.bill;
      if (
        visit &&
        (bill
          ? bill.status === "paid"
          : completedVisitOrders.length > 0 &&
            completedVisitOrders.every(
              (order) => order.paymentStatus !== "UNPAID",
            ))
      )
        endTableVisit(visit);
    },
    favourites,
    identity,
    profile,
    cartCount: cart.reduce((sum, l) => sum + l.quantity, 0),
    continueAsGuest,
    continueWithPhone,
    continueWithEmail,
    clearIdentity,
    saveProfile,
    addItem,
    changeQuantity,
    removeItem,
    clearCart: () => {
      if (!locked.current) {
        request.current = null;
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
    startTableBill,
    submitReview,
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
export function tableHref(path: string, code: string | null) {
  return code ? `${path}?table=${encodeURIComponent(code)}` : path;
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
  const originalSubtotalCents = lines.reduce((sum, l) => {
    const originalPriceCents =
      (l.item.discountPercent ?? 0) > 0
        ? (l.item.originalPriceCents ?? l.item.priceCents)
        : l.item.priceCents;
    return sum + originalPriceCents * l.quantity;
  }, 0);
  const { lines: chargeLines, totalChargesCents } = calculateOrderCharges(
    subtotalCents,
    restaurant?.charges,
  );
  return {
    restaurant,
    lines,
    subtotalCents,
    originalSubtotalCents,
    serviceCents: totalChargesCents,
    chargeLines,
  };
}
