import type { Worker as OCRWorker } from "tesseract.js";
import type { PDFDocumentLoadingTask } from "pdfjs-dist";
import { matchesReceiptSignature, receiptFileError } from "./receipt";
import { parseReceiptText } from "./receipt-text";

export type ReceiptScanProgress = { label: string; percent: number };
const MAX_PDF_PAGES = 5;

function aborted(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException("Scan cancelled", "AbortError");
}

async function withAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  aborted(signal);
  let listener: () => void;
  const interruption = new Promise<never>((_, reject) => {
    listener = () => reject(new DOMException("Scan cancelled", "AbortError"));
    signal.addEventListener("abort", listener, { once: true });
  });
  try {
    return await Promise.race([promise, interruption]);
  } finally {
    signal.removeEventListener("abort", listener!);
  }
}

function canvasFor(width: number, height: number, scale: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context)
    throw new Error(
      "Your browser could not prepare the receipt image. Try a current Chrome, Edge, Firefox, or Safari browser.",
    );
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

export async function scanReceiptLocally(
  file: File,
  onProgress: (progress: ReceiptScanProgress) => void,
  signal: AbortSignal,
) {
  const error = receiptFileError(file);
  if (error) throw new Error(error);
  if (
    !matchesReceiptSignature(
      new Uint8Array(await file.slice(0, 8).arrayBuffer()),
      file.type,
    )
  )
    throw new Error("Choose a valid JPG, PNG, or PDF receipt.");
  aborted(signal);
  const ocr: { worker: OCRWorker | null } = { worker: null };
  let loadingTask: PDFDocumentLoadingTask | null = null;
  let pageNumber = 1,
    pageCount = 1;
  const report = (label: string, percent: number) => {
    if (!signal.aborted)
      onProgress({
        label,
        percent: Math.min(100, Math.max(0, Math.round(percent))),
      });
  };
  const dispose = () => {
    void ocr.worker?.terminate().catch(() => {});
    void loadingTask?.destroy().catch(() => {});
  };
  signal.addEventListener("abort", dispose, { once: true });
  async function recognize(canvas: HTMLCanvasElement) {
    if (!ocr.worker) {
      report("Loading the free OCR engine…", 5);
      const { createWorker, PSM } = await import("tesseract.js");
      aborted(signal);
      const creation = createWorker("eng", 1, {
        workerPath: "/receipt-ocr/worker.min.js",
        corePath: "/receipt-ocr/core",
        langPath: "/receipt-ocr/lang",
        workerBlobURL: false,
        cacheMethod: "none",
        logger: (event) => {
          if (event.status === "recognizing text")
            report(
              `Reading receipt${pageCount > 1 ? ` · page ${pageNumber} of ${pageCount}` : ""}…`,
              15 + 75 * ((pageNumber - 1 + event.progress) / pageCount),
            );
        },
        errorHandler: () => {},
      });
      // A worker finishing initialization after cancellation is still terminated.
      void creation.then(
        (created) => {
          if (signal.aborted) void created.terminate().catch(() => {});
        },
        () => {},
      );
      ocr.worker = await withAbort(creation, signal);
      await ocr.worker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO,
        preserve_interword_spaces: "1",
        user_defined_dpi: "200",
      });
    }
    aborted(signal);
    const result = await withAbort(
      ocr.worker.recognize(canvas, { rotateAuto: true }),
      signal,
    );
    return result.data.text;
  }
  try {
    report("Preparing receipt on this device…", 1);
    let text = "";
    if (file.type === "application/pdf") {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      aborted(signal);
      pdfjs.GlobalWorkerOptions.workerSrc = "/receipt-ocr/pdf.worker.min.mjs";
      pdfjs.GlobalWorkerOptions.rendererSrc =
        "/receipt-ocr/pdf.renderer.min.mjs";
      loadingTask = pdfjs.getDocument({
        data: new Uint8Array(await file.arrayBuffer()),
        cMapUrl: "/receipt-ocr/cmaps/",
        cMapPacked: true,
        standardFontDataUrl: "/receipt-ocr/standard_fonts/",
        wasmUrl: "/receipt-ocr/wasm/",
        useSystemFonts: true,
      });
      const pdf = await withAbort(loadingTask.promise, signal);
      if (pdf.numPages > MAX_PDF_PAGES)
        throw new Error(
          "Choose a receipt PDF with 5 pages or fewer. Split longer PDFs before scanning.",
        );
      pageCount = pdf.numPages;
      for (pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
        aborted(signal);
        report(
          `Reading PDF · page ${pageNumber} of ${pageCount}…`,
          10 + (75 * (pageNumber - 1)) / pageCount,
        );
        const page = await withAbort(pdf.getPage(pageNumber), signal);
        const content = await withAbort(page.getTextContent(), signal);
        const rows: { y: number; parts: { x: number; text: string }[] }[] = [];
        for (const item of content.items) {
          if (!("str" in item) || !item.str.trim()) continue;
          const y = item.transform[5],
            x = item.transform[4];
          let row = rows.find((candidate) => Math.abs(candidate.y - y) < 3);
          if (!row) {
            row = { y, parts: [] };
            rows.push(row);
          }
          row.parts.push({ x, text: item.str });
        }
        const embedded = rows
          .sort((a, b) => b.y - a.y)
          .map((row) =>
            row.parts
              .sort((a, b) => a.x - b.x)
              .map((part) => part.text)
              .join(" "),
          )
          .join("\n");
        if (embedded.trim().length >= 40 && /\d/.test(embedded))
          text += `${embedded}\n`;
        else {
          const natural = page.getViewport({ scale: 1 });
          const scale = Math.min(
            2.4,
            2200 / natural.width,
            Math.sqrt(8_000_000 / (natural.width * natural.height)),
          );
          const { canvas } = canvasFor(natural.width, natural.height, scale);
          try {
            await withAbort(
              page.render({ canvas, viewport: page.getViewport({ scale }) })
                .promise,
              signal,
            );
            text += `${await recognize(canvas)}\n`;
          } finally {
            canvas.width = canvas.height = 1;
          }
        }
        page.cleanup();
      }
    } else {
      const image = await withAbort(createImageBitmap(file), signal);
      try {
        const scale = Math.min(
          2,
          Math.max(1, 1500 / image.width),
          3000 / image.width,
          5000 / image.height,
          Math.sqrt(8_000_000 / (image.width * image.height)),
        );
        const { canvas, context } = canvasFor(image.width, image.height, scale);
        try {
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          text = await recognize(canvas);
        } finally {
          canvas.width = canvas.height = 1;
        }
      } finally {
        image.close();
      }
    }
    aborted(signal);
    report("Finding receipt details and ingredients…", 95);
    const parsed = parseReceiptText(text);
    report("Receipt ready for review", 100);
    return { ...parsed, text };
  } catch (error) {
    if (signal.aborted) throw new DOMException("Scan cancelled", "AbortError");
    if (error instanceof Error && error.name === "PasswordException")
      throw new Error(
        "This PDF is password-protected. Upload an unlocked copy or a receipt image.",
      );
    if (error instanceof Error && error.name === "InvalidPDFException")
      throw new Error(
        "This PDF could not be read. Choose another PDF or a receipt image.",
      );
    throw error instanceof Error
      ? error
      : new Error(
          "The local scanner could not read this receipt. Try a clearer photo or enter the ingredients manually.",
        );
  } finally {
    signal.removeEventListener("abort", dispose);
    await ocr.worker?.terminate().catch(() => {});
    await loadingTask?.destroy().catch(() => {});
  }
}
