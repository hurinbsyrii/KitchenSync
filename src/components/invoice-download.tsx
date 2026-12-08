"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Printer,
  ReceiptText,
  X,
} from "lucide-react";
import type { PDFDocumentLoadingTask, RenderTask } from "pdfjs-dist";
import { customerVisitHeader, readCustomerVisit } from "@/lib/customer-visit";
import { useDialogBackdrop } from "@/lib/use-dialog-backdrop";
import "./invoice-download.css";

export function InvoiceDownload({
  orderId,
  workspace = false,
}: {
  orderId: string;
  workspace?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [document, setDocument] = useState<{
    blob: Blob;
    url: string;
    filename: string;
  } | null>(null);
  const [open, setOpen] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");
  const requestRef = useRef<AbortController | null>(null);
  const printFrameRef = useRef<HTMLIFrameElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previewId = useId();
  const titleId = useId();
  const backdrop = useDialogBackdrop(() => void closeWorkspacePreview());
  useEffect(() => () => requestRef.current?.abort(), []);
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
    if (workspace) {
      const dialog = dialogRef.current;
      if (!dialog || dialog.open) return;
      dialog.showModal();
      setOpen(true);
    } else if (document) {
      setOpen(!open);
    }
    if (!document) void loadInvoice();
  }

  async function closeWorkspacePreview() {
    const dialog = dialogRef.current;
    if (!dialog?.open || dialog.hasAttribute("data-closing")) return;
    dialog.setAttribute("data-closing", "");
    await Promise.allSettled(
      dialog.getAnimations().map((animation) => animation.finished),
    );
    dialog.close();
    dialog.removeAttribute("data-closing");
  }

  async function loadInvoice() {
    if (requestRef.current) return;
    setBusy(true);
    setError("");
    const controller = new AbortController();
    requestRef.current = controller;
    try {
      const visit = workspace ? null : readCustomerVisit();
      const response = await fetch(
        `/api/backend/${workspace ? "workspace/" : ""}orders/${encodeURIComponent(orderId)}/invoice`,
        {
          cache: "no-store",
          headers: visit ? { [customerVisitHeader]: visit.token } : {},
          signal: controller.signal,
        },
      );
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Could not load your invoice.");
      }
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      setDocument({
        blob,
        url: URL.createObjectURL(blob),
        filename:
          response.headers
            .get("Content-Disposition")
            ?.match(/filename="([^"]+)"/)?.[1] ||
          `KitchenSync-Invoice-${orderId}.pdf`,
      });
      if (!workspace) setOpen(true);
    } catch (cause) {
      if (controller.signal.aborted) return;
      setError(
        cause instanceof Error ? cause.message : "Could not load your invoice.",
      );
    } finally {
      requestRef.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function printInvoice() {
    if (!document || printing) return;
    printFrameRef.current?.remove();
    const frame = window.document.createElement("iframe");
    frame.className = "ks-invoice-print-frame";
    frame.title = "Printable invoice";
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
        setPrintError("Could not print the invoice. Please try again.");
      }
    } finally {
      if (printFrameRef.current === frame) setPrinting(false);
    }
  }

  const invoiceActions = document && (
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
          onClick={() => void printInvoice()}
          disabled={printing}
        >
          <Printer size={16} aria-hidden="true" />
          {printing ? "Preparing print…" : "Print invoice"}
        </button>
      </div>
      {printError && <p role="alert">{printError}</p>}
    </>
  );

  return (
    <div className="ks-invoice-download">
      <button
        ref={triggerRef}
        type="button"
        className={
          workspace ? undefined : "ks-customer-button ks-button-outline"
        }
        onClick={preview}
        disabled={!workspace && busy}
        aria-busy={!workspace && busy}
        aria-haspopup={workspace ? "dialog" : undefined}
        aria-expanded={workspace ? undefined : open}
        aria-controls={previewId}
      >
        <ReceiptText size={16} aria-hidden="true" />
        {!workspace && busy
          ? "Preparing preview..."
          : !workspace && open
            ? "Hide e-Invoice"
            : "View e-Invoice"}
      </button>
      {!workspace && error && <p role="alert">{error}</p>}
      {workspace ? (
        <dialog
          ref={dialogRef}
          id={previewId}
          className="ks-invoice-modal"
          aria-labelledby={titleId}
          onCancel={(event) => {
            event.preventDefault();
            void closeWorkspacePreview();
          }}
          onClose={() => {
            setOpen(false);
            triggerRef.current?.focus({ preventScroll: true });
          }}
          {...backdrop}
        >
          <header className="ks-invoice-modal-heading">
            <div>
              <h2 id={titleId}>e-Invoice preview</h2>
              <p>Order #{orderId.slice(0, 8)}</p>
            </div>
            <button
              type="button"
              onClick={() => void closeWorkspacePreview()}
              aria-label="Close invoice preview"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <div className="ks-invoice-modal-body">
            {open && document && (
              <InvoicePages blob={document.blob} scrollable />
            )}
            {busy && <p role="status">Loading invoice…</p>}
            {error && (
              <div className="ks-invoice-modal-error">
                <p role="alert">{error}</p>
                <button type="button" onClick={() => void loadInvoice()}>
                  Retry
                </button>
              </div>
            )}
          </div>
          {invoiceActions && (
            <footer className="ks-invoice-modal-footer">
              {invoiceActions}
            </footer>
          )}
        </dialog>
      ) : (
        open &&
        document && (
          <section
            id={previewId}
            className="ks-invoice-preview"
            aria-label="e-Invoice preview"
          >
            <div className="ks-invoice-preview-heading">
              <strong>e-Invoice</strong>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close invoice preview"
              >
                <X size={16} />
              </button>
            </div>
            <InvoicePages blob={document.blob} />
            {invoiceActions}
          </section>
        )
      )}
    </div>
  );
}

