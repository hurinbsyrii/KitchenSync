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
      completedOrderIds: string[];
      earlierTokens: string[];
    };

export function isVisitToken(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}
export function accountVisitId(token: string) {
  const [id, secret, ...rest] = token.split(".");
  return !rest.length &&
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id) &&
    isVisitToken(secret)
    ? id
    : null;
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
    if (visit?.mode === "guest" && isVisitToken(visit.token))
      return { mode: "guest", token: visit.token };
    // Legacy phone visits have no authenticated account identifier.
    if (
      visit?.mode === "phone" &&
      typeof visit.token === "string" &&
      accountVisitId(visit.token) &&
      typeof visit.phone === "string"
    ) {
      const phone = localMalaysianMobile(visit.phone);
      if (phone)
        return {
          mode: "phone",
          phone,
          token: visit.token,
          completedOrderIds: Array.isArray(visit.completedOrderIds)
            ? visit.completedOrderIds.filter(
                (id: unknown) => typeof id === "string",
              )
            : [],
          earlierTokens: Array.isArray(visit.earlierTokens)
            ? visit.earlierTokens.filter(isVisitToken)
            : [],
        };
    }
  } catch {}
  return null;
}
export function newGuestVisit(): CustomerVisit {
  return { mode: "guest", token: newToken() };
}
// Look up the legacy capability only after verification. New sessions never
// reuse it for orders or table access.
export function earlierPhoneVisit(phone: string) {
  const token = localStorage.getItem("ks-phone-visit-v1:" + phone);
  return isVisitToken(token) ? token : null;
}
export function visitCartKey(visit: CustomerVisit) {
  const owner = accountVisitId(visit.token);
  return "ks-visit-cart-v1:" + (owner ? "account:" + owner : visit.token);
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
