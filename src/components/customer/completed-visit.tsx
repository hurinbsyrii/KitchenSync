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
      className="ks-welcome-dialog ks-completed-visit"
      aria-labelledby="ks-completed-visit-title"
      onCancel={(event) => event.preventDefault()}
    >
      <span className="ks-welcome-mark">
        <CircleCheck size={30} />
      </span>
      <h2 id="ks-completed-visit-title">Your orders are complete</h2>
      <p>Download your e-Invoice before finishing this visit.</p>
      <div className="ks-completed-invoices">
        {completedVisitOrders.map((order) => (
          <section key={order.id} aria-label={`Invoice for order ${order.id}`}>
            <strong>Order #{order.id.slice(0, 8)}</strong>
            <span>{formatMoney(order.totalCents)}</span>
            <InvoiceDownload orderId={order.id} />
          </section>
        ))}
      </div>
      <p className="ks-completed-visit-note">
        Finishing closes this visit and clears guest order access.
      </p>
      <button
        type="button"
        className="ks-customer-button ks-button-primary"
        onClick={finishVisit}
      >
        Finish visit
      </button>
    </dialog>
  );
}
