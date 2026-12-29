"use client";

import { LoadingIndicator } from "@/components/loading-indicator";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, ShoppingCart, UtensilsCrossed } from "lucide-react";
import { useRef, useState } from "react";
import { getCartDetails, tableHref, useCustomer } from "./store-runtime";
import { EmptyState, SummaryRows } from "./shared";

export function CheckoutView() {
  const router = useRouter();
  const {
    ready,
    cart,
    placeOrder,
    clearCart,
    restaurants,
    table,
    tableCode,
    profile,
    identity,
  } = useCustomer();
  const {
    restaurant,
    lines,
    subtotalCents,
    originalSubtotalCents,
    serviceCents,
    chargeLines,
  } = getCartDetails(cart, restaurants);
  const menuHref = tableHref(
    `/customer/restaurants/${table?.restaurantId ?? restaurant?.id ?? ""}`,
    tableCode,
  );
  const tableNumber = table?.label ?? "";
  const waitingForStaff = table?.visitId === null;
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submitted = useRef(false);
  const closingBill =
    table?.bill?.status === "paying" || table?.bill?.status === "paid";
  if (!ready)
    return (
      <div className="ks-page ks-narrow">
        <LoadingIndicator />
      </div>
    );
  if (!lines.length)
    return (
      <EmptyState
        icon={ShoppingCart}
        title="Your cart is empty."
        description="Add food to your cart before checking out."
        href={table ? menuHref : "/customer"}
        action={table ? "Back to menu" : "How to order"}
      />
    );
  const totalCents = subtotalCents + serviceCents;
  const exceedsQuantity = lines.some(
    ({ item, quantity }) =>
      !item.available ||
      (item.remainingQuantity !== undefined &&
        quantity > item.remainingQuantity),
  );
  const availabilityMessage = lines.some(
    ({ item }) => !item.available || item.remainingQuantity === 0,
  )
    ? "Remove unavailable items to continue."
    : "Reduce item quantities to match available stock.";
  async function submit() {
    if (submitted.current || closingBill) return;
    setError("");
    if (!restaurant?.available) {
      setError("Kitchen closed. Please wait until the kitchen reopens.");
      return;
    }
    if (exceedsQuantity) {
      setError(availabilityMessage);
      return;
    }
    if (!tableCode || !table) {
      setError("Scan the QR code at your table to place an order.");
      return;
    }
    submitted.current = true;
    setSubmitting(true);
    try {
      const order = await placeOrder({
        fulfilment: "dine-in",
        address: "",
        tableNumber,
      });
      router.push(tableHref(`/customer/orders/${order.id}/placed`, tableCode));
    } catch (cause) {
      submitted.current = false;
      setSubmitting(false);
      setError(
        cause instanceof Error ? cause.message : "Could not place your order.",
      );
    }
  }
  return (
    <div className="ks-page ks-checkout-page">
      <Link href={tableHref("/customer/cart", tableCode)} className="ks-back">
        <ArrowLeft size={17} /> Back to Cart
      </Link>
      <div className="ks-page-title-row">
        <div>
          <h1>Checkout</h1>
          <p>Check your table and total before sending your order.</p>
        </div>
      </div>
      <div className="ks-checkout-grid">
        <div className="ks-checkout-sections">
          <section className="ks-checkout-card">
            <h2>Dine-in Details</h2>
            <div className="ks-dine-in-details">
              <div className="ks-pickup-info">
                <UtensilsCrossed size={22} />
                <div>
                  <strong>Dine at {restaurant?.name}</strong>
                  <p>{restaurant?.address}</p>
                </div>
              </div>
              <p>Table: {tableNumber || "Scan the QR code at your table"}</p>
            </div>
          </section>
        </div>
        <aside className="ks-summary-card ks-checkout-summary">
          <h2>Order Summary</h2>
          <p className="ks-summary-restaurant">
            {restaurant?.name} ·{" "}
            {lines.reduce((sum, line) => sum + line.quantity, 0)} items
          </p>
          {identity?.mode === "phone" ? (
            <p>Saving orders to {profile?.phone ?? identity.phone}</p>
          ) : (
            <p>
              <Link
                className="ks-back"
                href={tableHref("/customer/account", tableCode)}
              >
                Sign in to save orders across devices
              </Link>
            </p>
          )}
          <SummaryRows
            subtotal={subtotalCents}
            originalSubtotal={originalSubtotalCents}
            service={serviceCents}
            charges={chargeLines}
            total={totalCents}
          />
          {error && (
            <p className="ks-error" role="alert">
              {error}
            </p>
          )}
          {!restaurant?.available && !error && (
            <p className="ks-error" role="status">
              Kitchen closed. Your cart is saved, but new orders are paused
              until the kitchen reopens.
            </p>
          )}
          {restaurant?.available && exceedsQuantity && !error && (
            <p className="ks-error" role="alert">
              {availabilityMessage}
            </p>
          )}
          {waitingForStaff && (
            <p className="ks-error" role="status">
              Ask staff to seat your party before placing an order.
            </p>
          )}
          {closingBill && (
            <p className="ks-error" role="status">
              This table bill is being settled. Ask staff to start a new visit.
            </p>
          )}
          <button
            type="button"
            className="ks-customer-button ks-button-primary ks-button-wide ks-checkout-advance"
            disabled={
              submitting ||
              !restaurant?.available ||
              !table ||
              closingBill ||
              exceedsQuantity ||
              waitingForStaff
            }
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
              router.replace(table ? menuHref : "/customer");
            }}
          >
            Cancel Order
          </button>
          <p className="ks-summary-footnote">
            Pay the table bill after your meal.
          </p>
        </aside>
      </div>
    </div>
  );
}
