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
  Utensils,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import WorkspaceSidebar from "@/components/workspace-sidebar";
import { api } from "@/lib/backend/client";
import type { SavedMenu, Workspace } from "@/lib/backend/types";
import { defaultMenuImage } from "@/lib/menu-image";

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
  | { kind: "recipe"; item?: SavedMenu }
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
type RecipeValues = {
  name: string;
  category: SavedMenu["category"];
  price: string;
  rows: { ingredientId: string; quantity: string }[];
};
type FieldErrors<T extends string> = Partial<Record<T, string>>;

const pageSize = 8;
const units = ["kg", "g", "litre", "ml", "pcs", "pack"] as const;
const categories: SavedMenu["category"][] = [
  "Main Course",
  "Snacks",
  "Drinks",
  "Dessert",
];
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
const emptyRecipe: RecipeValues = {
  name: "",
  category: "Main Course",
  price: "12.00",
  rows: [{ ingredientId: "", quantity: "1" }],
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

export default function IngredientSetup() {
  const [tab, setTab] = useState<Tab>("ingredients");
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [menu, setMenu] = useState<SavedMenu[]>([]);
  const [servingsByDish, setServingsByDish] = useState<Record<string, number>>(
    {},
  );
  const [deducting, setDeducting] = useState(false);
  const [seedingRecipes, setSeedingRecipes] = useState(false);
  const [role, setRole] = useState<Workspace["role"] | null>(null);
  const [search, setSearch] = useState("");
  const [stockFilter, setStockFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<Modal | null>(null);
  const [ingredientValues, setIngredientValues] = useState(emptyIngredient);
  const [supplierValues, setSupplierValues] = useState(emptySupplier);
  const [recipeValues, setRecipeValues] = useState(emptyRecipe);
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
    setIngredients(data.ingredients ?? []);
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
    if (next.kind === "recipe") {
      setRecipeValues(
        next.item
          ? {
              name: next.item.name,
              category: next.item.category,
              price: (next.item.price_cents / 100).toFixed(2),
              rows: next.item.recipes.length
                ? next.item.recipes.map((r) => ({
                    ingredientId: r.ingredientId,
                    quantity: String(r.quantity),
                  }))
                : [{ ingredientId: ingredients[0]?.id ?? "", quantity: "1" }],
            }
          : {
              ...emptyRecipe,
              rows: [{ ingredientId: ingredients[0]?.id ?? "", quantity: "1" }],
            },
      );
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

  async function submitRecipe(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current || modal?.kind !== "recipe") return;
    if (!recipeValues.name.trim()) {
      setModalError("Enter a dish name.");
      return;
    }
    const validRows = recipeValues.rows.filter(
      (r) =>
        r.ingredientId &&
        Number.isFinite(Number(r.quantity)) &&
        Number(r.quantity) > 0,
    );
    if (validRows.length === 0) {
      setModalError(
        "Select at least one ingredient with a quantity greater than 0.",
      );
      return;
    }
    submittingRef.current = true;
    try {
      await api("menu", {
        id: modal.item?.id,
        name: recipeValues.name.trim(),
        description: modal.item?.description ?? "",
        category: recipeValues.category,
        priceCents: Math.max(
          0,
          Math.round(Number(recipeValues.price || 0) * 100),
        ),
        available: modal.item?.available ?? true,
        image: modal.item?.image || defaultMenuImage,
        recipes: validRows.map((r) => ({
          ingredientId: r.ingredientId,
          quantity: Number(r.quantity),
        })),
      });
      await refreshRecords();
      setModal(null);
      showNotification("Dish recipe saved.");
    } catch (error) {
      setModalError(
        error instanceof Error ? error.message : "Could not save recipe.",
      );
    } finally {
      submittingRef.current = false;
    }
  }

  async function loadStarterKitchenRecipes() {
    if (seedingRecipes || role !== "owner") return;
    setSeedingRecipes(true);
    try {
      const starterSuppliers = [
        {
          name: "Highland Poultry & Meats",
          contactPerson: "Ahmad Faiz",
          phone: "+60 12-348 9920",
          email: "orders@highlandmeats.my",
          address: "Lot 14, Taman Perindustrian Subang, 47500 Subang Jaya",
        },
        {
          name: "Verde Pantry & Grocer",
          contactPerson: "Melissa Tan",
          phone: "+60 17-882 4105",
          email: "supply@verdepantry.com",
          address: "88 Jalan Maarof, Bangsar, 59000 Kuala Lumpur",
        },
        {
          name: "Artisan Dairy & Deli",
          contactPerson: "Harith Iskandar",
          phone: "+60 19-220 7731",
          email: "trade@artisandairy.my",
          address: "12 Persiaran Surian, Petaling Jaya, 47810 Selangor",
        },
        {
          name: "Ceylon & Citrus Beverage Co.",
          contactPerson: "Priya Nair",
          phone: "+60 16-551 3098",
          email: "hello@ceyloncitrus.my",
          address: "23 Jalan Tun Sambanthan, Brickfields, 50470 Kuala Lumpur",
        },
      ];
      const supIdByName = new Map<string, string>(
        suppliers.map((s) => [s.name.toLowerCase(), s.id]),
      );
      for (const sup of starterSuppliers) {
        if (!supIdByName.has(sup.name.toLowerCase())) {
          const res = await api<{ id: string }>("suppliers", sup);
          supIdByName.set(sup.name.toLowerCase(), res.id);
        }
      }
      const starterIngredients: {
        name: string;
        unitAmount: number;
        unit: Ingredient["unit"];
        minimumStock: number;
        currentStock: number;
        supplierName: string;
      }[] = [
        {
          name: "Boneless Chicken Thigh",
          unitAmount: 220,
          unit: "g",
          minimumStock: 600,
          currentStock: 620,
          supplierName: "Highland Poultry & Meats",
        },
        {
          name: "Black Pepper Sauce",
          unitAmount: 45,
          unit: "ml",
          minimumStock: 250,
          currentStock: 950,
          supplierName: "Verde Pantry & Grocer",
        },
        {
          name: "Potato Shoestring",
          unitAmount: 120,
          unit: "g",
          minimumStock: 800,
          currentStock: 3000,
          supplierName: "Verde Pantry & Grocer",
        },
        {
          name: "Culinary Oil",
          unitAmount: 15,
          unit: "ml",
          minimumStock: 400,
          currentStock: 1800,
          supplierName: "Verde Pantry & Grocer",
        },
        {
          name: "Durum Spaghetti",
          unitAmount: 140,
          unit: "g",
          minimumStock: 500,
          currentStock: 2100,
          supplierName: "Verde Pantry & Grocer",
        },
        {
          name: "Culinary Cream",
          unitAmount: 95,
          unit: "ml",
          minimumStock: 350,
          currentStock: 1200,
          supplierName: "Artisan Dairy & Deli",
        },
        {
          name: "Smoked Beef Bacon",
          unitAmount: 60,
          unit: "g",
          minimumStock: 200,
          currentStock: 180,
          supplierName: "Highland Poultry & Meats",
        },
        {
          name: "Grated Parmesan",
          unitAmount: 20,
          unit: "g",
          minimumStock: 100,
          currentStock: 450,
          supplierName: "Artisan Dairy & Deli",
        },
        {
          name: "Ceylon Tea Leaves",
          unitAmount: 12,
          unit: "g",
          minimumStock: 100,
          currentStock: 500,
          supplierName: "Ceylon & Citrus Beverage Co.",
        },
        {
          name: "Fresh Lemon",
          unitAmount: 1,
          unit: "pcs",
          minimumStock: 10,
          currentStock: 32,
          supplierName: "Ceylon & Citrus Beverage Co.",
        },
        {
          name: "Cane Sugar Syrup",
          unitAmount: 30,
          unit: "ml",
          minimumStock: 250,
          currentStock: 1100,
          supplierName: "Ceylon & Citrus Beverage Co.",
        },
        {
          name: "Dark Chocolate",
          unitAmount: 85,
          unit: "g",
          minimumStock: 200,
          currentStock: 400,
          supplierName: "Artisan Dairy & Deli",
        },
      ];
      const ingIdByName = new Map<string, string>(
        ingredients.map((i) => [i.name.toLowerCase(), i.id]),
      );
      for (const ing of starterIngredients) {
        if (!ingIdByName.has(ing.name.toLowerCase())) {
          const supplierId =
            supIdByName.get(ing.supplierName.toLowerCase()) ??
            Array.from(supIdByName.values())[0];
          const res = await api<{ id: string }>("ingredients", {
            name: ing.name,
            unitAmount: ing.unitAmount,
            unit: ing.unit,
            minimumStock: ing.minimumStock,
            currentStock: ing.currentStock,
            supplierId,
          });
          ingIdByName.set(ing.name.toLowerCase(), res.id);
        }
      }
      const starterDishes: {
        name: string;
        category: SavedMenu["category"];
        priceCents: number;
        items: { name: string; quantity: number }[];
      }[] = [
        {
          name: "Chicken Chop",
          category: "Main Course",
          priceCents: 1890,
          items: [
            { name: "Boneless Chicken Thigh", quantity: 220 },
            { name: "Black Pepper Sauce", quantity: 45 },
            { name: "Potato Shoestring", quantity: 120 },
            { name: "Culinary Oil", quantity: 15 },
          ],
        },
        {
          name: "Spaghetti Carbonara",
          category: "Main Course",
          priceCents: 1690,
          items: [
            { name: "Durum Spaghetti", quantity: 140 },
            { name: "Culinary Cream", quantity: 95 },
            { name: "Smoked Beef Bacon", quantity: 60 },
            { name: "Grated Parmesan", quantity: 20 },
          ],
        },
        {
          name: "Iced Lemon Tea",
          category: "Drinks",
          priceCents: 650,
          items: [
            { name: "Ceylon Tea Leaves", quantity: 12 },
            { name: "Fresh Lemon", quantity: 1 },
            { name: "Cane Sugar Syrup", quantity: 30 },
          ],
        },
        {
          name: "Golden Fries",
          category: "Snacks",
          priceCents: 890,
          items: [
            { name: "Potato Shoestring", quantity: 180 },
            { name: "Culinary Oil", quantity: 25 },
          ],
        },
        {
          name: "Chocolate Brownie",
          category: "Dessert",
          priceCents: 1190,
          items: [{ name: "Dark Chocolate", quantity: 85 }],
        },
      ];
      for (const dish of starterDishes) {
        const recipes = dish.items
          .map((item) => ({
            ingredientId: ingIdByName.get(item.name.toLowerCase()) ?? "",
            quantity: item.quantity,
          }))
          .filter((r) => r.ingredientId);
        if (recipes.length > 0) {
          await api("menu", {
            name: dish.name,
            description: "",
            category: dish.category,
            priceCents: dish.priceCents,
            available: true,
            image: defaultMenuImage,
            recipes,
          });
        }
      }
      await refreshRecords();
      showNotification("Starter kitchen recipes and ingredients saved.");
    } catch (error) {
      showNotification(
        error instanceof Error
          ? error.message
          : "Could not load starter recipes.",
        true,
      );
    } finally {
      setSeedingRecipes(false);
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
        `${req.quantity}${ing.unit} × ${servings} (${dish.name})`,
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
        `Insufficient stock for ${shortage.name} (needs ${shortage.totalRequired} ${shortage.unit}, available ${shortage.currentStock} ${shortage.unit}).`,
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
                : "Records are saved to your company workspace. Recipe deductions below automatically update your live ingredient stock levels."}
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
                          return (
                            <tr key={ingredient.id}>
                              <td className="inventory-name-cell">
                                <strong>{ingredient.name}</strong>
                              </td>
                              <td>
                                {ingredient.unitAmount} {ingredient.unit}
                              </td>
                              <td>
                                {ingredient.minimumStock} {ingredient.unit}
                              </td>
                              <td>
                                <strong>
                                  {ingredient.currentStock} {ingredient.unit}
                                </strong>
                              </td>
                              <td>
                                {renderStockBadge(
                                  ingredient.currentStock,
                                  ingredient.minimumStock,
                                )}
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

              <div className="recipe-impact-card">
                <div className="recipe-impact-top">
                  <div>
                    <h3>Order Recipe &amp; Stock Impact</h3>
                    <p>
                      Adjust dish servings below to preview required recipe
                      quantities and deduct directly from your ingredient stock.
                    </p>
                  </div>
                  <div className="recipe-impact-top-actions">
                    <span className="inventory-topbar-label">
                      {activeDishesCount} dish
                      {activeDishesCount === 1 ? "" : "es"} ·{" "}
                      {totalServingsCount} serving
                      {totalServingsCount === 1 ? "" : "s"} selected
                    </span>
                    {role === "owner" && (
                      <button
                        type="button"
                        className="inventory-secondary"
                        disabled={!ingredients.length}
                        onClick={() => openModal({ kind: "recipe" })}
                      >
                        <Plus size={15} /> Add Dish Recipe
                      </button>
                    )}
                  </div>
                </div>

                <div className="recipe-impact-body">
                  <div>
                    <div className="recipe-sub-header">
                      <span className="recipe-sub-label">
                        Ordered Menu Items &amp; Servings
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
                                <strong>{servings}</strong>
                                <button
                                  type="button"
                                  className="stepper-btn"
                                  disabled={deducting}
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
                          Add a dish recipe using your ingredients or load the
                          starter kitchen recipes to preview and deduct stock.
                        </p>
                        {role === "owner" && (
                          <div
                            className="recipe-impact-actions"
                            style={{ marginTop: 14 }}
                          >
                            {ingredients.length > 0 && (
                              <button
                                type="button"
                                className="inventory-secondary"
                                onClick={() => openModal({ kind: "recipe" })}
                              >
                                <Plus size={15} /> Add Dish Recipe
                              </button>
                            )}
                            <button
                              type="button"
                              className="inventory-primary"
                              disabled={seedingRecipes}
                              onClick={() => void loadStarterKitchenRecipes()}
                            >
                              {seedingRecipes
                                ? "Loading Recipes…"
                                : "Load Starter Kitchen Recipes"}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <span className="recipe-sub-label">
                      Ingredient Deduction Summary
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
                            <th scope="col">Recipe × Servings</th>
                            <th scope="col">Current Stock</th>
                            <th scope="col">Deduction</th>
                            <th scope="col">Remaining Stock</th>
                            <th scope="col">Projected Status</th>
                            <th scope="col">Supplier</th>
                          </tr>
                        </thead>
                        <tbody id="impactTableBody">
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
                                  {row.currentStock} {row.unit}
                                </td>
                                <td>
                                  <span className="deduction-pill">
                                    −{row.totalRequired} {row.unit}
                                  </span>
                                </td>
                                <td>
                                  <strong>
                                    {projected} {row.unit}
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
                  <span className="recipe-impact-note" id="impactSummaryNote">
                    {impactRows.length === 0 ? (
                      "No dish servings selected."
                    ) : shortage ? (
                      <span style={{ color: "#af5847", fontWeight: 600 }}>
                        Insufficient stock for {shortage.name} (short by{" "}
                        {Number(
                          (
                            shortage.totalRequired - shortage.currentStock
                          ).toFixed(4),
                        )}{" "}
                        {shortage.unit}).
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
                      Reset Servings
                    </button>
                    <button
                      type="button"
                      className="inventory-primary"
                      id="confirmDeductBtn"
                      disabled={impactRows.length === 0 || deducting}
                      onClick={() => void executeRecipeDeduction()}
                    >
                      {deducting ? "Deducting…" : "Confirm & Deduct Stock"}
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
                ) : modal.kind === "recipe" ? (
                  <Utensils size={21} />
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
                      : modal.kind === "recipe"
                        ? `${modal.item ? "Edit" : "Add"} Dish Recipe`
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
                      ? "Update this ingredient's details and stock. Its measurement is fixed to preserve existing stock and recipe quantities."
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
            {modal.kind === "recipe" && (
              <form onSubmit={submitRecipe} noValidate>
                <div className="inventory-dialog-content">
                  <p className="inventory-dialog-description">
                    Define a menu dish and the ingredient quantities used per
                    serving.
                  </p>
                  <div className="inventory-field">
                    <label htmlFor="recipe-name">
                      Dish Name <span aria-hidden="true">*</span>
                    </label>
                    <input
                      id="recipe-name"
                      type="text"
                      value={recipeValues.name}
                      onChange={(e) => {
                        setRecipeValues((prev) => ({
                          ...prev,
                          name: e.target.value,
                        }));
                        setModalError("");
                      }}
                      placeholder="e.g. Chicken Chop"
                      maxLength={120}
                    />
                  </div>
                  <div className="inventory-field-grid">
                    <div className="inventory-field">
                      <label htmlFor="recipe-category">Category</label>
                      <select
                        id="recipe-category"
                        value={recipeValues.category}
                        onChange={(e) =>
                          setRecipeValues((prev) => ({
                            ...prev,
                            category: e.target.value as SavedMenu["category"],
                          }))
                        }
                      >
                        {categories.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="inventory-field">
                      <label htmlFor="recipe-price">Price (MYR)</label>
                      <input
                        id="recipe-price"
                        type="number"
                        min="0"
                        step="0.01"
                        value={recipeValues.price}
                        onChange={(e) =>
                          setRecipeValues((prev) => ({
                            ...prev,
                            price: e.target.value,
                          }))
                        }
                      />
                    </div>
                  </div>
                  <div className="inventory-field">
                    <p className="inventory-field-title">
                      Ingredients per Serving <span aria-hidden="true">*</span>
                    </p>
                    <div className="recipe-modal-rows">
                      {recipeValues.rows.map((row, idx) => (
                        <div className="recipe-modal-row" key={idx}>
                          <select
                            aria-label={`Recipe ingredient ${idx + 1}`}
                            value={row.ingredientId}
                            onChange={(e) => {
                              const val = e.target.value;
                              setRecipeValues((prev) => ({
                                ...prev,
                                rows: prev.rows.map((r, i) =>
                                  i === idx ? { ...r, ingredientId: val } : r,
                                ),
                              }));
                              setModalError("");
                            }}
                          >
                            <option value="">Select ingredient</option>
                            {ingredients.map((ing) => (
                              <option key={ing.id} value={ing.id}>
                                {ing.name} ({ing.unit})
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            min="0.0001"
                            step="any"
                            aria-label={`Quantity for ingredient ${idx + 1}`}
                            placeholder="Qty"
                            value={row.quantity}
                            onChange={(e) => {
                              const val = e.target.value;
                              setRecipeValues((prev) => ({
                                ...prev,
                                rows: prev.rows.map((r, i) =>
                                  i === idx ? { ...r, quantity: val } : r,
                                ),
                              }));
                              setModalError("");
                            }}
                          />
                          {recipeValues.rows.length > 1 && (
                            <button
                              type="button"
                              className="inventory-secondary"
                              onClick={() =>
                                setRecipeValues((prev) => ({
                                  ...prev,
                                  rows: prev.rows.filter((_, i) => i !== idx),
                                }))
                              }
                              aria-label={`Remove ingredient ${idx + 1}`}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="inventory-secondary"
                      style={{ marginTop: 10 }}
                      onClick={() =>
                        setRecipeValues((prev) => ({
                          ...prev,
                          rows: [
                            ...prev.rows,
                            {
                              ingredientId: ingredients[0]?.id ?? "",
                              quantity: "1",
                            },
                          ],
                        }))
                      }
                    >
                      <Plus size={14} /> Add Recipe Ingredient
                    </button>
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
                    {modal.item ? "Save Changes" : "Save Dish Recipe"}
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
