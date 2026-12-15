import { MAX_CLOUD_RECEIPT_BYTES, normalizeReceipt } from "./receipt";
import type { ReceiptScanProgress } from "./receipt-ocr";

export async function scanReceipt(
  file: File,
  onProgress: (progress: ReceiptScanProgress) => void,
  signal: AbortSignal,
) {
  let fallbackReason =
    "This receipt is larger than 4 MB, so it was scanned on this device.";
  if (file.size <= MAX_CLOUD_RECEIPT_BYTES) {
    const form = new FormData();
    form.set("file", file);
    onProgress({ label: "Reading receipt with Gemini…", percent: 10 });
    const response = await fetch("/api/receipts/scan", {
      method: "POST",
      body: form,
      signal,
    }).catch(() => null);
    signal.throwIfAborted();

    if (response?.ok) {
      const { receipt } = await response.json();
      return { receipt: normalizeReceipt(receipt), text: "", warnings: [] };
    }
    if (
      response &&
      response.status < 500 &&
      response.status !== 429 &&
      response.status !== 413
    ) {
      const payload = await response.json().catch(() => null);
      throw new Error(payload?.error ?? "The receipt could not be uploaded.");
    }
    fallbackReason =
      "Gemini was unavailable, so the receipt was scanned on this device.";
  }

  onProgress({ label: "Preparing on-device scanner…", percent: 5 });
  const { scanReceiptLocally } = await import("./receipt-ocr");
  const result = await scanReceiptLocally(file, onProgress, signal);
  return { ...result, warnings: [fallbackReason, ...result.warnings] };
}
