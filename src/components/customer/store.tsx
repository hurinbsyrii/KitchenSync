"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { OrderChargeLine } from "@/lib/restaurant-charges";
import {
  getRestaurant,
  serviceRate,
  type MenuItem,
  type RestaurantReview,
} from "./catalog";

export type Fulfilment = "delivery" | "pickup" | "dine-in";
export type Payment =
  "cash-delivery" | "cash-pickup" | "cash-dine-in" | "fpx" | "qr" | "card";
export type CustomerIdentity =
  | { mode: "guest" }
  | { mode: "phone"; phone: string }
  | { mode: "email"; email: string };
export type CustomerProfile = {
  email: string;
  name: string;
  phone: string;
  address: string;
};
export type OrderStatus =
  | "PENDING_CONFIRMATION"
  | "CONFIRMED"
  | "PREPARING"
  | "READY"
  | "COMPLETED"
  | "REJECTED"
  | "CANCELLED";
export type CartLine = {
  restaurantId: string;
  itemId: string;
  quantity: number;
};
export type OrderLine = {
  itemId: string;
  name: string;
  image: string;
  priceCents: number;
  originalPriceCents?: number;
  discountPercent?: number;
  discountCents?: number;
  quantity: number;
  review?: RestaurantReview | null;
};
export type CustomerOrder = {
  id: string;
  restaurantId: string;
  restaurantName: string;
  lines: OrderLine[];
  fulfilment: Fulfilment;
  payment: Payment;
  address: string;
  tableNumber?: string;
  tableVisitId?: string | null;
  customerEmail?: string;
  createdAt: string;
  subtotalCents: number;
  serviceCents: number;
  deliveryCents: number;
  totalCents: number;
  discountCents?: number;
  charges?: OrderChargeLine[];
  status: OrderStatus;
  paymentStatus?: "UNPAID" | "PAID" | null;
  handledBy?: string | null;
  handledByName?: string | null;
  review?: RestaurantReview | null;
  reviewable?: boolean;
  sample?: boolean;
};

const cartKey = "kitchensync-customer-cart-v1";
const ordersKey = "kitchensync-customer-orders-v1";
const favouriteKey = "kitchensync-customer-favourites-v1";
const identityKey = "kitchensync-customer-identity-v1";
const profileKey = "kitchensync-customer-profile-v1";

const sampleConfirmedOrder: CustomerOrder = {
  id: "SAMPLE-KS1023",
  restaurantId: "taste-haven",
  restaurantName: "Taste Haven",
  lines: [
    {
      itemId: "chicken-chop",
      name: "Chicken Chop",
      image: "/images/customer/chicken-chop.webp",
      priceCents: 1890,
      quantity: 2,
    },
  ],
  fulfilment: "delivery",
  payment: "cash-delivery",
  address: "No. 12, Jalan Melati, 08000 Sungai Petani, Kedah",
  createdAt: "2026-10-28T03:24:00.000Z",
  subtotalCents: 3780,
  serviceCents: 189,
  deliveryCents: 300,
  totalCents: 4269,
  status: "CONFIRMED",
  sample: true,
};

type Store = {
  ready: boolean;
  cart: CartLine[];
  orders: CustomerOrder[];
  favourites: string[];
  identity: CustomerIdentity | null;
  profile: CustomerProfile | null;
  cartCount: number;
  continueAsGuest: () => void;
  continueWithEmail: (email: string) => void;
  clearIdentity: () => void;
  saveProfile: (profile: CustomerProfile) => void;
  addItem: (
    restaurantId: string,
    itemId: string,
  ) => "added" | "different-restaurant" | "unavailable";
  changeQuantity: (itemId: string, delta: number) => void;
  removeItem: (itemId: string) => void;
  clearCart: () => void;
  toggleFavourite: (restaurantId: string) => void;
  placeOrder: (input: {
    fulfilment: Fulfilment;
    payment: Payment;
    address: string;
    tableNumber: string;
  }) => CustomerOrder;
  getOrder: (id: string) => CustomerOrder | undefined;
};

const CustomerContext = createContext<Store | null>(null);

