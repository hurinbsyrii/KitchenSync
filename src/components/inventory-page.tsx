"use client";
import "@/components/workspace-modern.css";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  FileText,
  History,
  Info,
  Leaf,
  LoaderCircle,
  PackageCheck,
  Plus,
  ReceiptText,
  RotateCcw,
  ScanLine,
  Scissors,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import WorkspaceSidebar from "@/components/workspace-sidebar";
import { api } from "@/lib/backend/client";
import type { Ingredient, ReceiptAlias, Workspace } from "@/lib/backend/types";
import { usePreparationMutation } from "@/lib/backend/use-preparation-mutation";
import { resolveRawIngredientUnitCost } from "@/lib/menu-pricing";
import {
  MAX_RECEIPT_ITEMS,
  RECEIPT_ACCEPT,
  matchesReceiptSignature,
  normalizeUnit,
  receiptFileError,
} from "@/lib/receipt";
import {
  PREDEFINED_UNITS,
  buildMeasurementUnit,
  formatUnitDisplay,
  isValidMeasurementUnit,
  parseMeasurementUnit,
  unitsMatch,
} from "@/lib/units";
import {
  receiptNameKey,
  suggestReceiptIngredient,
} from "@/lib/receipt-matching";
import { parseReceiptText } from "@/lib/receipt-text";
import type { ReceiptScanProgress } from "@/lib/receipt-ocr";
import {
  blankItem,
  emptyDetails,
  inventoryTotal,
  localDate,
  receiptToDraft,
  validateInventory,
  validNumber,
  type InventoryErrors,
  type InventoryItem,
  type InventoryTransaction,
  type ReceiptDetails,
} from "@/lib/inventory";

type Stage =
  | "empty"
  | "selected"
  | "preparing"
  | "analyzing"
  | "extracted"
  | "error"
  | "reviewing"
  | "ready"
  | "confirmed";
type DraftItem = InventoryItem & {
  choice?: string;
  total_price_input?: string;
};
type EditableItemField = Exclude<
  keyof InventoryItem,
  "id" | "total_price" | "ingredient_id" | "receipt_item_name" | "supplier"
>;
type SelectedReceipt = { file: File; url: string };
type FieldProps = {
  label: string;
  error?: string;
} & InputHTMLAttributes<HTMLInputElement>;

function Field({ label, error, id, ...props }: FieldProps) {
  return (
    <div className="inventory-field">
      <label htmlFor={id}>{label}</label>
      <input
        {...props}
        id={id}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error && (
        <small id={`${id}-error`} className="inventory-field-error">
          {error}
        </small>
      )}
    </div>
  );
}

