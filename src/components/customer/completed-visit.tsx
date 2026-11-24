"use client";

import { useEffect, useRef } from "react";
import { CircleCheck, Wallet } from "lucide-react";
import { InvoiceDownload } from "@/components/invoice-download";
import { formatMoney } from "./catalog";
import { useCustomer } from "./store-runtime";

export function CompletedVisit() {
  const { completedVisitOrders, finishVisit } = useCustomer();
  const unpaidOrders = completedVisitOrders.filter(
    (order) => order.paymentStatus === "UNPAID",
  );
  const awaitingPayment = unpaidOrders.length > 0;
  const amountDue = unpaidOrders.reduce(
    (sum, order) => sum + order.totalCents,
    0,
  );
  const paymentConfirmed = completedVisitOrders.some(
    (order) => order.paymentStatus === "PAID",
  );
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
      dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={dialogRef}
      className="ks-completed-visit"
      aria-labelledby="ks-completed-visit-title"
      aria-describedby="ks-completed-visit-description"
      onCancel={(event) => event.preventDefault()}
    >
      <header className="ks-completed-visit-header">
        <span className="ks-completed-visit-mark" aria-hidden="true">
          {awaitingPayment ? <Wallet size={24} /> : <CircleCheck size={24} />}
        </span>
        <div>
          <h2 id="ks-completed-visit-title">Your orders are complete</h2>
          <p id="ks-completed-visit-description" aria-live="polite">
            {awaitingPayment
              ? "Please pay at the counter. This screen updates once staff confirm payment."
              : paymentConfirmed
                ? "Payment confirmed. You can now download your e-Invoice."
                : "View or download your e-Invoice before finishing."}
          </p>
        </div>
      </header>
      <div className="ks-completed-invoices">
        {completedVisitOrders.map((order) => (
          <section key={order.id} aria-label={`Order ${order.id}`}>
            <div className="ks-completed-invoice-order">
              <strong>Order #{order.id.slice(0, 8)}</strong>
              <span>{formatMoney(order.totalCents)}</span>
            </div>
            {awaitingPayment ? (
              order.paymentStatus && (
                <span
                  className="ks-visit-payment"
                  data-payment={order.paymentStatus}
                >
                  {order.paymentStatus === "PAID" ? "Paid" : "Unpaid"}
                </span>
              )
            ) : (
              <InvoiceDownload orderId={order.id} />
            )}
          </section>
        ))}
      </div>
      <footer className="ks-completed-visit-footer">
        {awaitingPayment ? (
          <>
            <span>Amount due</span>
            <strong className="ks-visit-amount-due">
              {formatMoney(amountDue)}
            </strong>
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
