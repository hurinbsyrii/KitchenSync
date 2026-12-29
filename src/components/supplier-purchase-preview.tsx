"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Download, FileText, Printer, X } from "lucide-react";
import type { Company, Supplier } from "@/lib/backend/types";
import type { SupplierPurchaseItem } from "@/lib/purchase-recommendations";
import { generateSupplierPurchasePdf } from "@/lib/supplier-purchase-pdf";
import { useDialogBackdrop } from "@/lib/use-dialog-backdrop";
import { InvoicePages, printInvoicePages } from "./invoice-download";
import "./invoice-download.css";

export function SupplierPurchasePreview({
  company,
  supplier,
  items,
  planningDays,
  currency,
}: {
  company: Pick<Company, "name" | "registration_number" | "address">;
  supplier: Pick<
    Supplier,
    "name" | "contactPerson" | "phone" | "email" | "address"
  >;
  items: SupplierPurchaseItem[];
  planningDays: number;
  currency: string;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [document, setDocument] = useState<{
    blob: Blob;
    url: string;
    filename: string;
  } | null>(null);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");
  const requestRef = useRef(0);
  const printFrameRef = useRef<HTMLIFrameElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previewId = useId();
  const titleId = useId();
  const backdrop = useDialogBackdrop(() => void closePreview());
  useEffect(
    () => () => {
      printFrameRef.current?.remove();
      printFrameRef.current = null;
    },
    [],
  );
  useEffect(() => {
    if (!document) return;
    return () => URL.revokeObjectURL(document.url);
  }, [document]);

  function preview() {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    setOpen(true);
    if (!document) void loadDocument();
  }

  async function closePreview() {
    const dialog = dialogRef.current;
    if (!dialog?.open || dialog.hasAttribute("data-closing")) return;
    dialog.setAttribute("data-closing", "");
    await Promise.allSettled(
      dialog.getAnimations().map((animation) => animation.finished),
    );
    dialog.close();
    dialog.removeAttribute("data-closing");
  }

  async function loadDocument() {
    const requestId = ++requestRef.current;
    setBusy(true);
    setError("");
    try {
      const bytes = await generateSupplierPurchasePdf({
        company,
        supplier,
        items,
        planningDays,
        currency,
        generatedAt: new Date(),
      });
      if (requestId !== requestRef.current) return;
      const blob = new Blob([new Uint8Array(bytes)], {
        type: "application/pdf",
      });
      const safeName =
        supplier.name
          .trim()
          .replace(/[^a-z0-9]+/gi, "-")
          .replace(/^-+|-+$/g, "") || "supplier";
      setDocument({
        blob,
        url: URL.createObjectURL(blob),
        filename: `KitchenSync-Supplier-${safeName}-${planningDays}day.pdf`,
      });
    } catch {
      if (requestId !== requestRef.current) return;
      setError("Could not create the supplier PDF. Please try again.");
    } finally {
      if (requestId === requestRef.current) setBusy(false);
    }
  }

  async function printDocument() {
    if (!document || printing) return;
    printFrameRef.current?.remove();
    const frame = window.document.createElement("iframe");
    frame.className = "ks-invoice-print-frame";
    frame.title = "Printable supplier purchase list";
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    printFrameRef.current = frame;
    window.document.body.append(frame);
    setPrinting(true);
    setPrintError("");
    try {
      await printInvoicePages(frame, document.blob, document.filename);
    } catch {
      if (frame.isConnected) {
        frame.remove();
        setPrintError("Could not print the supplier list. Please try again.");
      }
    } finally {
      if (printFrameRef.current === frame) setPrinting(false);
    }
  }

  const actions = document && (
    <>
      <div className="ks-invoice-actions">
        <a
          href={document.url}
          download={document.filename}
          className="ks-invoice-save"
        >
          <Download size={16} aria-hidden="true" /> Download PDF
        </a>
        <button
          type="button"
          className="ks-invoice-print"
          onClick={() => void printDocument()}
          disabled={printing}
        >
          <Printer size={16} aria-hidden="true" />
          {printing ? "Preparing print…" : "Print list"}
        </button>
      </div>
      {printError && <p role="alert">{printError}</p>}
    </>
  );

  return (
    <div className="purchase-supplier-preview">
      <button
        ref={triggerRef}
        type="button"
        className="inventory-primary purchase-supplier-pdf-button"
        onClick={preview}
        aria-haspopup="dialog"
        aria-controls={previewId}
      >
        <FileText size={14} aria-hidden="true" />
        View PDF
      </button>
      <dialog
        ref={dialogRef}
        id={previewId}
        className="ks-invoice-modal"
        data-variant="popup"
        aria-labelledby={titleId}
        onCancel={(event) => {
          event.preventDefault();
          void closePreview();
        }}
        onClose={() => {
          setOpen(false);
          triggerRef.current?.focus({ preventScroll: true });
        }}
        {...backdrop}
      >
        <header className="ks-invoice-modal-heading">
          <div>
            <h2 id={titleId}>Supplier purchase preview</h2>
            <p>{supplier.name}</p>
          </div>
          <button
            type="button"
            onClick={() => void closePreview()}
            aria-label="Close supplier purchase preview"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="ks-invoice-modal-body">
          {open && document && (
            <InvoicePages
              blob={document.blob}
              scrollable
              label="Supplier purchase list"
              documentName="supplier purchase list"
            />
          )}
          {busy && <p role="status">Preparing supplier purchase list…</p>}
          {error && (
            <div className="ks-invoice-modal-error">
              <p role="alert">{error}</p>
              <button type="button" onClick={() => void loadDocument()}>
                Retry
              </button>
            </div>
          )}
        </div>
        {actions && (
          <footer className="ks-invoice-modal-footer">{actions}</footer>
        )}
      </dialog>
    </div>
  );
}
