"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, X, type LucideIcon } from "lucide-react";
import {
  formatChargeLabel,
  orderChargeBreakdown,
  type OrderChargeLine,
} from "@/lib/restaurant-charges";
import { formatMoney } from "./catalog";
import { useCustomer } from "./store-runtime";
import type { CustomerOrder } from "./store";

export function FoodImage({
  src,
  alt,
  className = "",
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const resolvedSrc = src || "/images/customer/chicken-chop.webp";
  return (
    <span className={`ks-food-image ${className}`}>
      <Image
        key={resolvedSrc}
        src={resolvedSrc}
        alt={alt}
        fill
        unoptimized={resolvedSrc.startsWith("data:")}
        sizes="(max-width: 640px) 100vw, 500px"
      />
    </span>
  );
}

export function dateTime(value: string) {
  return new Intl.DateTimeFormat("en-MY", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kuala_Lumpur",
  }).format(new Date(value));
}

export function toast(message: string, dismiss: () => void) {
  return (
    <div className="ks-toast" role="status">
      <span>
        <Check size={16} />
      </span>
      {message}
      <button type="button" onClick={dismiss} aria-label="Dismiss notification">
        <X size={16} />
      </button>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  href,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  href: string;
  action: string;
}) {
  return (
    <div className="ks-empty">
      <span className="ks-empty-icon">
        <Icon size={36} strokeWidth={1.5} />
      </span>
      <h1>{title}</h1>
      <p>{description}</p>
      <Link href={href} className="ks-customer-button ks-button-primary">
        {action}
        <ArrowRight size={17} />
      </Link>
    </div>
  );
}

export function SummaryRows({
  subtotal,
  originalSubtotal,
  service,
  charges,
  delivery,
  total,
}: {
  subtotal: number;
  originalSubtotal?: number;
  service: number;
  charges?: OrderChargeLine[];
  delivery?: number;
  total: number;
}) {
  const beforeDiscountCents = Math.max(originalSubtotal ?? subtotal, subtotal);
  const discountCents = beforeDiscountCents - subtotal;
  const chargeRows =
    charges !== undefined
      ? charges.filter((line) => line.cents > 0)
      : orderChargeBreakdown({ serviceCents: service });
  return (
    <div className="ks-summary-rows">
      {discountCents > 0 ? (
        <>
          <div>
            <span>Subtotal before discount</span>
            <strong>{formatMoney(beforeDiscountCents)}</strong>
          </div>
          <div className="ks-summary-discount">
            <span>Promo discount</span>
            <strong>-{formatMoney(discountCents)}</strong>
          </div>
          <div>
            <span>Subtotal after discount</span>
            <strong>{formatMoney(subtotal)}</strong>
          </div>
        </>
      ) : (
        <div>
          <span>Subtotal</span>
          <strong>{formatMoney(subtotal)}</strong>
        </div>
      )}
      {chargeRows.map((charge, index) => (
        <div key={`${charge.name}-${index}`}>
          <span>{formatChargeLabel(charge)}</span>
          <strong>{formatMoney(charge.cents)}</strong>
        </div>
      ))}
      {delivery !== undefined && (
        <div>
          <span>Delivery Fee</span>
          <strong>{formatMoney(delivery)}</strong>
        </div>
      )}
      <div className="ks-summary-total">
        <span>Total</span>
        <strong>{formatMoney(total)}</strong>
      </div>
    </div>
  );
}

export function formatPaymentMethod(order: CustomerOrder) {
  return order.tableVisitId
    ? "Table bill"
    : order.payment === "fpx"
      ? "FPX (bank link)"
      : order.payment === "qr"
        ? "QR payment"
        : order.payment === "card"
          ? "Credit / Debit Card (preview)"
          : order.payment === "cash-delivery"
            ? "Cash on Delivery"
            : order.payment === "cash-pickup"
              ? "Cash on Pickup"
              : "Pay at counter";
}

export function OrderDetails({
  order,
  confirmed = false,
  showTotal = true,
}: {
  order: CustomerOrder;
  confirmed?: boolean;
  showTotal?: boolean;
}) {
  const { restaurants } = useCustomer();
  const preparationMinutes = restaurants.find(
    (restaurant) => restaurant.id === order.restaurantId,
  )?.preparationMinutes;
  const showPreparation =
    confirmed &&
    preparationMinutes &&
    preparationMinutes !== "Ask the restaurant";
  const paymentMethod = formatPaymentMethod(order);
  return (
    <div className="ks-order-details">
      <div className="ks-order-details-id">
        <span>Order ID</span>
        <strong>#{order.id}</strong>
      </div>
      <div>
        <span>Restaurant</span>
        <strong>{order.restaurantName}</strong>
      </div>
      <div>
        <span>Table Number</span>
        <strong>
          {order.tableNumber ? `Table ${order.tableNumber}` : "Not applicable"}
        </strong>
      </div>
      <div>
        <span>{showPreparation ? "Estimated Preparation" : "Order Time"}</span>
        <strong>
          {showPreparation ? preparationMinutes : dateTime(order.createdAt)}
        </strong>
      </div>
      <div>
        <span>{order.tableVisitId ? "Payment" : "Payment Method"}</span>
        <strong>{paymentMethod}</strong>
      </div>
      {order.paymentStatus && (
        <div>
          <span>Payment Status</span>
          <strong
            className="ks-order-payment-pill"
            data-paid={order.paymentStatus === "PAID" ? "true" : "false"}
          >
            {order.paymentStatus === "PAID" ? "Paid" : "Unpaid"}
          </strong>
        </div>
      )}
      {showTotal && (
        <div className="ks-order-details-total">
          <span>Total Amount</span>
          <strong>{formatMoney(order.totalCents)}</strong>
        </div>
      )}
    </div>
  );
}
