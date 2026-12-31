"use client";

import {
  SearchFilterBar,
  SearchFilterChoice,
} from "@/components/search-filter-bar";

import {
  Boxes,
  Check,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Info,
  Mail,
  Pencil,
  Phone,
  Plus,
  Trash2,
  Truck,
  Utensils,
  X,
} from "lucide-react";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import InventoryTabs from "@/components/inventory-tabs";
import PurchaseRecommendations from "@/components/purchase-recommendations";
import { LoadingIndicator } from "@/components/loading-indicator";
import StockExpiryTable from "@/components/stock-expiry";
import WorkspaceSidebar from "@/components/workspace-sidebar";
import { useWorkspaceNotifications } from "@/components/workspace-notifications";
import { api } from "@/lib/backend/client";
import type { Ingredient, Supplier, Workspace } from "@/lib/backend/types";
import { defaultLowStockLimit, lowStockLimit } from "@/lib/stock-limits";
import { isConvertedRawIngredient } from "@/lib/stock-expiry";
import {
  PREDEFINED_UNITS,
  buildMeasurementUnit,
  formatUnitDisplay,
  parseMeasurementUnit,
} from "@/lib/units";
import "@/components/workspace-modern.css";

type Modal =
  | { kind: "ingredient"; item?: Ingredient; hasBatches?: boolean }
  | { kind: "supplier"; item?: Supplier }
  | { kind: "deleteIngredient"; item: Ingredient }
  | { kind: "deleteSupplier"; item: Supplier };
type IngredientValues = {
  name: string;
  unitAmount: string;
  unit: string;
  unitPart: string;
  minimumStock: string;
  currentStock: string;
  supplierId: string;
};
type SupplierValues = {
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
};
type FieldErrors<T extends string> = Partial<Record<T, string>>;

const pageSize = 8;
const units = PREDEFINED_UNITS;
const emptyIngredient: IngredientValues = {
  name: "",
  unitAmount: "",
  unit: "",
  unitPart: "",
  minimumStock: "",
  currentStock: "",
  supplierId: "",
};
const emptySupplier: SupplierValues = {
  name: "",
  contactPerson: "",
  phone: "",
  email: "",
  address: "",
};
function validStock(value: string) {
  return (
    value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= 0
  );
}

function validPhone(value: string) {
  const phone = value.trim();
  return (
    /^[+\d\s().-]+$/.test(phone) &&
    /^\d{7,15}$/.test(phone.replace(/\D/g, "")) &&
    (phone.match(/\+/g)?.length ?? 0) <= 1 &&
    (!phone.includes("+") || phone.startsWith("+"))
  );
}

function renderStockBadge(current: number, minimum: number) {
  if (current <= 0) {
    return (
      <span className="inventory-stock-badge inventory-stock-out">
        <span />
        Out of Stock
      </span>
    );
  }
  if (current <= minimum) {
    return (
      <span className="inventory-stock-badge inventory-stock-low">
        <span />
        Low Stock
      </span>
    );
  }
  return (
    <span className="inventory-stock-badge inventory-stock-in">
      <span />
      In Stock
    </span>
  );
}

