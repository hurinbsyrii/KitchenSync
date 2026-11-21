"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ReceiptText,
  X,
} from "lucide-react";
import type { PDFDocumentLoadingTask, RenderTask } from "pdfjs-dist";
import { customerVisitHeader, readCustomerVisit } from "@/lib/customer-visit";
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
  const requestRef = useRef<AbortController | null>(null);
  const previewId = useId();
  useEffect(() => () => requestRef.current?.abort(), []);
  useEffect(() => {
    if (!document) return;
    return () => URL.revokeObjectURL(document.url);
  }, [document]);

  async function preview() {
    if (busy) return;
    if (document) {
      setOpen(!open);
      return;
    }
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
      setOpen(true);
    } catch (cause) {
      if (controller.signal.aborted) return;
      setError(
        cause instanceof Error ? cause.message : "Could not load your invoice.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="ks-invoice-download">
      <button
        type="button"
        className={
          workspace ? undefined : "ks-customer-button ks-button-outline"
        }
        onClick={() => void preview()}
        disabled={busy}
        aria-busy={busy}
        aria-expanded={open}
        aria-controls={previewId}
      >
        <ReceiptText size={16} aria-hidden="true" />
        {busy
          ? "Preparing preview..."
          : open
            ? "Hide e-Invoice"
            : "View e-Invoice"}
      </button>
      {error && <p role="alert">{error}</p>}
      {open && document && (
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
          <a
            href={document.url}
            download={document.filename}
            className="ks-invoice-save"
          >
            <Download size={16} aria-hidden="true" /> Download PDF
          </a>
        </section>
      )}
    </div>
  );
}

function InvoicePages({ blob }: { blob: Blob }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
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
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        if (!active) return;
        pdfjs.GlobalWorkerOptions.workerSrc = "/receipt-ocr/pdf.worker.min.mjs";
        pdfjs.GlobalWorkerOptions.rendererSrc =
          "/receipt-ocr/pdf.renderer.min.mjs";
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
    setLoading(true);
    setError("");
    setPageNumber(next);
  }
  return (
    <>
      <div className="ks-invoice-paper" aria-busy={loading}>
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
