"use client";

import { LoadingIndicator } from "@/components/loading-indicator";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Minus,
  Plus,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import { formatMoney } from "./catalog";
import {
  cartLinePricing,
  getCartDetails,
  tableHref,
  useCustomer,
} from "./store-runtime";
import { EmptyState, FoodImage, SummaryRows } from "./shared";

export function CartView() {
  const {
    ready,
    cart,
    cartCount,
    changeQuantity,
    removeItem,
    restaurants,
    table,
    tableCode,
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
  const hasUnavailableItems = lines.some(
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
  const kitchenClosed = !restaurant?.available;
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
        description={
          table
            ? "Add something from this restaurant's menu."
            : "Scan the QR code at your table to open the menu."
        }
        href={table ? menuHref : "/customer"}
        action={table ? "Back to menu" : "How to order"}
      />
    );
  return (
    <div className="ks-page ks-cart-page">
      <Link href={menuHref} className="ks-back">
        <ArrowLeft size={16} /> Back to menu
      </Link>
      <div className="ks-page-title-row">
        <div>
          <h1>Your cart</h1>
          <p>
            From <Link href={menuHref}>{restaurant?.name}</Link>
            {table && ` · ${table.label}`}
          </p>
        </div>
        <span className="ks-count-pill">
          {cartCount} {cartCount === 1 ? "item" : "items"}
        </span>
      </div>
      <div className="ks-cart-grid">
        <div className="ks-cart-list">
          {lines.map(({ item, quantity }) => {
            const pricing = cartLinePricing(item, quantity);
            const hasPromo = pricing.promoQty > 0;
            return (
              <article className="ks-cart-item" key={item.id}>
                <FoodImage
                  src={item.image}
                  alt={item.name}
                  className="ks-cart-photo"
                />
                <div className="ks-cart-item-main">
                  <h2>{item.name}</h2>
                  <div className="ks-line-pricing">
                    {hasPromo && (
                      <span className="ks-line-price ks-line-price-promo">
                        <span className="ks-line-price-tag">Promo</span>
                        <span>
                          {formatMoney(item.priceCents)} × {pricing.promoQty}
                        </span>
                        <span className="ks-promo-badge">
                          {item.discountPercent}% off
                        </span>
                      </span>
                    )}
                    {pricing.normalQty > 0 && (
                      <span className="ks-line-price">
                        {hasPromo && (
                          <span className="ks-line-price-tag ks-line-price-tag-normal">
                            Normal
                          </span>
                        )}
                        <span>
                          {hasPromo
                            ? `${formatMoney(pricing.originalPriceCents)} × ${pricing.normalQty}`
                            : `${formatMoney(pricing.originalPriceCents)} each`}
                        </span>
                      </span>
                    )}
                  </div>
                  {(!item.available || item.remainingQuantity === 0) && (
                    <p className="ks-cart-remaining">
                      {!item.available ? "Temporarily unavailable" : "Sold Out"}
                    </p>
                  )}
                  <div className="ks-quantity">
                    <button
                      type="button"
                      aria-label={`Decrease ${item.name} quantity`}
                      disabled={quantity <= 1}
                      onClick={() => changeQuantity(item.id, -1)}
                    >
                      <Minus size={15} />
                    </button>
                    <strong>{quantity}</strong>
                    <button
                      type="button"
                      aria-label={`Increase ${item.name} quantity`}
                      disabled={
                        kitchenClosed ||
                        !item.available ||
                        quantity >= 99 ||
                        (item.remainingQuantity !== undefined &&
                          quantity >= item.remainingQuantity)
                      }
                      onClick={() => changeQuantity(item.id, 1)}
                    >
                      <Plus size={15} />
                    </button>
                  </div>
                </div>
                <div className="ks-cart-item-end">
                  <button
                    type="button"
                    className="ks-remove"
                    aria-label={`Remove ${item.name}`}
                    onClick={() => removeItem(item.id)}
                  >
                    <Trash2 size={19} />
                  </button>
                  <strong>{formatMoney(pricing.amountCents)}</strong>
                </div>
              </article>
            );
          })}
        </div>
        <section className="ks-summary-card">
          <h2>Order Summary</h2>
          <SummaryRows
            subtotal={subtotalCents}
            originalSubtotal={originalSubtotalCents}
            service={serviceCents}
            charges={chargeLines}
            total={subtotalCents + serviceCents}
          />
          {kitchenClosed ? (
            <p className="ks-error" role="status">
              Kitchen closed. Your cart is saved, but checkout is paused until
              the kitchen reopens.
            </p>
          ) : (
            hasUnavailableItems && (
              <p className="ks-error" role="alert">
                {availabilityMessage}
              </p>
            )
          )}
          <Link
            href={tableHref("/customer/checkout", tableCode)}
            className={`ks-customer-button ks-button-primary ks-button-wide ks-checkout-advance ${kitchenClosed || hasUnavailableItems ? "ks-button-disabled" : ""}`}
            aria-disabled={kitchenClosed || hasUnavailableItems}
            onClick={(event) => {
              if (kitchenClosed || hasUnavailableItems) event.preventDefault();
            }}
          >
            Proceed to checkout <ArrowRight size={18} />
          </Link>
        </section>
      </div>
    </div>
  );
}
