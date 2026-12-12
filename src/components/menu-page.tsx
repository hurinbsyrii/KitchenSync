"use client";
import { LoadingIndicator } from "@/components/loading-indicator";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  CircleCheck,
  CookingPot,
  ImagePlus,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Utensils,
  X,
} from "lucide-react";
import {
  defaultMenuImage,
  menuImageTypes,
  prepareMenuImage,
} from "@/lib/menu-image";
import { api } from "@/lib/backend/client";
import {
  menuIngredientCapacity,
  menuSalesLimitError,
} from "@/lib/menu-quantity";
import { calculateMenuPricing, evaluateMenuPrice } from "@/lib/menu-pricing";
import {
  convertRecipeQuantityToStock,
  convertStockQuantityToRecipe,
  isPcsConversionNeeded,
  loadIngredientPcsRate,
  loadMenuRecipeUnits,
  recipeUnitOptions,
  saveMenuRecipeUnits,
  stockUnitForIngredient,
} from "@/lib/recipe-units";
import type { Workspace, SavedMenu } from "@/lib/backend/types";
import { formatUnitDisplay } from "@/lib/units";
import { formatMoney } from "./customer/catalog";
import ComponentRecipes from "./component-recipes";
import WorkspaceSidebar from "./workspace-sidebar";
import { WorkflowHint } from "./workspace-guide";
import "@/app/employees/new/employee.css";
import "./workspace-dashboard.css";
import "@/components/workspace-modern.css";
import styles from "./menu-page.module.css";

const categories = [
  { name: "All" },
  { name: "Main Course" },
  { name: "Snacks" },
  { name: "Drinks" },
  { name: "Dessert" },
] as const;

const menuViews = [
  { id: "items", label: "Menu items", icon: Utensils },
  { id: "components", label: "Production Recipes", icon: CookingPot },
] as const;

const menuSteps = ["Dish details", "Recipe", "Availability"] as const;
const lastMenuStep = menuSteps.length - 1;
type MenuField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function categoryLabel(name: string) {
  return name === "All" ? "All categories" : name;
}

