"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleCheck, Star, Wallet } from "lucide-react";
import { InvoiceDownload } from "@/components/invoice-download";
import { tableLabel } from "@/lib/group-orders-by-table";
import type {
  CheckoutPaymentMethod,
  DiningBill,
} from "@/lib/restaurant-payment";
import { formatMoney } from "./catalog";
import type { OrderLine } from "./store";
import { BillPaymentDetails, BillPaymentMethod } from "./table-bill-payment";
import { tableHref, useCustomer } from "./store-runtime";

export function CompletedVisit() {
  const {
    table,
    tableCode,
    identity,
    completedVisitOrders,
    finishVisit,
    startTableBill,
  } = useCustomer();
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [method, setMethod] = useState<CheckoutPaymentMethod>("counter");
  const [startedBill, setStartedBill] = useState<DiningBill | null>(null);
  const [bankSelected, setBankSelected] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);

  const latestBill = table?.bill;
  const bill =
    latestBill?.status === "ready" ? (startedBill ?? latestBill) : latestBill;
  const legacyUnpaidOrders = completedVisitOrders.filter(
    (order) => order.paymentStatus === "UNPAID",
  );
  const unpaidCount = bill?.unpaidCount ?? legacyUnpaidOrders.length;
  const amountDue =
    bill?.amountDueCents ??
    legacyUnpaidOrders.reduce((sum, order) => sum + order.totalCents, 0);
  const awaitingPayment = unpaidCount > 0;
  const awaitingBankConfirmation =
    bill?.status === "paying" && bill.paymentMethod === "fpx" && bankSelected;
  const canContinueOrdering = bill?.status === "ready" && !busy;
  const showDialog =
    open || bill?.status === "paying" || bill?.status === "paid";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!showDialog || !dialog) return;
    dialog.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
      dialog.close();
    };
  }, [showDialog]);

  async function pay() {
    if (!table?.visitId || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const next = await startTableBill(table.visitId, method);
      setStartedBill(next);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not open the table bill.",
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  function orderMore() {
    if (!table || !canContinueOrdering) return;
    setOpen(false);
    router.push(
      tableHref(`/customer/restaurants/${table.restaurantId}`, tableCode),
    );
  }

  if (!showDialog)
    return (
      <div className="ks-table-bill-entry">
        <button
          type="button"
          className="ks-customer-button ks-button-primary"
          onClick={() => setOpen(true)}
        >
          <Wallet size={17} aria-hidden="true" /> View table bill ·{" "}
          {formatMoney(amountDue)}
        </button>
      </div>
    );

  return (
    <dialog
      ref={dialogRef}
      className="ks-completed-visit"
      aria-labelledby="ks-completed-visit-title"
      aria-describedby="ks-completed-visit-description"
      onCancel={(event) => {
        event.preventDefault();
        if (canContinueOrdering) orderMore();
      }}
    >
      <header className="ks-completed-visit-header">
        <span className="ks-completed-visit-mark" aria-hidden="true">
          {awaitingPayment ? <Wallet size={24} /> : <CircleCheck size={24} />}
        </span>
        <div>
          <h2 id="ks-completed-visit-title">Table bill</h2>
          <p id="ks-completed-visit-description" aria-live="polite">
            {awaitingPayment
              ? `${unpaidCount} served ${unpaidCount === 1 ? "order" : "orders"} · ${table ? tableLabel(table.label) : "Dine-in"}`
              : "Payment confirmed. View e-Invoices or leave a review before finishing."}
          </p>
        </div>
      </header>

      <div className="ks-completed-invoices">
        {bill?.status === "ready" && (
          <>
            <BillPaymentMethod
              method={method}
              setMethod={(next) => {
                setMethod(next);
                setError("");
              }}
              disabled={busy}
            />
            <p className="ks-payment-note">
              Start payment when everyone has finished ordering.
            </p>
          </>
        )}
        {bill?.status === "paying" && (
          <BillPaymentDetails
            bill={bill}
            onBankSelected={() => setBankSelected(true)}
          />
        )}
        {awaitingPayment && !bill && (
          <p className="ks-payment-note">
            Please pay at the counter. This screen updates once staff confirm
            payment.
          </p>
        )}
        {error && (
          <p className="ks-error" role="alert">
            {error}
          </p>
        )}
        {!awaitingPayment &&
          (() => {
            const paidOrders = completedVisitOrders.filter(
              (order) => order.paymentStatus !== "UNPAID",
            );
            const reviewableOrders = paidOrders.filter(
              (order) => order.reviewable !== false,
            );
            const existingReview =
              reviewableOrders.find((order) => Boolean(order.review))?.review ??
              reviewableOrders
                .flatMap((order) => order.lines)
                .find((line) => Boolean(line.review))?.review;
            const reviewTargetOrder = reviewableOrders[0];
            return (
              <>
                {paidOrders.map((order) => (
                  <section
                    className="ks-completed-invoice"
                    key={order.id}
                    aria-label={`Order ${order.id}`}
                  >
                    <div className="ks-completed-invoice-order">
                      <strong>Order #{order.id.slice(0, 8)}</strong>
                      <span>{formatMoney(order.totalCents)}</span>
                    </div>
                    <InvoiceDownload orderId={order.id} />
                  </section>
                ))}
                {reviewTargetOrder && (
                  <VisitReview
                    orderId={reviewTargetOrder.id}
                    review={existingReview}
                  />
                )}
              </>
            );
          })()}
      </div>

      <footer className="ks-completed-visit-footer">
        {awaitingPayment ? (
          <>
            <span className="ks-bill-payment-status" role="status">
              {awaitingBankConfirmation && (
                <span className="app-spinner" aria-hidden="true" />
              )}
              <span>
                {awaitingBankConfirmation
                  ? "Waiting for staff to confirm payment…"
                  : bill?.status === "paying"
                    ? "Awaiting payment confirmation"
                    : "Amount due"}
              </span>
            </span>
            <strong className="ks-visit-amount-due">
              {formatMoney(amountDue)}
            </strong>
            {bill?.status === "ready" && (
              <div className="ks-table-bill-actions">
                <button
                  type="button"
                  className="ks-customer-button ks-button-outline"
                  onClick={orderMore}
                  disabled={busy}
                >
                  Order more
                </button>
                <button
                  type="button"
                  className="ks-customer-button ks-button-primary"
                  onClick={() => void pay()}
                  disabled={busy}
                >
                  {busy ? "Opening bill…" : "Continue to payment"}
                </button>
              </div>
            )}
          </>
        ) : identity?.mode === "phone" ? (
          <>
            <p>
              Your orders and invoices are saved in your account. Finishing
              signs you out.
            </p>
            <button
              type="button"
              className="ks-customer-button ks-button-primary"
              onClick={finishVisit}
            >
              Finish visit
            </button>
          </>
        ) : (
          <div className="ks-visit-footer-guest">
            <p className="ks-visit-footer-note">
              Save these orders and invoices to view them on another device.
            </p>
            <div className="ks-visit-footer-actions">
              <button
                type="button"
                className="ks-customer-button ks-button-outline"
                onClick={() =>
                  router.push(tableHref("/customer/account", tableCode))
                }
              >
                Sign in to save orders
              </button>
              <button
                type="button"
                className="ks-customer-button ks-button-primary"
                onClick={finishVisit}
              >
                Finish visit
              </button>
            </div>
            <p className="ks-visit-footer-hint">
              Finishing ends guest access to these orders.
            </p>
          </div>
        )}
      </footer>
    </dialog>
  );
}

function VisitReview({
  orderId,
  review,
}: {
  orderId: string;
  review: OrderLine["review"];
}) {
  const { submitReview } = useCustomer();
  const [expanded, setExpanded] = useState(false);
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
      await submitReview(orderId, null, rating, comment);
      setRating(0);
      setComment("");
      setExpanded(false);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not post your review.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (!expanded) {
    return (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          padding: "4px 2px 0",
        }}
      >
        {review ? (
          <>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                color: "#216132",
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              <Star
                size={14}
                color="#d9911b"
                fill="#d9911b"
                aria-hidden="true"
              />
              <span>Thanks for your {review.rating}-star review</span>
            </span>
            <button
              type="button"
              onClick={() => setExpanded(true)}
              style={{
                border: 0,
                padding: 0,
                background: "transparent",
                color: "#426b47",
                fontSize: 13,
                fontWeight: 600,
                textDecoration: "underline",
                textUnderlineOffset: 3,
              }}
            >
              View
            </button>
          </>
        ) : (
          <>
            <span style={{ color: "#626b66", fontSize: 13 }}>
              How was your meal?
            </span>
            <button
              type="button"
              onClick={() => setExpanded(true)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                border: 0,
                padding: 0,
                background: "transparent",
                color: "#3a6841",
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              <Star size={14} color="#d9911b" aria-hidden="true" />
              <span>Write a review</span>
            </button>
          </>
        )}
      </div>
    );
  }

  return (
    <section
      className="ks-completed-reviews"
      aria-label={review ? "Your review" : "Write a review"}
    >
      {review ? (
        <div className="ks-completed-review-done" style={{ paddingTop: 11 }}>
          <div className="ks-completed-review-done-row">
            <div
              className="ks-completed-review-stars"
              aria-label={`${review.rating} out of 5 stars`}
            >
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  size={16}
                  fill={star <= review.rating ? "currentColor" : "none"}
                />
              ))}
            </div>
            <div
              style={{ display: "inline-flex", alignItems: "center", gap: 10 }}
            >
              <span className="ks-completed-review-badge">
                <Check size={12} strokeWidth={2.6} aria-hidden="true" />
                Reviewed
              </span>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                style={{
                  border: 0,
                  padding: 0,
                  background: "transparent",
                  color: "#626b66",
                  fontSize: 12,
                }}
              >
                Hide
              </button>
            </div>
          </div>
          <p>{review.comment}</p>
        </div>
      ) : (
        <form
          className="ks-completed-review-form"
          style={{ paddingTop: 11 }}
          onSubmit={postReview}
          aria-label="Write a review"
        >
          <div
            className="ks-completed-star-picker"
            role="group"
            aria-label="Rate your experience"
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
                  size={21}
                  fill={star <= rating ? "currentColor" : "none"}
                />
              </button>
            ))}
          </div>
          <textarea
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            maxLength={1000}
            rows={2}
            placeholder="Write a review..."
            aria-label="Write a review"
            required
          />
          <div className="ks-completed-review-actions">
            <button
              type="button"
              onClick={() => setExpanded(false)}
              style={{
                border: 0,
                padding: 0,
                background: "transparent",
                color: "#626b66",
                fontSize: 12.5,
              }}
            >
              Close
            </button>
            <button
              type="submit"
              className="ks-customer-button ks-button-primary"
              disabled={!rating || !comment.trim() || submitting}
            >
              {submitting ? "Posting…" : "Post review"}
            </button>
          </div>
          {error && (
            <p className="ks-completed-review-error" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
