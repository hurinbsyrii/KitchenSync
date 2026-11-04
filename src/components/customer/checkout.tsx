"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Banknote,
  Check,
  CircleCheck,
  CreditCard,
  Info,
  Landmark,
  MapPin,
  ShoppingCart,
  Store,
  Truck,
  UtensilsCrossed,
} from "lucide-react";
import { useRef, useState } from "react";
import {
  getCartDetails,
  useCustomer,
  type Fulfilment,
  type Payment,
} from "./store";
import { EmptyState, SummaryRows } from "./shared";

export function CheckoutView() {
  const router = useRouter();
  const { ready, cart, identity, profile, placeOrder, clearCart } =
    useCustomer();
  const { restaurant, lines, subtotalCents, serviceCents } =
    getCartDetails(cart);
  const [fulfilment, setFulfilment] = useState<Fulfilment>("delivery");
  const [addressInput, setAddressInput] = useState<string | null>(null);
  const address =
    addressInput ??
    (identity?.mode === "email" && profile?.email === identity.email
      ? profile.address
      : "");
  const [tableNumber, setTableNumber] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "fpx" | "card">(
    "cash",
  );
  const submitted = useRef(false);
  const payment: Payment =
    paymentMethod === "cash"
      ? fulfilment === "delivery"
        ? "cash-delivery"
        : fulfilment === "pickup"
          ? "cash-pickup"
          : "cash-dine-in"
      : paymentMethod;
  if (!ready)
    return (
      <div className="ks-page ks-narrow">
        <p className="ks-loading">Loading checkout...</p>
      </div>
    );
  if (!lines.length)
    return (
      <EmptyState
        icon={ShoppingCart}
        title="Your cart is empty."
        description="Add food to your cart before checking out."
        href="/customer/restaurants"
        action="Browse Restaurants"
      />
    );
  const deliveryCents =
    fulfilment === "delivery" ? (restaurant?.deliveryFeeCents ?? 0) : 0;
  const totalCents = subtotalCents + serviceCents + deliveryCents;
  function submit() {
    if (submitted.current) return;
    setError("");
    if (fulfilment === "delivery" && address.trim().length < 10) {
      setError("Enter a complete delivery address (at least 10 characters).");
      document.getElementById("ks-delivery-address")?.focus();
      return;
    }
    if (fulfilment === "dine-in" && !tableNumber.trim()) {
      setError("Enter your table number for dine-in.");
      document.getElementById("ks-table-number")?.focus();
      return;
    }
    submitted.current = true;
    setSubmitting(true);
    try {
      const order = placeOrder({ fulfilment, payment, address, tableNumber });
      router.push(`/customer/orders/${order.id}/placed`);
    } catch (cause) {
      submitted.current = false;
      setSubmitting(false);
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not place this preview order.",
      );
    }
  }
  return (
    <div className="ks-page ks-checkout-page">
      <Link href="/customer/cart" className="ks-back">
        <ArrowLeft size={17} /> Back to Cart
      </Link>
      <div className="ks-page-title-row">
        <div>
          <span className="ks-customer-eyebrow">ONE LAST STEP</span>
          <h1>Checkout</h1>
          <p>Review how you would like to receive your order.</p>
        </div>
      </div>
      <div className="ks-checkout-grid">
        <div className="ks-checkout-sections">
          <section className="ks-checkout-card">
            <h2>Delivery / Pickup / Dine in</h2>
            <div className="ks-choice-grid">
              <button
                type="button"
                className={
                  fulfilment === "delivery"
                    ? "ks-choice ks-choice-active"
                    : "ks-choice"
                }
                aria-pressed={fulfilment === "delivery"}
                onClick={() => {
                  setFulfilment("delivery");
                  setError("");
                }}
              >
                <Truck size={21} />
                <span>Delivery</span>
              </button>
              <button
                type="button"
                className={
                  fulfilment === "pickup"
                    ? "ks-choice ks-choice-active"
                    : "ks-choice"
                }
                aria-pressed={fulfilment === "pickup"}
                onClick={() => {
                  setFulfilment("pickup");
                  setError("");
                }}
              >
                <Store size={21} />
                <span>Pickup</span>
              </button>
              <button
                type="button"
                className={
                  fulfilment === "dine-in"
                    ? "ks-choice ks-choice-active"
                    : "ks-choice"
                }
                aria-pressed={fulfilment === "dine-in"}
                onClick={() => {
                  setFulfilment("dine-in");
                  setError("");
                }}
              >
                <UtensilsCrossed size={20} />
                <span>Dine in</span>
              </button>
            </div>
          </section>
          <section className="ks-checkout-card">
            <h2>
              {fulfilment === "delivery"
                ? "Delivery Address"
                : fulfilment === "pickup"
                  ? "Pickup Information"
                  : "Dine-in Details"}
            </h2>
            {fulfilment === "delivery" ? (
              <div className="ks-address-field">
                <MapPin size={21} />
                <div>
                  <label htmlFor="ks-delivery-address">
                    Where should we bring your order?
                  </label>
                  <textarea
                    id="ks-delivery-address"
                    value={address}
                    onChange={(event) => {
                      setAddressInput(event.target.value);
                      setError("");
                    }}
                    placeholder="House number, street, city, postcode and state"
                    rows={3}
                    maxLength={300}
                    aria-invalid={!!error && address.trim().length < 10}
                  />
                </div>
              </div>
            ) : fulfilment === "pickup" ? (
              <div className="ks-pickup-info">
                <Store size={22} />
                <div>
                  <strong>Collect from {restaurant?.name}</strong>
                  <p>{restaurant?.address}</p>
                  <span>
                    Estimated preparation: {restaurant?.preparationMinutes}
                  </span>
                </div>
              </div>
            ) : (
              <div className="ks-dine-in-details">
                <div className="ks-pickup-info">
                  <UtensilsCrossed size={22} />
                  <div>
                    <strong>Dine at {restaurant?.name}</strong>
                    <p>{restaurant?.address}</p>
                  </div>
                </div>
                <label htmlFor="ks-table-number">
                  Table number <span aria-hidden="true">*</span>
                </label>
                <input
                  id="ks-table-number"
                  name="tableNumber"
                  value={tableNumber}
                  onChange={(event) => {
                    setTableNumber(event.target.value);
                    setError("");
                  }}
                  placeholder="e.g. 12"
                  maxLength={20}
                  aria-invalid={!!error && !tableNumber.trim()}
                />
              </div>
            )}
          </section>
          <section className="ks-checkout-card">
            <h2>Payment Method</h2>
            <div className="ks-payment-options">
              <button
                type="button"
                className={`ks-payment-option ${paymentMethod === "fpx" ? "ks-payment-selected" : ""}`}
                aria-pressed={paymentMethod === "fpx"}
                onClick={() => setPaymentMethod("fpx")}
              >
                <Landmark size={22} />
                <span>FPX Online Banking</span>
                {paymentMethod === "fpx" && <CircleCheck size={18} />}
              </button>
              <button
                type="button"
                className={`ks-payment-option ${paymentMethod === "card" ? "ks-payment-selected" : ""}`}
                aria-pressed={paymentMethod === "card"}
                onClick={() => setPaymentMethod("card")}
              >
                <CreditCard size={22} />
                <span>Credit / Debit Card</span>
                {paymentMethod === "card" && <CircleCheck size={18} />}
              </button>
              <button
                type="button"
                className={`ks-payment-option ${paymentMethod === "cash" ? "ks-payment-selected" : ""}`}
                aria-pressed={paymentMethod === "cash"}
                onClick={() => setPaymentMethod("cash")}
              >
                <Banknote size={22} />
                <span>
                  {fulfilment === "delivery"
                    ? "Cash on Delivery"
                    : fulfilment === "pickup"
                      ? "Cash on Pickup"
                      : "Cash at Restaurant"}
                </span>
                {paymentMethod === "cash" && <CircleCheck size={18} />}
              </button>
            </div>
            <p className="ks-preview-note">
              <Info size={15} /> Payment choice is saved for this preview order.
              No bank or card details are entered and no payment is collected.
            </p>
          </section>
        </div>
        <aside className="ks-summary-card ks-checkout-summary">
          <h2>Order Summary</h2>
          <p className="ks-summary-restaurant">
            {restaurant?.name} ·{" "}
            {lines.reduce((sum, line) => sum + line.quantity, 0)} items
          </p>
          <SummaryRows
            subtotal={subtotalCents}
            service={serviceCents}
            delivery={deliveryCents}
            total={totalCents}
          />
          {error && (
            <p className="ks-error" role="alert">
              {error}
            </p>
          )}
          <button
            type="button"
            className="ks-customer-button ks-button-primary ks-button-wide"
            disabled={submitting || !restaurant?.available}
            onClick={submit}
          >
            <Check size={18} />{" "}
            {submitting ? "Placing Order..." : "Place Order"}
          </button>
          <button
            type="button"
            className="ks-customer-button ks-button-outline ks-button-wide ks-cancel-checkout ks-cancel-order"
            disabled={submitting}
            onClick={() => {
              if (
                !window.confirm("Are you sure you want to cancel this order?")
              )
                return;
              clearCart();
              router.replace(
                restaurant
                  ? `/customer/restaurants/${encodeURIComponent(restaurant.id)}`
                  : "/customer/restaurants",
              );
            }}
          >
            Cancel Order
          </button>
          <p className="ks-summary-footnote">
            A preview order is stored only in this browser and starts as Pending
            Confirmation.
          </p>
        </aside>
      </div>
    </div>
  );
}
