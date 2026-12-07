"use client";

import { LoadingIndicator } from "@/components/loading-indicator";
import { InvoiceDownload } from "@/components/invoice-download";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChefHat,
  CircleCheck,
  Info,
  PackageOpen,
  ReceiptText,
  Send,
  ShoppingCart,
  Star,
  Truck,
  XCircle,
} from "lucide-react";
import { formatMoney } from "./catalog";
import type { OrderLine } from "./store";
import { tableHref, useCustomer } from "./store-runtime";
import { dateTime, EmptyState, OrderDetails } from "./shared";

const statusLabel: Record<string, string> = {
  PENDING_CONFIRMATION: "Pending confirmation",
  CONFIRMED: "Confirmed",
  PREPARING: "Preparing",
  READY: "Ready to serve",
  COMPLETED: "Completed",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};

export function OrderPlacedView({ orderId }: { orderId: string }) {
  const { ready, getOrder, table, tableCode } = useCustomer();
  const menuHref = table
    ? tableHref(`/customer/restaurants/${table.restaurantId}`, tableCode)
    : "/customer";
  if (!ready)
    return (
      <div className="ks-page">
        <LoadingIndicator />
      </div>
    );
  const order = getOrder(orderId);
  if (!order)
    return (
      <EmptyState
        icon={PackageOpen}
        title="Order not found"
        description="This order could not be found in your session."
        href={tableHref("/customer/orders", tableCode)}
        action="View Orders"
      />
    );
  if (order.status === "CONFIRMED")
    return <OrderConfirmedView orderId={orderId} />;
  if (["PREPARING", "READY", "COMPLETED"].includes(order.status))
    return <OrderStatusView orderId={orderId} />;
  if (order.status === "REJECTED" || order.status === "CANCELLED")
    return <OrderStatusView orderId={orderId} />;
  return (
    <div className="ks-page ks-result-page">
      <div className="ks-result-symbol ks-symbol-pending">
        <Send size={38} />
      </div>
      <span className="ks-customer-eyebrow">ORDER RECEIVED</span>
      <h1>Order sent!</h1>
      <p className="ks-result-description">
        The restaurant has your order. Follow its status here while they review
        it.
      </p>
      <span className="ks-pending-badge">Waiting for restaurant</span>
      <OrderDetails order={order} />
      <div className="ks-result-actions">
        <Link
          href={tableHref(`/customer/orders/${order.id}`, tableCode)}
          className="ks-customer-button ks-button-primary"
        >
          <ReceiptText size={17} /> View Order Details
        </Link>
        <Link href={menuHref} className="ks-customer-button ks-button-outline">
          Back to menu <ArrowRight size={17} />
        </Link>
      </div>
    </div>
  );
}

