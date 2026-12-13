"use client";
import "@/components/workspace-modern.css";

import Link from "next/link";
import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  ExternalLink,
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
  Trash2,
  Upload,
  X,
} from "lucide-react";
import WorkspaceSidebar from "@/components/workspace-sidebar";
import { api } from "@/lib/backend/client";
import type { ReceiptAlias, Workspace } from "@/lib/backend/types";
import { isConvertedRawIngredient } from "@/lib/stock-expiry";
import StockConversionDialog from "@/components/stock-conversion-dialog";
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
  type StockConversion,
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
  | "id"
  | "total_price"
  | "ingredient_id"
  | "receipt_item_name"
  | "supplier"
  | "conversion"
>;
type SelectedReceipt = { file: File; url: string };

function formatReceiptSize(bytes: number) {
  const kilobytes = bytes / 1024;
  if (kilobytes < 1) return `${bytes} B`;
  if (kilobytes < 1024) return `${kilobytes.toFixed(1)} KB`;
  return `${(kilobytes / 1024).toFixed(2)} MB`;
}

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

function ReceiptSupplierDropdown({
  suppliers,
  value,
  disabled,
  onChange,
}: {
  suppliers: Workspace["suppliers"];
  value: string;
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const activeOption = useRef<HTMLLIElement>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const options = [{ id: "new", name: "Create supplier" }, ...suppliers];
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.id === value),
  );
  const highlightedIndex = Math.min(activeIndex, options.length - 1);
  const expanded = open && !disabled;
  const listId = "receipt-supplier-options";

  useEffect(() => {
    if (!expanded) return;
    function closeOutside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [expanded]);

  useEffect(() => {
    if (expanded) activeOption.current?.scrollIntoView({ block: "nearest" });
  }, [expanded, highlightedIndex]);

  function openOptions() {
    setActiveIndex(selectedIndex);
    setOpen(true);
  }

  function choose(id: string) {
    setOpen(false);
    if (id !== value) onChange(id);
  }

  return (
    <div className="inventory-field inventory-supplier-dropdown" ref={root}>
      <label htmlFor="receipt-supplier-choice">Receipt supplier *</label>
      <button
        type="button"
        id="receipt-supplier-choice"
        className="inventory-supplier-trigger"
        role="combobox"
        aria-controls={expanded ? listId : undefined}
        aria-expanded={expanded}
        aria-required="true"
        aria-activedescendant={
          expanded ? `${listId}-${highlightedIndex}` : undefined
        }
        disabled={disabled}
        onBlur={() => setOpen(false)}
        onClick={() => (expanded ? setOpen(false) : openOptions())}
        onKeyDown={(event) => {
          switch (event.key) {
            case "ArrowDown":
            case "ArrowUp": {
              event.preventDefault();
              if (!expanded) {
                openOptions();
              } else {
                const step = event.key === "ArrowDown" ? 1 : -1;
                setActiveIndex(
                  Math.max(
                    0,
                    Math.min(highlightedIndex + step, options.length - 1),
                  ),
                );
              }
              break;
            }
            case "Home":
            case "End":
              if (!expanded) break;
              event.preventDefault();
              setActiveIndex(event.key === "Home" ? 0 : options.length - 1);
              break;
            case "Enter":
            case " ":
              if (!expanded) break;
              event.preventDefault();
              choose(options[highlightedIndex].id);
              break;
            case "Escape":
              if (!expanded) break;
              event.preventDefault();
              setOpen(false);
              break;
          }
        }}
      >
        <span>{options[selectedIndex].name}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {expanded && (
        <ul
          id={listId}
          className="inventory-supplier-options"
          role="listbox"
          aria-label="Receipt suppliers"
        >
          {options.map((option, index) => (
            <li
              key={option.id}
              id={`${listId}-${index}`}
              ref={index === highlightedIndex ? activeOption : undefined}
              role="option"
              aria-selected={index === selectedIndex}
              data-active={index === highlightedIndex || undefined}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(option.id)}
            >
              <span>{option.name}</span>
              {index === selectedIndex && (
                <Check size={16} aria-hidden="true" />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function InventoryPage() {
  const [deliveryView, setDeliveryView] = useState<
    "history" | "choose" | "editor"
  >("history");
  const [deliveryMethod, setDeliveryMethod] = useState<"scan" | "manual">(
    "scan",
  );
  const previousDeliveryScreen = useRef("history:scan");
  const deliveryMethodDialog = useRef<HTMLDialogElement>(null);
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
  const [conversionLineId, setConversionLineId] = useState<string | null>(null);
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
  const editingDelivery = deliveryView === "editor";
  const compactReceipt = Boolean(selected && items.length && !busy);
  const hasDraft = stage !== "confirmed" && Boolean(selected || items.length);
  const showDeliveryDetails =
    deliveryMethod === "manual" ||
    items.length > 0 ||
    stage === "confirmed" ||
    stage === "error" ||
    Boolean(recognizedText || scanWarnings.length);

  useEffect(() => {
    const deliveryScreen = `${deliveryView}:${deliveryMethod}`;
    if (previousDeliveryScreen.current === deliveryScreen) return;
    previousDeliveryScreen.current = deliveryScreen;
    if (deliveryView === "choose" && !deliveryMethodDialog.current?.open) {
      deliveryMethodDialog.current?.showModal();
    }
    const focusTarget =
      deliveryView === "history"
        ? "add-delivery"
        : deliveryView === "choose"
          ? "delivery-method-heading"
          : deliveryMethod === "scan"
            ? "receipt-heading"
            : "items-heading";
    document.getElementById(focusTarget)?.focus();
  }, [deliveryView, deliveryMethod]);

  const suppliers = workspace?.suppliers ?? [];
  const ingredients = (workspace?.ingredients ?? []).filter(
    (i) => i.kind !== "prepared" && !isConvertedRawIngredient(i),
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
  const conversionLine = activeItems.find(
    (item) => item.id === conversionLineId,
  );

  function setLineConversion(id: string, conversion?: StockConversion) {
    edit();
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, conversion } : item)),
    );
    setConversionLineId(null);
  }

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
        if (key === "choice" && item.choice !== value)
          next.conversion = undefined;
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
          ? "Receipt scanned. Review the details and add expiry dates before confirming."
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

  function startDelivery(method: "scan" | "manual") {
    deliveryMethodDialog.current?.close();
    setDeliveryMethod(method);
    setDeliveryView("editor");
    setHistoryFilterOpen(false);
    if (method === "manual") {
      edit();
      setItems([{ ...blankItem(), choice: "new" }]);
    }
  }

  return (
    <div className="inventory-workspace">
      <a href="#inventory-main" className="inventory-skip">
        Skip to inventory
      </a>
      <WorkspaceSidebar active="inventory" />
      <div className="inventory-body">
        <header className="inventory-topbar">
          <div className="workspace-topbar-heading">
            <h1 className="workspace-topbar-title">Receive stock</h1>
            <p className="workspace-topbar-subtitle">
              Record supplier deliveries with received and expiry dates.
            </p>
          </div>
          <span className="inventory-badge">
            <ShieldCheck size={14} />
            Company workspace
          </span>
        </header>
        <main id="inventory-main" className="inventory-main">
          {editingDelivery && (
            <div className="inventory-delivery-navigation">
              <button
                type="button"
                className="inventory-button inventory-button-light"
                disabled={busy}
                onClick={() => {
                  if (stage === "confirmed") resetDraft();
                  setDeliveryView("history");
                }}
              >
                <ArrowLeft size={15} aria-hidden="true" /> Back to recent
                deliveries
              </button>
              {hasDraft && (
                <button
                  type="button"
                  className="inventory-button inventory-button-light"
                  disabled={busy}
                  onClick={() => {
                    resetDraft();
                    setDeliveryView("choose");
                  }}
                >
                  Discard draft
                </button>
              )}
            </div>
          )}
          {editingDelivery && workspace && ingredients.length === 0 && (
            <p className="inventory-setup-strip" role="note">
              <Info size={15} aria-hidden="true" />
              Add your suppliers and ingredients first, so deliveries have
              something to match.{" "}
              <Link href="/ingredient/setup">
                Set up suppliers &amp; ingredients →
              </Link>
            </p>
          )}
          <div className="inventory-modules" hidden={!editingDelivery}>
            <section
              className="inventory-card inventory-receipt"
              aria-labelledby="receipt-heading"
              hidden={deliveryMethod !== "scan"}
            >
              <div className="inventory-card-heading">
                <ReceiptText size={20} aria-hidden="true" />
                <h2 id="receipt-heading" tabIndex={-1}>
                  Scan a receipt
                </h2>
              </div>
              <div
                className="inventory-card-content inventory-receipt-content"
                data-compact={compactReceipt || undefined}
              >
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
                    <button
                      type="button"
                      className="inventory-button inventory-button-light"
                      disabled={busy}
                      onClick={() => fileInput.current?.click()}
                    >
                      <Upload size={15} aria-hidden="true" />
                      Choose receipt
                    </button>
                    <small>
                      Or drop a JPG, PNG or PDF here. Up to 8 MB and 5 PDF
                      pages.
                    </small>
                  </div>
                ) : (
                  <>
                    <div className="inventory-file-bar">
                      <FileText size={17} aria-hidden="true" />
                      <div className="inventory-file-details">
                        <span title={selected.file.name}>
                          {selected.file.name}
                        </span>
                        <small>
                          {formatReceiptSize(selected.file.size)} ·{" "}
                          {selected.file.type === "application/pdf"
                            ? "PDF document"
                            : "Receipt image"}
                        </small>
                      </div>
                      <a
                        className="inventory-icon-button"
                        href={selected.url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="Open receipt in a new tab"
                        title="Open receipt in a new tab"
                      >
                        <ExternalLink size={16} aria-hidden="true" />
                      </a>
                      <button
                        type="button"
                        className="inventory-icon-button"
                        aria-label="Replace receipt"
                        title="Replace receipt"
                        disabled={busy}
                        onClick={() => fileInput.current?.click()}
                      >
                        <RotateCcw size={16} aria-hidden="true" />
                      </button>
                    </div>
                    {items.length > 0 && stage !== "confirmed" && (
                      <p className="inventory-receipt-draft-note inventory-help">
                        Replacing or rescanning the receipt clears your edits.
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
                  className={`inventory-button ${compactReceipt ? "inventory-button-light" : "inventory-button-primary"} inventory-scan`}
                  disabled={!selected || busy || stage === "confirmed"}
                  onClick={() => void scan()}
                >
                  {busy && (
                    <LoaderCircle
                      size={17}
                      className="inventory-spin"
                      aria-hidden="true"
                    />
                  )}
                  {busy
                    ? validating
                      ? "Checking receipt…"
                      : stage === "preparing"
                        ? "Preparing local scanner…"
                        : "Reading receipt…"
                    : stage === "error"
                      ? "Retry scan"
                      : items.length
                        ? "Scan again"
                        : "Scan receipt"}
                  {!busy && !compactReceipt && (
                    <ArrowRight
                      size={16}
                      className="inventory-scan-arrow"
                      aria-hidden="true"
                    />
                  )}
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
              </div>
            </section>

            <section
              className="inventory-card inventory-editor"
              aria-labelledby="items-heading"
              hidden={!showDeliveryDetails}
            >
              <div className="inventory-card-heading">
                <PackageCheck size={20} aria-hidden="true" />
                <h2 id="items-heading" tabIndex={-1}>
                  Delivery details{" "}
                  {recognizedText && (
                    <span className="inventory-ai-tag">OCR</span>
                  )}
                </h2>
              </div>
              <div className="inventory-editor-content" aria-busy={busy}>
                {(message || scanWarnings.length > 0 || recognizedText) && (
                  <div className="inventory-editor-intro">
                    {(message || scanWarnings.length > 0) && (
                      <div className="inventory-editor-status">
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
                          suggestions. This replaces your current ingredient
                          edits.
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
                  </div>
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
                      onClick={() => startDelivery("manual")}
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
                        Receipt details
                      </legend>
                      <div className="inventory-details-grid">
                        <ReceiptSupplierDropdown
                          suppliers={suppliers}
                          value={supplier?.id ?? "new"}
                          disabled={locked}
                          onChange={(id) => {
                            edit();
                            const existing = suppliers.find(
                              (entry) => entry.id === id,
                            );
                            setDetails((current) => ({
                              ...current,
                              supplier: existing?.name ?? "",
                              supplier_id: existing?.id ?? "",
                            }));
                          }}
                        />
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
                            {details.currency || "MYR"}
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
                        <h3 className="inventory-section-label">
                          Ingredients <span>({items.length})</span>
                        </h3>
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
                                  {!ingredient && (
                                    <div className="inventory-item-wide">
                                      {field(
                                        "ingredient_name",
                                        "Ingredient name *",
                                        {
                                          maxLength: 120,
                                          placeholder: "Ingredient",
                                        },
                                      )}
                                    </div>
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
                                          <div className="inventory-item-wide">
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
                                          </div>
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
                                  <div className="inventory-line-conversion">
                                    <button
                                      type="button"
                                      className="inventory-button inventory-button-light"
                                      aria-haspopup="dialog"
                                      disabled={
                                        !lineReady ||
                                        !item.ingredient_name.trim() ||
                                        !item.unit
                                      }
                                      onClick={() =>
                                        setConversionLineId(item.id)
                                      }
                                    >
                                      <Scissors size={16} aria-hidden="true" />
                                      {item.conversion
                                        ? "Edit conversion"
                                        : "Split ingredient"}
                                    </button>
                                    {item.conversion && (
                                      <span>
                                        {item.conversion.sourceQuantity}{" "}
                                        {formatUnitDisplay(item.unit)} to{" "}
                                        {item.conversion.parts.reduce(
                                          (sum, part) => sum + part.quantity,
                                          0,
                                        )}{" "}
                                        pcs
                                      </span>
                                    )}
                                    {errors[`${item.id}.conversion`] && (
                                      <small className="inventory-field-error">
                                        {errors[`${item.id}.conversion`]}
                                      </small>
                                    )}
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
                          {item.conversion && (
                            <small>
                              Convert {item.conversion.sourceQuantity}{" "}
                              {formatUnitDisplay(item.unit)} to{" "}
                              {item.conversion.parts
                                .map(
                                  (part) =>
                                    `${part.quantity} pcs (${part.partName})`,
                                )
                                .join(", ")}
                            </small>
                          )}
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
                          <small>Delivery total</small>
                          {activeItems.length} ingredient
                          {activeItems.length === 1 ? "" : "s"}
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
                          onClick={() => {
                            resetDraft();
                            setDeliveryView("choose");
                          }}
                        >
                          <Plus size={15} />
                          Add another delivery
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
            hidden={editingDelivery}
          >
            <div className="inventory-card-heading">
              <History size={20} aria-hidden="true" />
              <h2 id="history-heading">Recent deliveries</h2>
              <Link
                href="/dashboard?tab=expiry"
                className="inventory-history-link"
              >
                View stock levels <ArrowRight size={14} />
              </Link>
              <button
                id="add-delivery"
                type="button"
                className="inventory-button inventory-button-primary"
                aria-haspopup={hasDraft ? undefined : "dialog"}
                aria-controls={hasDraft ? undefined : "delivery-method"}
                onClick={() => {
                  setHistoryFilterOpen(false);
                  setDeliveryView(hasDraft ? "editor" : "choose");
                }}
              >
                <Plus size={15} aria-hidden="true" />
                {hasDraft ? "Resume delivery" : "Add delivery"}
              </button>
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
          <dialog
            id="delivery-method"
            ref={deliveryMethodDialog}
            className="inventory-delivery-method"
            aria-labelledby="delivery-method-heading"
            onClose={() => {
              setDeliveryView((view) => (view === "choose" ? "history" : view));
            }}
          >
            <div className="inventory-delivery-method-heading">
              <h2 id="delivery-method-heading" tabIndex={-1}>
                Add delivery
              </h2>
              <button
                type="button"
                className="inventory-icon-button"
                aria-label="Close"
                onClick={() => deliveryMethodDialog.current?.close()}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="inventory-delivery-options">
              <button
                type="button"
                className="inventory-button inventory-button-light"
                onClick={() => startDelivery("scan")}
              >
                <ReceiptText size={32} strokeWidth={1.6} aria-hidden="true" />
                <span>Scan a receipt</span>
              </button>
              <button
                type="button"
                className="inventory-button inventory-button-light"
                onClick={() => startDelivery("manual")}
              >
                <PackageCheck size={32} strokeWidth={1.6} aria-hidden="true" />
                <span>Enter delivery manually</span>
              </button>
            </div>
          </dialog>
          <footer className="inventory-page-footer">
            <span>KitchenSync · A little more in sync.</span>
            <span>
              <Leaf size={12} />A well-stocked kitchen starts here.
            </span>
          </footer>
          {conversionLine && (
            <StockConversionDialog
              key={conversionLine.id}
              name={conversionLine.ingredient_name}
              unit={conversionLine.unit}
              available={Number(conversionLine.quantity)}
              unitPrice={Number(conversionLine.unit_price)}
              expiryLabel={
                conversionLine.expiry_date
                  ? `Expires ${conversionLine.expiry_date}`
                  : "Expiry from this line"
              }
              initial={conversionLine.conversion}
              onClose={() => setConversionLineId(null)}
              onConfirm={(conversion) =>
                setLineConversion(conversionLine.id, conversion)
              }
              onRemove={
                conversionLine.conversion
                  ? () => setLineConversion(conversionLine.id)
                  : undefined
              }
            />
          )}
        </main>
      </div>
    </div>
  );
}
