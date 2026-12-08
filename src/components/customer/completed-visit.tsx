"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, CircleCheck, Star, Wallet } from "lucide-react";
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
    completedVisitOrders,
    finishVisit,
    startTableBill,
  } = useCustomer();
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [method, setMethod] = useState<CheckoutPaymentMethod>("counter");
  const [startedBill, setStartedBill] = useState<DiningBill | null>(null);
  const [bankSelected, setBankSelected] = useState(false);
  const [openReviewKey, setOpenReviewKey] = useState<string | null>(null);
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
              : "Payment confirmed. View e-Invoices or rate your dishes before finishing."}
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
            const reviewItems = paidOrders
              .filter((order) => order.reviewable !== false)
              .flatMap((order) =>
                order.lines.map((line) => ({ orderId: order.id, line })),
              );
            const reviewedCount = reviewItems.filter((item) =>
              Boolean(item.line.review),
            ).length;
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
                {reviewItems.length > 0 && (
                  <details className="ks-completed-reviews">
                    <summary className="ks-completed-reviews-toggle">
                      <span className="ks-completed-reviews-title">
                        <Star size={15} aria-hidden="true" />
                        <span>Review your food</span>
                      </span>
                      <span className="ks-completed-reviews-end">
                        <span className="ks-completed-reviews-count">
                          {reviewedCount}/{reviewItems.length}
                        </span>
                        <ChevronDown
                          size={15}
                          className="ks-completed-reviews-chevron"
                          aria-hidden="true"
                        />
                      </span>
                    </summary>
                    <div className="ks-completed-review-list">
                      {reviewItems.map(({ orderId, line }) => {
                        const itemKey = `${orderId}:${line.itemId}`;
                        return (
                          <VisitItemReview
                            key={itemKey}
                            orderId={orderId}
                            line={line}
                            expanded={openReviewKey === itemKey}
                            onToggle={() =>
                              setOpenReviewKey((current) =>
                                current === itemKey ? null : itemKey,
                              )
                            }
                          />
                        );
                      })}
                    </div>
                  </details>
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
        ) : (
          <>
            <p>Finishing ends guest access to these orders.</p>
            <button
              type="button"
              className="ks-customer-button ks-button-primary"
              onClick={finishVisit}
            >
              Finish visit
            </button>
          </>
        )}
      </footer>
    </dialog>
  );
}

function VisitItemReview({
  orderId,
  line,
  expanded,
  onToggle,
}: {
  orderId: string;
  line: OrderLine;
  expanded: boolean;
  onToggle: () => void;
}) {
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
      setRating(0);
      setComment("");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not post your review.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <article
      className="ks-completed-review-card"
      data-open={expanded ? "true" : "false"}
    >
      <button
        type="button"
        className="ks-completed-review-top"
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <span className="ks-completed-review-name">
          <strong>{line.name}</strong>
          <span className="ks-completed-review-qty">× {line.quantity}</span>
        </span>
        <span className="ks-completed-review-status">
          {line.review ? (
            <span className="ks-completed-review-badge">
              <Check size={12} strokeWidth={2.6} aria-hidden="true" />
              Reviewed
            </span>
          ) : (
            <span className="ks-completed-review-hint">Rate</span>
          )}
          <ChevronDown
            size={14}
            className="ks-completed-review-chevron"
            aria-hidden="true"
          />
        </span>
      </button>
      {expanded &&
        (line.review ? (
          <div className="ks-completed-review-done">
            <div
              className="ks-completed-review-stars"
              aria-label={`${line.review.rating} out of 5 stars`}
            >
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  size={15}
                  fill={star <= line.review!.rating ? "currentColor" : "none"}
                />
              ))}
            </div>
            <p>{line.review.comment}</p>
          </div>
        ) : (
          <form
            className="ks-completed-review-form"
            onSubmit={postReview}
            aria-label={`Review ${line.name}`}
          >
            <div
              className="ks-completed-star-picker"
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
              placeholder={`How was ${line.name}?`}
              aria-label={`Your comment for ${line.name}`}
              required
            />
            <div className="ks-completed-review-actions">
              <small>{comment.length}/1000</small>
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
        ))}
    </article>
  );
}