export function OrdersView() {
  const { ready, error, identity, orders, table, tableCode } = useCustomer();
  const menuHref = table
    ? tableHref(`/customer/restaurants/${table.restaurantId}`, tableCode)
    : "/customer";
  if (!ready)
    return (
      <div className="ks-page">
        <LoadingIndicator />
      </div>
    );
  return (
    <div className="ks-page ks-narrow">
      <div className="ks-page-title-row">
        <div>
          <span className="ks-customer-eyebrow">ORDER HISTORY</span>
          <h1>Your orders</h1>
          <p>
            Follow your orders. Once completed, share what you thought of each
            dish.
          </p>
        </div>
      </div>
      <div className="ks-orders-list">
        {!orders.length && !error && (
          <section
            className="ks-orders-empty"
            aria-labelledby="ks-orders-empty-title"
          >
            <span className="ks-orders-empty-icon" aria-hidden="true">
              <ReceiptText size={30} />
            </span>
            <h2 id="ks-orders-empty-title">No orders here yet</h2>
            <p>
              {identity?.mode === "email"
                ? "Orders placed while signed in with this email will appear here."
                : identity?.mode === "phone"
                  ? "Orders for this phone profile appear here on this browser."
                  : "Orders placed during this guest visit will appear here. A new guest visit starts empty."}
            </p>
            <Link
              href={menuHref}
              className="ks-customer-button ks-button-primary"
            >
              {table ? "Browse the menu" : "How to order"}
              <ArrowRight size={17} />
            </Link>
          </section>
        )}
        {orders.map((order) => (
          <article className="ks-order-list-card" key={order.id}>
            <div className="ks-order-list-icon">
              <ShoppingCart size={23} />
            </div>
            <div>
              <span className="ks-order-list-kicker">
                #{order.id} {order.sample && "· Example order"}
              </span>
              <h2>{order.restaurantName}</h2>
              <p>
                {dateTime(order.createdAt)} · {formatMoney(order.totalCents)}
              </p>
            </div>
            <div className="ks-order-list-end">
              <span
                className={
                  ["CONFIRMED", "PREPARING", "READY", "COMPLETED"].includes(
                    order.status,
                  )
                    ? "ks-confirmed-badge"
                    : order.status === "REJECTED"
                      ? "ks-rejected-badge"
                      : order.status === "CANCELLED"
                        ? "ks-cancelled-badge"
                        : "ks-pending-badge"
                }
              >
                {statusLabel[order.status]}
              </span>
              <Link
                href={tableHref(
                  order.status === "CONFIRMED"
                    ? `/customer/orders/${order.id}/confirmed`
                    : `/customer/orders/${order.id}`,
                  tableCode,
                )}
              >
                View Order <ArrowRight size={16} />
              </Link>
              {order.status === "COMPLETED" &&
                order.paymentStatus !== "UNPAID" &&
                !order.sample && <InvoiceDownload orderId={order.id} />}
              {order.status === "COMPLETED" &&
                order.reviewable !== false &&
                order.lines.some((line) => !line.review) && (
                  <Link
                    href={
                      tableHref(`/customer/orders/${order.id}`, tableCode) +
                      "#reviews"
                    }
                    className="ks-order-review-link"
                  >
                    <Star size={16} /> Write a review
                  </Link>
                )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

export function OrderStatusView({ orderId }: { orderId: string }) {
  const { ready, getOrder, table, tableCode } = useCustomer();
  const menuHref = table
    ? tableHref(`/customer/restaurants/${table.restaurantId}`, tableCode)
    : "/customer";
  if (!ready)
    return (
      <div className="ks-page">
        <LoadingIndicator />
      </div>
    );
  const order = getOrder(orderId);
  if (!order)
    return (
      <EmptyState
        icon={PackageOpen}
        title="Order not found"
        description="This order could not be found in your session."
        href={tableHref("/customer/orders", tableCode)}
        action="View Orders"
      />
    );
  const steps = [
    "Order placed",
    "Confirmed",
    "Preparing",
    "Ready to serve",
    "Completed",
  ];
  const progress = [
    "PENDING_CONFIRMATION",
    "CONFIRMED",
    "PREPARING",
    "READY",
    "COMPLETED",
  ].indexOf(order.status);
  return (
    <div className="ks-page ks-status-page">
      <Link href={tableHref("/customer/orders", tableCode)} className="ks-back">
        <ArrowLeft size={17} /> Back to Orders
      </Link>
      <div className="ks-page-title-row">
        <div>
          <span className="ks-customer-eyebrow">ORDER #{order.id}</span>
          <h1>Order Status</h1>
          <p>
            {order.restaurantName} · {dateTime(order.createdAt)}
          </p>
        </div>
        <span
          className={
            ["CONFIRMED", "PREPARING", "READY", "COMPLETED"].includes(
              order.status,
            )
              ? "ks-confirmed-badge"
              : order.status === "REJECTED"
                ? "ks-rejected-badge"
                : order.status === "CANCELLED"
                  ? "ks-cancelled-badge"
                  : "ks-pending-badge"
          }
        >
          {statusLabel[order.status]}
        </span>
      </div>
      <div className="ks-progress" aria-label="Order progress">
        {steps.map((step, index) => (
          <div
            className={`ks-progress-step ${index < progress ? "ks-progress-done" : index === progress ? "ks-progress-current" : ""}`}
            key={step}
          >
            <span className="ks-progress-dot">
              {index < progress ? <Check size={17} /> : index + 1}
            </span>
            <strong>{step}</strong>
            {index === 0 && <small>{dateTime(order.createdAt)}</small>}
          </div>
        ))}
      </div>
      {order.status === "PENDING_CONFIRMATION" ? (
        <div className="ks-waiting-card">
          <span>
            <ChefHat size={38} />
          </span>
          <h2>Awaiting confirmation</h2>
          <p>The restaurant is reviewing your order.</p>
        </div>
      ) : order.status === "CONFIRMED" ? (
        <div className="ks-confirmation-inline">
          <CircleCheck size={35} />
          <h2>Order confirmed!</h2>
          <p>The restaurant has accepted your order.</p>
          <Link
            href={tableHref(
              `/customer/orders/${order.id}/confirmed`,
              tableCode,
            )}
            className="ks-customer-button ks-button-primary"
          >
            View Confirmation <ArrowRight size={17} />
          </Link>
        </div>
      ) : ["PREPARING", "READY", "COMPLETED"].includes(order.status) ? (
        <div className="ks-confirmation-inline">
          <CircleCheck size={35} />
          <h2>{statusLabel[order.status]}</h2>
          <p>
            {order.status === "PREPARING"
              ? "The kitchen is preparing your order."
              : order.status === "READY"
                ? "Your food is ready to be served."
                : "This order has been completed."}
          </p>
        </div>
      ) : order.status === "CANCELLED" ? (
        <div className="ks-rejected-card">
          <XCircle size={34} />
          <h2>Order Cancelled</h2>
          <p>This order has been cancelled by the restaurant.</p>
          <Link
            href={menuHref}
            className="ks-customer-button ks-button-primary"
          >
            Back to menu
          </Link>
        </div>
      ) : (
        <div className="ks-rejected-card">
          <h2>Order Rejected</h2>
          <p>
            The restaurant could not accept this order. You can return to its
            menu.
          </p>
          <Link
            href={menuHref}
            className="ks-customer-button ks-button-primary"
          >
            Back to menu
          </Link>
        </div>
      )}
      <section className="ks-summary-card ks-status-summary">
        <h2>Order Details</h2>
        <OrderDetails order={order} />
        <div className="ks-order-lines">
          {order.lines.map((line) => (
            <div key={line.itemId}>
              <span>
                {line.quantity} × {line.name}
              </span>
              <strong>{formatMoney(line.quantity * line.priceCents)}</strong>
            </div>
          ))}
        </div>
      </section>
      {order.status === "COMPLETED" &&
        order.paymentStatus !== "UNPAID" &&
        !order.sample && <InvoiceDownload orderId={order.id} />}
      {order.status === "COMPLETED" && order.reviewable !== false && (
        <section
          id="reviews"
          className="ks-order-reviews"
          aria-labelledby="ks-order-reviews-title"
        >
          <span className="ks-customer-eyebrow">YOUR EXPERIENCE</span>
          <h2 id="ks-order-reviews-title">Review your food</h2>
          <p>
            Rate the dishes you received. Your review helps other customers
            choose.
          </p>
          <div className="ks-order-review-items">
            {order.lines.map((line) => (
              <ItemReview key={line.itemId} orderId={order.id} line={line} />
            ))}
          </div>
        </section>
      )}
      {order.status === "PENDING_CONFIRMATION" && (
        <p className="ks-status-note">
          <Info size={16} /> This page updates as your order moves through the
          kitchen.
        </p>
      )}
    </div>
  );
}

function ItemReview({ orderId, line }: { orderId: string; line: OrderLine }) {
  const { submitReview } = useCustomer();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function postReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || !rating || !comment.trim()) return;
    setSubmitting(true);
    setError("");
    try {
      await submitReview(orderId, line.itemId, rating, comment);
      setComment("");
      setRating(0);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not post your review.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <article className="ks-order-review-item">
      <div className="ks-order-review-item-heading">
        <h3>{line.name}</h3>
        <span>Ordered × {line.quantity}</span>
      </div>
      {line.review ? (
        <div className="ks-review-entry">
          <div
            className="ks-review-stars"
            aria-label={`${line.review.rating} out of 5 stars`}
          >
            {[1, 2, 3, 4, 5].map((star) => (
              <Star
                key={star}
                size={18}
                fill={star <= line.review!.rating ? "currentColor" : "none"}
              />
            ))}
          </div>
          <p>{line.review.comment}</p>
          <small>Your review</small>
        </div>
      ) : (
        <form
          className="ks-review-composer"
          onSubmit={postReview}
          aria-label={`Review ${line.name}`}
        >
          <span className="ks-review-field-label">Your rating</span>
          <div
            className="ks-review-star-picker"
            role="group"
            aria-label={`Rate ${line.name}`}
          >
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                aria-label={`${star} ${star === 1 ? "star" : "stars"}`}
                aria-pressed={rating === star}
                onClick={() => setRating(star)}
              >
                <Star
                  size={29}
                  fill={star <= rating ? "currentColor" : "none"}
                />
              </button>
            ))}
          </div>
          <label htmlFor={`ks-review-${orderId}-${line.itemId}`}>
            Your comment
          </label>
          <textarea
            id={`ks-review-${orderId}-${line.itemId}`}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            maxLength={1000}
            rows={3}
            placeholder={`What did you think of ${line.name}?`}
            required
          />
          <div className="ks-review-form-footer">
            <small>{comment.length}/1000 characters</small>
            <button
              type="submit"
              className="ks-customer-button ks-button-primary"
              disabled={!rating || !comment.trim() || submitting}
            >
              {submitting ? "Posting..." : "Post review"}
            </button>
          </div>
          {error && (
            <p className="ks-review-error" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </article>
  );
}

export function OrderConfirmedView({ orderId }: { orderId: string }) {
  const { ready, getOrder, tableCode } = useCustomer();
  if (!ready)
    return (
      <div className="ks-page">
        <LoadingIndicator />
      </div>
    );
  const order = getOrder(orderId);
  if (!order)
    return (
      <EmptyState
        icon={PackageOpen}
        title="Order not found"
        description="This order could not be found in your session."
        href={tableHref("/customer/orders", tableCode)}
        action="View Orders"
      />
    );
  if (order.status !== "CONFIRMED")
    return order.status !== "PENDING_CONFIRMATION" ? (
      <OrderStatusView orderId={orderId} />
    ) : (
      <EmptyState
        icon={Info}
        title="Still awaiting confirmation"
        description="This screen appears only after the restaurant accepts an order. Your order is still pending."
        href={tableHref(`/customer/orders/${order.id}`, tableCode)}
        action="View Order Status"
      />
    );
  return (
    <div className="ks-page ks-result-page ks-confirmed-page">
      <div className="ks-result-symbol ks-symbol-confirmed">
        <Check size={44} strokeWidth={3} />
      </div>
      <span className="ks-customer-eyebrow">RESTAURANT ACCEPTED</span>
      <h1>Order confirmed!</h1>
      <p className="ks-result-description">
        The restaurant has accepted your order. Track its progress here.
      </p>
      {order.sample && (
        <span className="ks-sample-label">Example accepted order</span>
      )}
      <OrderDetails order={order} confirmed />
      <Link
        href={tableHref(`/customer/orders/${order.id}`, tableCode)}
        className="ks-customer-button ks-button-primary"
      >
        <Truck size={18} /> Track Order
      </Link>
    </div>
  );
}
