"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, Wallet } from "lucide-react";
import { InvoiceDownload } from "@/components/invoice-download";
import { tableLabel } from "@/lib/group-orders-by-table";
import type {
  CheckoutPaymentMethod,
  DiningBill,
} from "@/lib/restaurant-payment";
import { formatMoney } from "./catalog";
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
              : "Payment confirmed. You can download e-Invoices for your orders."}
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
          completedVisitOrders
            .filter((order) => order.paymentStatus !== "UNPAID")
            .map((order) => (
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
