"use client";

import { LoadingIndicator } from "@/components/loading-indicator";
import { InvoiceDownload } from "@/components/invoice-download";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChefHat,
  ChevronDown,
  CircleCheck,
  ClipboardList,
  Clock3,
  ConciergeBell,
  Copy,
  Info,
  PackageOpen,
  ReceiptText,
  Search,
  Send,
  ShoppingCart,
  SlidersHorizontal,
  Star,
  Truck,
  XCircle,
} from "lucide-react";
import {
  formatChargeLabel,
  orderChargeBreakdown,
} from "@/lib/restaurant-charges";
import { formatMoney } from "./catalog";
import type { OrderLine } from "./store";
import { tableHref, useCustomer } from "./store-runtime";
import {
  dateTime,
  EmptyState,
  formatPaymentMethod,
  OrderDetails,
} from "./shared";

const statusLabel: Record<string, string> = {
  PENDING_CONFIRMATION: "Pending confirmation",
  CONFIRMED: "Preparing",
  PREPARING: "Preparing",
  READY: "Ready to serve",
  COMPLETED: "Completed",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};

const statusBadgeTone: Record<string, string> = {
  PENDING_CONFIRMATION: "ks-pending-badge",
  CONFIRMED: "ks-confirmed-badge",
  PREPARING: "ks-confirmed-badge",
  READY: "ks-confirmed-badge",
  COMPLETED: "ks-confirmed-badge",
  REJECTED: "ks-rejected-badge",
  CANCELLED: "ks-cancelled-badge",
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
  if (["CONFIRMED", "PREPARING", "READY", "COMPLETED"].includes(order.status))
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
  const [statusFilter, setStatusFilter] = useState<
    "all" | "active" | "completed" | "closed"
  >("all");
  const [orderSearch, setOrderSearch] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const filterWrapRef = useRef<HTMLDivElement>(null);
  const filterTriggerRef = useRef<HTMLButtonElement>(null);
  const menuHref = table
    ? tableHref(`/customer/restaurants/${table.restaurantId}`, tableCode)
    : "/customer";

  useEffect(() => {
    if (!filterOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (!filterWrapRef.current?.contains(event.target as Node)) {
        setFilterOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setFilterOpen(false);
        filterTriggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [filterOpen]);

  if (!ready)
    return (
      <div className="ks-page">
        <LoadingIndicator />
      </div>
    );
  const isActive = (status: string) =>
    ["PENDING_CONFIRMATION", "CONFIRMED", "PREPARING", "READY"].includes(
      status,
    );
  const isClosed = (status: string) =>
    status === "CANCELLED" || status === "REJECTED";
  const activeCount = orders.filter((o) => isActive(o.status)).length;
  const completedCount = orders.filter((o) => o.status === "COMPLETED").length;
  const closedCount = orders.filter((o) => isClosed(o.status)).length;
  const orderQuery = orderSearch.trim().toLowerCase();
  const filteredOrders = orders.filter((order) => {
    if (statusFilter === "active" && !isActive(order.status)) return false;
    if (statusFilter === "completed" && order.status !== "COMPLETED")
      return false;
    if (statusFilter === "closed" && !isClosed(order.status)) return false;
    if (orderQuery) {
      const haystack = [
        order.id,
        order.restaurantName,
        ...order.lines.map((line) => line.name),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(orderQuery)) return false;
    }
    return true;
  });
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
      {orders.length > 0 && (
        <div className="ks-orders-toolbar">
          <div className="ks-orders-filters" ref={filterWrapRef}>
            <button
              ref={filterTriggerRef}
              type="button"
              className="ks-orders-filter-trigger"
              aria-expanded={filterOpen}
              aria-controls="ks-orders-filter-stack"
              aria-label={
                statusFilter !== "all" ? "Filters (1 active)" : "Filters"
              }
              data-active={statusFilter !== "all" || undefined}
              onClick={() => setFilterOpen((open) => !open)}
            >
              <SlidersHorizontal size={15} aria-hidden="true" />
              <span>Filters</span>
              {statusFilter !== "all" && (
                <span className="ks-orders-filter-active-badge">1</span>
              )}
              <ChevronDown
                size={15}
                className="ks-orders-filter-chevron"
                aria-hidden="true"
              />
            </button>
            {filterOpen && (
              <div
                id="ks-orders-filter-stack"
                className="ks-orders-filter-stack"
                role="region"
                aria-label="Filter orders by status"
              >
                <div className="ks-orders-filter-card">
                  <p className="ks-orders-filter-card-title">Order status</p>
                  <div
                    className="ks-orders-filter-pills"
                    role="group"
                    aria-label="Order status options"
                  >
                    {(
                      [
                        ["all", "All", orders.length],
                        ["active", "Active", activeCount],
                        ["completed", "Completed", completedCount],
                        ["closed", "Cancelled / Rejected", closedCount],
                      ] as const
                    ).map(([value, label, count]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={statusFilter === value}
                        onClick={() => setStatusFilter(value)}
                      >
                        <span>{label}</span>
                        <span className="ks-orders-filter-count">{count}</span>
                      </button>
                    ))}
                  </div>
                </div>
                {statusFilter !== "all" && (
                  <div className="ks-orders-filter-card ks-orders-filter-footer">
                    <span>1 filter active</span>
                    <button
                      type="button"
                      className="ks-orders-filter-reset"
                      onClick={() => setStatusFilter("all")}
                    >
                      Reset
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
          <label className="ks-orders-search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search orders"
              placeholder="Search order #, restaurant, or dish…"
              value={orderSearch}
              onChange={(event) => setOrderSearch(event.target.value)}
            />
          </label>
        </div>
      )}
      <div className="ks-orders-list">
        {orders.length > 0 && !filteredOrders.length && !error && (
          <section className="ks-orders-empty">
            <h2>No orders in this filter</h2>
            <p>Choose another status filter to see your other orders.</p>
            <button
              type="button"
              className="ks-customer-button ks-button-outline"
              onClick={() => setStatusFilter("all")}
            >
              Show all orders
            </button>
          </section>
        )}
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
        {filteredOrders.map((order) => (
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
                className={statusBadgeTone[order.status] ?? "ks-pending-badge"}
              >
                {statusLabel[order.status]}
              </span>
              <Link href={tableHref(`/customer/orders/${order.id}`, tableCode)}>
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
    { label: "Order placed", icon: Clock3 },
    { label: "Preparing", icon: ChefHat },
    { label: "Ready to serve", icon: ConciergeBell },
    { label: "Completed", icon: CircleCheck },
  ];
  const progress =
    order.status === "PENDING_CONFIRMATION"
      ? 0
      : order.status === "CONFIRMED" || order.status === "PREPARING"
        ? 1
        : order.status === "READY"
          ? 2
          : order.status === "COMPLETED"
            ? 3
            : -1;
  const isActiveFlow = [
    "CONFIRMED",
    "PREPARING",
    "READY",
    "COMPLETED",
  ].includes(order.status);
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
        <span className={statusBadgeTone[order.status] ?? "ks-pending-badge"}>
          {statusLabel[order.status]}
        </span>
      </div>
      <div
        className="ks-progress"
        data-status={order.status}
        aria-label="Order progress"
      >
        {steps.map((step, index) => {
          const StepIcon = step.icon;
          const isDone =
            progress >= 0 &&
            (index < progress ||
              (order.status === "COMPLETED" && index === progress));
          const isCurrent =
            progress >= 0 && index === progress && order.status !== "COMPLETED";
          return (
            <div
              className={`ks-progress-step ${isDone ? "ks-progress-done" : isCurrent ? "ks-progress-current" : ""}`}
              key={step.label}
            >
              <span className="ks-progress-dot">
                {isDone ? (
                  <Check size={17} strokeWidth={2.5} />
                ) : (
                  <StepIcon size={16} strokeWidth={2} />
                )}
              </span>
              <strong>{step.label}</strong>
              {index === 0 && <small>{dateTime(order.createdAt)}</small>}
            </div>
          );
        })}
      </div>
      {order.status === "PENDING_CONFIRMATION" ? (
        <div className="ks-waiting-card">
          <span>
            <Clock3 size={34} />
          </span>
          <h2>Awaiting confirmation</h2>
          <p>The restaurant is reviewing your order.</p>
        </div>
      ) : isActiveFlow ? (
        <div className="ks-confirmation-inline" data-status={order.status}>
          {order.status === "READY" ? (
            <ConciergeBell size={35} />
          ) : order.status === "COMPLETED" ? (
            <CircleCheck size={35} />
          ) : (
            <ChefHat size={35} />
          )}
          <h2>{statusLabel[order.status]}</h2>
          <p>
            {order.status === "READY"
              ? "Your food is ready and will be served shortly."
              : order.status === "COMPLETED"
                ? "Your order is complete. Enjoy your meal!"
                : "The kitchen has started preparing your order."}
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
        <div className="ks-status-summary-head">
          <div className="ks-status-summary-left">
            <div className="ks-status-summary-title">
              <ConciergeBell size={20} aria-hidden="true" />
              <h2>Order Details</h2>
            </div>
            <div className="ks-status-summary-badges">
              <span className="ks-status-summary-place">
                {order.tableNumber
                  ? `Table ${order.tableNumber}`
                  : order.fulfilment === "pickup"
                    ? "Pickup"
                    : order.fulfilment === "delivery"
                      ? "Delivery"
                      : "Dine-in"}
              </span>
              {order.paymentStatus && (
                <span
                  className="ks-status-paid-pill"
                  data-paid={order.paymentStatus === "PAID" ? "true" : "false"}
                >
                  {order.paymentStatus === "PAID" ? (
                    <Check size={13} strokeWidth={2.6} aria-hidden="true" />
                  ) : (
                    <Clock3 size={13} strokeWidth={2.4} aria-hidden="true" />
                  )}
                  {order.paymentStatus === "PAID" ? "Paid" : "Unpaid"}
                </span>
              )}
            </div>
          </div>
          <div className="ks-status-summary-right">
            <div className="ks-status-time">
              <span>Order Time</span>
              <strong>{dateTime(order.createdAt)}</strong>
            </div>
          </div>
        </div>

        <div className="ks-receipt-section">
          <div className="ks-receipt-section-title">
            <ClipboardList size={15} aria-hidden="true" />
            <span>ORDER INFO</span>
          </div>
          <div className="ks-receipt-info-rows">
            <div>
              <span>Order ID</span>
              <div className="ks-receipt-id-value">
                <strong>#{order.id}</strong>
                <CopyOrderIdButton orderId={order.id} />
              </div>
            </div>
            <div>
              <span>Restaurant</span>
              <strong>{order.restaurantName}</strong>
            </div>
            <div>
              <span>Payment Method</span>
              <strong>{formatPaymentMethod(order)}</strong>
            </div>
          </div>
        </div>

        <div className="ks-receipt-tear" aria-hidden="true" />

        <div className="ks-receipt-section">
          <div className="ks-receipt-section-title">
            <ShoppingCart size={15} aria-hidden="true" />
            <span>ITEMS &amp; BILLING</span>
          </div>
          <div className="ks-receipt-billing-box">
            <div className="ks-order-lines" aria-label="Ordered items">
              <span className="ks-order-lines-label">ITEMS ORDERED</span>
              {order.lines.map((line) => (
                <div className="ks-order-line-row" key={line.itemId}>
                  <span className="ks-order-line-item">
                    <span className="ks-order-line-qty">{line.quantity}×</span>
                    <span>{line.name}</span>
                  </span>
                  <strong>
                    {formatMoney(line.quantity * line.priceCents)}
                  </strong>
                </div>
              ))}
            </div>
            <div className="ks-order-fee-rows">
              <div>
                <span>Subtotal</span>
                <span>{formatMoney(order.subtotalCents)}</span>
              </div>
              {orderChargeBreakdown(order).map((charge, index) => (
                <div key={`${charge.name}-${index}`}>
                  <span>{formatChargeLabel(charge)}</span>
                  <span>{formatMoney(charge.cents)}</span>
                </div>
              ))}
              {order.deliveryCents > 0 && (
                <div>
                  <span>Delivery Fee</span>
                  <span>{formatMoney(order.deliveryCents)}</span>
                </div>
              )}
            </div>
            <div className="ks-order-summary-total">
              <span>Total Amount</span>
              <strong>{formatMoney(order.totalCents)}</strong>
            </div>
            {order.status === "COMPLETED" &&
              order.paymentStatus !== "UNPAID" &&
              !order.sample && <InvoiceDownload orderId={order.id} />}
          </div>
        </div>
      </section>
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

function CopyOrderIdButton({ orderId }: { orderId: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  async function copyId() {
    try {
      await navigator.clipboard.writeText(orderId);
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable in non-HTTPS contexts without permission.
    }
  }

  return (
    <button
      type="button"
      className="ks-copy-id-button"
      onClick={() => void copyId()}
      aria-label={copied ? "Order ID copied" : "Copy order ID"}
      title={copied ? "Copied!" : "Copy order ID"}
    >
      {copied ? (
        <Check size={14} strokeWidth={2.4} aria-hidden="true" />
      ) : (
        <Copy size={14} aria-hidden="true" />
      )}
    </button>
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
