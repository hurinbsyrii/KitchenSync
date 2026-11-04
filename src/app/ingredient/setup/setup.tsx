"use client";

import {
  Boxes,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Coffee,
  Info,
  PackagePlus,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import WorkspaceSidebar from "@/components/workspace-sidebar";
import { api } from "@/lib/backend/client";
import type { Workspace } from "@/lib/backend/types";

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
  unit: "kg" | "g" | "litre" | "ml" | "pcs" | "pack";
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
const units = ["kg", "g", "litre", "ml", "pcs", "pack"] as const;
const emptyIngredient: IngredientValues = {
  name: "",
  unitAmount: "",
  unit: "",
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

export default function IngredientSetup() {
  const [tab, setTab] = useState<Tab>("ingredients");
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [role, setRole] = useState<Workspace["role"] | null>(null);
  const [search, setSearch] = useState("");
  const [stockFilter, setStockFilter] = useState("all");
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
  const dialogRef = useRef<HTMLDialogElement>(null);
  const submittingRef = useRef(false);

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

  async function refreshRecords() {
    const data = await api<Workspace>("workspace");
    setIngredients(data.ingredients);
    setSuppliers(data.suppliers);
    setRole(data.role);
  }
  useEffect(() => {
    let active = true;
    void api<Workspace>("workspace")
      .then((data) => {
        if (active) {
          setIngredients(data.ingredients);
          setSuppliers(data.suppliers);
          setRole(data.role);
        }
      })
      .catch((error) => {
        if (active) setToast(error.message);
      });
    return () => {
      active = false;
    };
  }, []);

  function switchTab(next: Tab) {
    setTab(next);
    setSearch("");
    setStockFilter("all");
    setPage(1);
  }

  function openModal(next: Modal) {
    if (role !== "owner") return;
    setModalError("");
    setIngredientErrors({});
    setSupplierErrors({});
    if (next.kind === "ingredient") {
      setIngredientValues(
        next.item
          ? {
              name: next.item.name,
              unitAmount: String(next.item.unitAmount),
              unit: next.item.unit,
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
    setIngredientValues((current) => ({ ...current, [field]: value }));
    setIngredientErrors((current) => ({ ...current, [field]: undefined }));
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
    if (!units.includes(ingredientValues.unit as Ingredient["unit"]))
      errors.unit = "Select a unit of measurement.";
    if (!validStock(ingredientValues.minimumStock))
      errors.minimumStock = "Enter a valid non-negative number.";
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
    const ingredient: Ingredient = {
      id: modal.item?.id ?? crypto.randomUUID(),
      name: ingredientValues.name.trim(),
      unitAmount: Number(ingredientValues.unitAmount),
      unit: ingredientValues.unit as Ingredient["unit"],
      minimumStock: Number(ingredientValues.minimumStock),
      currentStock: Number(ingredientValues.currentStock || 0),
      supplierId: ingredientValues.supplierId,
    };
    try {
      await api("ingredients", ingredient);
      await refreshRecords();
      setModal(null);
      setToast("Ingredient saved.");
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
      setToast("Supplier saved.");
    } catch (error) {
      setModalError(error instanceof Error ? error.message : "Could not save.");
    } finally {
      submittingRef.current = false;
    }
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
      setToast("Record deleted.");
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
    .sort((a, b) => a.name.localeCompare(b.name));
  const filteredSuppliers = suppliers
    .filter((supplier) =>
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
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * pageSize;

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
          <span>
            Workspace <ChevronRight size={13} /> Ingredient{" "}
            <ChevronRight size={13} /> <strong>Setup</strong>
          </span>
          <span className="inventory-topbar-label">
            <ClipboardList size={15} /> Ingredient setup
          </span>
        </header>
        <main id="inventory-main" className="inventory-main">
          <div className="inventory-intro">
            <div>
              <p className="inventory-eyebrow">YOUR KITCHEN, ORGANIZED</p>
              <h1>
                Ingredient &amp; supplier <em>setup.</em>
              </h1>
              <p>Manage your kitchen ingredients and suppliers in one place.</p>
            </div>
            <div className="inventory-intro-icon">
              <Boxes size={29} strokeWidth={1.4} />
            </div>
          </div>
          <div className="inventory-storage-note">
            <Info size={17} />
            <span>
              {role === "employee"
                ? "You can view and search ingredients and suppliers. Only the company owner can add, edit, or delete them."
                : "Records are saved to your company workspace. For existing ingredients, change stock using receipts or waste records; keep measurements unchanged."}
            </span>
          </div>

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
              <Boxes size={17} /> Ingredients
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
              <Truck size={17} /> Suppliers
            </button>
          </div>

          {tab === "ingredients" ? (
            <section
              id="ingredients-panel"
              role="tabpanel"
              aria-labelledby="ingredients-tab"
              className="inventory-panel"
            >
              <div className="inventory-section-heading">
                <div>
                  <span className="inventory-section-kicker">
                    INVENTORY / INGREDIENTS
                  </span>
                  <h2>Ingredient Management</h2>
                  <p>Track and manage your kitchen ingredients.</p>
                </div>
                <button
                  className="inventory-primary"
                  type="button"
                  disabled={role !== "owner"}
                  onClick={() => openModal({ kind: "ingredient" })}
                >
                  <Plus size={17} /> Add Ingredient
                </button>
              </div>
              <div className="inventory-stats">
                <div className="inventory-stat">
                  <span className="inventory-stat-icon">
                    <Boxes size={19} />
                  </span>
                  <div>
                    <span>Total ingredients</span>
                    <strong>{ingredients.length}</strong>
                  </div>
                </div>
                <div className="inventory-stat">
                  <span className="inventory-stat-icon inventory-stat-alert">
                    <SlidersHorizontal size={19} />
                  </span>
                  <div>
                    <span>Low stock items</span>
                    <strong>{lowStockCount}</strong>
                  </div>
                </div>
              </div>
              <div className="inventory-table-card">
                <div className="inventory-tools">
                  <div className="inventory-search">
                    <Search size={17} />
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
                  <label className="inventory-filter">
                    <SlidersHorizontal size={16} />
                    <span className="inventory-sr-only">Stock status</span>
                    <select
                      value={stockFilter}
                      onChange={(event) => {
                        setStockFilter(event.target.value);
                        setPage(1);
                      }}
                    >
                      <option value="all">All stock statuses</option>
                      <option value="low">Low Stock</option>
                      <option value="in">In Stock</option>
                    </select>
                  </label>
                </div>
                <div className="inventory-table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Ingredient Name</th>
                        <th scope="col">Unit of Measurement</th>
                        <th scope="col">Minimum Stock Level</th>
                        <th scope="col">Current Stock Level</th>
                        <th scope="col">Stock Status</th>
                        <th scope="col">Supplier Name</th>
                        <th scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredIngredients
                        .slice(start, start + pageSize)
                        .map((ingredient) => {
                          const low =
                            ingredient.currentStock <= ingredient.minimumStock;
                          return (
                            <tr key={ingredient.id}>
                              <td className="inventory-name-cell">
                                <strong>{ingredient.name}</strong>
                              </td>
                              <td>
                                {ingredient.unitAmount} {ingredient.unit}
                              </td>
                              <td>{ingredient.minimumStock}</td>
                              <td>{ingredient.currentStock}</td>
                              <td>
                                <span
                                  className={`inventory-stock-badge ${low ? "inventory-stock-low" : "inventory-stock-in"}`}
                                >
                                  <span />
                                  {low ? "Low Stock" : "In Stock"}
                                </span>
                              </td>
                              <td>
                                {supplierNames.get(ingredient.supplierId) ??
                                  "—"}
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
                                  >
                                    <Pencil size={15} /> Edit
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
                                  >
                                    <Trash2 size={15} /> Delete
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
            </section>
          ) : (
            <section
              id="suppliers-panel"
              role="tabpanel"
              aria-labelledby="suppliers-tab"
              className="inventory-panel"
            >
              <div className="inventory-section-heading">
                <div>
                  <span className="inventory-section-kicker">
                    INVENTORY / SUPPLIERS
                  </span>
                  <h2>Supplier Management</h2>
                  <p>Keep your supplier contacts close to your kitchen.</p>
                </div>
                <button
                  className="inventory-primary"
                  type="button"
                  disabled={role !== "owner"}
                  onClick={() => openModal({ kind: "supplier" })}
                >
                  <Plus size={17} /> Add Supplier
                </button>
              </div>
              <div className="inventory-stats">
                <div className="inventory-stat">
                  <span className="inventory-stat-icon">
                    <Truck size={19} />
                  </span>
                  <div>
                    <span>Total suppliers</span>
                    <strong>{suppliers.length}</strong>
                  </div>
                </div>
              </div>
              <div className="inventory-table-card">
                <div className="inventory-tools">
                  <div className="inventory-search">
                    <Search size={17} />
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
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Supplier Name</th>
                        <th scope="col">Contact Person</th>
                        <th scope="col">Phone Number</th>
                        <th scope="col">Email Address</th>
                        <th scope="col">Business Address</th>
                        <th scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredSuppliers
                        .slice(start, start + pageSize)
                        .map((supplier) => (
                          <tr key={supplier.id}>
                            <td className="inventory-name-cell">
                              <strong>{supplier.name}</strong>
                            </td>
                            <td>{supplier.contactPerson}</td>
                            <td>{supplier.phone}</td>
                            <td>
                              <a href={`mailto:${supplier.email}`}>
                                {supplier.email}
                              </a>
                            </td>
                            <td className="inventory-address-cell">
                              {supplier.address}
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
                                >
                                  <Pencil size={15} /> Edit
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
                                >
                                  <Trash2 size={15} /> Delete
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
                      {suppliers.length
                        ? "No suppliers match your search"
                        : "Build your supplier list"}
                    </h3>
                    <p>
                      {suppliers.length
                        ? "Try a different name or contact."
                        : "Add a supplier to make them available for your ingredients."}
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
                <span className="inventory-section-kicker">
                  INVENTORY SETUP
                </span>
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
                    Add the details your kitchen needs to monitor stock.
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
                    <div className="inventory-unit-controls">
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
                          onChange={(event) =>
                            updateIngredient("unitAmount", event.target.value)
                          }
                          aria-invalid={!!ingredientErrors.unitAmount}
                          aria-describedby={
                            ingredientErrors.unitAmount
                              ? "inventory-unitAmount-error"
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
                          onChange={(event) =>
                            updateIngredient("unit", event.target.value)
                          }
                          aria-invalid={!!ingredientErrors.unit}
                          aria-describedby={
                            ingredientErrors.unit
                              ? "inventory-unit-error"
                              : undefined
                          }
                        >
                          <option value="">Select unit</option>
                          {units.map((unit) => (
                            <option key={unit} value={unit}>
                              {unit}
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
                    </div>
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
                        min: "0",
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
                      },
                    )}
                  </div>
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
                      ? "Are you sure you want to delete this ingredient? This action cannot be undone."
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
        <div className="inventory-toast" role="status">
          <span>
            <Check size={17} />
          </span>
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
