import type { CartLine } from "@/components/customer/store";
import { localMalaysianMobile } from "@/components/customer/phone";

export const customerVisitKey = "ks-customer-visit-v1";
export const customerVisitHeader = "X-KitchenSync-Visit";
export type CustomerVisit =
  | { mode: "guest"; token: string }
  | {
      mode: "phone";
      token: string;
      phone: string;
      completedOrderIds?: string[];
    };

export function isVisitToken(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}
function newToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
export function readCustomerVisit(): CustomerVisit | null {
  try {
    const visit = JSON.parse(
      sessionStorage.getItem(customerVisitKey) || "null",
    );
    if (!visit || !isVisitToken(visit.token)) return null;
    if (visit.mode === "guest") return { mode: "guest", token: visit.token };
    if (visit.mode === "phone" && typeof visit.phone === "string") {
      const phone = localMalaysianMobile(visit.phone);
      if (phone)
        return {
          mode: "phone",
          token: visit.token,
          phone,
          completedOrderIds: Array.isArray(visit.completedOrderIds)
            ? visit.completedOrderIds.filter(
                (id: unknown): id is string => typeof id === "string",
              )
            : [],
        };
    }
  } catch {}
  return null;
}
export function newGuestVisit(): CustomerVisit {
  return { mode: "guest", token: newToken() };
}
export function phoneVisit(
  value: string,
): Extract<CustomerVisit, { mode: "phone" }> {
  const phone = localMalaysianMobile(value);
  if (!phone) throw new Error("Enter a valid Malaysian mobile number.");
  // The opaque capability is kept on this browser. A phone number alone never
  // grants access to orders from another browser or device.
  const key = `ks-phone-visit-v1:${phone}`;
  const saved = localStorage.getItem(key);
  const token = isVisitToken(saved) ? saved : newToken();
  localStorage.setItem(key, token);
  return { mode: "phone", token, phone };
}
export function visitCartKey(visit: CustomerVisit) {
  return `ks-visit-cart-v1:${visit.token}`;
}
export function readVisitCart(visit: CustomerVisit): CartLine[] {
  try {
    const storage = visit.mode === "phone" ? localStorage : sessionStorage;
    const saved: unknown = JSON.parse(
      storage.getItem(visitCartKey(visit)) || "[]",
    );
    if (!Array.isArray(saved)) return [];
    return saved.filter(
      (line): line is CartLine =>
        line &&
        typeof line.restaurantId === "string" &&
        typeof line.itemId === "string" &&
        Number.isInteger(line.quantity) &&
        line.quantity > 0 &&
        line.quantity <= 99,
    );
  } catch {
    return [];
  }
}
export function saveVisitCart(visit: CustomerVisit, cart: CartLine[]) {
  const storage = visit.mode === "phone" ? localStorage : sessionStorage;
  storage.setItem(visitCartKey(visit), JSON.stringify(cart));
}