async function invoicePdfRenderer() {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/receipt-ocr/pdf.worker.min.mjs";
  pdfjs.GlobalWorkerOptions.rendererSrc = "/receipt-ocr/pdf.renderer.min.mjs";
  return pdfjs;
}

async function printInvoicePages(
  frame: HTMLIFrameElement,
  blob: Blob,
  filename: string,
) {
  const printWindow = frame.contentWindow;
  const printDocument = frame.contentDocument;
  if (!printWindow || !printDocument)
    throw new Error("Print frame unavailable.");
  printDocument.title = filename.replace(/\.pdf$/i, "");
  const style = printDocument.createElement("style");
  style.textContent = `
    @page { size: A4; margin: 0; }
    body { margin: 0; }
    canvas {
      display: block;
      width: 210mm;
      height: 297mm;
      object-fit: contain;
    }
    canvas + canvas { break-before: page; }
  `;
  printDocument.head.append(style);

  const pdfjs = await invoicePdfRenderer();
  const data = new Uint8Array(await blob.arrayBuffer());
  if (!frame.isConnected) return;
  const task = pdfjs.getDocument({
    data,
    useSystemFonts: false,
    ownerDocument: printDocument,
  });
  try {
    const pdf = await task.promise;
    for (
      let number = 1;
      frame.isConnected && number <= pdf.numPages;
      number++
    ) {
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({ scale: 3 });
      const canvas = printDocument.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport, intent: "print" }).promise;
      printDocument.body.append(canvas);
    }
  } finally {
    await task.destroy();
  }
  if (!frame.isConnected) return;
  printWindow.addEventListener("afterprint", () => frame.remove(), {
    once: true,
  });
  printWindow.print();
}

function InvoicePages({
  blob,
  scrollable = false,
}: {
  blob: Blob;
  scrollable?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let task: PDFDocumentLoadingTask | undefined;
    let rendering: RenderTask | undefined;
    async function render() {
      try {
        const pdfjs = await invoicePdfRenderer();
        if (!active) return;
        const data = new Uint8Array(await blob.arrayBuffer());
        if (!active) return;
        task = pdfjs.getDocument({ data, useSystemFonts: false });
        const pdf = await task.promise;
        if (!active) return;
        const page = await pdf.getPage(pageNumber);
        const canvas = canvasRef.current;
        if (!active || !canvas) return;
        const viewport = page.getViewport({ scale: 1.5 });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        rendering = page.render({ canvas, viewport });
        await rendering.promise;
        if (active) {
          setPageCount(pdf.numPages);
          setLoading(false);
        }
      } catch {
        if (active) {
          setError(
            "Could not display the preview. You can retry or download the PDF below.",
          );
          setLoading(false);
        }
      }
    }
    void render();
    return () => {
      active = false;
      rendering?.cancel();
      void task?.destroy().catch(() => {});
    };
  }, [blob, pageNumber, attempt]);
  function changePage(next: number) {
    if (scrollable) paperRef.current?.scrollTo({ top: 0 });
    setLoading(true);
    setError("");
    setPageNumber(next);
  }
  return (
    <>
      <div
        ref={paperRef}
        className="ks-invoice-paper"
        aria-busy={loading}
        tabIndex={scrollable ? 0 : undefined}
        role={scrollable ? "region" : undefined}
        aria-label={scrollable ? "Invoice document" : undefined}
      >
        {loading && <p role="status">Loading invoice preview...</p>}
        {error && (
          <div role="alert">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setError("");
                setAttempt(attempt + 1);
              }}
            >
              Retry preview
            </button>
          </div>
        )}
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`e-Invoice page ${pageNumber}`}
          hidden={loading || !!error}
        />
      </div>
      {pageCount > 0 && (
        <div className="ks-invoice-pages">
          {pageCount > 1 && (
            <button
              type="button"
              aria-label="Previous invoice page"
              disabled={loading || pageNumber === 1}
              onClick={() => changePage(pageNumber - 1)}
            >
              <ChevronLeft size={16} />
            </button>
          )}
          <span>
            Page {pageNumber} of {pageCount}
          </span>
          {pageCount > 1 && (
            <button
              type="button"
              aria-label="Next invoice page"
              disabled={loading || pageNumber === pageCount}
              onClick={() => changePage(pageNumber + 1)}
            >
              <ChevronRight size={16} />
            </button>
          )}
        </div>
      )}
    </>
  );
}
