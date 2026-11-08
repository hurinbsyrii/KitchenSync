"use client";

import Link from "next/link";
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
  Truck,
  XCircle,
} from "lucide-react";
import { formatMoney } from "./catalog";
import { tableHref, useCustomer } from "./store-runtime";
import { dateTime, EmptyState, OrderDetails } from "./shared";

export function OrderPlacedView({ orderId }: { orderId: string }) {
  const { ready, getOrder, table, tableCode } = useCustomer();
  const menuHref = table
    ? tableHref(`/customer/restaurants/${table.restaurantId}`, tableCode)
    : "/customer";
  if (!ready)
    return (
      <div className="ks-page">
        <p className="ks-loading">Loading order...</p>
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
  if (order.status === "REJECTED" || order.status === "CANCELLED")
    return <OrderStatusView orderId={orderId} />;
  return (
    <div className="ks-page ks-result-page">
      <div className="ks-result-symbol ks-symbol-pending">
        <Send size={38} />
      </div>
      <span className="ks-customer-eyebrow">ORDER RECEIVED</span>
      <h1>Order Placed!</h1>
      <p className="ks-result-description">
        Your order has been received and is pending confirmation from the
        restaurant.
      </p>
      <span className="ks-pending-badge">Pending Confirmation</span>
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
  const { ready, orders, tableCode } = useCustomer();
  if (!ready)
    return (
      <div className="ks-page">
        <p className="ks-loading">Loading orders...</p>
      </div>
    );
  return (
    <div className="ks-page ks-narrow">
      <div className="ks-page-title-row">
        <div>
          <span className="ks-customer-eyebrow">YOUR ORDER JOURNEY</span>
          <h1>Orders</h1>
          <p>Follow your orders and see when the restaurant confirms them.</p>
        </div>
      </div>
      <div className="ks-orders-list">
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
                  order.status === "CONFIRMED"
                    ? "ks-confirmed-badge"
                    : order.status === "REJECTED"
                      ? "ks-rejected-badge"
                      : order.status === "CANCELLED"
                        ? "ks-cancelled-badge"
                        : "ks-pending-badge"
                }
              >
                {order.status === "CONFIRMED"
                  ? "Confirmed"
                  : order.status === "REJECTED"
                    ? "Rejected"
                    : order.status === "CANCELLED"
                      ? "Cancelled"
                      : "Pending Confirmation"}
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
        <p className="ks-loading">Loading order status...</p>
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
  const steps =
    order.status === "CANCELLED"
      ? ["Order Placed", "Cancelled"]
      : order.fulfilment === "delivery"
        ? [
            "Order Placed",
            "Pending Confirmation",
            "Preparing",
            "On the Way",
            "Completed",
          ]
        : order.fulfilment === "pickup"
          ? [
              "Order Placed",
              "Pending Confirmation",
              "Preparing",
              "Ready for Pickup",
              "Completed",
            ]
          : [
              "Order Placed",
              "Pending Confirmation",
              "Preparing",
              "Ready to Serve",
              "Completed",
            ];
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
            order.status === "CONFIRMED"
              ? "ks-confirmed-badge"
              : order.status === "REJECTED"
                ? "ks-rejected-badge"
                : order.status === "CANCELLED"
                  ? "ks-cancelled-badge"
                  : "ks-pending-badge"
          }
        >
          {order.status === "CONFIRMED"
            ? "Confirmed"
            : order.status === "REJECTED"
              ? "Rejected"
              : order.status === "CANCELLED"
                ? "Cancelled"
                : "Pending Confirmation"}
        </span>
      </div>
      <div className="ks-progress" aria-label="Order progress">
        {steps.map((step, index) => (
          <div
            className={`ks-progress-step ${index === 0 || (index === 1 && order.status !== "REJECTED" && order.status !== "CANCELLED") ? "ks-progress-done" : order.status === "CONFIRMED" && index === 2 ? "ks-progress-current" : ""}`}
            key={step}
          >
            <span className="ks-progress-dot">
              {index === 0 ||
              (index === 1 &&
                order.status !== "REJECTED" &&
                order.status !== "CANCELLED") ? (
                <Check size={17} />
              ) : (
                index + 1
              )}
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
          <h2>Waiting for Confirmation</h2>
          <p>
            The restaurant is reviewing your order and will confirm it shortly.
          </p>
        </div>
      ) : order.status === "CONFIRMED" ? (
        <div className="ks-confirmation-inline">
          <CircleCheck size={35} />
          <h2>Order Confirmed!</h2>
          <p>
            Your order has been accepted by the restaurant and is being
            prepared.
          </p>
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
      ) : order.status === "CANCELLED" ? (
        <div className="ks-rejected-card">
          <XCircle size={34} />
          <h2>Order Cancelled</h2>
          <p>This order was cancelled before confirmation.</p>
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
      {order.status === "PENDING_CONFIRMATION" && (
        <p className="ks-status-note">
          <Info size={16} /> The restaurant has received your order and will
          review it.
        </p>
      )}
    </div>
  );
}

export function OrderConfirmedView({ orderId }: { orderId: string }) {
  const { ready, getOrder, tableCode } = useCustomer();
  if (!ready)
    return (
      <div className="ks-page">
        <p className="ks-loading">Loading confirmation...</p>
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
    return order.status === "CANCELLED" || order.status === "REJECTED" ? (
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
      <h1>Order Confirmed!</h1>
      <p className="ks-result-description">
        Your order has been accepted by the restaurant and is being prepared.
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