export default function IngredientSetup({
  view = "inventory",
  focusedIngredientId,
  focusedBatchId,
  showKitchenUsage,
}: {
  view?: "inventory" | "suppliers";
  focusedIngredientId?: string;
  focusedBatchId?: string;
  showKitchenUsage?: boolean;
}) {
  const isInventory = view === "inventory";
  const [data, setData] = useState<Workspace | null>(null);
  const [loadError, setLoadError] = useState("");
  const ingredients = (data?.ingredients ?? []).filter(
    (ingredient) =>
      ingredient.kind !== "prepared" && !isConvertedRawIngredient(ingredient),
  );
  const suppliers = data?.suppliers ?? [];
  const menu = (data?.menu ?? [])
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));
  const role = data?.role;
  const [servingsByDish, setServingsByDish] = useState<Record<string, number>>(
    {},
  );
  const [deducting, setDeducting] = useState(false);
  const [search, setSearch] = useState("");

  const [supplierFilter, setSupplierFilter] = useState<
    "all" | "used" | "unused"
  >("all");

  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<Modal | null>(null);
  const [ingredientValues, setIngredientValues] = useState(emptyIngredient);
  const [supplierValues, setSupplierValues] = useState(emptySupplier);
  const [ingredientErrors, setIngredientErrors] = useState<
    FieldErrors<keyof IngredientValues>
  >({});
  const [supplierErrors, setSupplierErrors] = useState<
    FieldErrors<keyof SupplierValues>
  >({});
  const [modalError, setModalError] = useState("");
  const [toast, setToast] = useState("");
  const [toastError, setToastError] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const purchaseDialogRef = useRef<HTMLDialogElement>(null);
  const submittingRef = useRef(false);
  const deductionRequestRef = useRef<string | null>(null);
  function showNotification(message: string, isError = false) {
    setToastError(isError);
    setToast(message);
  }

  function openPurchaseDialog() {
    const dialog = purchaseDialogRef.current;
    if (!dialog) return;
    dialog.classList.remove("is-closing");
    if (!dialog.open) dialog.showModal();
  }

  function closePurchaseDialog() {
    const dialog = purchaseDialogRef.current;
    if (!dialog || !dialog.open || dialog.classList.contains("is-closing"))
      return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      dialog.close();
      return;
    }
    dialog.classList.add("is-closing");
    let finished = false;
    let fallbackTimer = 0;
    const finish = () => {
      if (finished) return;
      finished = true;
      dialog.removeEventListener("animationend", onAnimationEnd);
      window.clearTimeout(fallbackTimer);
      dialog.classList.remove("is-closing");
      if (dialog.open) dialog.close();
    };
    const onAnimationEnd = (event: AnimationEvent) => {
      if (
        event.target === dialog &&
        event.animationName === "purchase-dialog-suck-out"
      )
        finish();
    };
    dialog.addEventListener("animationend", onAnimationEnd);
    fallbackTimer = window.setTimeout(finish, 750);
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (modal && !dialog.open) dialog.showModal();
    if (!modal && dialog.open) dialog.close();
  }, [modal]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const { refresh } = useWorkspaceNotifications();
  const workspaceRequests = useRef({ latest: 0 });
  const refreshRecords = useCallback(async () => {
    const requests = workspaceRequests.current;
    const request = ++requests.latest;
    const next = await refresh();
    if (request === requests.latest) {
      setData(next);
      setLoadError("");
    }
  }, [refresh]);

  useEffect(() => {
    const requests = workspaceRequests.current;
    let active = true;
    void refreshRecords().catch((error: Error) => {
      if (active) setLoadError(error.message);
    });
    function poll() {
      void refreshRecords().catch(() => {});
    }
    const timer = isInventory ? window.setInterval(poll, 10000) : undefined;
    if (isInventory) window.addEventListener("focus", poll);
    return () => {
      active = false;
      requests.latest++;
      window.clearInterval(timer);
      window.removeEventListener("focus", poll);
    };
  }, [isInventory, refreshRecords]);

  function openModal(next: Modal) {
    if (role !== "owner") return;
    setModalError("");
    setIngredientErrors({});
    setSupplierErrors({});
    if (next.kind === "ingredient") {
      const parsedUnit = next.item
        ? parseMeasurementUnit(next.item.unit)
        : { baseUnit: "" as const, partName: "" };
      setIngredientValues(
        next.item
          ? {
              name: next.item.name,
              unitAmount: String(next.item.unitAmount),
              unit: parsedUnit.baseUnit,
              unitPart: parsedUnit.partName,
              minimumStock: String(
                lowStockLimit(next.item.unit, next.item.minimumStock),
              ),
              currentStock: String(next.item.currentStock),
              supplierId: next.item.supplierId,
            }
          : emptyIngredient,
      );
    }
    if (next.kind === "supplier") {
      setSupplierValues(next.item ? { ...next.item } : emptySupplier);
    }
    setModal(next);
  }

  function closeModal() {
    if (submittingRef.current) return;
    setModal(null);
  }

  function updateIngredient(field: keyof IngredientValues, value: string) {
    setIngredientValues((current) => ({
      ...current,
      [field]: value,
      ...(field === "unit"
        ? { minimumStock: value ? String(defaultLowStockLimit(value)) : "" }
        : {}),
    }));
    setIngredientErrors((current) => ({
      ...current,
      [field]: undefined,
      ...(field === "unit" ? { minimumStock: undefined } : {}),
    }));
    setModalError("");
  }

  function updateSupplier(field: keyof SupplierValues, value: string) {
    setSupplierValues((current) => ({ ...current, [field]: value }));
    setSupplierErrors((current) => ({ ...current, [field]: undefined }));
    setModalError("");
  }

  async function submitIngredient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current || modal?.kind !== "ingredient") return;
    const errors: FieldErrors<keyof IngredientValues> = {};
    if (!ingredientValues.name.trim())
      errors.name = "Enter an ingredient name.";
    if (
      !validStock(ingredientValues.unitAmount) ||
      Number(ingredientValues.unitAmount) === 0
    )
      errors.unitAmount = "Enter an amount greater than 0.";
    if (!units.includes(ingredientValues.unit as (typeof units)[number]))
      errors.unit = "Select a unit of measurement.";
    else if (
      ingredientValues.unit === "part" &&
      !ingredientValues.unitPart.replace(/[()]/g, "").trim()
    )
      errors.unitPart =
        "Enter a part name (e.g. drumstick, leg, thigh, breast, whole).";
    if (!validStock(ingredientValues.minimumStock))
      errors.minimumStock = "Enter a valid non-negative number.";
    else if (
      Number(ingredientValues.minimumStock) <
      defaultLowStockLimit(ingredientValues.unit)
    )
      errors.minimumStock = `Use at least ${defaultLowStockLimit(ingredientValues.unit)} ${ingredientValues.unit}, the low-stock limit for this unit.`;
    if (
      ingredientValues.currentStock.trim() &&
      !validStock(ingredientValues.currentStock)
    )
      errors.currentStock = "Current stock cannot be negative.";
    if (
      !modal.item &&
      !suppliers.some((supplier) => supplier.id === ingredientValues.supplierId)
    )
      errors.supplierId = "Select a supplier.";
    setIngredientErrors(errors);
    const first = Object.keys(errors)[0];
    if (first) {
      event.currentTarget
        .querySelector<HTMLElement>(`[name="${first}"]`)
        ?.focus();
      return;
    }
    submittingRef.current = true;
    const formattedUnit = buildMeasurementUnit(
      ingredientValues.unit,
      ingredientValues.unitPart,
    ) as Ingredient["unit"];
    const ingredient: Ingredient = {
      id: modal.item?.id ?? crypto.randomUUID(),
      name: ingredientValues.name.trim(),
      unitAmount: Number(ingredientValues.unitAmount),
      unit: formattedUnit,
      minimumStock: Number(ingredientValues.minimumStock),
      currentStock: Number(ingredientValues.currentStock || 0),
      supplierId: ingredientValues.supplierId,
    };
    try {
      await api("ingredients", ingredient);
      await refreshRecords();
      setModal(null);
      showNotification("Ingredient saved.");
    } catch (error) {
      setModalError(error instanceof Error ? error.message : "Could not save.");
    } finally {
      submittingRef.current = false;
    }
  }

  async function submitSupplier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current || modal?.kind !== "supplier") return;
    const errors: FieldErrors<keyof SupplierValues> = {};
    if (!supplierValues.name.trim()) errors.name = "Enter a supplier name.";
    if (!supplierValues.contactPerson.trim())
      errors.contactPerson = "Enter a contact person.";
    if (!validPhone(supplierValues.phone))
      errors.phone = "Enter a valid phone number (7–15 digits).";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supplierValues.email.trim()))
      errors.email = "Enter a valid email address.";
    if (!supplierValues.address.trim())
      errors.address = "Enter a business address.";
    setSupplierErrors(errors);
    const first = Object.keys(errors)[0];
    if (first) {
      event.currentTarget
        .querySelector<HTMLElement>(`[name="${first}"]`)
        ?.focus();
      return;
    }
    submittingRef.current = true;
    const supplier: Supplier = {
      id: modal.item?.id ?? crypto.randomUUID(),
      name: supplierValues.name.trim(),
      contactPerson: supplierValues.contactPerson.trim(),
      phone: supplierValues.phone.trim(),
      email: supplierValues.email.trim(),
      address: supplierValues.address.trim(),
    };
    try {
      await api("suppliers", supplier);
      await refreshRecords();
      setModal(null);
      showNotification("Supplier saved.");
    } catch (error) {
      setModalError(error instanceof Error ? error.message : "Could not save.");
    } finally {
      submittingRef.current = false;
    }
  }

  function changeDishServings(dishId: string, delta: number) {
    deductionRequestRef.current = null;
    setServingsByDish((prev) => {
      const current = prev[dishId] ?? 0;
      const next = Math.max(0, Math.min(30, current + delta));
      return { ...prev, [dishId]: next };
    });
  }

  function resetServings() {
    deductionRequestRef.current = null;
    setServingsByDish({});
  }

  async function confirmDelete() {
    if (submittingRef.current || !modal) return;
    submittingRef.current = true;
    try {
      if (modal.kind !== "deleteIngredient" && modal.kind !== "deleteSupplier")
        return;
      await api(
        modal.kind === "deleteIngredient" ? "ingredients" : "suppliers",
        { id: modal.item.id },
        "DELETE",
      );
      await refreshRecords();
      setModal(null);
      showNotification("Record deleted.");
    } catch (error) {
      setModalError(
        error instanceof Error ? error.message : "Could not delete.",
      );
    } finally {
      submittingRef.current = false;
    }
  }

  const supplierNames = new Map(
    suppliers.map((supplier) => [supplier.id, supplier.name]),
  );
  const query = search.trim().toLocaleLowerCase();
  // How many ingredients each supplier provides.
  const suppliedCount = new Map<string, number>();
  for (const ingredient of ingredients)
    suppliedCount.set(
      ingredient.supplierId,
      (suppliedCount.get(ingredient.supplierId) ?? 0) + 1,
    );
  const usedSuppliers = suppliers.filter((supplier) =>
    suppliedCount.has(supplier.id),
  ).length;
  const filteredSuppliers = suppliers
    .filter(
      (supplier) =>
        (supplierFilter === "all" ||
          suppliedCount.has(supplier.id) === (supplierFilter === "used")) &&
        `${supplier.name} ${supplier.contactPerson} ${supplier.email} ${supplier.phone}`
          .toLocaleLowerCase()
          .includes(query),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  const filteredCount = filteredSuppliers.length;
  const pageCount = Math.max(1, Math.ceil(filteredCount / pageSize));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * pageSize;

  const activeDishesCount = menu.filter(
    (dish) => (servingsByDish[dish.id] ?? 0) > 0,
  ).length;
  const totalServingsCount = menu.reduce(
    (sum, dish) => sum + (servingsByDish[dish.id] ?? 0),
    0,
  );
  const impactMap = new Map<
    string,
    {
      ingredientId: string;
      name: string;
      unit: Ingredient["unit"];
      currentStock: number;
      minimumStock: number;
      supplierName: string;
      totalRequired: number;
      formulas: string[];
    }
  >();
  for (const dish of menu) {
    const servings = servingsByDish[dish.id] ?? 0;
    if (servings <= 0) continue;
    for (const req of dish.recipes) {
      const ing = ingredients.find((i) => i.id === req.ingredientId);
      if (!ing) continue;
      const lineRequired = Number((req.quantity * servings).toFixed(4));
      const existing = impactMap.get(ing.id) ?? {
        ingredientId: ing.id,
        name: ing.name,
        unit: ing.unit,
        currentStock: ing.currentStock,
        minimumStock: lowStockLimit(ing.unit, ing.minimumStock),
        supplierName: supplierNames.get(ing.supplierId) ?? "—",
        totalRequired: 0,
        formulas: [],
      };
      existing.totalRequired = Number(
        (existing.totalRequired + lineRequired).toFixed(4),
      );
      existing.formulas.push(
        `${req.quantity}${formatUnitDisplay(ing.unit)} × ${servings} (${dish.name})`,
      );
      impactMap.set(ing.id, existing);
    }
  }
  const impactRows = Array.from(impactMap.values());
  const shortage = impactRows.find(
    (row) => row.currentStock < row.totalRequired,
  );

  async function executeRecipeDeduction() {
    if (deducting) return;
    if (impactRows.length === 0) {
      showNotification("Select at least 1 dish serving to deduct stock.", true);
      return;
    }
    if (shortage) {
      showNotification(
        `Insufficient stock for ${shortage.name} (needs ${shortage.totalRequired} ${formatUnitDisplay(shortage.unit)}, available ${shortage.currentStock} ${formatUnitDisplay(shortage.unit)}).`,
        true,
      );
      return;
    }
    const lines = menu
      .map((dish) => ({
        itemId: dish.id,
        quantity: servingsByDish[dish.id] ?? 0,
      }))
      .filter((line) => line.quantity > 0);
    if (lines.length === 0) return;

    setDeducting(true);
    deductionRequestRef.current ??= crypto.randomUUID();
    try {
      await api("deductions", {
        requestId: deductionRequestRef.current,
        lines,
      });
      deductionRequestRef.current = null;
      setServingsByDish({});
      await refreshRecords();
      showNotification(
        `Deducted ${impactRows.length} ingredient${impactRows.length === 1 ? "" : "s"} from your kitchen stock.`,
      );
    } catch (error) {
      showNotification(
        error instanceof Error
          ? error.message
          : "Could not deduct recipe stock.",
        true,
      );
    } finally {
      setDeducting(false);
    }
  }

  function field(
    name: keyof IngredientValues | keyof SupplierValues,
    label: string,
    value: string,
    onChange: (value: string) => void,
    error?: string,
    options: {
      type?: string;
      placeholder?: string;
      required?: boolean;
      min?: string;
      step?: string;
      multiline?: boolean;
      readOnly?: boolean;
    } = {},
  ) {
    return (
      <div className="inventory-field" key={name}>
        <label htmlFor={`inventory-${name}`}>
          {label} {options.required && <span aria-hidden="true">*</span>}
        </label>
        {options.multiline ? (
          <textarea
            id={`inventory-${name}`}
            name={name}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={options.placeholder}
            aria-invalid={!!error}
            aria-describedby={error ? `inventory-${name}-error` : undefined}
            rows={3}
            maxLength={300}
          />
        ) : (
          <input
            id={`inventory-${name}`}
            name={name}
            type={options.type ?? "text"}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={options.placeholder}
            min={options.min}
            step={options.step}
            readOnly={options.readOnly}
            aria-invalid={!!error}
            aria-describedby={error ? `inventory-${name}-error` : undefined}
            maxLength={options.type === "email" ? 254 : 120}
          />
        )}
        {error && (
          <p id={`inventory-${name}-error`} className="inventory-field-error">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="inventory-workspace">
      <a href="#inventory-main" className="inventory-skip">
        Skip to main content
      </a>
      <WorkspaceSidebar active={view} />

      <div className="inventory-body">
        <header className="inventory-topbar">
          <div className="workspace-topbar-heading">
            <h1 className="workspace-topbar-title">
              {isInventory ? "Inventory" : "Suppliers"}
            </h1>
            <p className="workspace-topbar-subtitle">
              {isInventory
                ? "Manage ingredients, stock batches, and expiry dates."
                : "Manage your supplier contacts."}
            </p>
          </div>
        </header>
        <main id="inventory-main" className="inventory-main">
          {isInventory && <InventoryTabs active="stock" />}
          {isInventory && data && (
            <dialog
              ref={purchaseDialogRef}
              className="inventory-purchase-dialog"
              aria-label="AI purchase recommendations"
              onCancel={(event) => {
                event.preventDefault();
                closePurchaseDialog();
              }}
              onClick={(event) => {
                if (event.target === purchaseDialogRef.current)
                  closePurchaseDialog();
              }}
            >
              <button
                type="button"
                className="inventory-purchase-dialog-close"
                aria-label="Close recommendations"
                onClick={closePurchaseDialog}
              >
                <X size={18} aria-hidden="true" />
              </button>
              <PurchaseRecommendations data={data} ingredients={ingredients} />
            </dialog>
          )}
          {isInventory ? (
            <div className="inventory-intro inventory-page-actions">
              {role === "owner" && (
                <button
                  className="inventory-primary"
                  type="button"
                  onClick={() => openModal({ kind: "ingredient" })}
                >
                  Add ingredient
                </button>
              )}
              <Link className="inventory-primary" href="/inventory/receive">
                Receive stock
              </Link>
            </div>
          ) : (
            <div className="inventory-intro">
              <div />
              <button
                className="inventory-primary"
                type="button"
                disabled={role !== "owner"}
                onClick={() => openModal({ kind: "supplier" })}
              >
                <Plus size={17} /> Add Supplier
              </button>
            </div>
          )}
          {isInventory &&
            role === "owner" &&
            (suppliers.length === 0 || ingredients.length === 0) && (
              <div className="inventory-progress" role="note">
                <ol aria-label="Setup progress">
                  <li data-done={suppliers.length > 0 || undefined}>
                    {suppliers.length > 0 ? (
                      <Check size={13} aria-hidden="true" />
                    ) : (
                      <i>1</i>
                    )}
                    <span>Add a supplier</span>
                  </li>
                  <li data-done={ingredients.length > 0 || undefined}>
                    {ingredients.length > 0 ? (
                      <Check size={13} aria-hidden="true" />
                    ) : (
                      <i>2</i>
                    )}
                    <span>Add ingredients</span>
                  </li>
                  <li>
                    <i>3</i>
                    <span>Create recipes</span>
                  </li>
                </ol>
                <p>
                  Choose units carefully: recipes use these same units.{" "}
                  <Link href="/menu">Go to Menu &amp; recipes →</Link>
                </p>
              </div>
            )}
          {role === "employee" && (
            <div className="inventory-storage-note">
              <Info size={17} />
              <span>
                Only the company owner can add, edit, or delete{" "}
                {view === "suppliers" ? "suppliers" : "ingredients"}.
              </span>
            </div>
          )}

          {!data ? (
            loadError ? (
              <div className="inventory-storage-note" role="alert">
                <span>{loadError}</span>
                <button
                  className="inventory-secondary"
                  type="button"
                  onClick={() =>
                    void refreshRecords().catch((error: Error) =>
                      setLoadError(error.message),
                    )
                  }
                >
                  Retry
                </button>
              </div>
            ) : (
              <LoadingIndicator />
            )
          ) : isInventory ? (
            <section aria-label="Inventory stock" className="inventory-panel">
              <div className="inventory-stock-panel backend-main">
                <StockExpiryTable
                  data={data}
                  reload={refreshRecords}
                  focusedIngredientId={focusedIngredientId}
                  focusedBatchId={focusedBatchId}
                  toolbarAction={
                    <button
                      className="inventory-primary stock-ai-recommendation-button"
                      type="button"
                      onClick={openPurchaseDialog}
                    >
                      <span className="stock-ai-recommendation-label">
                        AI Purchase Recommendation
                      </span>
                      <span
                        className="stock-ai-recommendation-compact-label"
                        aria-hidden="true"
                      >
                        AI
                      </span>
                    </button>
                  }
                  onEditIngredient={
                    role === "owner"
                      ? (item, hasBatches) =>
                          openModal({ kind: "ingredient", item, hasBatches })
                      : undefined
                  }
                  onDeleteIngredient={
                    role === "owner"
                      ? (item) => openModal({ kind: "deleteIngredient", item })
                      : undefined
                  }
                />
              </div>
              <details
                className="recipe-impact-card"
                id="kitchen-usage"
                open={showKitchenUsage}
              >
                <summary className="recipe-impact-top">
                  <span className="recipe-impact-icon" aria-hidden="true">
                    <Utensils size={18} />
                  </span>
                  <span>
                    <strong>Record kitchen usage</strong>
                    <small>
                      Staff meals or recipe testing? Deduct the ingredients
                      used.
                    </small>
                  </span>
                  <span className="recipe-impact-count">
                    {totalServingsCount > 0
                      ? `${activeDishesCount} dish${activeDishesCount === 1 ? "" : "es"} · ${totalServingsCount} serving${totalServingsCount === 1 ? "" : "s"}`
                      : "Open"}
                  </span>
                  <ChevronRight
                    className="recipe-impact-chevron"
                    size={18}
                    aria-hidden="true"
                  />
                </summary>

                <div className="kitchen-usage-notice">
                  <Info size={18} aria-hidden="true" />
                  <p>
                    <strong>For kitchen use outside customer orders.</strong>{" "}
                    Accepted orders already deduct stock automatically.
                    Selecting servings here is only a preview until you confirm
                    below.
                  </p>
                </div>
                <div className="recipe-impact-body">
                  <div>
                    <div className="recipe-sub-header">
                      <span className="recipe-sub-label">
                        1. Choose dishes and servings
                      </span>
                    </div>
                    {menu.length > 0 ? (
                      <div className="servings-grid">
                        {menu.map((dish) => {
                          const servings = servingsByDish[dish.id] ?? 0;
                          return (
                            <div
                              key={dish.id}
                              className={`dish-serving-card ${servings > 0 ? "has-servings" : ""}`}
                            >
                              <div className="dish-serving-info">
                                <strong>{dish.name}</strong>
                                <small>
                                  {dish.recipes.length} recipe ingredient
                                  {dish.recipes.length === 1 ? "" : "s"}
                                </small>
                              </div>
                              <div className="servings-stepper">
                                <button
                                  type="button"
                                  className="stepper-btn"
                                  disabled={servings <= 0 || deducting}
                                  onClick={() =>
                                    changeDishServings(dish.id, -1)
                                  }
                                  aria-label={`Decrease ${dish.name} servings`}
                                >
                                  −
                                </button>
                                <div className="servings-value">
                                  <strong aria-live="polite" aria-atomic="true">
                                    {servings}
                                  </strong>
                                  <span>servings</span>
                                </div>
                                <button
                                  type="button"
                                  className="stepper-btn"
                                  disabled={deducting || servings >= 30}
                                  onClick={() => changeDishServings(dish.id, 1)}
                                  aria-label={`Increase ${dish.name} servings`}
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="inventory-empty">
                        <span>
                          <Utensils size={25} strokeWidth={1.4} />
                        </span>
                        <h3>No menu recipes configured yet</h3>
                        <p>
                          {role === "owner"
                            ? "Create menu items and recipes on the Menu & Recipes page to preview their stock impact here."
                            : "Ask your owner to configure menu items and recipes in the dashboard."}
                        </p>
                        {role === "owner" && (
                          <Link className="inventory-secondary" href="/menu">
                            Go to Menu
                          </Link>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <span className="recipe-sub-label">
                      2. Review stock changes
                    </span>
                    <div
                      className="inventory-table-scroll"
                      style={{
                        border: "1px solid var(--inventory-line)",
                        borderRadius: 7,
                      }}
                    >
                      <table>
                        <thead>
                          <tr>
                            <th scope="col">Ingredient Name</th>
                            <th scope="col">Calculation</th>
                            <th scope="col">Current Stock</th>
                            <th scope="col">To use</th>
                            <th scope="col">Stock after usage</th>
                            <th scope="col">After usage</th>
                            <th scope="col">Supplier</th>
                          </tr>
                        </thead>
                        <tbody id="impactTableBody">
                          {impactRows.length === 0 && (
                            <tr>
                              <td colSpan={7}>
                                <div className="usage-empty">
                                  <Utensils size={24} aria-hidden="true" />
                                  <strong>
                                    Your stock preview will appear here
                                  </strong>
                                  <p>
                                    Use + to choose how many servings were
                                    prepared. No stock has been changed.
                                  </p>
                                </div>
                              </td>
                            </tr>
                          )}
                          {impactRows.map((row) => {
                            const projected = Number(
                              (row.currentStock - row.totalRequired).toFixed(4),
                            );
                            return (
                              <tr key={row.ingredientId}>
                                <td className="inventory-name-cell">
                                  <strong>{row.name}</strong>
                                </td>
                                <td>{row.formulas.join(" + ")}</td>
                                <td>
                                  {row.currentStock}{" "}
                                  {formatUnitDisplay(row.unit)}
                                </td>
                                <td>
                                  <span className="deduction-pill">
                                    −{row.totalRequired}{" "}
                                    {formatUnitDisplay(row.unit)}
                                  </span>
                                </td>
                                <td>
                                  <strong>
                                    {projected} {formatUnitDisplay(row.unit)}
                                  </strong>
                                </td>
                                <td>
                                  {renderStockBadge(
                                    projected,
                                    row.minimumStock,
                                  )}
                                </td>
                                <td>{row.supplierName}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                <div className="recipe-impact-footer">
                  <span
                    className="recipe-impact-note"
                    id="impactSummaryNote"
                    role="status"
                  >
                    {impactRows.length === 0 ? (
                      "Choose servings above to preview stock usage."
                    ) : shortage ? (
                      <span style={{ color: "#af5847", fontWeight: 600 }}>
                        Insufficient stock for {shortage.name} (short by{" "}
                        {Number(
                          (
                            shortage.totalRequired - shortage.currentStock
                          ).toFixed(4),
                        )}{" "}
                        {formatUnitDisplay(shortage.unit)}).
                      </span>
                    ) : (
                      <>
                        <strong>
                          {impactRows.length} ingredient
                          {impactRows.length === 1 ? "" : "s"}
                        </strong>{" "}
                        ready to deduct across {totalServingsCount} serving
                        {totalServingsCount === 1 ? "" : "s"}.
                      </>
                    )}
                  </span>
                  <div className="recipe-impact-actions">
                    <button
                      type="button"
                      className="inventory-secondary"
                      disabled={deducting}
                      onClick={resetServings}
                    >
                      Clear selection
                    </button>
                    <button
                      type="button"
                      className="inventory-primary"
                      id="confirmDeductBtn"
                      disabled={
                        impactRows.length === 0 || !!shortage || deducting
                      }
                      onClick={() => void executeRecipeDeduction()}
                    >
                      {deducting
                        ? "Deducting…"
                        : `Confirm usage · ${totalServingsCount} serving${totalServingsCount === 1 ? "" : "s"}`}
                    </button>
                  </div>
                </div>
              </details>
            </section>
          ) : (
            <section
              aria-label="Supplier directory"
              className="inventory-panel"
            >
              <div className="inventory-table-card">
                <div className="inventory-tools">
                  <h2 className="inventory-list-title">Supplier Management</h2>
                  <SearchFilterBar
                    label="Search suppliers"
                    placeholder="Search suppliers or contacts…"
                    value={search}
                    onChange={(value) => {
                      setSearch(value);
                      setPage(1);
                    }}
                    historyKey={"ks-suppliers-searches"}
                    suggestions={filteredSuppliers.map((item) => ({
                      key: item.id,
                      name: item.name,
                      category: item.contactPerson,
                    }))}
                    matchLabel="Matching suppliers"
                    activeFilterCount={Number(supplierFilter !== "all")}
                    onClearFilters={() => {
                      setSupplierFilter("all");
                      setPage(1);
                    }}
                  >
                    <SearchFilterChoice
                      floating
                      label="Supplier usage"
                      value={supplierFilter}
                      defaultValue="all"
                      onChange={(value) => {
                        if (value === supplierFilter) return;
                        setSupplierFilter(value);
                        setPage(1);
                      }}
                      options={[
                        ["all", `All (${suppliers.length})`],
                        ["used", `In use (${usedSuppliers})`],
                        [
                          "unused",
                          `Unused (${suppliers.length - usedSuppliers})`,
                        ],
                      ]}
                    />
                  </SearchFilterBar>
                </div>
                <div className="inventory-table-scroll">
                  <table className="inventory-list inventory-supplier-list">
                    <thead>
                      <tr>
                        <th scope="col">Supplier</th>
                        <th scope="col">Contact</th>
                        <th scope="col">
                          <span className="inventory-sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredSuppliers
                        .slice(start, start + pageSize)
                        .map((supplier) => (
                          <tr
                            key={supplier.id}
                            style={{
                              viewTransitionName: `supplier-${supplier.id.replace(/[^\w-]/g, "-")}`,
                            }}
                          >
                            <td className="inventory-name-cell">
                              <strong>
                                {supplier.name}
                                <span
                                  className="inventory-supplied"
                                  data-none={
                                    !suppliedCount.has(supplier.id) || undefined
                                  }
                                >
                                  {suppliedCount.get(supplier.id) ?? 0}{" "}
                                  {suppliedCount.get(supplier.id) === 1
                                    ? "ingredient"
                                    : "ingredients"}
                                </span>
                              </strong>
                              {supplier.address && (
                                <small>{supplier.address}</small>
                              )}
                            </td>
                            <td className="inventory-contact-cell">
                              <span>{supplier.contactPerson}</span>
                              <span className="inventory-contact-links">
                                {supplier.phone && (
                                  <a
                                    href={`tel:${supplier.phone.replace(/[^+\d]/g, "")}`}
                                  >
                                    <Phone size={13} aria-hidden="true" />
                                    {supplier.phone}
                                  </a>
                                )}
                                {supplier.email && (
                                  <a href={`mailto:${supplier.email}`}>
                                    <Mail size={13} aria-hidden="true" />
                                    {supplier.email}
                                  </a>
                                )}
                              </span>
                            </td>
                            <td>
                              <div className="inventory-actions">
                                <button
                                  type="button"
                                  disabled={role !== "owner"}
                                  onClick={() =>
                                    openModal({
                                      kind: "supplier",
                                      item: supplier,
                                    })
                                  }
                                  aria-label={`Edit ${supplier.name}`}
                                  title="Edit"
                                >
                                  <Pencil size={15} />
                                </button>
                                <button
                                  type="button"
                                  className="inventory-delete-action"
                                  disabled={role !== "owner"}
                                  onClick={() =>
                                    openModal({
                                      kind: "deleteSupplier",
                                      item: supplier,
                                    })
                                  }
                                  aria-label={`Delete ${supplier.name}`}
                                  title="Delete"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
                {filteredSuppliers.length === 0 && (
                  <div className="inventory-empty">
                    <span>
                      <Truck size={27} strokeWidth={1.4} />
                    </span>
                    <h3>
                      {!suppliers.length
                        ? "Build your supplier list"
                        : query
                          ? "No suppliers match your search"
                          : supplierFilter === "unused"
                            ? "Every supplier is in use"
                            : "No supplier is linked yet"}
                    </h3>
                    <p>
                      {!suppliers.length
                        ? "Add a supplier to make them available for your ingredients."
                        : query
                          ? "Try a different name or contact."
                          : supplierFilter === "unused"
                            ? "Each supplier provides at least one ingredient."
                            : "Link an ingredient to a supplier from Inventory."}
                    </p>
                  </div>
                )}
                <div className="inventory-pagination">
                  <span>
                    Showing {filteredCount ? start + 1 : 0}–
                    {Math.min(start + pageSize, filteredCount)} of{" "}
                    {filteredCount} suppliers
                  </span>
                  <div>
                    <button
                      type="button"
                      onClick={() => setPage(Math.max(1, currentPage - 1))}
                      disabled={currentPage === 1}
                      aria-label="Previous page"
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <span>
                      Page {currentPage} of {pageCount}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPage(Math.min(pageCount, currentPage + 1))
                      }
                      disabled={currentPage === pageCount}
                      aria-label="Next page"
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}
          <footer className="inventory-footer">
            <span>KitchenSync · Made for your everyday.</span>
            <span>
              <Coffee size={14} /> Better, together.
            </span>
          </footer>
        </main>
      </div>

      <dialog
        ref={dialogRef}
        className="inventory-dialog"
        onCancel={(event) => {
          if (submittingRef.current) event.preventDefault();
          else setModal(null);
        }}
        aria-labelledby="inventory-dialog-title"
      >
        {modal && (
          <div className="inventory-dialog-inner">
            <div className="inventory-dialog-heading">
              <span className="inventory-dialog-icon">
                {modal.kind === "ingredient" ||
                modal.kind === "deleteIngredient" ? (
                  <Boxes size={21} />
                ) : (
                  <Truck size={21} />
                )}
              </span>
              <div>
                <h2 id="inventory-dialog-title">
                  {modal.kind === "ingredient"
                    ? `${modal.item ? "Edit" : "Add"} Ingredient`
                    : modal.kind === "supplier"
                      ? `${modal.item ? "Edit" : "Add"} Supplier`
                      : modal.kind === "deleteIngredient"
                        ? "Delete Ingredient?"
                        : "Delete Supplier?"}
                </h2>
              </div>
              <button
                type="button"
                className="inventory-dialog-close"
                onClick={closeModal}
                aria-label="Close dialog"
              >
                <X size={19} />
              </button>
            </div>
            {modal.kind === "ingredient" && (
              <form onSubmit={submitIngredient} noValidate>
                <div className="inventory-dialog-content">
                  <p className="inventory-dialog-description">
                    {modal.item
                      ? "Update this ingredient's details. Its measurement is fixed to preserve existing stock and recipe quantities."
                      : "Add the details your kitchen needs to monitor stock."}
                  </p>
                  {field(
                    "name",
                    "Ingredient Name",
                    ingredientValues.name,
                    (value) => updateIngredient("name", value),
                    ingredientErrors.name,
                    { placeholder: "e.g. Plain flour", required: true },
                  )}
                  <div className="inventory-field">
                    <p className="inventory-field-title">
                      Unit of Measurement <span aria-hidden="true">*</span>
                    </p>
                    <div
                      className={`inventory-unit-controls ${ingredientValues.unit === "part" ? "inventory-unit-controls-with-part" : ""}`}
                    >
                      <div className="inventory-field">
                        <label htmlFor="inventory-unitAmount">Amount</label>
                        <input
                          id="inventory-unitAmount"
                          name="unitAmount"
                          type="number"
                          min="0"
                          step="any"
                          placeholder="e.g. 2"
                          value={ingredientValues.unitAmount}
                          disabled={!!modal.item}
                          onChange={(event) =>
                            updateIngredient("unitAmount", event.target.value)
                          }
                          aria-invalid={!!ingredientErrors.unitAmount}
                          aria-describedby={
                            ingredientErrors.unitAmount
                              ? "inventory-unitAmount-error"
                              : modal.item
                                ? "inventory-measurement-help"
                                : undefined
                          }
                        />
                        {ingredientErrors.unitAmount && (
                          <p
                            id="inventory-unitAmount-error"
                            className="inventory-field-error"
                          >
                            {ingredientErrors.unitAmount}
                          </p>
                        )}
                      </div>
                      <div className="inventory-field">
                        <label htmlFor="inventory-unit">Measurement</label>
                        <select
                          id="inventory-unit"
                          name="unit"
                          value={ingredientValues.unit}
                          disabled={!!modal.item}
                          onChange={(event) =>
                            updateIngredient("unit", event.target.value)
                          }
                          aria-invalid={!!ingredientErrors.unit}
                          aria-describedby={
                            ingredientErrors.unit
                              ? "inventory-unit-error"
                              : modal.item
                                ? "inventory-measurement-help"
                                : undefined
                          }
                        >
                          <option value="">Select unit</option>
                          {units.map((unit) => (
                            <option key={unit} value={unit}>
                              {unit === "part" &&
                              ingredientValues.unitPart.trim()
                                ? buildMeasurementUnit(
                                    "part",
                                    ingredientValues.unitPart,
                                  )
                                : unit}
                            </option>
                          ))}
                        </select>
                        {ingredientErrors.unit && (
                          <p
                            id="inventory-unit-error"
                            className="inventory-field-error"
                          >
                            {ingredientErrors.unit}
                          </p>
                        )}
                      </div>
                      {ingredientValues.unit === "part" && (
                        <div className="inventory-field">
                          <label htmlFor="inventory-unitPart">
                            Part (e.g. leg, thigh, breast)
                          </label>
                          <input
                            id="inventory-unitPart"
                            name="unitPart"
                            type="text"
                            maxLength={60}
                            placeholder="e.g. drumstick"
                            value={ingredientValues.unitPart}
                            disabled={!!modal.item}
                            onChange={(event) =>
                              updateIngredient("unitPart", event.target.value)
                            }
                            aria-invalid={!!ingredientErrors.unitPart}
                            aria-describedby={
                              ingredientErrors.unitPart
                                ? "inventory-unitPart-error"
                                : modal.item
                                  ? "inventory-measurement-help"
                                  : undefined
                            }
                          />
                          {ingredientErrors.unitPart && (
                            <p
                              id="inventory-unitPart-error"
                              className="inventory-field-error"
                            >
                              {ingredientErrors.unitPart}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                    {modal.item && (
                      <p
                        id="inventory-measurement-help"
                        className="inventory-field-help"
                      >
                        To use a different amount or unit, create a new
                        ingredient.
                      </p>
                    )}
                  </div>
                  {!modal.item && (
                    <div className="inventory-field inventory-supplier-select">
                      <label htmlFor="inventory-supplierId">
                        Supplier Name <span aria-hidden="true">*</span>
                      </label>
                      <select
                        id="inventory-supplierId"
                        name="supplierId"
                        value={ingredientValues.supplierId}
                        onChange={(event) =>
                          updateIngredient("supplierId", event.target.value)
                        }
                        aria-invalid={!!ingredientErrors.supplierId}
                        aria-describedby={
                          ingredientErrors.supplierId
                            ? "inventory-supplier-error"
                            : undefined
                        }
                      >
                        <option value="">Select supplier</option>
                        {suppliers.map((supplier) => (
                          <option key={supplier.id} value={supplier.id}>
                            {supplier.name}
                          </option>
                        ))}
                      </select>
                      {ingredientErrors.supplierId && (
                        <p
                          id="inventory-supplier-error"
                          className="inventory-field-error"
                        >
                          {ingredientErrors.supplierId}
                        </p>
                      )}
                      {!suppliers.length && (
                        <p className="inventory-field-help">
                          Add a supplier on the{" "}
                          <Link href="/suppliers">Suppliers</Link> page first.
                        </p>
                      )}
                    </div>
                  )}
                  <div className="inventory-field-grid">
                    {field(
                      "minimumStock",
                      "Minimum Stock Level",
                      ingredientValues.minimumStock,
                      (value) => updateIngredient("minimumStock", value),
                      ingredientErrors.minimumStock,
                      {
                        type: "number",
                        min: String(
                          defaultLowStockLimit(ingredientValues.unit),
                        ),
                        step: "any",
                        placeholder: "0",
                        required: true,
                      },
                    )}
                    {field(
                      "currentStock",
                      "Current Stock Level",
                      ingredientValues.currentStock,
                      (value) => updateIngredient("currentStock", value),
                      ingredientErrors.currentStock,
                      {
                        type: "number",
                        min: "0",
                        step: "any",
                        placeholder: "0 (default)",
                        readOnly: true,
                      },
                    )}
                  </div>
                  {ingredientValues.unit && (
                    <p className="inventory-field-help">
                      Default low-stock limit:{" "}
                      {defaultLowStockLimit(
                        ingredientValues.unit,
                      ).toLocaleString()}{" "}
                      {formatUnitDisplay(
                        buildMeasurementUnit(
                          ingredientValues.unit,
                          ingredientValues.unitPart,
                        ),
                      )}
                      . You can set a higher minimum for this ingredient.
                    </p>
                  )}
                  {modal.item && !modal.hasBatches && (
                    <p className="inventory-field-help">
                      There are no stock batches for this ingredient. Use{" "}
                      <Link href="/inventory/receive">Receive stock</Link> to
                      enter the expiry date for a new delivery.
                    </p>
                  )}
                  {!modal.item && (
                    <p className="inventory-field-help">
                      Stock is updated from deliveries and usage. To add stock,
                      use <Link href="/inventory/receive">Receive stock</Link>{" "}
                      and enter the received date and expiry date for each
                      delivery batch.
                    </p>
                  )}
                  {modalError && (
                    <p className="inventory-modal-error" role="alert">
                      {modalError}
                    </p>
                  )}
                </div>
                <div className="inventory-dialog-footer">
                  <button
                    type="button"
                    className="inventory-secondary"
                    onClick={closeModal}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="inventory-primary">
                    {modal.item ? "Save Changes" : "Add Ingredient"}
                  </button>
                </div>
              </form>
            )}
            {modal.kind === "supplier" && (
              <form onSubmit={submitSupplier} noValidate>
                <div className="inventory-dialog-content">
                  <p className="inventory-dialog-description">
                    Keep your supplier details ready when you need them.
                  </p>
                  {field(
                    "name",
                    "Supplier Name",
                    supplierValues.name,
                    (value) => updateSupplier("name", value),
                    supplierErrors.name,
                    { placeholder: "e.g. Fresh Market Co.", required: true },
                  )}
                  {field(
                    "contactPerson",
                    "Contact Person",
                    supplierValues.contactPerson,
                    (value) => updateSupplier("contactPerson", value),
                    supplierErrors.contactPerson,
                    { placeholder: "e.g. Aina Rahman", required: true },
                  )}
                  <div className="inventory-field-grid">
                    {field(
                      "phone",
                      "Phone Number",
                      supplierValues.phone,
                      (value) => updateSupplier("phone", value),
                      supplierErrors.phone,
                      {
                        type: "tel",
                        placeholder: "+60 12-345 6789",
                        required: true,
                      },
                    )}
                    {field(
                      "email",
                      "Email Address",
                      supplierValues.email,
                      (value) => updateSupplier("email", value),
                      supplierErrors.email,
                      {
                        type: "email",
                        placeholder: "hello@example.com",
                        required: true,
                      },
                    )}
                  </div>
                  {field(
                    "address",
                    "Business Address",
                    supplierValues.address,
                    (value) => updateSupplier("address", value),
                    supplierErrors.address,
                    {
                      placeholder: "Street, city, state, postcode",
                      required: true,
                      multiline: true,
                    },
                  )}
                  {modalError && (
                    <p className="inventory-modal-error" role="alert">
                      {modalError}
                    </p>
                  )}
                </div>
                <div className="inventory-dialog-footer">
                  <button
                    type="button"
                    className="inventory-secondary"
                    onClick={closeModal}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="inventory-primary">
                    {modal.item ? "Save Changes" : "Add Supplier"}
                  </button>
                </div>
              </form>
            )}
            {(modal.kind === "deleteIngredient" ||
              modal.kind === "deleteSupplier") && (
              <div>
                <div className="inventory-dialog-content inventory-delete-content">
                  <p>
                    {modal.kind === "deleteIngredient"
                      ? "Only ingredients with no recipes or stock history can be deleted. This action cannot be undone."
                      : "Are you sure you want to delete this supplier? This action cannot be undone."}
                  </p>
                  <strong>{modal.item.name}</strong>
                  {modalError && (
                    <p className="inventory-modal-error" role="alert">
                      {modalError}
                    </p>
                  )}
                </div>
                <div className="inventory-dialog-footer">
                  <button
                    type="button"
                    className="inventory-secondary"
                    onClick={closeModal}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="inventory-danger"
                    onClick={confirmDelete}
                  >
                    {modal.kind === "deleteIngredient"
                      ? "Delete Ingredient"
                      : "Delete Supplier"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </dialog>
      {toast && (
        <div
          className={`inventory-toast ${toastError ? "inventory-toast-error" : ""}`}
          role="status"
        >
          <span>{toastError ? <Info size={17} /> : <Check size={17} />}</span>
          {toast}
          <button
            type="button"
            onClick={() => setToast("")}
            aria-label="Dismiss notification"
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