function MenuFilterDropdown({
  category,
  onCategoryChange,
  categoryCounts,
  availability,
  onAvailabilityChange,
  margin,
  onMarginChange,
  hasMenuItems,
  counts,
}: {
  category: string;
  onCategoryChange: (name: string) => void;
  categoryCounts: Record<string, number>;
  availability: "all" | "available" | "sold-out";
  onAvailabilityChange: (value: "all" | "available" | "sold-out") => void;
  margin: "all" | "review" | "profitable";
  onMarginChange: (value: "all" | "review" | "profitable") => void;
  hasMenuItems: boolean;
  counts: {
    total: number;
    available: number;
    soldOut: number;
    review: number;
    profitable: number;
  };
}) {
  const panelId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const activeCount =
    (category !== "All" ? 1 : 0) +
    (availability !== "all" ? 1 : 0) +
    (margin !== "all" ? 1 : 0);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div className={styles.filterDropdown} ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.categoryTrigger}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={
          activeCount > 0 ? `Filters (${activeCount} active)` : "Filters"
        }
        data-active={activeCount > 0 || undefined}
        onClick={() => setOpen((current) => !current)}
      >
        <SlidersHorizontal size={16} aria-hidden="true" />
        <span>
          {activeCount === 1 && category !== "All" ? category : "Filters"}
        </span>
        {activeCount > 0 && (
          <span className={styles.filterActiveBadge}>{activeCount}</span>
        )}
        <ChevronDown
          className={styles.categoryChevron}
          size={16}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div
          id={panelId}
          className={styles.filterStack}
          role="region"
          aria-label="Menu filters"
        >
          <div className={styles.filterCard}>
            <p className={styles.filterCardTitle}>Category</p>
            <div
              className={styles.filterGroup}
              role="group"
              aria-label="Filter by category"
            >
              {categories.map(({ name }) => (
                <button
                  key={name}
                  type="button"
                  className={styles.filterPill}
                  aria-pressed={category === name}
                  onClick={() => onCategoryChange(name)}
                >
                  <span>{categoryLabel(name)}</span>
                  <span className={styles.filterCount}>
                    {categoryCounts[name] ?? 0}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {hasMenuItems && (
            <>
              <div className={styles.filterCard}>
                <p className={styles.filterCardTitle}>Availability</p>
                <div
                  className={styles.filterGroup}
                  role="group"
                  aria-label="Filter by availability"
                >
                  {(
                    [
                      ["all", "All", counts.total],
                      ["available", "Available", counts.available],
                      ["sold-out", "Sold out", counts.soldOut],
                    ] as const
                  ).map(([value, label, count]) => (
                    <button
                      key={value}
                      type="button"
                      className={styles.filterPill}
                      aria-pressed={availability === value}
                      onClick={() => onAvailabilityChange(value)}
                    >
                      <span>{label}</span>
                      <span className={styles.filterCount}>{count}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className={styles.filterCard}>
                <p className={styles.filterCardTitle}>Profit margin</p>
                <div
                  className={styles.filterGroup}
                  role="group"
                  aria-label="Filter by profit margin"
                >
                  {(
                    [
                      ["all", "All margins", counts.total],
                      ["review", "Needs price review", counts.review],
                      ["profitable", "Profitable", counts.profitable],
                    ] as const
                  ).map(([value, label, count]) => (
                    <button
                      key={value}
                      type="button"
                      className={styles.filterPill}
                      aria-pressed={margin === value}
                      onClick={() => onMarginChange(value)}
                    >
                      <span>{label}</span>
                      <span className={styles.filterCount}>{count}</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {activeCount > 0 && (
            <div className={`${styles.filterCard} ${styles.filterCardFooter}`}>
              <span>
                {activeCount} {activeCount === 1 ? "filter" : "filters"} active
              </span>
              <button
                type="button"
                className={styles.filterResetLink}
                onClick={() => {
                  onCategoryChange("All");
                  onAvailabilityChange("all");
                  onMarginChange("all");
                }}
              >
                Reset
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function quantityInputValue(value: string) {
  if (!/^\d+$/.test(value)) return "1";
  const normalized = value.replace(/^0+(?=\d)/, "");
  return normalized;
}

export default function MenuPage() {
  const views = useSearchParams().getAll("view");
  const showComponentRecipes = views.length === 1 && views[0] === "components";
  const [data, setData] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  const readVersion = useRef(0);
  const reload = useCallback(async () => {
    const version = ++readVersion.current;
    const next = await api<Workspace>("workspace");
    if (version !== readVersion.current) return;
    setData(next);
    setError("");
  }, []);
  function updateSoldOut(itemId: string, soldOut: boolean) {
    // A read started before this save must not overwrite the confirmed change.
    readVersion.current++;
    setData(
      (current) =>
        current && {
          ...current,
          menu: current.menu.map((item) =>
            item.id === itemId ? { ...item, sold_out: soldOut } : item,
          ),
        },
    );
  }
  useEffect(() => {
    let active = true;
    const update = () =>
      void reload().catch((cause: Error) => {
        if (active) setError(cause.message);
      });
    void api<Workspace>("workspace")
      .then((next) => {
        if (active) setData(next);
      })
      .catch((cause) => {
        if (active)
          setError(
            cause instanceof Error ? cause.message : "Could not load menu.",
          );
      });
    const timer = window.setInterval(update, 10000);
    window.addEventListener("focus", update);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, [reload]);
  return (
    <div className="employee-workspace backend-workspace">
      <a className="employee-skip" href="#menu-main">
        Skip to main content
      </a>
      <WorkspaceSidebar active="menu" />
      <div className="employee-body">
        <header className="employee-topbar">
          <div className="workspace-topbar-heading">
            <h1 className="workspace-topbar-title">Menu &amp; recipes</h1>
            {data && (
              <p className="workspace-topbar-subtitle">
                {data.role === "employee"
                  ? "View dishes, update sales limits, and mark items sold out."
                  : "Manage dishes, recipes, and prices for your restaurant."}
              </p>
            )}
          </div>
          {data && (
            <span className="employee-owner-badge">
              <ShieldCheck size={14} aria-hidden="true" />
              {data.company.name || "Kitchen workspace"}
            </span>
          )}
        </header>
        <main
          className={`employee-main backend-main ${styles.main}`}
          id="menu-main"
        >
          {error && (
            <p className="backend-message" role="alert">
              {error}
            </p>
          )}
          {!data ? (
            error ? (
              <button
                onClick={() =>
                  void reload().catch((cause: Error) => setError(cause.message))
                }
              >
                Retry loading menu
              </button>
            ) : (
              <LoadingIndicator />
            )
          ) : (
            <MenuEditor
              data={data}
              reload={reload}
              onSoldOutSaved={updateSoldOut}
              showComponents={showComponentRecipes && data.role === "owner"}
            />
          )}
        </main>
      </div>
    </div>
  );
}
function MenuEditor({
  data,
  reload,
  onSoldOutSaved,
  showComponents,
}: {
  data: Workspace;
  reload: () => Promise<void>;
  onSoldOutSaved: (itemId: string, soldOut: boolean) => void;
  showComponents: boolean;
}) {
  const [editor, setEditor] = useState<SavedMenu | "new" | null>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [availabilityFilter, setAvailabilityFilter] = useState<
    "all" | "available" | "sold-out"
  >("all");
  const [marginFilter, setMarginFilter] = useState<
    "all" | "review" | "profitable"
  >("all");
  const [savingItems, setSavingItems] = useState<Set<string>>(new Set());
  const [toggleMessage, setToggleMessage] = useState<{ text: string } | null>(
    null,
  );
  const [toggleError, setToggleError] = useState("");
  const toggleLocks = useRef(new Set<string>());
  const heading = useRef<HTMLHeadingElement>(null);
  const shouldFocus = useRef(false);
  const selected =
    editor && editor !== "new"
      ? (data.menu.find((item) => item.id === editor.id) ?? editor)
      : null;
  useEffect(() => {
    if (shouldFocus.current) {
      shouldFocus.current = false;
      heading.current?.focus();
    }
  }, [editor]);

  useEffect(() => {
    if (!toggleMessage) return;
    const timer = window.setTimeout(() => setToggleMessage(null), 3000);
    return () => window.clearTimeout(timer);
  }, [toggleMessage]);

  const itemPriceStatus = useMemo(() => {
    const map = new Map<
      string,
      ReturnType<typeof evaluateMenuPrice>["status"]
    >();
    for (const item of data.menu) {
      const pricing = calculateMenuPricing(data, item.recipes, item.category);
      if (!pricing.hasValidRecipe) continue;
      map.set(item.id, evaluateMenuPrice(item.price_cents, pricing).status);
    }
    return map;
  }, [data]);

  function show(next: typeof editor) {
    shouldFocus.current = true;
    setEditor(next);
  }

  async function toggleSoldOut(item: SavedMenu) {
    if (toggleLocks.current.has(item.id)) return;
    toggleLocks.current.add(item.id);
    setSavingItems((current) => new Set(current).add(item.id));
    setToggleMessage(null);
    setToggleError("");
    const itemId = item.id;
    const soldOut = !item.sold_out;
    try {
      await api("menu/sold-out", { itemId, soldOut });
      onSoldOutSaved(itemId, soldOut);
      setToggleMessage({
        text: soldOut
          ? "Temporarily sold out is on"
          : "Temporarily sold out is off",
      });
    } catch (cause) {
      setToggleError(
        cause instanceof Error
          ? cause.message
          : "Could not update availability.",
      );
    } finally {
      toggleLocks.current.delete(item.id);
      setSavingItems((current) => {
        const next = new Set(current);
        next.delete(item.id);
        return next;
      });
    }
  }

  if (editor && !showComponents) {
    return (
      <div className={styles.editor}>
        <button
          type="button"
          className={styles.back}
          onClick={() => show(null)}
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to menu
        </button>
        <h1 ref={heading} tabIndex={-1} className={styles.title}>
          {data.role === "employee"
            ? "Update sales limit"
            : selected
              ? "Edit menu item"
              : "New menu item"}
        </h1>
        {data.role === "owner" ? (
          <MenuForm selected={selected} data={data} reload={reload} />
        ) : (
          <MenuQuantityForm selected={selected} data={data} reload={reload} />
        )}
      </div>
    );
  }

  const menuHeader = (
    <>
      {data.role === "owner" && (
        <nav className={styles.views} aria-label="Menu and recipe views">
          {menuViews.map(({ id, label, icon: Icon }) => {
            const href = `?view=${id}`;
            return (
              <Link
                key={id}
                href={href}
                prefetch={false}
                aria-current={
                  id === (showComponents ? "components" : "items")
                    ? "page"
                    : undefined
                }
                onNavigate={(event) => {
                  event.preventDefault();
                  if (window.location.search !== href || window.location.hash) {
                    window.history.pushState(null, "", href);
                  }
                }}
              >
                <Icon size={17} aria-hidden="true" /> {label}
              </Link>
            );
          })}
        </nav>
      )}
    </>
  );
  if (showComponents) {
    return (
      <>
        {menuHeader}
        <ComponentRecipes data={data} reload={reload} />
      </>
    );
  }

  const query = search.trim().toLowerCase();
  const searchMatches = data.menu.filter((item) =>
    item.name.toLowerCase().includes(query),
  );
  const categoryCounts: Record<string, number> = {
    All: searchMatches.length,
  };
  for (const item of searchMatches) {
    categoryCounts[item.category] = (categoryCounts[item.category] ?? 0) + 1;
  }
  const baseMatches = searchMatches.filter(
    (item) => category === "All" || item.category === category,
  );
  const isItemSoldOut = (item: SavedMenu) => {
    const remaining = item.available_quantity ?? item.remaining_quantity;
    return Boolean(item.sold_out) || remaining === 0;
  };
  const isItemReviewNeeded = (item: SavedMenu) => {
    const status = itemPriceStatus.get(item.id);
    return status === "below-cost" || status === "below-minimum";
  };
  const isItemProfitable = (item: SavedMenu) => {
    const status = itemPriceStatus.get(item.id);
    return status === "profitable" || status === "optimal";
  };
  const availableCount = baseMatches.filter(
    (item) => !isItemSoldOut(item),
  ).length;
  const soldOutCount = baseMatches.length - availableCount;
  const reviewCount = baseMatches.filter(isItemReviewNeeded).length;
  const profitableCount = baseMatches.filter(isItemProfitable).length;
  const filtered = baseMatches
    .filter((item) => {
      if (availabilityFilter === "available" && isItemSoldOut(item)) {
        return false;
      }
      if (availabilityFilter === "sold-out" && !isItemSoldOut(item)) {
        return false;
      }
      if (marginFilter === "review" && !isItemReviewNeeded(item)) {
        return false;
      }
      if (marginFilter === "profitable" && !isItemProfitable(item)) {
        return false;
      }
      return true;
    })
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, "en", {
          numeric: true,
          sensitivity: "base",
        }) || a.id.localeCompare(b.id),
    );
  const hasActiveFilter =
    category !== "All" ||
    search.trim() !== "" ||
    availabilityFilter !== "all" ||
    marginFilter !== "all";
  return (
    <>
      {menuHeader}
      {data.role === "owner" && data.ingredients.length === 0 && (
        <WorkflowHint
          step="BEFORE YOU CREATE A DISH"
          title="Add your ingredients first"
        >
          <p>
            Recipes connect every dish to your stock.{" "}
            <Link href="/ingredient/setup">
              Set up suppliers and ingredients →
            </Link>
          </p>
        </WorkflowHint>
      )}
      <section aria-label="Menu items">
        {toggleMessage &&
          createPortal(
            <div
              className={styles.notification}
              role="status"
              aria-live="polite"
            >
              <CircleCheck size={16} aria-hidden="true" />
              <span>{toggleMessage.text}</span>
              <button
                className={styles.notificationDismiss}
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setToggleMessage(null)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>,
            document.body,
          )}
        {toggleError && (
          <p className="backend-message" role="alert">
            {toggleError}
          </p>
        )}
        <div className={styles.toolbar}>
          <div className={styles.toolbarFilters}>
            <MenuFilterDropdown
              category={category}
              onCategoryChange={setCategory}
              categoryCounts={categoryCounts}
              availability={availabilityFilter}
              onAvailabilityChange={setAvailabilityFilter}
              margin={marginFilter}
              onMarginChange={setMarginFilter}
              hasMenuItems={data.menu.length > 0}
              counts={{
                total: baseMatches.length,
                available: availableCount,
                soldOut: soldOutCount,
                review: reviewCount,
                profitable: profitableCount,
              }}
            />
          </div>
          <div className={styles.searchActions}>
            <label className={styles.search}>
              <Search size={17} aria-hidden="true" />
              <input
                aria-label="Find a dish"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search your menu…"
                type="search"
              />
            </label>
            {data.role === "owner" && (
              <button
                type="button"
                className={styles.primary}
                onClick={() => show("new")}
              >
                <Plus size={16} aria-hidden="true" /> New dish
              </button>
            )}
          </div>
        </div>
        <div className={styles.dishes}>
          {filtered.map((item) => {
            const remaining =
              item.available_quantity ?? item.remaining_quantity;
            return (
              <article
                className={styles.dish}
                key={item.id}
                aria-label={item.name}
                data-menu-item-id={item.id}
                data-sold-out={item.sold_out || remaining === 0}
              >
                <button
                  className={styles.dishDetails}
                  type="button"
                  onClick={() => show(item)}
                >
                  <span className={styles.dishTop}>
                    <Image
                      className={styles.dishPhoto}
                      src={item.image || defaultMenuImage}
                      width={220}
                      height={220}
                      alt=""
                    />
                    <span
                      className={styles.availability}
                      data-available={
                        item.available && !item.sold_out && remaining !== 0
                      }
                    >
                      {!item.available
                        ? "Unavailable"
                        : item.sold_out
                          ? "Temporarily sold out"
                          : remaining === 0
                            ? "Out of stock"
                            : "Available"}
                    </span>
                  </span>
                  <span className={styles.dishBody}>
                    <span className={styles.category}>{item.category}</span>
                    <strong className={styles.dishName}>{item.name}</strong>
                    {item.description && (
                      <span className={styles.description}>
                        {item.description}
                      </span>
                    )}
                    <span className={styles.recipeCount}>
                      {item.recipes.length}{" "}
                      {item.recipes.length === 1 ? "ingredient" : "ingredients"}{" "}
                      per serving
                    </span>
                  </span>
                  <span className={styles.dishBottom}>
                    <span>
                      <strong className={styles.price}>
                        {formatMoney(item.price_cents)}
                      </strong>
                      <small
                        className={styles.quantity}
                        data-stock={
                          remaining === 0
                            ? "empty"
                            : remaining !== null && remaining <= 5
                              ? "low"
                              : undefined
                        }
                      >
                        {remaining === null
                          ? "Quantity not set"
                          : remaining === 0
                            ? "0 remaining"
                            : remaining <= 5
                              ? `Low stock · ${remaining} remaining`
                              : `${remaining} remaining`}
                      </small>
                    </span>
                    <span className={styles.editDish}>
                      <Pencil size={15} aria-hidden="true" />
                      <span>
                        {data.role === "owner" ? "Edit" : "Update limit"}
                      </span>
                    </span>
                  </span>
                </button>
                <div className={styles.soldOutWrap}>
                  <button
                    type="button"
                    role="switch"
                    aria-label={`Temporarily sold out for ${item.name}`}
                    aria-checked={!!item.sold_out}
                    aria-describedby={`sold-out-tip-${item.id}`}
                    className={styles.soldOutToggle}
                    disabled={savingItems.has(item.id)}
                    onClick={() => void toggleSoldOut(item)}
                  >
                    <span>
                      Temporarily sold out —{" "}
                      {savingItems.has(item.id)
                        ? "Saving..."
                        : item.sold_out
                          ? "On"
                          : "Off"}
                    </span>
                    <span className={styles.toggleTrack} aria-hidden="true">
                      <span />
                    </span>
                  </button>
                  <span
                    id={`sold-out-tip-${item.id}`}
                    role="tooltip"
                    className={styles.soldOutTip}
                  >
                    Pauses ordering without changing stock. Turning it off still
                    respects stock limits.
                  </span>
                </div>
              </article>
            );
          })}
        </div>
        {!filtered.length && (
          <div className={styles.empty}>
            <Utensils size={26} aria-hidden="true" />
            <h2>
              {data.menu.length ? "No matching dishes" : "No menu items yet"}
            </h2>
            <p>
              {data.menu.length
                ? "Try another name, category, or filter."
                : data.role === "owner"
                  ? "Choose New dish to add an item and its recipe."
                  : "Dishes appear here when the owner adds them."}
            </p>
            {data.menu.length > 0 && hasActiveFilter && (
              <button
                type="button"
                className={styles.clearFilters}
                onClick={() => {
                  setCategory("All");
                  setSearch("");
                  setAvailabilityFilter("all");
                  setMarginFilter("all");
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        )}
      </section>
    </>
  );
}

function MenuQuantityForm({
  selected,
  data,
  reload,
}: {
  selected: SavedMenu | null;
  data: Workspace;
  reload: () => Promise<void>;
}) {
  const [quantity, setQuantity] = useState(
    String(selected?.remaining_quantity ?? 1),
  );
  const [automatic, setAutomatic] = useState(
    selected?.remaining_quantity == null,
  );
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const capacity = menuIngredientCapacity(
    data,
    selected?.recipes ?? [],
    selected?.id,
  );
  const limitError = menuSalesLimitError(
    data,
    selected?.recipes ?? [],
    automatic ? null : Number(quantity),
  );
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy || limitError) return;
    const value = Number(quantity);
    if (
      !automatic &&
      (!Number.isInteger(value) || value < 0 || value > 1_000_000)
    ) {
      setMessage("Enter a whole-number sales limit from 0 to 1,000,000.");
      return;
    }
    setBusy(true);
    try {
      await api("menu/quantity", {
        itemId: selected.id,
        quantity: automatic ? null : value,
      });
      await reload();
      setMessage("Sales limit updated.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not update quantity.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!selected)
    return (
      <div className={styles.panel}>
        <h2>Sales limit</h2>
        <p>Select a menu item to update its quantity.</p>
      </div>
    );
  return (
    <form
      className={`${styles.form} ${styles.panel} ${styles.quantityForm}`}
      onSubmit={submit}
    >
      <h2>{selected.name}</h2>
      <label>
        <input
          type="checkbox"
          checked={automatic}
          onChange={(event) => setAutomatic(event.target.checked)}
        />{" "}
        Calculate availability from stock automatically
      </label>
      <label>
        Sales limit
        <input
          type="number"
          required
          min="0"
          max={capacity.max}
          step="1"
          inputMode="numeric"
          disabled={automatic}
          aria-invalid={!!limitError}
          value={quantity}
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            if (["-", "+", "e", "E", ".", ","].includes(event.key))
              event.preventDefault();
          }}
          onChange={(event) =>
            setQuantity(quantityInputValue(event.currentTarget.value))
          }
        />
      </label>
      <p
        className={
          capacity.max <= 5 || (!automatic && Number(quantity) > capacity.max)
            ? "menu-ingredient-warning"
            : undefined
        }
      >
        Unexpired raw ingredients and prepared components support up to{" "}
        {capacity.max} portions after pending orders
        {capacity.ingredient ? ` (${capacity.ingredient} is limiting)` : ""}.
      </p>
      {limitError && (
        <p className="menu-ingredient-warning" role="alert">
          {limitError}
        </p>
      )}
      <footer className={styles.formFooter}>
        <p role="status">{message}</p>
        <button
          className={styles.primary}
          type="submit"
          disabled={busy || !!limitError}
        >
          {busy ? "Saving..." : "Update sales limit"}
        </button>
      </footer>
    </form>
  );
}

function MenuForm({
  selected,
  data,
  reload,
}: {
  selected: SavedMenu | null;
  data: Workspace;
  reload: () => Promise<void>;
}) {
  const [step, setStep] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const nextFocus = useRef<MenuField | "heading" | null>(null);
  const ingredientsById = new Map(
    data.ingredients.map((item) => [item.id, item]),
  );
  const [recipes, setRecipes] = useState(() => {
    const savedUnits = loadMenuRecipeUnits(selected?.id);
    return (
      selected?.recipes.map((r) => {
        const ing = ingredientsById.get(r.ingredientId);
        const stockUnit = stockUnitForIngredient(ing);
        const savedPref = savedUnits[r.ingredientId];
        const recipeUnit = savedPref?.recipeUnit || stockUnit;
        const pcsPerStockUnit =
          savedPref?.pcsPerStockUnit || loadIngredientPcsRate(r.ingredientId);
        const displayQty = convertStockQuantityToRecipe(
          r.quantity,
          recipeUnit,
          stockUnit,
          Number(pcsPerStockUnit),
        );
        return {
          ingredientId: r.ingredientId,
          recipeUnit,
          pcsPerStockUnit,
          quantity: Number.isFinite(displayQty)
            ? String(displayQty)
            : String(r.quantity),
        };
      }) ?? [
        {
          ingredientId: "",
          recipeUnit: "",
          pcsPerStockUnit: "",
          quantity: "",
        },
      ]
    );
  });
  const [automatic, setAutomatic] = useState(
    selected?.remaining_quantity == null,
  );
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [id, setId] = useState(selected?.id);
  const [image, setImage] = useState(selected?.image || defaultMenuImage);
  const photoInput = useRef<HTMLInputElement>(null);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [quantity, setQuantity] = useState(
    String(selected?.remaining_quantity ?? 1),
  );
  const [price, setPrice] = useState(
    String((selected?.price_cents || 0) / 100),
  );
  const [dishCategory, setDishCategory] = useState<SavedMenu["category"]>(
    selected?.category ?? "Main Course",
  );
  const parsedRecipes = recipes.map((r) => {
    const ing = ingredientsById.get(r.ingredientId);
    const stockUnit = stockUnitForIngredient(ing);
    const effectiveUnit = r.recipeUnit || stockUnit;
    const stockQty = convertRecipeQuantityToStock(
      Number(r.quantity),
      effectiveUnit,
      stockUnit,
      Number(r.pcsPerStockUnit),
    );
    return {
      ingredientId: r.ingredientId,
      quantity: stockQty,
    };
  });
  const pricing = calculateMenuPricing(data, parsedRecipes, dishCategory);
  const enteredPriceNumber = Number(price);
  const enteredPriceCents =
    Number.isFinite(enteredPriceNumber) && enteredPriceNumber >= 0
      ? Math.round(enteredPriceNumber * 100)
      : 0;
  const priceEvaluation = evaluateMenuPrice(enteredPriceCents, pricing);
  const capacity = menuIngredientCapacity(data, parsedRecipes, id);
  const limitError = menuSalesLimitError(
    data,
    parsedRecipes,
    automatic ? null : Number(quantity),
  );

  useEffect(() => {
    const target = nextFocus.current;
    nextFocus.current = null;
    if (target === "heading") {
      formRef.current
        ?.querySelector<HTMLElement>(`[data-menu-step="${step}"] h2`)
        ?.focus();
    } else {
      target?.reportValidity();
    }
  }, [step]);

  function goToStep(next: number, focus: MenuField | "heading" = "heading") {
    setMessage("");
    nextFocus.current = focus;
    setStep(next);
  }

  async function choosePhoto(file: File) {
    setPreparingPhoto(true);
    setPhotoError("");
    setMessage("");
    try {
      setImage(await prepareMenuImage(file));
    } catch (error) {
      setPhotoError(
        error instanceof Error ? error.message : "Could not open this photo.",
      );
    } finally {
      setPreparingPhoto(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || preparingPhoto) return;
    const form = event.currentTarget;
    const panels = Array.from(form.querySelectorAll("[data-menu-step]"));
    for (const [index, panel] of panels.slice(0, step + 1).entries()) {
      const fields = panel.querySelectorAll<MenuField>(
        "input, select, textarea",
      );
      const invalid = Array.from(fields).find(
        (field) => field.willValidate && !field.validity.valid,
      );
      if (invalid) {
        if (index === step) invalid.reportValidity();
        else goToStep(index, invalid);
        return;
      }
    }
    if (step === 1 && !recipes.length) {
      setMessage("Add at least one ingredient to continue.");
      return;
    }
    if (
      step >= 1 &&
      parsedRecipes.some((r) => !Number.isFinite(r.quantity) || r.quantity <= 0)
    ) {
      setMessage(
        "Enter valid ingredient quantities and piece conversions above zero.",
      );
      return;
    }
    if (step < lastMenuStep) {
      goToStep(step + 1);
      return;
    }
    if (limitError || !recipes.length) return;
    const parsedQuantity = Number(quantity);
    if (
      !automatic &&
      (quantity === "" ||
        !Number.isInteger(parsedQuantity) ||
        parsedQuantity < 0 ||
        parsedQuantity > 1_000_000)
    ) {
      setMessage("Enter a whole-number sales limit from 0 to 1,000,000.");
      return;
    }
    setBusy(true);
    const f = new FormData(form);
    try {
      const result = await api<{ id: string }>("menu", {
        id,
        name: f.get("name"),
        description: f.get("description"),
        category: f.get("category"),
        priceCents: Math.round(Number(f.get("price")) * 100),
        available: f.get("available") === "on",
        remainingQuantity: automatic ? null : parsedQuantity,
        image,
        recipes: parsedRecipes,
      });
      setId(result.id);
      saveMenuRecipeUnits(result.id, recipes);
      await reload();
      try {
        localStorage.setItem("ks-catalog-sync", crypto.randomUUID());
      } catch {}
      setMessage("Menu item saved.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not save menu.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      ref={formRef}
      className={`${styles.form} ${styles.wizard}`}
      noValidate
      onSubmit={submit}
    >
      <ol className={styles.steps} aria-label="Menu item progress" role="list">
        {menuSteps.map((title, index) => (
          <li
            key={title}
            aria-current={step === index ? "step" : undefined}
            data-complete={index < step ? true : undefined}
          >
            <span className={styles.stepNumber}>{index + 1}</span>
            <span>{title}</span>
          </li>
        ))}
      </ol>
      <section
        className={styles.panel}
        aria-labelledby="menu-dish-details"
        data-menu-step={0}
        hidden={step !== 0}
      >
        <h2 id="menu-dish-details" tabIndex={-1}>
          Dish details
        </h2>
        <div className={styles.photoWell}>
          {image !== defaultMenuImage && (
            <Image
              className={styles.photoPreview}
              src={image}
              width={160}
              height={160}
              alt="Menu photo preview"
            />
          )}
          <div className={styles.photoCopy}>
            <strong>Menu photo</strong>
            <p>
              Optional. JPG, PNG, or WebP up to 10 MB. A 4:3 photo fits the
              customer menu.
            </p>
            <input
              ref={photoInput}
              type="file"
              accept={menuImageTypes.join(",")}
              hidden
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void choosePhoto(file);
              }}
            />
          </div>
          <button
            type="button"
            disabled={busy || preparingPhoto}
            onClick={() => photoInput.current?.click()}
          >
            <ImagePlus size={17} aria-hidden="true" />
            {image === defaultMenuImage ? "Add photo" : "Change photo"}
          </button>
          {preparingPhoto && <p role="status">Preparing photo…</p>}
          {photoError && <p role="alert">{photoError}</p>}
        </div>
        <label>
          Name
          <input
            name="name"
            required
            pattern={".*\\S.*"}
            title="Enter a dish name."
            maxLength={120}
            defaultValue={selected?.name}
          />
        </label>
        <label>
          Description
          <textarea
            name="description"
            maxLength={1000}
            defaultValue={selected?.description}
          />
        </label>
        <div className={styles.fieldPair}>
          <label>
            Price (MYR)
            <input
              name="price"
              type="number"
              required
              min="0"
              max="100000"
              step="0.01"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
            />
          </label>
          <label>
            Category
            <select
              name="category"
              value={dishCategory}
              onChange={(event) =>
                setDishCategory(event.target.value as SavedMenu["category"])
              }
            >
              {categories.slice(1).map(({ name }) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
        </div>
        <div
          className={
            pricing.hasValidRecipe ? "menu-pricing-guide" : styles.pricingHint
          }
          data-status={
            pricing.hasValidRecipe ? priceEvaluation.status : undefined
          }
          role="status"
        >
          {pricing.hasValidRecipe ? (
            <>
              <div className="menu-pricing-header">
                <div className="menu-pricing-title">
                  <strong>
                    Suggested minimum price for profit:{" "}
                    {formatMoney(pricing.minimumProfitPriceCents)}
                  </strong>
                  <span className="menu-pricing-badge">
                    {priceEvaluation.status === "below-cost"
                      ? "Below break-even"
                      : priceEvaluation.status === "below-minimum"
                        ? `Below ${pricing.minimumMarginPercent}% margin`
                        : `Profitable · ${priceEvaluation.marginPercent}% margin`}
                  </span>
                </div>
                <div className="menu-pricing-actions">
                  <button
                    type="button"
                    aria-pressed={
                      enteredPriceCents === pricing.minimumProfitPriceCents
                    }
                    onClick={() =>
                      setPrice(
                        (pricing.minimumProfitPriceCents / 100).toFixed(2),
                      )
                    }
                  >
                    Use min ({formatMoney(pricing.minimumProfitPriceCents)})
                  </button>
                  <button
                    type="button"
                    aria-pressed={
                      enteredPriceCents === pricing.recommendedPriceCents
                    }
                    onClick={() =>
                      setPrice((pricing.recommendedPriceCents / 100).toFixed(2))
                    }
                  >
                    Use target {pricing.recommendedMarginPercent}% (
                    {formatMoney(pricing.recommendedPriceCents)})
                  </button>
                </div>
              </div>
              <div className="menu-pricing-stat">
                <span>Your profit at {formatMoney(enteredPriceCents)}</span>
                <strong>
                  {priceEvaluation.profitCents >= 0 ? "+" : "−"}
                  {formatMoney(Math.abs(priceEvaluation.profitCents))}
                </strong>
                <small>
                  {enteredPriceCents > 0
                    ? `${priceEvaluation.marginPercent}% net profit margin`
                    : "Enter a selling price"}
                </small>
              </div>
            </>
          ) : (
            <p className="menu-pricing-feedback">
              Add recipe ingredients in Step 2 to see pricing guidance.
            </p>
          )}
        </div>
      </section>
      <section
        className={styles.panel}
        aria-labelledby="menu-recipe"
        data-menu-step={1}
        hidden={step !== 1}
      >
        <h2 id="menu-recipe" tabIndex={-1}>
          Recipe per serving
        </h2>
        <div className={styles.recipeRows}>
          {recipes.map((r, index) => {
            const ing = ingredientsById.get(r.ingredientId);
            const stockUnit = stockUnitForIngredient(ing);
            const unitOptions = recipeUnitOptions(ing);
            const activeUnit = unitOptions.includes(r.recipeUnit)
              ? r.recipeUnit
              : stockUnit;
            const needsPcsRate = isPcsConversionNeeded(activeUnit, stockUnit);
            const convertedQty = parsedRecipes[index]?.quantity;
            const showConversion =
              !!ing &&
              (needsPcsRate || (activeUnit && activeUnit !== stockUnit));

            return (
              <div className={styles.recipeEntry} key={index}>
                <div className={styles.recipeRow}>
                  <select
                    className={styles.recipeIngredient}
                    aria-label={`Recipe ingredient ${index + 1}`}
                    required
                    value={r.ingredientId}
                    onChange={(event) => {
                      const nextId = event.target.value;
                      const nextIng = ingredientsById.get(nextId);
                      const nextStockUnit = stockUnitForIngredient(nextIng);
                      const savedRate = loadIngredientPcsRate(nextId);
                      setRecipes((rows) =>
                        rows.map((v, i) =>
                          i === index
                            ? {
                                ...v,
                                ingredientId: nextId,
                                recipeUnit: nextStockUnit,
                                pcsPerStockUnit: savedRate,
                              }
                            : v,
                        ),
                      );
                    }}
                  >
                    <option value="">Choose ingredient</option>
                    {["raw", "prepared"].map((kind) => (
                      <optgroup
                        key={kind}
                        label={
                          kind === "raw"
                            ? "Raw ingredients · cooked on demand"
                            : "Prepared components · already cooked"
                        }
                      >
                        {data.ingredients
                          .filter((i) => (i.kind ?? "raw") === kind)
                          .map((i) => (
                            <option key={i.id} value={i.id}>
                              {i.name} (
                              {kind === "prepared"
                                ? i.unit?.startsWith("part")
                                  ? formatUnitDisplay(i.unit)
                                  : "portions"
                                : formatUnitDisplay(i.unit)}
                              )
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  </select>
                  <input
                    aria-label={`Quantity per serving ${index + 1}`}
                    placeholder="Qty"
                    type="number"
                    min={activeUnit === "pcs" ? "1" : "0.0001"}
                    step={activeUnit === "pcs" ? "1" : "any"}
                    inputMode={activeUnit === "pcs" ? "numeric" : "decimal"}
                    max="1000000000"
                    required
                    value={r.quantity}
                    onChange={(event) =>
                      setRecipes((rows) =>
                        rows.map((v, i) =>
                          i === index
                            ? { ...v, quantity: event.target.value }
                            : v,
                        ),
                      )
                    }
                  />
                  <select
                    className={styles.recipeUnit}
                    aria-label={`Recipe unit ${index + 1}`}
                    disabled={!ing || unitOptions.length <= 1}
                    value={activeUnit}
                    onChange={(event) => {
                      const nextUnit = event.target.value;
                      setRecipes((rows) =>
                        rows.map((v, i) =>
                          i === index ? { ...v, recipeUnit: nextUnit } : v,
                        ),
                      );
                    }}
                  >
                    {!ing ? (
                      <option value="">Unit</option>
                    ) : (
                      unitOptions.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setRecipes((rows) => rows.filter((_, i) => i !== index))
                    }
                  >
                    Remove
                  </button>
                </div>
                {showConversion && (
                  <div className={styles.recipeConversion}>
                    {needsPcsRate && (
                      <label className={styles.recipeRateLabel}>
                        <span>1 {stockUnit} =</span>
                        <input
                          type="number"
                          aria-label={`Pieces per ${stockUnit} for ingredient ${index + 1}`}
                          min="1"
                          step="1"
                          inputMode="numeric"
                          max="1000000"
                          required
                          placeholder="e.g. 45"
                          value={r.pcsPerStockUnit}
                          onChange={(event) =>
                            setRecipes((rows) =>
                              rows.map((v, i) =>
                                i === index
                                  ? {
                                      ...v,
                                      pcsPerStockUnit: event.target.value,
                                    }
                                  : v,
                              ),
                            )
                          }
                        />
                        <span>pcs</span>
                      </label>
                    )}
                    <small className={styles.recipeConversionPreview}>
                      {Number.isFinite(convertedQty) && convertedQty > 0
                        ? `Deducts ${convertedQty} ${stockUnit} per serving`
                        : needsPcsRate
                          ? `Enter how many pcs are in 1 ${stockUnit}`
                          : ""}
                    </small>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className={styles.recipeActions}>
          <button
            type="button"
            onClick={() =>
              setRecipes((rows) => [
                ...rows,
                {
                  ingredientId: "",
                  recipeUnit: "",
                  pcsPerStockUnit: "",
                  quantity: "",
                },
              ])
            }
          >
            <Plus size={16} aria-hidden="true" /> Add ingredient
          </button>
          <button
            className={styles.textAction}
            type="button"
            onClick={() => void reload()}
          >
            Refresh ingredients
          </button>
        </div>
        <p className={styles.recipeHelp}>
          <Link
            href="/ingredient/setup"
            target="_blank"
            rel="noopener noreferrer"
          >
            Add an ingredient to stock (opens in a new tab)
          </Link>
        </p>
      </section>
      <section
        className={styles.panel}
        aria-labelledby="menu-availability"
        data-menu-step={2}
        hidden={step !== 2}
      >
        <h2 id="menu-availability" tabIndex={-1}>
          Availability
        </h2>
        <div className={styles.availabilityFields}>
          <label>
            <input
              name="available"
              type="checkbox"
              defaultChecked={selected?.available}
            />
            Available to order
          </label>
          <label>
            <input
              type="checkbox"
              checked={automatic}
              onChange={(event) => setAutomatic(event.target.checked)}
            />{" "}
            Calculate availability from stock automatically
          </label>
        </div>
        {!automatic && (
          <label className={styles.manualLimit}>
            Sales limit
            <input
              name="remainingQuantity"
              type="number"
              required
              min="0"
              max={capacity.max}
              step="1"
              inputMode="numeric"
              aria-invalid={!!limitError}
              value={quantity}
              onFocus={(event) => event.currentTarget.select()}
              onKeyDown={(event) => {
                if (["-", "+", "e", "E", ".", ","].includes(event.key))
                  event.preventDefault();
              }}
              onChange={(event) =>
                setQuantity(quantityInputValue(event.currentTarget.value))
              }
            />
          </label>
        )}
        {pricing.hasValidRecipe && (
          <p
            className={
              capacity.max <= 5 ||
              (!automatic && Number(quantity) > capacity.max)
                ? "menu-ingredient-warning"
                : undefined
            }
          >
            Unexpired raw ingredients and prepared components support up to{" "}
            {capacity.max} portions after pending orders
            {capacity.ingredient ? ` (${capacity.ingredient} is limiting)` : ""}
            .
          </p>
        )}
        {limitError && (
          <p className="menu-ingredient-warning" role="alert">
            {limitError}
          </p>
        )}
      </section>
      <footer className={styles.formFooter}>
        <button
          type="button"
          disabled={step === 0 || busy}
          onClick={() => goToStep(step - 1)}
        >
          <ArrowLeft size={16} aria-hidden="true" /> Previous
        </button>
        <p role="status">{message}</p>
        <button
          className={styles.primary}
          type="submit"
          disabled={
            busy ||
            preparingPhoto ||
            (step === lastMenuStep && (!recipes.length || !!limitError))
          }
        >
          {step === lastMenuStep ? (
            busy ? (
              "Saving…"
            ) : (
              "Save menu item"
            )
          ) : (
            <>
              Next <ArrowRight size={16} aria-hidden="true" />
            </>
          )}
        </button>
      </footer>
    </form>
  );
}
