"use client";

import { useEffect, useRef } from "react";
import { CircleCheck } from "lucide-react";
import { InvoiceDownload } from "@/components/invoice-download";
import { formatMoney } from "./catalog";
import { useCustomer } from "./store-runtime";

export function CompletedVisit() {
  const { completedVisitOrders, finishVisit } = useCustomer();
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
          <CircleCheck size={24} />
        </span>
        <div>
          <h2 id="ks-completed-visit-title">Your orders are complete</h2>
          <p id="ks-completed-visit-description">
            View or download your e-Invoice before finishing.
          </p>
        </div>
      </header>
      <div className="ks-completed-invoices">
        {completedVisitOrders.map((order) => (
          <section key={order.id} aria-label={`Invoice for order ${order.id}`}>
            <div className="ks-completed-invoice-order">
              <strong>Order #{order.id.slice(0, 8)}</strong>
              <span>{formatMoney(order.totalCents)}</span>
            </div>
            <InvoiceDownload orderId={order.id} />
          </section>
        ))}
      </div>
      <footer className="ks-completed-visit-footer">
        <p>Finishing ends guest access to these orders.</p>
        <button
          type="button"
          className="ks-customer-button ks-button-primary"
          onClick={finishVisit}
        >
          Finish visit
        </button>
      </footer>
    </dialog>
  );
}
