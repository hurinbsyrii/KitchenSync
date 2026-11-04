"use client";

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
import { getCartDetails, useCustomer } from "./store";
import { EmptyState, FoodImage, SummaryRows } from "./shared";

export function CartView() {
  const { ready, cart, cartCount, changeQuantity, removeItem } = useCustomer();
  const { restaurant, lines, subtotalCents, serviceCents } =
    getCartDetails(cart);
  if (!ready)
    return (
      <div className="ks-page ks-narrow">
        <p className="ks-loading">Loading your cart...</p>
      </div>
    );
  if (!lines.length)
    return (
      <EmptyState
        icon={ShoppingCart}
        title="Your cart is empty."
        description="Find something delicious and add it to your cart."
        href="/customer/restaurants"
        action="Browse Restaurants"
      />
    );
  return (
    <div className="ks-page ks-cart-page">
      <Link
        href={`/customer/restaurants/${restaurant?.id}`}
        className="ks-back"
      >
        <ArrowLeft size={16} /> Back to menu
      </Link>
      <div className="ks-page-title-row">
        <div>
          <span className="ks-customer-eyebrow">YOUR SELECTION</span>
          <h1>
            <ShoppingCart size={31} /> Your Cart
          </h1>
          <p>
            From{" "}
            <Link href={`/customer/restaurants/${restaurant?.id}`}>
              {restaurant?.name}
            </Link>
          </p>
        </div>
        <span className="ks-count-pill">
          {cartCount} {cartCount === 1 ? "item" : "items"}
        </span>
      </div>
      <div className="ks-cart-grid">
        <div className="ks-cart-list">
          {lines.map(({ item, quantity }) => (
            <article className="ks-cart-item" key={item.id}>
              <FoodImage
                src={item.image}
                alt={item.name}
                className="ks-cart-photo"
              />
              <div className="ks-cart-item-main">
                <h2>{item.name}</h2>
                <p>{formatMoney(item.priceCents)} each</p>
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
                    disabled={quantity >= 99}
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
                <strong>{formatMoney(item.priceCents * quantity)}</strong>
              </div>
            </article>
          ))}
        </div>
        <section className="ks-summary-card">
          <h2>Order Summary</h2>
          <SummaryRows
            subtotal={subtotalCents}
            service={serviceCents}
            total={subtotalCents + serviceCents}
          />
          <Link
            href="/customer/checkout"
            className="ks-customer-button ks-button-primary ks-button-wide"
          >
            <ShoppingCart size={19} /> Proceed to Checkout{" "}
            <ArrowRight size={18} />
          </Link>
        </section>
      </div>
    </div>
  );
}