function money(value: number, currency: string) {
  return `${currency || "MYR"} ${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function InventoryPage() {
  const [selected, setSelected] = useState<SelectedReceipt | null>(null);
  const [stage, setStage] = useState<Stage>("empty");
  const [validating, setValidating] = useState(false);
  const [message, setMessage] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [scanProgress, setScanProgress] = useState<ReceiptScanProgress | null>(
    null,
  );
  const [recognizedText, setRecognizedText] = useState("");
  const [scanWarnings, setScanWarnings] = useState<string[]>([]);
  const [details, setDetails] = useState<ReceiptDetails>(emptyDetails);
  const [items, setItems] = useState<DraftItem[]>([]);
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<InventoryErrors>({});
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [aliases, setAliases] = useState<ReceiptAlias[] | null>(null);
  const [catalogError, setCatalogError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLFieldSetElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const scanController = useRef<AbortController | null>(null);
  const scanLock = useRef(false);
  const confirmLock = useRef(false);
  const selectionVersion = useRef(0);
  const [saving, setSaving] = useState(false);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [convertingRaw, setConvertingRaw] = useState(false);
  const [convertNotice, setConvertNotice] = useState("");
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [historyFilterOpen, setHistoryFilterOpen] = useState(false);
  const historyFilterRef = useRef<HTMLDivElement>(null);
  const historyFilterTriggerRef = useRef<HTMLButtonElement>(null);
  const [historySearch, setHistorySearch] = useState("");
  const [historySupplier, setHistorySupplier] = useState("all");
  const [historyDate, setHistoryDate] = useState("");

  useEffect(() => {
    if (!historyFilterOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (!historyFilterRef.current?.contains(event.target as Node)) {
        setHistoryFilterOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setHistoryFilterOpen(false);
        historyFilterTriggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [historyFilterOpen]);
  const busy =
    saving || stage === "preparing" || stage === "analyzing" || validating;
  const locked = busy || stage === "confirmed";
  const suppliers = workspace?.suppliers ?? [];
  const ingredients = (workspace?.ingredients ?? []).filter(
    (i) => i.kind !== "prepared",
  );
  const transactions = workspace?.receipts ?? [];
  const historySuppliers = Array.from(
    new Set(
      transactions
        .map((t) => t.receipt.supplier?.trim())
        .filter((name): name is string => Boolean(name)),
    ),
  ).sort((a, b) => a.localeCompare(b));
  const historyQuery = historySearch.trim().toLowerCase();
  const historyActiveCount =
    (historySupplier !== "all" ? 1 : 0) + (historyDate !== "" ? 1 : 0);
  const hasHistoryFilter = historyActiveCount > 0;
  const filteredTransactions = transactions.filter((transaction) => {
    const supplierLabel = transaction.receipt.supplier?.trim() || "";
    if (historySupplier !== "all" && supplierLabel !== historySupplier) {
      return false;
    }
    if (historyDate) {
      const confirmedDay = transaction.confirmed_at.slice(0, 10);
      const purchaseDay = transaction.receipt.purchase_date?.slice(0, 10) || "";
      if (confirmedDay !== historyDate && purchaseDay !== historyDate) {
        return false;
      }
    }
    if (historyQuery) {
      const haystack = [
        transaction.receipt.receipt_number || "manual entry",
        supplierLabel,
        transaction.notes || "",
        ...transaction.items.map((item) => item.ingredient_name),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(historyQuery)) return false;
    }
    return true;
  });
  const supplierName = receiptNameKey(details.supplier);
  const supplierMatches = suppliers.filter(
    (entry) => receiptNameKey(entry.name) === supplierName,
  );
  const supplier =
    details.supplier_id !== undefined
      ? suppliers.find((entry) => entry.id === details.supplier_id)
      : supplierMatches.length === 1
        ? supplierMatches[0]
        : undefined;
  const reviewedDetails = {
    ...details,
    currency: details.currency || "MYR",
    supplier: supplier?.name ?? details.supplier.trim(),
    supplier_id: supplier?.id,
  };
  const rows = items.map(({ choice: override, ...rawItem }) => {
    const item = { ...rawItem };
    delete item.total_price_input;
    const choice =
      override ??
      suggestReceiptIngredient(item, supplier?.id, ingredients, aliases ?? [])
        ?.id ??
      "";
    const ingredient = ingredients.find((entry) => entry.id === choice);
    const normalizedUnit = normalizeUnit(item.unit) ?? "";
    return {
      choice,
      ingredient,
      item: {
        ...item,
        ingredient_name: ingredient?.name ?? item.ingredient_name,
        ingredient_id: ingredient?.id,
        supplier: reviewedDetails.supplier,
        unit:
          ingredient && unitsMatch(normalizedUnit, ingredient.unit)
            ? ingredient.unit
            : normalizedUnit,
      },
    };
  });
  const activeItems = rows
    .filter((row) => row.choice !== "skip")
    .map((row) => row.item);
  const total = inventoryTotal(activeItems);

  const missing =
    activeItems.some(
      (item) =>
        !item.ingredient_name ||
        !item.quantity ||
        !item.unit ||
        !item.unit_price ||
        !item.supplier,
    ) ||
    (activeItems.length > 0 && !details.currency);
  const stageLabels: Record<Stage, string> = {
    empty: "Waiting for a receipt",
    selected: "Receipt ready to scan",
    preparing: "Preparing the local scanner…",
    analyzing: "Reading receipt on this device…",
    extracted: "Extraction complete · check every item",
    error: "Scan needs attention",
    reviewing: "Reviewing ingredients",
    ready: "Ready for your confirmation",
    confirmed: "Saved to your workspace",
  };

  useEffect(
    () => () => {
      if (selected) URL.revokeObjectURL(selected.url);
    },
    [selected],
  );
  useEffect(
    () => () => {
      scanController.current?.abort();
      selectionVersion.current += 1;
    },
    [],
  );

  useEffect(() => {
    let active = true;
    void api<Workspace>("workspace")
      .then((data) => {
        if (active) setWorkspace(data);
      })
      .catch((error) => {
        if (active) setCatalogError(error.message);
      });
    void api<ReceiptAlias[]>("receipt-aliases")
      .then((data) => {
        if (active) setAliases(data);
      })
      .catch(() => {
        if (active)
          setCatalogError(
            "Receipt matching is unavailable. Reload the page to retry.",
          );
      });
    return () => {
      active = false;
    };
  }, []);
  function edit() {
    setRequestId(null);
    setStage("reviewing");
    setErrors({});
    setMessage("");
  }
  function changeDetails(
    key: Exclude<keyof ReceiptDetails, "supplier_id">,
    value: string,
  ) {
    edit();
    setDetails((current) => ({
      ...current,
      [key]: key === "currency" ? value.toUpperCase() : value,
    }));
  }
  function changeItem(
    id: string,
    key: EditableItemField | "choice",
    value: string,
  ) {
    edit();
    setItems((current) =>
      current.map((item) => {
        if (item.id !== id) return item;
        const next = { ...item, [key]: value };
        if (key === "quantity") {
          const totalSource =
            item.total_price_input ??
            (item.total_price !== null ? String(item.total_price) : "");
          if (validNumber(value, true) && validNumber(totalSource)) {
            next.unit_price = String(
              Number((Number(totalSource) / Number(value)).toFixed(4)),
            );
          } else if (totalSource !== "") {
            next.unit_price = "";
          }
        }
        return next;
      }),
    );
  }
  function changeTotalPrice(id: string, value: string) {
    edit();
    setItems((current) =>
      current.map((item) => {
        if (item.id !== id) return item;
        const nextTotal = validNumber(value) ? Number(value) : null;
        const nextUnitPrice =
          validNumber(item.quantity, true) && validNumber(value)
            ? String(Number((Number(value) / Number(item.quantity)).toFixed(4)))
            : "";
        return {
          ...item,
          total_price_input: value,
          total_price: nextTotal,
          unit_price: nextUnitPrice,
        };
      }),
    );
  }

  async function selectReceipt(file: File | undefined) {
    if (!file || scanLock.current) return;
    const version = ++selectionVersion.current;
    setValidating(true);
    setUploadError("");
    try {
      const error = receiptFileError(file);
      if (error) throw new Error(error);
      if (
        !matchesReceiptSignature(
          new Uint8Array(await file.slice(0, 8).arrayBuffer()),
          file.type,
        )
      )
        throw new Error(
          "This file does not match its format. Choose a valid image or PDF.",
        );
      if (version !== selectionVersion.current) return;
      setSelected({ file, url: URL.createObjectURL(file) });
      setRequestId(null);
      setDetails(emptyDetails);
      setItems([]);
      setNotes("");
      setErrors({});
      setMessage("");
      setRecognizedText("");
      setScanWarnings([]);
      setScanProgress(null);
      setStage("selected");
      confirmLock.current = false;
    } catch (error) {
      if (version === selectionVersion.current)
        setUploadError(
          error instanceof Error
            ? error.message
            : "This file could not be opened. Please try again.",
        );
    } finally {
      if (version === selectionVersion.current) setValidating(false);
    }
  }

  async function scan() {
    if (!selected || busy || scanLock.current || stage === "confirmed") return;
    scanLock.current = true;
    setRequestId(null);
    const controller = new AbortController();
    scanController.current = controller;
    setStage("preparing");
    setMessage("");
    setUploadError("");
    setErrors({});
    setScanProgress({ label: "Preparing receipt on this device…", percent: 0 });
    const timeout = window.setTimeout(
      () => controller.abort("timeout"),
      180_000,
    );
    try {
      const { scanReceiptLocally } = await import("@/lib/receipt-ocr");
      const result = await scanReceiptLocally(
        selected.file,
        (progress) => {
          setScanProgress(progress);
          setStage(progress.percent < 10 ? "preparing" : "analyzing");
        },
        controller.signal,
      );
      const draft = receiptToDraft(result.receipt);
      setDetails(draft.details);
      setItems(draft.items);
      setRecognizedText(result.text);
      setScanWarnings(result.warnings);
      setNotes("");
      setStage("extracted");
      setMessage(
        draft.items.length
          ? "Receipt read locally. Check every suggestion, fill the blank fields, and add expiry dates before confirming."
          : "Receipt text is ready. No ingredient rows were identified; use the recognized text to add ingredients manually.",
      );
    } catch (error) {
      setStage("error");
      setMessage(
        controller.signal.aborted
          ? controller.signal.reason === "timeout"
            ? "The local scan took too long. Try a smaller image, a shorter PDF, or enter items manually."
            : "Scan cancelled. You can retry or choose another receipt."
          : error instanceof Error
            ? error.message
            : "The scan failed. Please try again.",
      );
    } finally {
      window.clearTimeout(timeout);
      scanLock.current = false;
      scanController.current = null;
    }
  }

  function rebuildFromText() {
    setRequestId(null);
    try {
      const result = parseReceiptText(recognizedText);
      const draft = receiptToDraft(result.receipt);
      setDetails(draft.details);
      setItems(draft.items);
      setScanWarnings(result.warnings);
      setErrors({});
      setStage("extracted");
      setMessage(
        "Suggestions rebuilt from your edited receipt text. Check the fields before confirming.",
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "The text could not be read.",
      );
      setStage("error");
    }
  }

  function reviewErrors() {
    const next = validateInventory(reviewedDetails, activeItems);
    if (!reviewedDetails.supplier || reviewedDetails.supplier.length > 120)
      next.supplier = "Enter a supplier name of 1–120 characters.";
    else if (!supplier && supplierMatches.length)
      next.supplier = "Choose the existing supplier or enter a different name.";
    for (const { choice, ingredient, item } of rows) {
      if (choice === "skip") continue;
      if (!ingredient && choice !== "new")
        next[`${item.id}.choice`] =
          "Choose an existing ingredient, create one, or skip this line.";
      if (ingredient && !unitsMatch(item.unit, ingredient.unit))
        next[`${item.id}.unit`] =
          `Enter the quantity and unit price in ${formatUnitDisplay(ingredient.unit)} and set the unit to ${formatUnitDisplay(ingredient.unit)}.`;
      else if (
        parseMeasurementUnit(item.unit).baseUnit === "part" &&
        !parseMeasurementUnit(item.unit).partName
      )
        next[`${item.id}.unit`] =
          "Enter the part name (e.g. drumstick, leg, thigh, breast, whole).";
      else if (!isValidMeasurementUnit(item.unit))
        next[`${item.id}.unit`] =
          "Use kg, g, ml, l, pcs, pack, or part with a part name.";
      if (item.ingredient_name.trim().length > 120)
        next[`${item.id}.ingredient_name`] =
          "Use an ingredient name of 120 characters or fewer.";
    }
    return next;
  }

  function review() {
    const next = reviewErrors();
    setErrors(next);
    if (Object.keys(next).length) {
      setMessage("Complete the highlighted fields before reviewing.");
      setStage("reviewing");
      window.setTimeout(
        () =>
          editor.current
            ?.querySelector<HTMLElement>('[aria-invalid="true"]')
            ?.focus(),
        0,
      );
      return;
    }
    setStage("ready");
    setMessage("");
    confirmLock.current = false;
    window.setTimeout(() => summary.current?.focus(), 0);
  }

  async function confirm() {
    if (stage !== "ready" || confirmLock.current || !workspace || !aliases)
      return;
    const next = reviewErrors();
    if (Object.keys(next).length) {
      setErrors(next);
      setStage("reviewing");
      return;
    }
    confirmLock.current = true;
    const transaction: InventoryTransaction = {
      id: requestId ?? crypto.randomUUID(),
      confirmed_at: new Date().toISOString(),
      receipt: reviewedDetails,
      items: activeItems.map((item) => ({
        ...item,
        ingredient_name: item.ingredient_name.trim(),
        supplier: item.supplier.trim(),
        unit: normalizeUnit(item.unit) ?? item.unit,
      })),
      notes: notes.trim(),
    };
    setRequestId(transaction.id);
    setSaving(true);
    try {
      await api("receipts", {
        id: transaction.id,
        receipt: transaction.receipt,
        items: transaction.items,
        notes: transaction.notes,
      });
      setStage("confirmed");
      setMessage(
        "Delivery saved. Stock and expiry dates are now updated in Stock & expiry.",
      );
      await Promise.all([
        api<Workspace>("workspace")
          .then(setWorkspace)
          .catch(() => {
            setWorkspace(null);
            setCatalogError("Receipt saved. Reload to refresh the workspace.");
          }),
        api<ReceiptAlias[]>("receipt-aliases")
          .then(setAliases)
          .catch(() => {
            setAliases(null);
            setCatalogError(
              "Receipt saved. Reload to refresh ingredient matches.",
            );
          }),
      ]);
    } catch (error) {
      confirmLock.current = false;
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not save receipt. Retry with the same draft.",
      );
    } finally {
      setSaving(false);
    }
  }

  function resetDraft() {
    setRequestId(null);
    selectionVersion.current += 1;
    setSelected(null);
    setDetails(emptyDetails);
    setItems([]);
    setNotes("");
    setErrors({});
    setMessage("");
    setUploadError("");
    setRecognizedText("");
    setScanWarnings([]);
    setScanProgress(null);
    setStage("empty");
    confirmLock.current = false;
    if (fileInput.current) fileInput.current.value = "";
  }

  return (
    <div className="inventory-workspace">
      <a href="#inventory-main" className="inventory-skip">
        Skip to inventory
      </a>
      <WorkspaceSidebar active="inventory" />
      <div className="inventory-body">
        <header className="inventory-topbar">
          <nav aria-label="Breadcrumb">
            <Link href="/dashboard">Dashboard</Link>
            <ChevronRight size={13} />
            <span>Ingredient &amp; Supplier</span>
            <ChevronRight size={13} />
            <strong>Inventory update</strong>
          </nav>
          <span className="inventory-badge">
            <ShieldCheck size={14} />
            Company workspace
          </span>
        </header>
        <main id="inventory-main" className="inventory-main">
          <div className="inventory-heading">
            <div>
              <h1>
                Receive <em>stock.</em>
              </h1>
              <p>Record supplier deliveries with received and expiry dates.</p>
            </div>
            <button
              type="button"
              className="inventory-button inventory-button-light"
              aria-haspopup="dialog"
              disabled={!ingredients.length}
              onClick={() => {
                setConvertNotice("");
                setConvertingRaw(true);
              }}
            >
              <Scissors size={16} aria-hidden="true" />
              Convert raw stock
            </button>
          </div>
          {convertNotice && (
            <p className="inventory-convert-notice" role="status">
              <CircleCheck size={16} aria-hidden="true" />
              {convertNotice}
            </p>
          )}
          {workspace && ingredients.length === 0 && (
            <p className="inventory-setup-strip" role="note">
              <Info size={15} aria-hidden="true" />
              Add your suppliers and ingredients first, so deliveries have
              something to match.{" "}
              <Link href="/ingredient/setup">
                Set up suppliers &amp; ingredients →
              </Link>
            </p>
          )}
          <div className="inventory-modules">
            <section
              className="inventory-card inventory-receipt"
              aria-labelledby="receipt-heading"
            >
              <div className="inventory-card-heading">
                <span className="inventory-icon">
                  <ReceiptText size={21} />
                </span>
                <div>
                  <h2 id="receipt-heading">Scan a receipt</h2>
                  <p>We read it on your device. You check every line.</p>
                </div>
              </div>
              <div className="inventory-card-content">
                <input
                  ref={fileInput}
                  className="inventory-sr-only"
                  type="file"
                  id="receipt-file"
                  aria-label="Upload purchase receipt"
                  accept={RECEIPT_ACCEPT}
                  disabled={busy}
                  onChange={(event) => {
                    void selectReceipt(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />
                {!selected ? (
                  <div
                    className="inventory-dropzone"
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (!busy) {
                        if (event.dataTransfer.files.length > 1)
                          setUploadError("Choose one receipt at a time.");
                        else void selectReceipt(event.dataTransfer.files[0]);
                      }
                    }}
                  >
                    <span className="inventory-upload-icon">
                      <Upload size={27} strokeWidth={1.4} />
                    </span>
                    <h3>Let your receipt do the typing.</h3>
                    <p>
                      Drop your purchase receipt here,
                      <br />
                      or choose a file to get started.
                    </p>
                    <button
                      type="button"
                      className="inventory-button inventory-button-light"
                      disabled={busy}
                      onClick={() => fileInput.current?.click()}
                    >
                      <Plus size={15} />
                      Choose receipt
                    </button>
                    <small>
                      JPG, JPEG, PNG or PDF · up to 8 MB · PDFs up to 5 pages
                    </small>
                  </div>
                ) : (
                  <>
                    <div className="inventory-file-bar">
                      <FileText size={16} />
                      <span>
                        {selected.file.name}
                        <small>
                          {(selected.file.size / 1024 / 1024).toFixed(2)} MB ·{" "}
                          {selected.file.type === "application/pdf"
                            ? "PDF document"
                            : "Receipt image"}
                        </small>
                      </span>
                      <button
                        type="button"
                        className="inventory-icon-button"
                        aria-label="Replace receipt"
                        title="Replace receipt"
                        disabled={busy}
                        onClick={() => fileInput.current?.click()}
                      >
                        <RotateCcw size={16} />
                      </button>
                    </div>
                    <div className="inventory-preview">
                      {selected.file.type === "application/pdf" ? (
                        <object
                          type="application/pdf"
                          data={selected.url}
                          aria-label="Purchase receipt PDF preview"
                        >
                          <p>
                            PDF preview is unavailable.{" "}
                            <a
                              href={selected.url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Open receipt PDF
                            </a>
                          </p>
                        </object>
                      ) : (
                        <Image
                          src={selected.url}
                          alt="Uploaded purchase receipt"
                          width={900}
                          height={1200}
                          unoptimized
                        />
                      )}
                    </div>
                    <div className="inventory-preview-actions">
                      <a href={selected.url} target="_blank" rel="noreferrer">
                        Open full receipt <ArrowRight size={12} />
                      </a>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => fileInput.current?.click()}
                      >
                        Replace receipt
                      </button>
                    </div>
                    {items.length > 0 && stage !== "confirmed" && (
                      <p className="inventory-help">
                        Replacing or rescanning replaces the current draft.
                        Confirmed history stays below.
                      </p>
                    )}
                  </>
                )}
                {uploadError && (
                  <p
                    className="inventory-feedback inventory-feedback-error"
                    role="alert"
                  >
                    {uploadError}
                  </p>
                )}
                <button
                  type="button"
                  className="inventory-button inventory-button-primary inventory-scan"
                  disabled={!selected || busy || stage === "confirmed"}
                  onClick={() => void scan()}
                >
                  {busy ? (
                    <LoaderCircle size={17} className="inventory-spin" />
                  ) : (
                    <Sparkles size={17} />
                  )}
                  {busy
                    ? validating
                      ? "Checking receipt…"
                      : stage === "preparing"
                        ? "Preparing local scanner…"
                        : "Reading receipt…"
                    : stage === "error"
                      ? "Retry free scan"
                      : items.length
                        ? "Scan again for free"
                        : "Scan receipt for free"}
                  {!busy && <ArrowRight size={16} />}
                </button>
                {busy && !validating && scanProgress && (
                  <div className="inventory-ocr-progress">
                    <progress
                      value={scanProgress.percent}
                      max={100}
                      aria-label="Local receipt scan progress"
                    />
                    <div>
                      <span>{scanProgress.label}</span>
                      <span>{scanProgress.percent}%</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => scanController.current?.abort("cancelled")}
                    >
                      Cancel scan
                    </button>
                  </div>
                )}
                <div
                  className="inventory-scan-status"
                  role="status"
                  aria-live="polite"
                >
                  {stage === "confirmed" || stage === "extracted" ? (
                    <CircleCheck size={14} />
                  ) : (
                    <ScanLine size={14} />
                  )}
                  {validating ? "Checking file format…" : stageLabels[stage]}
                </div>
                <p className="inventory-privacy">
                  <ShieldCheck size={13} />
                  Free and private: your receipt stays in your browser, and
                  nothing is saved until you confirm.
                </p>
              </div>
              {selected && !items.length && (
                <div className="inventory-receipt-tip">
                  <Sparkles size={17} />
                  <p>
                    <strong>For the best scan</strong>, include the whole
                    receipt with readable text and good lighting. Printed Latin
                    text works best. Check every suggestion.
                  </p>
                </div>
              )}
            </section>

            <section
              className="inventory-card inventory-editor"
              aria-labelledby="items-heading"
            >
              <div className="inventory-card-heading">
                <span className="inventory-icon">
                  <PackageCheck size={21} />
                </span>
                <div>
                  <h2 id="items-heading">
                    Delivery details{" "}
                    {recognizedText && (
                      <span className="inventory-ai-tag">OCR</span>
                    )}
                  </h2>
                  <p>Check each line, then review before saving.</p>
                </div>
              </div>
              <div className="inventory-editor-content" aria-busy={busy}>
                {message && (
                  <p
                    className={`inventory-feedback ${stage === "error" || Object.keys(errors).length ? "inventory-feedback-error" : "inventory-feedback-success"}`}
                    role={
                      stage === "error" || Object.keys(errors).length
                        ? "alert"
                        : "status"
                    }
                  >
                    {message}
                  </p>
                )}
                {scanWarnings.length > 0 && (
                  <div className="inventory-ocr-warnings">
                    <Info size={15} />
                    <ul>
                      {scanWarnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {recognizedText && (
                  <details className="inventory-recognized-text">
                    <summary>
                      <FileText size={15} />
                      Recognized receipt text
                    </summary>
                    <p className="inventory-help">
                      Correct any text the scanner misread, then rebuild the
                      suggestions. This replaces your current ingredient edits.
                    </p>
                    <label
                      htmlFor="recognized-receipt-text"
                      className="inventory-sr-only"
                    >
                      Recognized receipt text
                    </label>
                    <textarea
                      id="recognized-receipt-text"
                      value={recognizedText}
                      maxLength={200000}
                      rows={10}
                      disabled={locked}
                      spellCheck={false}
                      onChange={(event) => {
                        edit();
                        setRecognizedText(event.target.value);
                      }}
                    />
                    <button
                      type="button"
                      className="inventory-button inventory-button-light"
                      disabled={locked}
                      onClick={rebuildFromText}
                    >
                      Rebuild suggestions from text
                    </button>
                  </details>
                )}
                {!items.length && stage !== "confirmed" && (
                  <div className="inventory-empty">
                    <span>
                      <Leaf size={29} strokeWidth={1.2} />
                    </span>
                    <h3>No receipt to scan?</h3>
                    <p>
                      Type in what arrived instead. Scanned receipts fill this
                      in for you.
                    </p>
                    <button
                      type="button"
                      className="inventory-button inventory-button-light"
                      disabled={locked}
                      onClick={() => {
                        edit();
                        setItems([{ ...blankItem(), choice: "new" }]);
                      }}
                    >
                      <Plus size={15} /> Enter delivery manually
                    </button>
                  </div>
                )}
                {items.length > 0 && (
                  <>
                    {missing && (
                      <p className="inventory-missing">
                        <Info size={14} />
                        Some receipt details are missing. Fill the blank fields
                        before reviewing.
                      </p>
                    )}
                    <fieldset
                      ref={editor}
                      className="inventory-edit-fields"
                      disabled={locked}
                    >
                      <legend className="inventory-section-label">
                        RECEIPT DETAILS
                      </legend>
                      <div className="inventory-details-grid">
                        <div className="inventory-field">
                          <label htmlFor="receipt-supplier-choice">
                            Receipt supplier *
                          </label>
                          <select
                            id="receipt-supplier-choice"
                            value={supplier?.id ?? "new"}
                            onChange={(event) => {
                              edit();
                              const id = event.target.value;
                              const existing = suppliers.find(
                                (entry) => entry.id === id,
                              );
                              setDetails((current) => ({
                                ...current,
                                supplier: existing?.name ?? "",
                                supplier_id: existing?.id ?? "",
                              }));
                            }}
                          >
                            <option value="new">Create supplier</option>
                            {suppliers.map((entry) => (
                              <option key={entry.id} value={entry.id}>
                                {entry.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        {!supplier && (
                          <Field
                            id="receipt-supplier"
                            label="New supplier name *"
                            value={details.supplier}
                            maxLength={120}
                            error={errors.supplier}
                            placeholder="Supplier name"
                            onChange={(event) =>
                              changeDetails("supplier", event.target.value)
                            }
                          />
                        )}
                        <Field
                          id="receipt-number"
                          label="Receipt number (optional)"
                          value={details.receipt_number}
                          maxLength={300}
                          placeholder="Not extracted"
                          onChange={(e) =>
                            changeDetails("receipt_number", e.target.value)
                          }
                        />
                        <Field
                          id="purchase-date"
                          label="Purchase date (if known)"
                          type="date"
                          value={details.purchase_date}
                          max={localDate()}
                          error={errors.purchase_date}
                          onChange={(e) =>
                            changeDetails("purchase_date", e.target.value)
                          }
                        />
                        <div className="inventory-field">
                          <label htmlFor="receipt-currency">Currency</label>
                          <div
                            id="receipt-currency"
                            className="inventory-static-field"
                          >
                            Currency (default) : {details.currency || "MYR"}
                          </div>
                        </div>
                        <Field
                          id="receipt-total"
                          label="Receipt total (if known)"
                          type="number"
                          min="0"
                          max="1000000000"
                          step="any"
                          value={details.total_amount}
                          placeholder="Not extracted"
                          error={errors.total_amount}
                          onChange={(e) =>
                            changeDetails("total_amount", e.target.value)
                          }
                        />
                      </div>
                      <div className="inventory-items-heading">
                        <span className="inventory-section-label">
                          INGREDIENTS <span>({items.length})</span>
                        </span>
                        <span className="inventory-help">* Required</span>
                      </div>
                      {errors.items && (
                        <p className="inventory-field-error" role="alert">
                          {errors.items}
                        </p>
                      )}
                      <div
                        className="inventory-item-list"
                        role="list"
                        aria-label="Editable extracted ingredients"
                      >
                        {rows.map(({ item, choice, ingredient }, index) => {
                          const error = (key: EditableItemField | "choice") =>
                            errors[`${item.id}.${key}`];
                          const field = (
                            key: EditableItemField,
                            label: string,
                            props: InputHTMLAttributes<HTMLInputElement> = {},
                          ) => (
                            <Field
                              id={`item-${item.id}-${key}`}
                              label={label}
                              value={
                                key === "unit" ? items[index].unit : item[key]
                              }
                              error={error(key)}
                              required
                              maxLength={300}
                              onChange={(e) =>
                                changeItem(item.id, key, e.target.value)
                              }
                              {...props}
                            />
                          );
                          const totalInput =
                            items[index].total_price_input ??
                            (item.total_price !== null
                              ? String(item.total_price)
                              : validNumber(item.quantity, true) &&
                                  validNumber(item.unit_price)
                                ? String(
                                    Number(
                                      (
                                        Number(item.quantity) *
                                        Number(item.unit_price)
                                      ).toFixed(2),
                                    ),
                                  )
                                : "");
                          const lineReady =
                            validNumber(item.quantity, true) &&
                            validNumber(item.unit_price);
                          const lineTotal =
                            item.total_price !== null
                              ? item.total_price
                              : Number(item.quantity) * Number(item.unit_price);
                          return (
                            <article
                              className="inventory-item"
                              key={item.id}
                              role="listitem"
                              aria-label={`Ingredient ${index + 1}`}
                            >
                              <div className="inventory-item-top">
                                <span className="inventory-item-number">
                                  {String(index + 1).padStart(2, "0")}
                                </span>
                                <strong>
                                  {item.receipt_item_name ||
                                    item.ingredient_name ||
                                    "New ingredient"}
                                </strong>
                                <button
                                  type="button"
                                  className="inventory-icon-button"
                                  aria-label={`Remove ingredient ${index + 1}`}
                                  onClick={() => {
                                    edit();
                                    setItems((current) =>
                                      current.filter(
                                        (row) => row.id !== item.id,
                                      ),
                                    );
                                  }}
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>
                              <div className="inventory-field">
                                <label htmlFor={`item-${item.id}-choice`}>
                                  Stock ingredient *
                                </label>
                                <select
                                  id={`item-${item.id}-choice`}
                                  value={choice}
                                  aria-invalid={!!error("choice")}
                                  aria-describedby={
                                    error("choice")
                                      ? `item-${item.id}-choice-error`
                                      : undefined
                                  }
                                  onChange={(event) => {
                                    const nextChoice = event.target.value;
                                    changeItem(item.id, "choice", nextChoice);
                                    const matched = ingredients.find(
                                      (entry) => entry.id === nextChoice,
                                    );
                                    if (matched && !items[index].unit) {
                                      changeItem(item.id, "unit", matched.unit);
                                    }
                                  }}
                                >
                                  <option value="">Choose an ingredient</option>
                                  <option value="new">Create ingredient</option>
                                  <option value="skip">Skip this line</option>
                                  {ingredients.map((entry) => (
                                    <option key={entry.id} value={entry.id}>
                                      {entry.name} (
                                      {formatUnitDisplay(entry.unit)}) ·{" "}
                                      {
                                        suppliers.find(
                                          (s) => s.id === entry.supplierId,
                                        )?.name
                                      }
                                    </option>
                                  ))}
                                </select>
                                {error("choice") && (
                                  <small
                                    id={`item-${item.id}-choice-error`}
                                    className="inventory-field-error"
                                  >
                                    {error("choice")}
                                  </small>
                                )}
                              </div>
                              {choice === "skip" ? (
                                <p className="inventory-help">
                                  This line will be left out of the stock
                                  update.
                                </p>
                              ) : (
                                <div className="inventory-item-grid">
                                  {!ingredient &&
                                    field(
                                      "ingredient_name",
                                      "Ingredient name *",
                                      {
                                        maxLength: 120,
                                        placeholder: "Ingredient",
                                      },
                                    )}
                                  {field("quantity", "Quantity *", {
                                    type: "number",
                                    min: "0.000001",
                                    max: "1000000000",
                                    step: "any",
                                    placeholder: "0",
                                  })}
                                  {(() => {
                                    const parsedUnit = parseMeasurementUnit(
                                      items[index].unit,
                                    );
                                    const unitErr = error("unit");
                                    return (
                                      <>
                                        <div className="inventory-field">
                                          <label
                                            htmlFor={`item-${item.id}-unit`}
                                          >
                                            Unit *
                                          </label>
                                          <select
                                            id={`item-${item.id}-unit`}
                                            value={parsedUnit.baseUnit}
                                            required
                                            aria-invalid={!!unitErr}
                                            aria-describedby={
                                              unitErr
                                                ? `item-${item.id}-unit-error`
                                                : undefined
                                            }
                                            onChange={(e) => {
                                              const nextBase = e.target.value;
                                              changeItem(
                                                item.id,
                                                "unit",
                                                nextBase === "part"
                                                  ? buildMeasurementUnit(
                                                      "part",
                                                      parsedUnit.partName,
                                                    )
                                                  : nextBase,
                                              );
                                            }}
                                          >
                                            <option value="">
                                              Select unit
                                            </option>
                                            {PREDEFINED_UNITS.map(
                                              (unitOption) => (
                                                <option
                                                  key={unitOption}
                                                  value={unitOption}
                                                >
                                                  {unitOption === "part" &&
                                                  parsedUnit.partName
                                                    ? `part (${parsedUnit.partName})`
                                                    : unitOption}
                                                </option>
                                              ),
                                            )}
                                          </select>
                                          {unitErr &&
                                            parsedUnit.baseUnit !== "part" && (
                                              <small
                                                id={`item-${item.id}-unit-error`}
                                                className="inventory-field-error"
                                              >
                                                {unitErr}
                                              </small>
                                            )}
                                        </div>
                                        {parsedUnit.baseUnit === "part" && (
                                          <Field
                                            id={`item-${item.id}-unit-part`}
                                            label="Part (e.g. leg, thigh, breast, whole) *"
                                            value={parsedUnit.partName}
                                            maxLength={60}
                                            placeholder="e.g. drumstick"
                                            error={unitErr}
                                            required
                                            onChange={(e) =>
                                              changeItem(
                                                item.id,
                                                "unit",
                                                buildMeasurementUnit(
                                                  "part",
                                                  e.target.value,
                                                ),
                                              )
                                            }
                                          />
                                        )}
                                      </>
                                    );
                                  })()}
                                  <Field
                                    id={`item-${item.id}-total_price`}
                                    label={`Total price (${details.currency || "MYR"}) *`}
                                    type="number"
                                    min="0"
                                    max="1000000000"
                                    step="any"
                                    placeholder="0.00"
                                    value={totalInput}
                                    error={error("unit_price")}
                                    required
                                    onChange={(e) =>
                                      changeTotalPrice(item.id, e.target.value)
                                    }
                                  />
                                  <div className="inventory-line-total">
                                    <span>Calculated unit price</span>
                                    <strong>
                                      {lineReady
                                        ? `${money(Number(item.unit_price), details.currency)}${item.unit ? ` / ${formatUnitDisplay(item.unit)}` : ""}`
                                        : "—"}
                                    </strong>
                                    {item.total_price !== null && (
                                      <small>
                                        Line total:{" "}
                                        {money(
                                          item.total_price,
                                          details.currency,
                                        )}
                                      </small>
                                    )}
                                  </div>
                                  <div
                                    className="inventory-batch-dates"
                                    role="group"
                                    aria-label={`Batch dates for ingredient ${index + 1}`}
                                  >
                                    {field("received_date", "Received date *", {
                                      type: "date",
                                      max: localDate(),
                                      min: details.purchase_date || undefined,
                                    })}
                                    {field("expiry_date", "Expiry date *", {
                                      type: "date",
                                      min: item.received_date || undefined,
                                    })}
                                    <p className="inventory-help">
                                      Enter the expiry date on the packaging, or
                                      an estimated use-by date based on supplier
                                      guidance. Each delivery is saved as a
                                      separate batch in Stock &amp; expiry. Use
                                      separate lines for packs with different
                                      expiry dates.
                                    </p>
                                  </div>
                                </div>
                              )}
                              {choice !== "skip" &&
                                lineReady &&
                                item.total_price !== null &&
                                Math.abs(lineTotal - item.total_price) >
                                  0.02 && (
                                  <p className="inventory-missing">
                                    Calculated total differs from the receipt
                                    line. Check quantities, prices, discounts,
                                    and units.
                                  </p>
                                )}
                            </article>
                          );
                        })}
                      </div>
                      <button
                        type="button"
                        className="inventory-add"
                        disabled={items.length >= MAX_RECEIPT_ITEMS}
                        onClick={() => {
                          edit();
                          setItems((current) => [
                            ...current,
                            { ...blankItem(), choice: "new" },
                          ]);
                        }}
                      >
                        <Plus size={16} />
                        Add ingredient
                      </button>
                      <div className="inventory-field inventory-notes">
                        <label htmlFor="inventory-notes">
                          Notes <span>(optional)</span>
                        </label>
                        <textarea
                          id="inventory-notes"
                          value={notes}
                          maxLength={1000}
                          rows={2}
                          placeholder="Delivery details, substitutions, or a note for your team…"
                          onChange={(e) => {
                            edit();
                            setNotes(e.target.value);
                          }}
                        />
                      </div>
                    </fieldset>
                    {details.total_amount &&
                      validNumber(details.total_amount) &&
                      Math.abs(total - Number(details.total_amount)) > 0.02 &&
                      activeItems.length > 0 && (
                        <p className="inventory-help">
                          Item total differs from the receipt total. Check for
                          tax, discounts, fees, or missing lines.
                        </p>
                      )}
                  </>
                )}
                {stage === "ready" && (
                  <div
                    className="inventory-confirmation"
                    role="region"
                    aria-label="Confirmation summary"
                    tabIndex={-1}
                    ref={summary}
                  >
                    <h3>
                      <CircleCheck size={20} />
                      Ready to update your kitchen?
                    </h3>
                    <p>
                      Confirm {activeItems.length} ingredient
                      {activeItems.length === 1 ? "" : "s"}, valued at{" "}
                      <strong>{money(total, details.currency)}</strong>, against
                      the receipt.
                    </p>
                    <ul>
                      {activeItems.map((item) => (
                        <li key={item.id}>
                          <strong>{item.ingredient_name}</strong> ·{" "}
                          {item.quantity} {formatUnitDisplay(item.unit)} ·{" "}
                          {item.supplier}
                          <small>
                            Received {item.received_date} · Expires{" "}
                            {item.expiry_date}
                          </small>
                        </li>
                      ))}
                    </ul>
                    {notes && <p>Note: {notes}</p>}
                    <p className="inventory-help">
                      Confirmation saves the receipt, updates company stock, and
                      remembers ingredient matches for this supplier.
                    </p>
                    <div className="inventory-review-actions">
                      <button
                        type="button"
                        className="inventory-button inventory-button-light"
                        onClick={() => setStage("reviewing")}
                      >
                        Keep editing
                      </button>
                      <button
                        type="button"
                        className="inventory-button inventory-button-primary"
                        disabled={busy || !workspace || !aliases}
                        onClick={confirm}
                      >
                        <Check size={16} />
                        Confirm stock update
                      </button>
                    </div>
                  </div>
                )}
                {catalogError && (
                  <p className="inventory-field-error" role="alert">
                    {catalogError}
                  </p>
                )}
                {(items.length > 0 || stage === "confirmed") && (
                  <div className="inventory-sticky-bar">
                    {items.length > 0 && stage !== "confirmed" && (
                      <div className="inventory-total">
                        <span>
                          {activeItems.length} ingredient
                          {activeItems.length === 1 ? "" : "s"}
                          <small>Calculated from quantity × unit price</small>
                        </span>
                        <strong>{money(total, details.currency)}</strong>
                      </div>
                    )}
                    <div className="inventory-footer-actions">
                      {stage === "confirmed" && (
                        <Link
                          href="/dashboard?tab=expiry"
                          className="inventory-button inventory-button-light"
                        >
                          View Stock &amp; expiry <ArrowRight size={15} />
                        </Link>
                      )}
                      {stage === "confirmed" ? (
                        <button
                          type="button"
                          className="inventory-button inventory-button-primary"
                          disabled={saving}
                          onClick={resetDraft}
                        >
                          <Plus size={15} />
                          Start next receipt
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="inventory-button inventory-button-primary"
                          disabled={
                            busy ||
                            !items.length ||
                            stage === "ready" ||
                            !workspace ||
                            !aliases
                          }
                          onClick={review}
                        >
                          Review update
                          <ArrowRight size={16} />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>

          <section
            className="inventory-history inventory-card"
            aria-labelledby="history-heading"
          >
            <div className="inventory-card-heading">
              <span className="inventory-icon">
                <History size={21} />
              </span>
              <div>
                <h2 id="history-heading">Recent deliveries</h2>
                <p>Confirmed receipts and manual entries.</p>
              </div>
              <Link
                href="/dashboard?tab=expiry"
                className="inventory-history-link"
              >
                View stock levels <ArrowRight size={14} />
              </Link>
            </div>
            <div className="inventory-history-content">
              {!transactions.length ? (
                <p className="inventory-help">
                  Confirmed deliveries will appear here. No deliveries yet.
                </p>
              ) : (
                <>
                  <div className="inventory-history-toolbar">
                    <div
                      className="inventory-history-filters"
                      ref={historyFilterRef}
                    >
                      <button
                        ref={historyFilterTriggerRef}
                        type="button"
                        className="inventory-history-trigger"
                        aria-expanded={historyFilterOpen}
                        aria-controls="inventory-history-filter-stack"
                        aria-label={
                          historyActiveCount > 0
                            ? `Filters (${historyActiveCount} active)`
                            : "Filters"
                        }
                        data-active={hasHistoryFilter || undefined}
                        onClick={() => setHistoryFilterOpen((open) => !open)}
                      >
                        <SlidersHorizontal size={15} aria-hidden="true" />
                        <span>Filters</span>
                        {historyActiveCount > 0 && (
                          <span className="inventory-history-active-badge">
                            {historyActiveCount}
                          </span>
                        )}
                        <ChevronDown
                          size={15}
                          className="inventory-history-trigger-chevron"
                          aria-hidden="true"
                        />
                      </button>
                      {historyFilterOpen && (
                        <div
                          id="inventory-history-filter-stack"
                          className="inventory-history-stack"
                          role="region"
                          aria-label="Filter recent deliveries"
                        >
                          {historySuppliers.length > 0 && (
                            <div className="inventory-history-card">
                              <p className="inventory-history-card-title">
                                Supplier
                              </p>
                              <select
                                aria-label="Filter by supplier"
                                className="inventory-history-select"
                                value={historySupplier}
                                onChange={(event) =>
                                  setHistorySupplier(event.target.value)
                                }
                              >
                                <option value="all">All suppliers</option>
                                {historySuppliers.map((name) => (
                                  <option key={name} value={name}>
                                    {name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          <div className="inventory-history-card">
                            <p className="inventory-history-card-title">
                              Delivery date
                            </p>
                            <input
                              type="date"
                              aria-label="Filter by delivery date"
                              className="inventory-history-date-input"
                              value={historyDate}
                              onChange={(event) =>
                                setHistoryDate(event.target.value)
                              }
                            />
                          </div>

                          {hasHistoryFilter && (
                            <div className="inventory-history-card inventory-history-card-footer">
                              <span>
                                {historyActiveCount}{" "}
                                {historyActiveCount === 1
                                  ? "filter"
                                  : "filters"}{" "}
                                active
                              </span>
                              <button
                                type="button"
                                className="inventory-history-clear"
                                onClick={() => {
                                  setHistorySupplier("all");
                                  setHistoryDate("");
                                }}
                              >
                                Reset
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <label className="inventory-history-search">
                      <Search size={15} aria-hidden="true" />
                      <input
                        type="search"
                        aria-label="Search deliveries"
                        placeholder="Search receipt, supplier, or ingredient…"
                        value={historySearch}
                        onChange={(event) =>
                          setHistorySearch(event.target.value)
                        }
                      />
                    </label>
                  </div>
                  {!filteredTransactions.length ? (
                    <p className="inventory-help">
                      No deliveries match the selected filters.
                    </p>
                  ) : (
                    <>
                      <div className="inventory-transactions">
                        {(showAllHistory
                          ? filteredTransactions
                          : filteredTransactions.slice(0, 5)
                        ).map((transaction) => {
                          const when = new Date(transaction.confirmed_at);
                          const valid = !Number.isNaN(when.getTime());
                          return (
                            <details key={transaction.id}>
                              <summary>
                                <span
                                  className="inventory-history-date"
                                  aria-hidden="true"
                                >
                                  <strong>
                                    {valid ? when.getDate() : "–"}
                                  </strong>
                                  {valid
                                    ? when.toLocaleString(undefined, {
                                        month: "short",
                                      })
                                    : ""}
                                </span>
                                <span>
                                  {transaction.receipt.receipt_number ||
                                    "Manual entry"}
                                  <small>
                                    {transaction.receipt.supplier ||
                                      "No supplier"}{" "}
                                    · {transaction.items.length}{" "}
                                    {transaction.items.length === 1
                                      ? "ingredient"
                                      : "ingredients"}{" "}
                                    ·{" "}
                                    {valid
                                      ? when.toLocaleTimeString(undefined, {
                                          hour: "numeric",
                                          minute: "2-digit",
                                        })
                                      : "Unknown date"}
                                  </small>
                                </span>
                                <strong>
                                  {money(
                                    inventoryTotal(transaction.items),
                                    transaction.receipt.currency,
                                  )}
                                </strong>
                                <ChevronRight
                                  size={16}
                                  className="inventory-history-chevron"
                                  aria-hidden="true"
                                />
                              </summary>
                              <div>
                                <p>
                                  Receipt supplier:{" "}
                                  {transaction.receipt.supplier ||
                                    "Not specified"}{" "}
                                  · Purchase date:{" "}
                                  {transaction.receipt.purchase_date ||
                                    "Not specified"}
                                </p>
                                {transaction.items.map((item) => (
                                  <p key={item.id}>
                                    <strong>{item.ingredient_name}</strong> ·{" "}
                                    {item.quantity}{" "}
                                    {formatUnitDisplay(item.unit)} at{" "}
                                    {money(
                                      Number(item.unit_price),
                                      transaction.receipt.currency,
                                    )}{" "}
                                    · {item.supplier}
                                    <br />
                                    <small>
                                      Received {item.received_date} · Expires{" "}
                                      {item.expiry_date}
                                    </small>
                                  </p>
                                ))}
                                {transaction.notes && (
                                  <p>Notes: {transaction.notes}</p>
                                )}
                              </div>
                            </details>
                          );
                        })}
                      </div>
                      {filteredTransactions.length > 5 && (
                        <button
                          type="button"
                          className="inventory-history-more"
                          onClick={() => setShowAllHistory((value) => !value)}
                        >
                          {showAllHistory
                            ? "Show fewer"
                            : `Show all ${filteredTransactions.length} deliveries`}
                        </button>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          </section>
          <footer className="inventory-page-footer">
            <span>KitchenSync · A little more in sync.</span>
            <span>
              <Leaf size={12} />A well-stocked kitchen starts here.
            </span>
          </footer>
          {convertingRaw && workspace && (
            <ConvertRawStockDialog
              data={workspace}
              rawIngredients={ingredients}
              reload={async () => {
                const [ws, nextAliases] = await Promise.all([
                  api<Workspace>("workspace"),
                  api<ReceiptAlias[]>("receipt-aliases"),
                ]);
                setWorkspace(ws);
                setAliases(nextAliases);
              }}
              onClose={() => setConvertingRaw(false)}
              onSaved={setConvertNotice}
            />
          )}
        </main>
      </div>
    </div>
  );
}

function malaysiaUseByDefault(hoursAhead = 48) {
  const date = new Date(Date.now() + hoursAhead * 60 * 60 * 1000);
  return new Date(date.getTime() + 8 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 16);
}

function ConvertRawStockDialog({
  data,
  rawIngredients,
  reload,
  onClose,
  onSaved,
}: {
  data: Workspace;
  rawIngredients: Ingredient[];
  reload: () => Promise<void>;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const preferred =
    rawIngredients.find((i) => i.unit === "kg") ?? rawIngredients[0];
  const [sourceId, setSourceId] = useState(preferred?.id ?? "");
  const selectedSource =
    rawIngredients.find((i) => i.id === sourceId) ?? preferred;
  const available =
    selectedSource?.availableStock ?? selectedSource?.currentStock ?? 0;

  const [sourceQuantity, setSourceQuantity] = useState(() =>
    available > 0 ? String(Math.min(1, available)) : "1",
  );
  const [useBy, setUseBy] = useState(() => malaysiaUseByDefault(48));
  const [outputLabel, setOutputLabel] = useState("pcs");
  const [piecesProduced, setPiecesProduced] = useState("10");
  const [customUnitPrice, setCustomUnitPrice] = useState<string | null>(null);
  const [validationError, setValidationError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { busy, message, save } = usePreparationMutation(reload);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
    heading.current?.focus();
  }, []);

  const parsedSourceQty = Number(sourceQuantity);
  const parsedPieces = Number(piecesProduced);
  const costInfo = selectedSource
    ? resolveRawIngredientUnitCost(data, selectedSource)
    : { unitCostCents: 0, source: "estimated" as const };
  const rawTotalCostCents =
    Number.isFinite(parsedSourceQty) && parsedSourceQty > 0
      ? Math.round(costInfo.unitCostCents * parsedSourceQty)
      : 0;
  const autoUnitPrice =
    Number.isFinite(parsedPieces) && parsedPieces > 0 && rawTotalCostCents > 0
      ? (rawTotalCostCents / 100 / parsedPieces).toFixed(2)
      : "0.00";
  const effectiveUnitPrice = customUnitPrice ?? autoUnitPrice;
  const parsedUnitPrice = Number(effectiveUnitPrice);
  const totalOutputValueCents =
    Number.isFinite(parsedPieces) &&
    parsedPieces > 0 &&
    Number.isFinite(parsedUnitPrice) &&
    parsedUnitPrice >= 0
      ? Math.round(parsedPieces * parsedUnitPrice * 100)
      : 0;

  const shortage =
    !selectedSource ||
    !Number.isFinite(parsedSourceQty) ||
    parsedSourceQty <= 0 ||
    parsedSourceQty > available;

  function selectIngredient(nextId: string) {
    const nextIng = rawIngredients.find((i) => i.id === nextId);
    setSourceId(nextId);
    setCustomUnitPrice(null);
    setValidationError("");
    if (!nextIng) return;
    const nextAvail = nextIng.availableStock ?? nextIng.currentStock ?? 0;
    setSourceQuantity(nextAvail > 0 ? String(Math.min(1, nextAvail)) : "1");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !selectedSource) return;
    if (shortage) {
      setValidationError(
        `Not enough available ${selectedSource.name}. Available: ${available} ${formatUnitDisplay(selectedSource.unit)}.`,
      );
      return;
    }
    const cleanLabel = outputLabel.trim().replace(/\s+/g, " ");
    if (!cleanLabel || /[()]/.test(cleanLabel)) {
      setValidationError(
        "Enter an output label without parentheses (e.g. pcs).",
      );
      return;
    }
    if (!Number.isFinite(parsedPieces) || parsedPieces <= 0) {
      setValidationError("Enter a positive piece count.");
      return;
    }
    if (!Number.isFinite(parsedUnitPrice) || parsedUnitPrice < 0) {
      setValidationError("Enter a valid cost per piece of zero or more.");
      return;
    }
    const success = `Converted ${parsedSourceQty} ${formatUnitDisplay(selectedSource.unit)} of ${selectedSource.name} into ${parsedPieces} ${cleanLabel}.`;
    if (
      await save(
        "preparation/split",
        {
          sourceIngredientId: selectedSource.id,
          sourceQuantity: parsedSourceQty,
          useBy: new Date(`${useBy}:00+08:00`).toISOString(),
          parts: [
            {
              partName: cleanLabel,
              quantity: parsedPieces,
              unitPrice: parsedUnitPrice,
            },
          ],
        },
        success,
      )
    ) {
      onSaved(success);
      dialog.current?.close();
    }
  }

  return (
    <dialog
      ref={dialog}
      className="inventory-convert-dialog"
      aria-labelledby="inventory-convert-title"
      onClose={onClose}
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
    >
      <header className="inventory-convert-head">
        <h2 id="inventory-convert-title" ref={heading} tabIndex={-1}>
          Convert raw stock
        </h2>
        <button
          type="button"
          className="inventory-convert-close"
          aria-label="Close"
          disabled={busy}
          onClick={() => {
            if (!busy) dialog.current?.close();
          }}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <p className="inventory-convert-intro">
        Convert bulk stock (such as kg) into counted pieces or portions with
        automatic per-piece cost.
      </p>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="inventory-convert-fields">
          <div className="inventory-convert-pair">
            <label>
              Raw ingredient
              <select
                required
                value={selectedSource?.id ?? ""}
                onChange={(e) => selectIngredient(e.target.value)}
              >
                {rawIngredients.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} ({item.availableStock ?? item.currentStock ?? 0}{" "}
                    {formatUnitDisplay(item.unit)} available)
                  </option>
                ))}
              </select>
            </label>
            <label>
              Quantity to convert ({formatUnitDisplay(selectedSource?.unit)})
              <input
                type="number"
                min="0.0001"
                max={available > 0 ? available : 1000000}
                step="any"
                required
                value={sourceQuantity}
                onChange={(e) => {
                  setSourceQuantity(e.target.value);
                  setValidationError("");
                }}
              />
            </label>
          </div>
          <label>
            Chilled use by (Malaysia time · defaults to 48 hours)
            <input
              type="datetime-local"
              required
              value={useBy}
              onChange={(e) => setUseBy(e.target.value)}
            />
          </label>
          <div className="inventory-convert-summary">
            <div>
              <span>
                Raw batch cost (
                {costInfo.source === "receipt"
                  ? "from receipts"
                  : "baseline est."}
                )
              </span>
              <strong>RM {(rawTotalCostCents / 100).toFixed(2)}</strong>
            </div>
            <div>
              <span>Total output</span>
              <strong>
                {Number.isFinite(parsedPieces) && parsedPieces > 0
                  ? `${parsedPieces} ${outputLabel.trim() || "pcs"}`
                  : "—"}
              </strong>
            </div>
            <div>
              <span>Allocated value</span>
              <strong>RM {(totalOutputValueCents / 100).toFixed(2)}</strong>
            </div>
          </div>
          <div className="inventory-convert-output">
            <label>
              Output label
              <input
                type="text"
                required
                maxLength={60}
                placeholder="e.g. pcs"
                value={outputLabel}
                onChange={(e) => {
                  setOutputLabel(e.target.value);
                  setValidationError("");
                }}
              />
            </label>
            <label>
              Pieces produced
              <input
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                max="1000000"
                required
                value={piecesProduced}
                onChange={(e) => {
                  setPiecesProduced(e.target.value);
                  setValidationError("");
                }}
              />
            </label>
            <label>
              Cost / piece (RM)
              <input
                type="number"
                min="0"
                max="1000000"
                step="0.01"
                required
                value={effectiveUnitPrice}
                onChange={(e) => {
                  setCustomUnitPrice(e.target.value);
                  setValidationError("");
                }}
              />
            </label>
          </div>
        </fieldset>
        {(validationError || message) && (
          <p className="inventory-field-error" role="alert">
            {validationError || message}
          </p>
        )}
        <div className="inventory-convert-actions">
          <button
            type="button"
            className="inventory-button inventory-button-light"
            disabled={busy}
            onClick={() => {
              if (!busy) dialog.current?.close();
            }}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="inventory-button inventory-button-primary"
            disabled={busy || shortage}
          >
            {busy ? "Converting…" : "Confirm conversion"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
