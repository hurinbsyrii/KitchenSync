"use client";

import {
  Boxes,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Info,
  Mail,
  PackagePlus,
  Pencil,
  Phone,
  Plus,
  Search,
  SlidersHorizontal,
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
import WorkspaceSidebar from "@/components/workspace-sidebar";
import { api } from "@/lib/backend/client";
import type { IngredientUnit, SavedMenu, Workspace } from "@/lib/backend/types";
import { defaultLowStockLimit, lowStockLimit } from "@/lib/stock-limits";
import { isConvertedRawIngredient } from "@/lib/stock-expiry";
import {
  PREDEFINED_UNITS,
  buildMeasurementUnit,
  formatUnitDisplay,
  parseMeasurementUnit,
} from "@/lib/units";
import "@/components/workspace-modern.css";

type Supplier = {
  id: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
};

type Ingredient = {
  id: string;
  name: string;
  unitAmount: number;
  unit: IngredientUnit;
  minimumStock: number;
  currentStock: number;
  supplierId: string;
};

type Tab = "ingredients" | "suppliers";
type Modal =
  | { kind: "ingredient"; item?: Ingredient }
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
  initialTab = "ingredients",
  focusedIngredientId,
}: {
  initialTab?: Tab;
  focusedIngredientId?: string;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [menu, setMenu] = useState<SavedMenu[]>([]);
  const [servingsByDish, setServingsByDish] = useState<Record<string, number>>(
    {},
  );
  const [deducting, setDeducting] = useState(false);
  const [role, setRole] = useState<Workspace["role"] | null>(null);
  const [search, setSearch] = useState("");
  const [stockFilter, setStockFilter] = useState("all");
  const [stockFilterOpen, setStockFilterOpen] = useState(false);
  const stockFilterWrapRef = useRef<HTMLDivElement>(null);
  const stockFilterTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!stockFilterOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (!stockFilterWrapRef.current?.contains(event.target as Node)) {
        setStockFilterOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setStockFilterOpen(false);
        stockFilterTriggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [stockFilterOpen]);
  const [supplierFilter, setSupplierFilter] = useState<
    "all" | "used" | "unused"
  >("all");
  const [supplierFilterOpen, setSupplierFilterOpen] = useState(false);
  const supplierFilterWrapRef = useRef<HTMLDivElement>(null);
  const supplierFilterTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!supplierFilterOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (!supplierFilterWrapRef.current?.contains(event.target as Node)) {
        setSupplierFilterOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSupplierFilterOpen(false);
        supplierFilterTriggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [supplierFilterOpen]);
  const [page, setPage] = useState<number | null>(null);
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
  const submittingRef = useRef(false);
  const deductionRequestRef = useRef<string | null>(null);
  const focusIngredient = useCallback((row: HTMLTableRowElement | null) => {
    row?.focus();
  }, []);

  function showNotification(message: string, isError = false) {
    setToastError(isError);
    setToast(message);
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

  function applyWorkspaceData(data: Workspace) {
    setIngredients(
      (data.ingredients ?? [])
        .filter((i) => i.kind !== "prepared" && !isConvertedRawIngredient(i))
        .map((ingredient) => ({
          ...ingredient,
          minimumStock: lowStockLimit(ingredient.unit, ingredient.minimumStock),
        })),
    );
    setSuppliers(data.suppliers ?? []);
    const nextMenu = (data.menu ?? [])
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name));
    setMenu(nextMenu);
    setRole(data.role);
  }

  async function refreshRecords() {
    const data = await api<Workspace>("workspace");
    applyWorkspaceData(data);
  }
  useEffect(() => {
    let active = true;
    void api<Workspace>("workspace")
      .then((data) => {
        if (active) {
          applyWorkspaceData(data);
        }
      })
      .catch((error) => {
        if (active) showNotification(error.message, true);
      });
    return () => {
      active = false;
    };
  }, []);

  function switchTab(next: Tab) {
    setTab(next);
    setSearch("");
    setStockFilter("all");
    setSupplierFilter("all");
    setPage(1);
  }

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
              minimumStock: String(next.item.minimumStock),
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
  const lowStockCount = ingredients.filter(
    (ingredient) => ingredient.currentStock <= ingredient.minimumStock,
  ).length;
  const query = search.trim().toLocaleLowerCase();
  const filteredIngredients = ingredients
    .filter((ingredient) => {
      const low = ingredient.currentStock <= ingredient.minimumStock;
      return (
        (stockFilter === "all" || (stockFilter === "low" ? low : !low)) &&
        (!query ||
          `${ingredient.name} ${supplierNames.get(ingredient.supplierId) ?? ""}`
            .toLocaleLowerCase()
            .includes(query))
      );
    })
    // Items that need restocking come first.
    .sort(
      (a, b) =>
        Number(b.currentStock <= b.minimumStock) -
          Number(a.currentStock <= a.minimumStock) ||
        a.name.localeCompare(b.name),
    );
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
  const filteredCount =
    tab === "ingredients"
      ? filteredIngredients.length
      : filteredSuppliers.length;
  const pageCount = Math.max(1, Math.ceil(filteredCount / pageSize));
  const focusedIndex =
    page === null && focusedIngredientId
      ? filteredIngredients.findIndex((item) => item.id === focusedIngredientId)
      : -1;
  const currentPage =
    page === null
      ? Math.max(1, Math.floor(focusedIndex / pageSize) + 1)
      : Math.min(page, pageCount);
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
        minimumStock: ing.minimumStock,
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
      <WorkspaceSidebar active="ingredient" />

      <div className="inventory-body">
        <header className="inventory-topbar">
          <div className="workspace-topbar-heading">
            <h1 className="workspace-topbar-title">
              Suppliers &amp; ingredients
            </h1>
            <p className="workspace-topbar-subtitle">
              Manage your kitchen ingredients and suppliers in one place.
            </p>
          </div>
        </header>
        <main id="inventory-main" className="inventory-main">
          <div className="inventory-intro">
            <div />
            <button
              className="inventory-primary"
              type="button"
              disabled={role !== "owner"}
              onClick={() =>
                openModal({
                  kind: tab === "ingredients" ? "ingredient" : "supplier",
                })
              }
            >
              <Plus size={17} />{" "}
              {tab === "ingredients" ? "Add Ingredient" : "Add Supplier"}
            </button>
          </div>
          {role === "owner" &&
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
                You can view and search ingredients and suppliers. Only the
                company owner can add, edit, or delete them.
              </span>
            </div>
          )}

          <div
            className="inventory-tabs"
            role="tablist"
            aria-label="Inventory setup sections"
          >
            <button
              id="ingredients-tab"
              type="button"
              role="tab"
              aria-selected={tab === "ingredients"}
              aria-controls="ingredients-panel"
              tabIndex={tab === "ingredients" ? 0 : -1}
              className={tab === "ingredients" ? "inventory-tab-active" : ""}
              onClick={() => switchTab("ingredients")}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                  switchTab("suppliers");
                  document.getElementById("suppliers-tab")?.focus();
                }
              }}
            >
              Ingredients <strong>{ingredients.length}</strong>
            </button>
            <button
              id="suppliers-tab"
              type="button"
              role="tab"
              aria-selected={tab === "suppliers"}
              aria-controls="suppliers-panel"
              tabIndex={tab === "suppliers" ? 0 : -1}
              className={tab === "suppliers" ? "inventory-tab-active" : ""}
              onClick={() => switchTab("suppliers")}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                  switchTab("ingredients");
                  document.getElementById("ingredients-tab")?.focus();
                }
              }}
            >
              Suppliers <strong>{suppliers.length}</strong>
            </button>
          </div>

          {tab === "ingredients" ? (
            <section
              id="ingredients-panel"
              data-enter="left"
              role="tabpanel"
              aria-labelledby="ingredients-tab"
              className="inventory-panel"
            >
              <div className="inventory-table-card">
                <div className="inventory-tools">
                  <h2 className="inventory-list-title">
                    Ingredient Management
                  </h2>
                  <div
                    className="inventory-filter-dropdown"
                    ref={stockFilterWrapRef}
                  >
                    <button
                      ref={stockFilterTriggerRef}
                      type="button"
                      className="inventory-filter-trigger"
                      aria-expanded={stockFilterOpen}
                      aria-controls="ingredient-stock-filter-stack"
                      aria-label={
                        stockFilter !== "all" ? "Filters (1 active)" : "Filters"
                      }
                      data-active={stockFilter !== "all" || undefined}
                      onClick={() => setStockFilterOpen((open) => !open)}
                    >
                      <SlidersHorizontal size={15} aria-hidden="true" />
                      <span>
                        {stockFilter === "low"
                          ? "Low stock"
                          : stockFilter === "in"
                            ? "In stock"
                            : "Filters"}
                      </span>
                      {stockFilter !== "all" && (
                        <span className="inventory-filter-active-badge">1</span>
                      )}
                      <ChevronDown
                        size={15}
                        className="inventory-filter-chevron"
                        aria-hidden="true"
                      />
                    </button>
                    {stockFilterOpen && (
                      <div
                        id="ingredient-stock-filter-stack"
                        className="inventory-filter-stack"
                        role="region"
                        aria-label="Filter ingredients by stock status"
                      >
                        <div className="inventory-filter-card">
                          <p className="inventory-filter-card-title">
                            Stock status
                          </p>
                          <div
                            className="inventory-chips"
                            role="group"
                            aria-label="Stock status"
                          >
                            {(
                              [
                                ["all", "All", ingredients.length],
                                ["low", "Low stock", lowStockCount],
                                [
                                  "in",
                                  "In stock",
                                  ingredients.length - lowStockCount,
                                ],
                              ] as const
                            ).map(([value, label, total]) => (
                              <button
                                key={value}
                                type="button"
                                className="inventory-chip"
                                data-tone={value}
                                data-empty={total === 0 || undefined}
                                aria-pressed={stockFilter === value}
                                onClick={() => {
                                  if (value === stockFilter) return;
                                  setStockFilter(value);
                                  setPage(1);
                                }}
                              >
                                {label} <strong>{total}</strong>
                              </button>
                            ))}
                          </div>
                        </div>
                        {stockFilter !== "all" && (
                          <div className="inventory-filter-card inventory-filter-card-footer">
                            <span>1 filter active</span>
                            <button
                              type="button"
                              className="inventory-filter-reset"
                              onClick={() => {
                                setStockFilter("all");
                                setPage(1);
                              }}
                            >
                              Reset
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="inventory-search">
                    <Search size={16} />
                    <input
                      aria-label="Search ingredients"
                      placeholder="Search ingredients or suppliers..."
                      value={search}
                      onChange={(event) => {
                        setSearch(event.target.value);
                        setPage(1);
                      }}
                    />
                  </div>
                </div>
                <div className="inventory-table-scroll">
                  <table className="inventory-list">
                    <thead>
                      <tr>
                        <th scope="col">Ingredient</th>
                        <th scope="col">Stock</th>
                        <th scope="col">Status</th>
                        <th scope="col">
                          <span className="inventory-sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredIngredients
                        .slice(start, start + pageSize)
                        .map((ingredient) => {
                          const unit = formatUnitDisplay(ingredient.unit);
                          const level =
                            ingredient.currentStock <= 0
                              ? "out"
                              : ingredient.currentStock <=
                                  ingredient.minimumStock
                                ? "low"
                                : "in";
                          // The bar is full at twice the minimum level.
                          const fill = Math.min(
                            1,
                            ingredient.currentStock /
                              Math.max(ingredient.minimumStock * 2, 1e-9),
                          );
                          return (
                            <tr
                              key={ingredient.id}
                              style={{
                                viewTransitionName: `ingredient-${ingredient.id.replace(/[^\w-]/g, "-")}`,
                              }}
                              data-level={level}
                              ref={
                                page === null &&
                                ingredient.id === focusedIngredientId
                                  ? focusIngredient
                                  : undefined
                              }
                              tabIndex={
                                ingredient.id === focusedIngredientId
                                  ? -1
                                  : undefined
                              }
                            >
                              <td className="inventory-name-cell">
                                <strong>{ingredient.name}</strong>
                                <small>
                                  {supplierNames.get(ingredient.supplierId) ??
                                    "No supplier"}{" "}
                                  · {ingredient.unitAmount} {unit} unit
                                </small>
                              </td>
                              <td className="inventory-stock-cell">
                                <span className="inventory-stock-figures">
                                  <strong>
                                    {ingredient.currentStock} {unit}
                                  </strong>{" "}
                                  <span>
                                    of {ingredient.minimumStock} {unit} min
                                  </span>
                                </span>
                                <span
                                  className="inventory-stock-bar"
                                  aria-hidden="true"
                                >
                                  <span style={{ width: `${fill * 100}%` }} />
                                </span>
                              </td>
                              <td>
                                {renderStockBadge(
                                  ingredient.currentStock,
                                  ingredient.minimumStock,
                                )}
                              </td>
                              <td>
                                <div className="inventory-actions">
                                  <button
                                    type="button"
                                    disabled={role !== "owner"}
                                    onClick={() =>
                                      openModal({
                                        kind: "ingredient",
                                        item: ingredient,
                                      })
                                    }
                                    aria-label={`Edit ${ingredient.name}`}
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
                                        kind: "deleteIngredient",
                                        item: ingredient,
                                      })
                                    }
                                    aria-label={`Delete ${ingredient.name}`}
                                    title="Delete"
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
                {filteredIngredients.length === 0 && (
                  <div className="inventory-empty">
                    <span>
                      <PackagePlus size={27} strokeWidth={1.4} />
                    </span>
                    <h3>
                      {ingredients.length
                        ? "No ingredients match your search"
                        : "Your ingredients start here"}
                    </h3>
                    <p>
                      {ingredients.length
                        ? "Try a different search or stock status."
                        : "Add a supplier first, then add an ingredient to start tracking stock."}
                    </p>
                    {!ingredients.length && (
                      <button
                        type="button"
                        onClick={() => switchTab("suppliers")}
                      >
                        Go to Suppliers <ChevronRight size={15} />
                      </button>
                    )}
                  </div>
                )}
                <div className="inventory-pagination">
                  <span>
                    Showing {filteredCount ? start + 1 : 0}–
                    {Math.min(start + pageSize, filteredCount)} of{" "}
                    {filteredCount} ingredients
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

              <details className="recipe-impact-card">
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
              id="suppliers-panel"
              data-enter="right"
              role="tabpanel"
              aria-labelledby="suppliers-tab"
              className="inventory-panel"
            >
              <div className="inventory-table-card">
                <div className="inventory-tools">
                  <h2 className="inventory-list-title">Supplier Management</h2>
                  <div
                    className="inventory-filter-dropdown"
                    ref={supplierFilterWrapRef}
                  >
                    <button
                      ref={supplierFilterTriggerRef}
                      type="button"
                      className="inventory-filter-trigger"
                      aria-expanded={supplierFilterOpen}
                      aria-controls="supplier-usage-filter-stack"
                      aria-label={
                        supplierFilter !== "all"
                          ? "Filters (1 active)"
                          : "Filters"
                      }
                      data-active={supplierFilter !== "all" || undefined}
                      onClick={() => setSupplierFilterOpen((open) => !open)}
                    >
                      <SlidersHorizontal size={15} aria-hidden="true" />
                      <span>
                        {supplierFilter === "used"
                          ? "In use"
                          : supplierFilter === "unused"
                            ? "Unused"
                            : "Filters"}
                      </span>
                      {supplierFilter !== "all" && (
                        <span className="inventory-filter-active-badge">1</span>
                      )}
                      <ChevronDown
                        size={15}
                        className="inventory-filter-chevron"
                        aria-hidden="true"
                      />
                    </button>
                    {supplierFilterOpen && (
                      <div
                        id="supplier-usage-filter-stack"
                        className="inventory-filter-stack"
                        role="region"
                        aria-label="Filter suppliers by usage"
                      >
                        <div className="inventory-filter-card">
                          <p className="inventory-filter-card-title">
                            Supplier usage
                          </p>
                          <div
                            className="inventory-chips"
                            role="group"
                            aria-label="Supplier usage"
                          >
                            {(
                              [
                                ["all", "All", suppliers.length],
                                ["used", "In use", usedSuppliers],
                                [
                                  "unused",
                                  "Unused",
                                  suppliers.length - usedSuppliers,
                                ],
                              ] as const
                            ).map(([value, label, total]) => (
                              <button
                                key={value}
                                type="button"
                                className="inventory-chip"
                                data-tone={value}
                                data-empty={total === 0 || undefined}
                                aria-pressed={supplierFilter === value}
                                onClick={() => {
                                  if (value === supplierFilter) return;
                                  setSupplierFilter(value);
                                  setPage(1);
                                }}
                              >
                                {label} <strong>{total}</strong>
                              </button>
                            ))}
                          </div>
                        </div>
                        {supplierFilter !== "all" && (
                          <div className="inventory-filter-card inventory-filter-card-footer">
                            <span>1 filter active</span>
                            <button
                              type="button"
                              className="inventory-filter-reset"
                              onClick={() => {
                                setSupplierFilter("all");
                                setPage(1);
                              }}
                            >
                              Reset
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="inventory-search">
                    <Search size={16} />
                    <input
                      aria-label="Search suppliers"
                      placeholder="Search suppliers or contacts..."
                      value={search}
                      onChange={(event) => {
                        setSearch(event.target.value);
                        setPage(1);
                      }}
                    />
                  </div>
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
                            : "Link an ingredient to a supplier from the Ingredients tab."}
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
                        Add a supplier in the Suppliers tab first.
                      </p>
                    )}
                  </div>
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
                  <p className="inventory-field-help">
                    Stock is updated from deliveries and usage. To add stock,
                    use <Link href="/inventory">Receive stock</Link> and enter
                    the received date and expiry date for each delivery batch.
                  </p>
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