function readStored<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function CustomerProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [savedOrders, setSavedOrders] = useState<CustomerOrder[]>([]);
  const [favourites, setFavourites] = useState<string[]>([]);
  const [identity, setIdentity] = useState<CustomerIdentity | null>(null);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const orderLocked = useRef(false);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const storedCart = readStored<CartLine[]>(cartKey, []);
      const storedOrders = readStored<CustomerOrder[]>(ordersKey, []);
      const storedFavourites = readStored<string[]>(favouriteKey, []);
      const storedIdentity = readStored<CustomerIdentity | null>(
        identityKey,
        null,
      );
      const storedProfile = readStored<CustomerProfile | null>(
        profileKey,
        null,
      );
      setCart(
        Array.isArray(storedCart)
          ? storedCart.filter(
              (line) =>
                line &&
                typeof line.restaurantId === "string" &&
                typeof line.itemId === "string" &&
                Number.isInteger(line.quantity) &&
                line.quantity > 0 &&
                line.quantity <= 99,
            )
          : [],
      );
      setSavedOrders(Array.isArray(storedOrders) ? storedOrders : []);
      setFavourites(Array.isArray(storedFavourites) ? storedFavourites : []);
      setIdentity(
        storedIdentity?.mode === "guest" ||
          (storedIdentity?.mode === "email" &&
            typeof storedIdentity.email === "string")
          ? storedIdentity
          : null,
      );
      setProfile(
        storedProfile &&
          typeof storedProfile.email === "string" &&
          typeof storedProfile.name === "string" &&
          typeof storedProfile.phone === "string" &&
          typeof storedProfile.address === "string"
          ? storedProfile
          : null,
      );
      setReady(true);
    });
    const syncOrders = () => {
      const next = readStored<CustomerOrder[]>(ordersKey, []);
      setSavedOrders(Array.isArray(next) ? next : []);
    };
    window.addEventListener("storage", syncOrders);
    window.addEventListener("focus", syncOrders);
    return () => {
      active = false;
      window.removeEventListener("storage", syncOrders);
      window.removeEventListener("focus", syncOrders);
    };
  }, []);

  useEffect(() => {
    if (ready) localStorage.setItem(cartKey, JSON.stringify(cart));
  }, [cart, ready]);
  useEffect(() => {
    if (ready) localStorage.setItem(ordersKey, JSON.stringify(savedOrders));
  }, [savedOrders, ready]);
  useEffect(() => {
    if (ready) localStorage.setItem(favouriteKey, JSON.stringify(favourites));
  }, [favourites, ready]);
  useEffect(() => {
    if (ready) localStorage.setItem(identityKey, JSON.stringify(identity));
  }, [identity, ready]);
  useEffect(() => {
    if (ready) localStorage.setItem(profileKey, JSON.stringify(profile));
  }, [profile, ready]);

  function continueWithEmail(email: string) {
    const normalized = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized))
      throw new Error("Enter a valid email address.");
    setProfile((current) => (current?.email === normalized ? current : null));
    setIdentity({ mode: "email", email: normalized });
  }

  function saveProfile(input: CustomerProfile) {
    if (identity?.mode !== "email")
      throw new Error("Continue with an email before editing your profile.");
    const email = input.email.trim().toLowerCase();
    const name = input.name.trim();
    const phone = input.phone.trim();
    const address = input.address.trim();
    if (!name) throw new Error("Enter your name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new Error("Enter a valid email address.");
    if (phone && !/^[+\d][\d\s()-]{6,19}$/.test(phone))
      throw new Error("Enter a valid phone number.");
    setProfile({ email, name, phone, address });
    setIdentity({ mode: "email", email });
  }

  function addItem(restaurantId: string, itemId: string) {
    const restaurant = getRestaurant(restaurantId);
    const item = restaurant?.menu.find((entry) => entry.id === itemId);
    if (!restaurant?.available || !item?.available)
      return "unavailable" as const;
    if (cart.some((line) => line.restaurantId !== restaurantId))
      return "different-restaurant" as const;
    orderLocked.current = false;
    setCart((current) => {
      const existing = current.find((line) => line.itemId === itemId);
      return existing
        ? current.map((line) =>
            line.itemId === itemId
              ? { ...line, quantity: Math.min(99, line.quantity + 1) }
              : line,
          )
        : [...current, { restaurantId, itemId, quantity: 1 }];
    });
    return "added" as const;
  }

  function changeQuantity(itemId: string, delta: number) {
    setCart((current) =>
      current.map((line) =>
        line.itemId === itemId
          ? {
              ...line,
              quantity: Math.min(99, Math.max(1, line.quantity + delta)),
            }
          : line,
      ),
    );
  }

  function removeItem(itemId: string) {
    setCart((current) => current.filter((line) => line.itemId !== itemId));
  }

  function toggleFavourite(restaurantId: string) {
    setFavourites((current) =>
      current.includes(restaurantId)
        ? current.filter((id) => id !== restaurantId)
        : [...current, restaurantId],
    );
  }

  function placeOrder(input: {
    fulfilment: Fulfilment;
    payment: Payment;
    address: string;
    tableNumber: string;
  }) {
    if (orderLocked.current)
      throw new Error("This order has already been placed.");
    if (!identity)
      throw new Error(
        "Continue with email or as a guest before placing an order.",
      );
    if (!cart.length) throw new Error("Your cart is empty.");
    const restaurant = getRestaurant(cart[0].restaurantId);
    if (
      !restaurant?.available ||
      cart.some((line) => line.restaurantId !== restaurant.id)
    )
      throw new Error(
        "This restaurant is unavailable. Please review your cart.",
      );
    if (input.fulfilment === "delivery" && !input.address.trim())
      throw new Error("Enter a delivery address.");
    if (input.fulfilment === "dine-in" && !input.tableNumber.trim())
      throw new Error("Enter your table number.");
    if (
      input.payment !== "fpx" &&
      input.payment !== "card" &&
      ((input.fulfilment === "delivery" && input.payment !== "cash-delivery") ||
        (input.fulfilment === "pickup" && input.payment !== "cash-pickup") ||
        (input.fulfilment === "dine-in" && input.payment !== "cash-dine-in"))
    )
      throw new Error("Choose an available payment method.");
    const lines: OrderLine[] = cart.map((line) => {
      const item: MenuItem | undefined = restaurant.menu.find(
        (entry) => entry.id === line.itemId,
      );
      if (
        !item?.available ||
        !Number.isInteger(line.quantity) ||
        line.quantity < 1
      )
        throw new Error(
          "An item in your cart is unavailable. Please review your cart.",
        );
      return {
        itemId: item.id,
        name: item.name,
        image: item.image,
        priceCents: item.priceCents,
        quantity: line.quantity,
      };
    });
    const subtotalCents = lines.reduce(
      (sum, line) => sum + line.priceCents * line.quantity,
      0,
    );
    const serviceCents = Math.round(subtotalCents * serviceRate);
    const deliveryCents = 0;
    const order: CustomerOrder = {
      id: `KS${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`,
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      lines,
      fulfilment: input.fulfilment,
      payment: input.payment,
      tableNumber:
        input.fulfilment === "dine-in" ? input.tableNumber.trim() : undefined,
      customerEmail: identity.mode === "email" ? identity.email : undefined,
      address:
        input.fulfilment === "delivery"
          ? input.address.trim()
          : restaurant.address,
      createdAt: new Date().toISOString(),
      subtotalCents,
      serviceCents,
      deliveryCents,
      totalCents: subtotalCents + serviceCents + deliveryCents,
      status: "PENDING_CONFIRMATION",
    };
    orderLocked.current = true;
    setSavedOrders((current) => [order, ...current]);
    setCart([]);
    return order;
  }

  const orders = useMemo(
    () => [...savedOrders, sampleConfirmedOrder],
    [savedOrders],
  );
  const store: Store = {
    ready,
    cart,
    orders,
    favourites,
    identity,
    profile,
    cartCount: cart.reduce((sum, line) => sum + line.quantity, 0),
    continueAsGuest: () => setIdentity({ mode: "guest" }),
    continueWithEmail,
    clearIdentity: () => setIdentity(null),
    saveProfile,
    addItem,
    changeQuantity,
    removeItem,
    clearCart: () => setCart([]),
    toggleFavourite,
    placeOrder,
    getOrder: (id) => orders.find((order) => order.id === id),
  };
  return (
    <CustomerContext.Provider value={store}>
      {children}
    </CustomerContext.Provider>
  );
}

export function useCustomer() {
  const store = useContext(CustomerContext);
  if (!store) throw new Error("CustomerProvider is missing.");
  return store;
}

export function getCartDetails(cart: CartLine[]) {
  const restaurant = getRestaurant(cart[0]?.restaurantId ?? "");
  const lines = cart.flatMap((line) => {
    const item = restaurant?.menu.find((entry) => entry.id === line.itemId);
    return item ? [{ ...line, item }] : [];
  });
  const subtotalCents = lines.reduce(
    (sum, line) => sum + line.item.priceCents * line.quantity,
    0,
  );
  const serviceCents = Math.round(subtotalCents * serviceRate);
  return { restaurant, lines, subtotalCents, serviceCents };
}
