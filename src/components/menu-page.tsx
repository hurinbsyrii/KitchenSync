"use client";
import { LoadingIndicator } from "@/components/loading-indicator";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import Image from "next/image";
import { ChevronRight, ImagePlus, Utensils } from "lucide-react";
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
import type { Workspace, SavedMenu } from "@/lib/backend/types";
import { formatUnitDisplay } from "@/lib/units";
import { formatMoney } from "./customer/catalog";
import WorkspaceSidebar from "./workspace-sidebar";
import { WorkflowHint } from "./workspace-guide";
import "@/app/employees/new/employee.css";
import "./workspace-dashboard.css";
import "@/components/workspace-modern.css";

function quantityInputValue(value: string) {
  if (!/^\d+$/.test(value)) return "1";
  const normalized = value.replace(/^0+(?=\d)/, "");
  return normalized;
}

export default function MenuPage() {
  const [data, setData] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    const next = await api<Workspace>("workspace");
    setData(next);
    setError("");
  }, []);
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
          <nav aria-label="Breadcrumb">
            <Link href="/dashboard">Workspace</Link>
            <ChevronRight size={13} />
            <strong>Menu &amp; recipes</strong>
          </nav>
        </header>
        <main className="employee-main backend-main" id="menu-main">
          <div className="employee-heading backend-heading">
            <div>
              <h1>Menu &amp; recipes</h1>
              <p>
                {data?.role === "employee"
                  ? "View dishes and update available quantities."
                  : "Create dishes, set prices, and define ingredients per serving."}
              </p>
            </div>
            <span className="employee-heading-icon">
              <Utensils size={28} strokeWidth={1.3} />
            </span>
          </div>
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
            <MenuEditor data={data} reload={reload} />
          )}
        </main>
      </div>
    </div>
  );
}
function MenuEditor({
  data,
  reload,
}: {
  data: Workspace;
  reload: () => Promise<void>;
}) {
  const [selected, setSelected] = useState<SavedMenu | null>(null);
  const [version, setVersion] = useState(0);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const currentSelected = selected
    ? (data.menu.find((item) => item.id === selected.id) ?? selected)
    : null;
  const filtered = data.menu.filter(
    (item) =>
      (category === "All" || item.category === category) &&
      item.name.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <>
      {data.ingredients.length === 0 && (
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
      <div className="menu-studio">
        <section className="backend-card menu-library">
          <div className="menu-library-heading">
            <div>
              <h2>
                Menu items <small>({data.menu.length})</small>
              </h2>
            </div>
            {data.role === "owner" && (
              <button
                onClick={() => {
                  setSelected(null);
                  setVersion((v) => v + 1);
                }}
              >
                + New dish
              </button>
            )}
          </div>
          <label className="menu-search">
            Find a dish
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search your menu…"
              type="search"
            />
          </label>
          <div
            className="menu-categories"
            role="group"
            aria-label="Menu categories"
          >
            {["All", "Main Course", "Snacks", "Drinks", "Dessert"].map(
              (value) => (
                <button
                  key={value}
                  aria-pressed={category === value}
                  onClick={() => setCategory(value)}
                >
                  {value}
                </button>
              ),
            )}
          </div>
          <div className="menu-dish-grid">
            {filtered.map((item) => {
              const remaining =
                item.available_quantity ?? item.remaining_quantity;
              return (
                <button
                  className="menu-dish"
                  key={item.id}
                  aria-pressed={selected?.id === item.id}
                  onClick={() => {
                    setSelected(item);
                    setVersion((v) => v + 1);
                  }}
                >
                  <Image
                    src={item.image || defaultMenuImage}
                    width={240}
                    height={160}
                    alt=""
                  />
                  <span className="menu-dish-copy">
                    <small>{item.category}</small>
                    <strong>{item.name}</strong>
                    <span>
                      {formatMoney(item.price_cents)}{" "}
                      <small>
                        ·{" "}
                        {!item.available
                          ? "Unavailable"
                          : remaining === 0
                            ? "Sold Out"
                            : "Available"}
                      </small>
                    </span>
                    <small
                      className={`menu-quantity menu-quantity-${
                        remaining === null
                          ? "unset"
                          : remaining === 0
                            ? "sold-out"
                            : remaining <= 5
                              ? "low"
                              : "available"
                      }`}
                    >
                      {remaining === null
                        ? "Quantity not set"
                        : remaining === 0
                          ? "0 remaining"
                          : remaining <= 5
                            ? `Low stock · ${remaining} remaining`
                            : `${remaining} remaining`}
                    </small>
                    <small>{item.recipes.length} ingredients per serving</small>
                  </span>
                </button>
              );
            })}
          </div>
          {!filtered.length && (
            <div className="modern-empty">
              <Utensils size={30} />
              <h3>
                {data.menu.length
                  ? "No matching dishes"
                  : "Your first dish starts here"}
              </h3>
              <p>
                {data.menu.length
                  ? "Try another name or category."
                  : "Choose New dish, add a photo and price, then build its recipe in the editor."}
              </p>
            </div>
          )}
        </section>
        <div className="menu-editor-panel">
          {data.role === "owner" ? (
            <MenuForm
              key={version}
              selected={currentSelected}
              data={data}
              reload={reload}
            />
          ) : (
            <MenuQuantityForm
              key={version}
              selected={currentSelected}
              data={data}
              reload={reload}
            />
          )}
          <div className="menu-next-step">
            <strong>What’s next?</strong>
            <p>Receive stock for your recipes, then publish your restaurant.</p>
            <Link href="/inventory">Receive stock →</Link>
          </div>
        </div>
      </div>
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
      <div className="backend-card">
        <h2>Sales limit</h2>
        <p>Select a menu item to update its quantity.</p>
      </div>
    );
  return (
    <form className="backend-card" onSubmit={submit}>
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
      <button type="submit" disabled={busy || !!limitError}>
        {busy ? "Saving..." : "Update sales limit"}
      </button>
      <p role="status">{message}</p>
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
  const [recipes, setRecipes] = useState(
    () =>
      selected?.recipes.map((r) => ({
        ...r,
        quantity: String(r.quantity),
      })) ?? [{ ingredientId: "", quantity: "" }],
  );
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
  const parsedRecipes = recipes.map((r) => ({
    ...r,
    quantity: Number(r.quantity),
  }));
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
    if (busy || preparingPhoto || limitError) return;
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
    const f = new FormData(event.currentTarget);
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
    <form className="backend-card" onSubmit={submit}>
      <h2>{selected ? "Edit" : "New"} menu item</h2>
      <div className="backend-menu-photo">
        {image !== defaultMenuImage && (
          <Image
            src={image}
            width={160}
            height={120}
            alt="Menu photo preview"
          />
        )}
        <div>
          <strong>Menu photo</strong>
          <p>
            Optional. JPG, PNG, or WebP up to 10 MB.{" "}
            <strong>Recommended size:</strong> 800 × 600 px (4:3 landscape
            ratio) for customer menu cards.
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
      </div>
      <label>
        Name
        <input
          name="name"
          required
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
      <div className="backend-grid">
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
            name="remainingQuantity"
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
        <label>
          Category
          <select
            name="category"
            value={dishCategory}
            onChange={(event) =>
              setDishCategory(event.target.value as SavedMenu["category"])
            }
          >
            {["Main Course", "Snacks", "Drinks", "Dessert"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      </div>
      <div
        className="menu-pricing-guide"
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
                    ? "Suggestion · Below break-even"
                    : priceEvaluation.status === "below-minimum"
                      ? `Suggestion · Below ${pricing.minimumMarginPercent}% margin`
                      : `Profitable · ${priceEvaluation.marginPercent}% margin`}
                </span>
              </div>
              <div className="menu-pricing-actions">
                <button
                  type="button"
                  onClick={() =>
                    setPrice((pricing.minimumProfitPriceCents / 100).toFixed(2))
                  }
                >
                  Use min ({formatMoney(pricing.minimumProfitPriceCents)})
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPrice((pricing.recommendedPriceCents / 100).toFixed(2))
                  }
                >
                  Use target {pricing.recommendedMarginPercent}% (
                  {formatMoney(pricing.recommendedPriceCents)})
                </button>
              </div>
            </div>
            <div className="menu-pricing-grid">
              <div className="menu-pricing-stat">
                <span>Raw &amp; prepared ingredients</span>
                <strong>{formatMoney(pricing.ingredientCostCents)}</strong>
                <small>
                  {pricing.lines.length} recipe{" "}
                  {pricing.lines.length === 1 ? "line" : "lines"}
                  {pricing.hasEstimatedCosts ? " (includes baseline est.)" : ""}
                </small>
              </div>
              <div className="menu-pricing-stat">
                <span>Kitchen utilities &amp; packaging</span>
                <strong>
                  {formatMoney(
                    pricing.kitchenOverheadCents + pricing.packagingCostCents,
                  )}
                </strong>
                <small>
                  Prep/utilities {formatMoney(pricing.kitchenOverheadCents)} +
                  packaging {formatMoney(pricing.packagingCostCents)}
                </small>
              </div>
              <div className="menu-pricing-stat">
                <span>Break-even cost (0% profit)</span>
                <strong>{formatMoney(pricing.breakEvenCents)}</strong>
                <small>Total cost per serving</small>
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
            </div>
            <ul
              className="menu-pricing-lines"
              aria-label="Ingredient cost breakdown"
            >
              {pricing.lines.map((line) => (
                <li key={line.ingredientId}>
                  {line.name}: {line.quantity} {line.unitLabel} ={" "}
                  <strong>{formatMoney(line.lineCostCents)}</strong>
                  {line.source === "estimated" ? " (est.)" : ""}
                </li>
              ))}
            </ul>
            <p className="menu-pricing-feedback">
              {priceEvaluation.status === "below-cost" ? (
                <>
                  Your current price ({formatMoney(enteredPriceCents)}) is{" "}
                  {formatMoney(pricing.breakEvenCents - enteredPriceCents)}{" "}
                  below the estimated break-even cost per serving. Suggested
                  minimum price to gain a {pricing.minimumMarginPercent}% profit
                  margin is{" "}
                  <strong>
                    {formatMoney(pricing.minimumProfitPriceCents)}
                  </strong>{" "}
                  (suggestion only — you can still save your price).
                </>
              ) : priceEvaluation.status === "below-minimum" ? (
                <>
                  Your current price ({formatMoney(enteredPriceCents)}) covers
                  costs with +{formatMoney(priceEvaluation.profitCents)} profit
                  per serving ({priceEvaluation.marginPercent}% margin).
                  Suggested minimum price for a healthier{" "}
                  {pricing.minimumMarginPercent}% profit margin is{" "}
                  <strong>
                    {formatMoney(pricing.minimumProfitPriceCents)}
                  </strong>{" "}
                  (suggestion only — you can still save your price).
                </>
              ) : (
                <>
                  At {formatMoney(enteredPriceCents)}, you earn an estimated{" "}
                  <strong>+{formatMoney(priceEvaluation.profitCents)}</strong>{" "}
                  profit per serving ({priceEvaluation.marginPercent}% margin)
                  after raw ingredients, kitchen overhead, and packaging.
                </>
              )}
            </p>
          </>
        ) : (
          <p className="menu-pricing-feedback">
            <strong>Suggested minimum price for profit:</strong> Choose your
            recipe ingredients and quantities per serving below to calculate raw
            ingredient costs, kitchen utilities/packaging overhead, and the
            suggested minimum selling price (suggestion only — you can still set
            any price).
          </p>
        )}
      </div>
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
      <h2>Ingredients &amp; prepared components per serving</h2>
      <p>
        Use raw chicken and prepared rice in the same dish.{" "}
        <Link href="/preparation">Prepare rice, sauces, or soup</Link> before
        service. Saving a menu never consumes stock.
      </p>
      <p>
        Missing an ingredient?{" "}
        <Link
          href="/ingredient/setup"
          target="_blank"
          rel="noopener noreferrer"
        >
          Add an ingredient (opens in a new tab)
        </Link>
        , then{" "}
        <button type="button" onClick={() => void reload()}>
          Refresh ingredients
        </button>{" "}
        to use it here.
      </p>
      {recipes.map((r, index) => (
        <div className="backend-recipe" key={index}>
          <select
            aria-label={`Recipe ingredient ${index + 1}`}
            required
            value={r.ingredientId}
            onChange={(event) =>
              setRecipes((rows) =>
                rows.map((v, i) =>
                  i === index ? { ...v, ingredientId: event.target.value } : v,
                ),
              )
            }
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
                        ? "portions"
                        : formatUnitDisplay(i.unit)}
                      )
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          <input
            aria-label={`Quantity per serving ${index + 1}`}
            type="number"
            min="0.0001"
            step="0.0001"
            max="1000000000"
            required
            value={r.quantity}
            onChange={(event) =>
              setRecipes((rows) =>
                rows.map((v, i) =>
                  i === index ? { ...v, quantity: event.target.value } : v,
                ),
              )
            }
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
      ))}
      <button
        type="button"
        onClick={() =>
          setRecipes((rows) => [...rows, { ingredientId: "", quantity: "" }])
        }
      >
        Add ingredient
      </button>
      <label>
        <input
          name="available"
          type="checkbox"
          defaultChecked={selected?.available}
        />
        Available to order
      </label>
      <button
        type="submit"
        disabled={busy || preparingPhoto || !recipes.length || !!limitError}
      >
        Save menu item
      </button>
      <p role="status">{message}</p>
    </form>
  );
}
