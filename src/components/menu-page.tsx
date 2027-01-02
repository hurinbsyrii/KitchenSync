"use client";
import IngredientPicker from "./ingredient-picker";
import { LoadingIndicator } from "@/components/loading-indicator";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import Image from "next/image";
import { batchSummary } from "@/lib/promo-batch";
import { useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  CircleCheck,
  CookingPot,
  ImagePlus,
  Pencil,
  Plus,
  ShieldCheck,
  Sparkles,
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
import {
  calculateMenuPricing,
  evaluateMenuPrice,
  MAX_MENU_DISCOUNT_PERCENT,
  menuEffectivePriceCents,
  normalizeMenuDiscountPercent,
} from "@/lib/menu-pricing";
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
import { parseMeasurementUnit } from "@/lib/units";
import { formatMoney } from "./customer/catalog";
import ComponentRecipes from "./component-recipes";
import { SearchFilterBar, SearchFilterChoice } from "./search-filter-bar";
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

const menuSteps = ["Dish details", "Recipe & pricing", "Availability"] as const;
const lastMenuStep = menuSteps.length - 1;
const menuSearchLimit = 6;
type MenuField =
  | HTMLInputElement
  | HTMLSelectElement
  | HTMLTextAreaElement
  | HTMLButtonElement;
function focusInvalidMenuField(field: MenuField | null) {
  if (field instanceof HTMLButtonElement) field.focus();
  else field?.reportValidity();
}

function categoryLabel(name: string) {
  return name === "All" ? "All categories" : name;
}

function profitPerServing(profitCents: number, estimated = false) {
  if (profitCents === 0) {
    return estimated
      ? "Est. break-even per serving"
      : "Breaks even per serving";
  }
  const outcome = profitCents < 0 ? "Loss" : "Profit";
  const label = estimated ? `Est. ${outcome.toLowerCase()}` : outcome;
  const amount = formatMoney(Math.abs(profitCents));
  return `${label} of ${amount} per serving`;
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
  const searchInput = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState("All");
  const [availabilityFilter, setAvailabilityFilter] = useState<
    "all" | "available" | "sold-out"
  >("all");
  const [marginFilter, setMarginFilter] = useState<
    "all" | "review" | "profitable"
  >("all");
  const [savingItems, setSavingItems] = useState<Set<string>>(new Set());
  const [notification, setNotification] = useState<{ text: string } | null>(
    null,
  );
  const [toggleError, setToggleError] = useState("");
  const toggleLocks = useRef(new Set<string>());
  const heading = useRef<HTMLHeadingElement>(null);
  const menuList = useRef<HTMLElement>(null);
  const shouldFocus = useRef(false);
  const selected =
    editor && editor !== "new"
      ? (data.menu.find((item) => item.id === editor.id) ?? editor)
      : null;
  useEffect(() => {
    if (shouldFocus.current) {
      shouldFocus.current = false;
      (heading.current ?? menuList.current)?.focus();
    }
  }, [editor]);

  useEffect(() => {
    if (!notification) return;
    const timer = window.setTimeout(() => setNotification(null), 3000);
    return () => window.clearTimeout(timer);
  }, [notification]);

  const itemPriceEvaluations = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateMenuPrice>>();
    for (const item of data.menu) {
      const pricing = calculateMenuPricing(data, item.recipes, item.category);
      if (!pricing.hasValidRecipe) continue;
      map.set(
        item.id,
        evaluateMenuPrice(
          menuEffectivePriceCents(item.price_cents, item.discount_percent ?? 0),
          pricing,
        ),
      );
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
    setNotification(null);
    setToggleError("");
    const itemId = item.id;
    const soldOut = !item.sold_out;
    try {
      await api("menu/sold-out", { itemId, soldOut });
      onSoldOutSaved(itemId, soldOut);
      setNotification({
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
          <MenuForm
            selected={selected}
            data={data}
            reload={reload}
            onSaved={() => {
              show(null);
              setNotification({ text: "Menu item saved." });
            }}
          />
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
  const baseMatches = searchMatches.filter(
    (item) => category === "All" || item.category === category,
  );
  const isItemSoldOut = (item: SavedMenu) => {
    const remaining = item.available_quantity ?? item.remaining_quantity;
    return Boolean(item.sold_out) || remaining === 0;
  };
  const isItemReviewNeeded = (item: SavedMenu) => {
    const status = itemPriceEvaluations.get(item.id)?.status;
    return status === "below-cost" || status === "below-minimum";
  };
  const isItemProfitable = (item: SavedMenu) => {
    const status = itemPriceEvaluations.get(item.id)?.status;
    return status === "profitable" || status === "optimal";
  };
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
  const activeFilterCount = [
    category !== "All",
    availabilityFilter !== "all",
    marginFilter !== "all",
  ].filter(Boolean).length;
  const suggestions = query
    ? [...filtered]
        .sort(
          (a, b) =>
            Number(b.name.toLowerCase().startsWith(query)) -
            Number(a.name.toLowerCase().startsWith(query)),
        )
        .slice(0, menuSearchLimit)
        .map((item) => ({
          key: item.id,
          name: item.name,
          category: item.category,
          image: item.image || defaultMenuImage,
        }))
    : [];
  function clearFilters() {
    setCategory("All");
    setAvailabilityFilter("all");
    setMarginFilter("all");
  }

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
            <Link href="/inventory">Open Inventory →</Link>
          </p>
        </WorkflowHint>
      )}
      <section ref={menuList} tabIndex={-1} aria-label="Menu items">
        {notification &&
          createPortal(
            <div
              className={styles.notification}
              role="status"
              aria-live="polite"
            >
              <CircleCheck size={16} aria-hidden="true" />
              <span>{notification.text}</span>
              <button
                className={styles.notificationDismiss}
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setNotification(null)}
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
        <div className={`${styles.toolbar} ${styles.menuToolbar}`}>
          <SearchFilterBar
            className={styles.toolbarSearch}
            inputRef={searchInput}
            label="Find a dish"
            placeholder="Search your menu…"
            matchLabel="Matching dishes"
            emptyLabel="No matching dishes"
            historyKey={`ks-menu-searches:${data.company.id}`}
            value={search}
            onChange={setSearch}
            suggestions={suggestions}
            activeFilterCount={activeFilterCount}
            onClearFilters={clearFilters}
          >
            <SearchFilterChoice
              label="Category"
              floating
              value={category}
              defaultValue="All"
              onChange={setCategory}
              options={categories.map(({ name }) => [
                name,
                categoryLabel(name),
              ])}
            />
            {data.menu.length > 0 && (
              <>
                <SearchFilterChoice
                  label="Availability"
                  floating
                  value={availabilityFilter}
                  defaultValue="all"
                  onChange={setAvailabilityFilter}
                  options={[
                    ["all", "Any availability"],
                    ["available", "Available"],
                    ["sold-out", "Sold out"],
                  ]}
                />
                <SearchFilterChoice
                  label="Profit margin"
                  floating
                  value={marginFilter}
                  defaultValue="all"
                  onChange={setMarginFilter}
                  options={[
                    ["all", "All margins"],
                    ["review", "Needs price review"],
                    ["profitable", "Profitable"],
                  ]}
                />
              </>
            )}
          </SearchFilterBar>
          <span className={styles.filterSummary} role="status">
            {filtered.length} {filtered.length === 1 ? "dish" : "dishes"}
          </span>
          {data.role === "owner" && (
            <button
              type="button"
              className="workspace-pill"
              data-tone="filled"
              onClick={() => show("new")}
            >
              <Plus size={16} aria-hidden="true" /> New dish
            </button>
          )}
        </div>
        <div className={styles.dishes}>
          {filtered.map((item) => {
            const evaluation = itemPriceEvaluations.get(item.id);
            const remaining =
              item.available_quantity ?? item.remaining_quantity;
            const discountPercent = normalizeMenuDiscountPercent(
              item.batch_promo_left === 0 ? 0 : item.discount_percent ?? 0,
            );
            const suggestedDiscountPercent = normalizeMenuDiscountPercent(
              item.suggested_discount_percent ?? 0,
            );
            const suggestedPromoServings =
              item.suggested_promo_servings != null
                ? Math.max(1, Math.round(item.suggested_promo_servings))
                : null;
            const effectivePriceCents = menuEffectivePriceCents(
              item.price_cents,
              discountPercent,
            );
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
                    {data.role === "owner" && suggestedDiscountPercent > 0 && (
                      <span
                        className={styles.aiSuggestion}
                        title="Open this dish to apply the suggested promo discount and serving limit."
                      >
                        <Sparkles size={12} aria-hidden="true" />
                        AI suggests {suggestedDiscountPercent}% off
                        {suggestedPromoServings !== null &&
                          ` · ${suggestedPromoServings} servings`}
                        {item.suggested_batch && (
                          <span>{batchSummary(item.suggested_batch)}</span>
                        )}
                      </span>
                    )}
                  </span>
                  {item.promo_batch && item.discount_percent > 0 && (
                    <span
                      className={styles.batchStatus}
                      data-ended={item.batch_promo_left === 0}
                    >
                      {item.batch_promo_left === 0
                        ? "Promo stopped"
                        : "Active promo"}{" "}
                      · {batchSummary(item.promo_batch)}
                    </span>
                  )}
                  <span className={styles.dishBottom}>
                    <span>
                      <span className={styles.pricePair}>
                        <strong className={styles.price}>
                          {formatMoney(effectivePriceCents)}
                        </strong>
                        {discountPercent > 0 && (
                          <>
                            <s className={styles.originalPrice}>
                              {formatMoney(item.price_cents)}
                            </s>
                            <span className={styles.promoBadge}>
                              {discountPercent}% off
                            </span>
                          </>
                        )}
                      </span>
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
                  {data.role === "owner" && evaluation && (
                    <span
                      className={styles.dishProfit}
                      data-status={evaluation.status}
                    >
                      {profitPerServing(evaluation.profitCents, true)}
                      {evaluation.status === "below-minimum" &&
                        " · Below target"}
                    </span>
                  )}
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
            {data.menu.length > 0 && search.trim() !== "" && (
              <button
                type="button"
                className={styles.clearSearch}
                onClick={() => {
                  setSearch("");
                  searchInput.current?.focus();
                }}
              >
                Clear search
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
  onSaved,
}: {
  selected: SavedMenu | null;
  data: Workspace;
  reload: () => Promise<void>;
  onSaved: () => void;
}) {
  // Opening a dish that has a pending AI promo jumps straight to the discount
  // controls, so the owner does not walk past the suggestion.
  const [step, setStep] = useState(() => {
    if (!selected) return 0;
    const suggestedPercent = normalizeMenuDiscountPercent(
      selected.suggested_discount_percent ?? 0,
    );
    const appliedPercent = normalizeMenuDiscountPercent(
      selected.discount_percent ?? 0,
    );
    const suggestedServings = selected.suggested_promo_servings ?? 0;
    const appliedServings = selected.promo_servings_limit ?? 0;
    const pendingDiscount =
      suggestedPercent > 0 && suggestedPercent !== appliedPercent;
    const pendingServings =
      suggestedServings > 0 && suggestedServings !== appliedServings;
    return selected.suggested_batch_id || pendingDiscount || pendingServings
      ? 1
      : 0;
  });
  const formRef = useRef<HTMLFormElement>(null);
  const promoHintRef = useRef<HTMLDivElement>(null);
  const scrollToPromo = useRef(step === 1);

  useEffect(() => {
    if (!scrollToPromo.current) return;
    const frame = window.requestAnimationFrame(() => {
      if (!scrollToPromo.current) return;
      scrollToPromo.current = false;
      promoHintRef.current?.scrollIntoView({
        block: "center",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const nextFocus = useRef<MenuField | "heading" | null>(null);
  const ingredientsById = new Map(
    data.ingredients.map((item) => [item.id, item]),
  );
  const partIds = data.ingredients
    .filter(
      (ingredient) =>
        !ingredient.supplierId &&
        parseMeasurementUnit(ingredient.unit).partName,
    )
    .map(({ id }) => id)
    .sort()
    .join(",");
  const [partParents, setPartParents] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!partIds) return;
    let active = true;
    const ids = partIds.split(",");
    const requests = [];
    for (let start = 0; start < ids.length; start += 100) {
      const params = new URLSearchParams();
      for (const id of ids.slice(start, start + 100))
        params.append("ingredient", id);
      requests.push(
        api<Record<string, string>>(`stock/ingredient-parts?${params}`),
      );
    }
    void Promise.all(requests).then(
      (pages) => {
        if (active) setPartParents(Object.assign({}, ...pages));
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [partIds]);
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
  const [image, setImage] = useState(selected?.image || defaultMenuImage);
  const photoInput = useRef<HTMLInputElement>(null);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [quantity, setQuantity] = useState(
    String(selected?.remaining_quantity ?? 1),
  );
  const [price, setPrice] = useState(
    selected ? (selected.price_cents / 100).toFixed(2) : "",
  );
  const [discount, setDiscount] = useState(
    String(normalizeMenuDiscountPercent(selected?.discount_percent ?? 0)),
  );
  const [applyBatch, setApplyBatch] = useState(false);
  const [promoServings, setPromoServings] = useState(
    selected?.promo_servings_limit != null
      ? String(selected.promo_servings_limit)
      : "",
  );
  const suggestedDiscount =
    selected?.suggested_discount_percent == null
      ? null
      : normalizeMenuDiscountPercent(selected.suggested_discount_percent);
  const suggestedPromoServings =
    selected?.suggested_promo_servings == null
      ? null
      : Math.max(1, Math.round(selected.suggested_promo_servings));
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
  const discountNumber = normalizeMenuDiscountPercent(Number(discount));
  const promoServingLimit =
    discountNumber > 0 &&
    promoServings !== "" &&
    Number.isInteger(Number(promoServings)) &&
    Number(promoServings) > 0
      ? Number(promoServings)
      : null;
  const promoPriceCents = menuEffectivePriceCents(
    enteredPriceCents,
    discountNumber,
  );
  const priceEvaluation = evaluateMenuPrice(promoPriceCents, pricing);
  const hasCompleteRecipe =
    pricing.hasValidRecipe && pricing.lines.length === parsedRecipes.length;
  const hasEnteredPrice =
    price !== "" && enteredPriceNumber >= 0 && enteredPriceNumber <= 100000;
  const hasValidDiscount =
    discount !== "" &&
    Number.isInteger(Number(discount)) &&
    Number(discount) >= 0 &&
    Number(discount) <= MAX_MENU_DISCOUNT_PERCENT;
  const capacity = menuIngredientCapacity(data, parsedRecipes, selected?.id);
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
      focusInvalidMenuField(target);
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
        "input, select, textarea, button[data-required-unselected]",
      );
      const invalid = Array.from(fields).find(
        (field) =>
          field instanceof HTMLButtonElement ||
          (field.willValidate && !field.validity.valid),
      );
      if (invalid) {
        if (index === step) focusInvalidMenuField(invalid);
        else goToStep(index, invalid);
        if (invalid instanceof HTMLButtonElement)
          setMessage("Choose an ingredient for each recipe row.");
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
    if (!hasValidDiscount) {
      setMessage(
        `Enter a whole-number promo discount from 0 to ${MAX_MENU_DISCOUNT_PERCENT}.`,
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
        id: selected?.id,
        name: f.get("name"),
        description: f.get("description"),
        category: f.get("category"),
        priceCents: Math.round(Number(f.get("price")) * 100),
        discountPercent: normalizeMenuDiscountPercent(
          Number(f.get("discountPercent")),
        ),
        promoServings: promoServingLimit,
        expectedSuggestionAt: selected?.suggested_discount_at ?? null,
        expectedActiveBatchId: selected?.promo_batch_id ?? null,
        applyBatchSuggestion: applyBatch && discountNumber > 0,
        available: f.get("available") === "on",
        remainingQuantity: automatic ? null : parsedQuantity,
        image,
        recipes: parsedRecipes,
      });
      saveMenuRecipeUnits(result.id, recipes);
      try {
        localStorage.setItem("ks-catalog-sync", crypto.randomUUID());
      } catch {}
      if (form.isConnected) onSaved();
      void reload().catch(() => {});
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
                  <IngredientPicker
                    className={styles.recipeIngredient}
                    label={`Recipe ingredient ${index + 1}`}
                    required
                    groupByKind
                    partParents={partParents}
                    options={data.ingredients}
                    value={r.ingredientId}
                    onChange={(nextId) => {
                      setMessage("");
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
                  />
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
                  <SearchFilterChoice
                    label={`Recipe unit ${index + 1}`}
                    hideLabel
                    disabled={!ing || unitOptions.length <= 1}
                    value={activeUnit}
                    options={
                      unitOptions.length
                        ? unitOptions.map((unit) => [unit, unit])
                        : [["", "Unit"]]
                    }
                    onChange={(nextUnit) => {
                      setRecipes((rows) =>
                        rows.map((v, i) =>
                          i === index ? { ...v, recipeUnit: nextUnit } : v,
                        ),
                      );
                    }}
                  />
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
          <Link href="/inventory" target="_blank" rel="noopener noreferrer">
            Add an ingredient to stock (opens in a new tab)
          </Link>
        </p>
        <div className={styles.recipePricing}>
          <div className={styles.promoFields}>
            <label className={styles.sellingPrice}>
              Selling price (MYR)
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
            <label className={styles.promoDiscount}>
              Promo discount (%)
              <input
                name="discountPercent"
                type="number"
                required
                min="0"
                max={MAX_MENU_DISCOUNT_PERCENT}
                step="1"
                inputMode="numeric"
                value={discount}
                onChange={(event) => setDiscount(event.target.value)}
                onFocus={(event) => event.currentTarget.select()}
              />
            </label>
            <label className={styles.promoLimit}>
              Promo serving limit
              <input
                name="promoServings"
                type="number"
                min="1"
                max="10000"
                step="1"
                inputMode="numeric"
                placeholder="No limit"
                value={promoServings}
                disabled={discountNumber === 0}
                onChange={(event) => setPromoServings(event.target.value)}
                onFocus={(event) => event.currentTarget.select()}
              />
              <small>Servings that get the promo price.</small>
            </label>
          </div>
          {selected?.promo_batch && (
            <p
              className={styles.batchStatus}
              data-ended={selected.batch_promo_left === 0}
            >
              {selected.batch_promo_left === 0
                ? "Promo stopped · Check stock or expiry"
                : "Active promo"}{" "}
              · {batchSummary(selected.promo_batch)}
            </p>
          )}
          {suggestedDiscount !== null && (
            <div className={styles.promoHint} ref={promoHintRef}>
              <span>
                AI suggests <strong>{suggestedDiscount}%</strong>
                {suggestedPromoServings !== null && (
                  <>
                    {" "}
                    for <strong>{suggestedPromoServings} servings</strong>
                  </>
                )}
                {selected?.suggested_batch && (
                  <span className={styles.batchStatus}>
                    {batchSummary(selected.suggested_batch)}
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={() => {
                  setApplyBatch(Boolean(selected?.suggested_batch_id));
                  setDiscount(String(suggestedDiscount));
                  if (suggestedPromoServings !== null)
                    setPromoServings(String(suggestedPromoServings));
                }}
              >
                {applyBatch ? "Suggestion selected" : "Use suggestion"}
              </button>
            </div>
          )}
          {applyBatch && selected?.suggested_batch && discountNumber > 0 && (
            <div className={styles.promoPreview}>
              <span>
                On save, the kitchen will use{" "}
                <strong>{batchSummary(selected.suggested_batch)}</strong> for
                new promo orders.
                {selected.promo_batch_id && " This replaces the active promo."}
              </span>
              <button
                type="button"
                onClick={() => {
                  setApplyBatch(false);
                  setDiscount(String(selected.discount_percent));
                  setPromoServings(String(selected.promo_servings_limit ?? ""));
                }}
              >
                Undo selection
              </button>
            </div>
          )}
          {hasEnteredPrice && discountNumber > 0 && (
            <div className={styles.promoPreview} role="status">
              <span>
                Promo price <strong>{formatMoney(promoPriceCents)}</strong>
              </span>
              <small>
                Customer pays {formatMoney(promoPriceCents)} instead of{" "}
                {formatMoney(enteredPriceCents)}.
                {promoServingLimit !== null &&
                  ` Promo applies to ${promoServingLimit} ${
                    promoServingLimit === 1 ? "serving" : "servings"
                  }.`}
                {promoServingLimit !== null &&
                  !applyBatch &&
                  (selected?.promo_servings_used ?? 0) > 0 &&
                  ` ${selected?.promo_servings_used} already sold at promo price.`}
              </small>
            </div>
          )}
          {hasCompleteRecipe ? (
            <div
              className="menu-pricing-guide"
              data-status={hasEnteredPrice ? priceEvaluation.status : undefined}
            >
              <div className="menu-pricing-stat" role="status">
                <span>
                  Estimated cost {formatMoney(pricing.breakEvenCents)} per
                  serving
                </span>
                {hasEnteredPrice && (
                  <strong>
                    {profitPerServing(priceEvaluation.profitCents)}
                  </strong>
                )}
                {hasEnteredPrice && discountNumber > 0 && (
                  <span>After {discountNumber}% promo discount</span>
                )}
                {hasEnteredPrice &&
                  priceEvaluation.status === "below-minimum" && (
                    <span className="menu-pricing-badge">
                      Below target price
                    </span>
                  )}
              </div>
              <div className="menu-pricing-actions">
                <button
                  type="button"
                  onClick={() =>
                    setPrice((pricing.minimumProfitPriceCents / 100).toFixed(2))
                  }
                >
                  Use minimum {formatMoney(pricing.minimumProfitPriceCents)} (
                  {pricing.minimumMarginPercent}% target)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPrice((pricing.recommendedPriceCents / 100).toFixed(2))
                  }
                >
                  Use recommended {formatMoney(pricing.recommendedPriceCents)}
                </button>
              </div>
            </div>
          ) : (
            <p className="menu-pricing-feedback" role="status">
              Add ingredients and quantities to see the estimated cost.
            </p>
          )}
        </div>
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
