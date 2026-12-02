import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CookingPot,
  Plus,
  Search,
  X,
} from "lucide-react";
import type { Ingredient, Workspace } from "@/lib/backend/types";
import { usePreparationMutation } from "@/lib/backend/use-preparation-mutation";
import { formatUnitDisplay } from "@/lib/units";
import menuStyles from "./menu-page.module.css";
import styles from "./component-recipes.module.css";

type RecipeRow = { ingredientId: string; quantity: string };

const SAVED_MESSAGE = "Production recipe saved.";
const MORPH_IN_MS = 480;
const MORPH_OUT_MS = 380;

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

function formatAmount(quantity: number) {
  return Number(quantity.toFixed(4)).toString();
}

export default function ComponentRecipes({
  data,
  reload,
}: {
  data: Workspace;
  reload: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);

  const components = useMemo(
    () => data.ingredients.filter((item) => item.kind === "prepared"),
    [data.ingredients],
  );
  const ingredientsById = useMemo(
    () => new Map(data.ingredients.map((item) => [item.id, item])),
    [data.ingredients],
  );

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function openRecipe(button: HTMLButtonElement, id: string) {
    trigger.current = button;
    setNotice("");
    setEditing(id);
  }

  function closeRecipe() {
    setEditing(null);
    trigger.current?.focus();
  }

  if (data.preparationRecipes === undefined) {
    return (
      <div className="backend-card">
        <h2>Production recipes need database setup</h2>
        <p>
          Apply the kitchen preparation migration to manage production recipes.
        </p>
      </div>
    );
  }

  const recipes = data.preparationRecipes;
  const query = search.trim().toLowerCase();
  const filtered = query
    ? components.filter((item) => item.name.toLowerCase().includes(query))
    : components;

  function summary(item: Ingredient) {
    const rows = recipes.filter((r) => r.componentId === item.id);
    if (!rows.length) return "No ingredients yet";
    if (rows.length === 1) {
      const ingredient = ingredientsById.get(rows[0].ingredientId);
      const unit = formatUnitDisplay(ingredient?.unit);
      return `${ingredient?.name ?? "Unknown ingredient"} · ${formatAmount(
        rows[0].quantity,
      )}${unit ? ` ${unit}` : ""} per portion`;
    }
    const names = rows
      .slice(0, 2)
      .map((r) => ingredientsById.get(r.ingredientId)?.name ?? "Unknown");
    const extra = rows.length - names.length;
    return `${names.join(", ")}${extra ? ` +${extra} more` : ""} · ${plural(
      rows.length,
      "ingredient",
      "ingredients",
    )}`;
  }

  function usedIn(item: Ingredient) {
    return data.menu.filter((dish) =>
      dish.recipes.some((r) => r.ingredientId === item.id),
    ).length;
  }

  const newButton = (
    <button
      className={menuStyles.primary}
      type="button"
      onClick={(event) => openRecipe(event.currentTarget, "new")}
    >
      <Plus size={16} aria-hidden="true" /> New production recipe
    </button>
  );

  return (
    <section
      className={styles.recipes}
      aria-labelledby="component-recipes-title"
    >
      <h2 id="component-recipes-title" className={styles.srOnly}>
        Production Recipes
      </h2>
      {components.length > 0 && (
        <div className={`${menuStyles.toolbar} ${styles.toolbar}`}>
          <label className={`${menuStyles.search} ${styles.search}`}>
            <Search size={17} aria-hidden="true" />
            <input
              aria-label="Find a prepared item"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search prepared items…"
              type="search"
            />
          </label>
          {newButton}
        </div>
      )}

      {components.length === 0 ? (
        <div className={styles.empty}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <CookingPot size={24} />
          </span>
          <h3>Create your first production recipe</h3>
          <p>
            Turn raw ingredients into prepped items like cooked rice or sauces,
            then use them in your dishes.
          </p>
          {newButton}
        </div>
      ) : (
        <div className={styles.table}>
          <div className={styles.tableHead} aria-hidden="true">
            <span>Prepared item</span>
            <span>Available</span>
            <span>Used in</span>
            <span />
          </div>
          {filtered.length === 0 ? (
            <p className={styles.noResults}>
              No prepared items match “{search.trim()}”.
            </p>
          ) : (
            <ul className={styles.list}>
              {filtered.map((item) => {
                const available = item.availableStock ?? 0;
                const dishes = usedIn(item);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={styles.row}
                      aria-label={`${item.name} ${available} portions available`}
                      aria-pressed={editing === item.id}
                      onClick={(event) =>
                        openRecipe(event.currentTarget, item.id)
                      }
                    >
                      <span className={styles.itemCell}>
                        <strong>{item.name}</strong>
                        <small>{summary(item)}</small>
                      </span>
                      <span className={styles.availableCell}>
                        <span
                          className={styles.badge}
                          data-status={available > 0 ? "in" : "out"}
                        >
                          {available > 0 ? "In stock" : "Out of stock"}
                        </span>
                        <small>
                          {plural(available, "portion", "portions")}
                        </small>
                      </span>
                      <span className={styles.usedCell}>
                        {dishes ? plural(dishes, "dish", "dishes") : "Not used"}
                      </span>
                      <ChevronRight
                        className={styles.chevron}
                        size={16}
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {editing !== null && (
        <ComponentDrawer
          key={editing}
          selected={components.find((item) => item.id === editing)}
          data={data}
          reload={reload}
          onClose={closeRecipe}
          onSaved={() => {
            setNotice(SAVED_MESSAGE);
            closeRecipe();
          }}
        />
      )}

      {notice &&
        createPortal(
          <div
            className={menuStyles.notification}
            role="status"
            aria-live="polite"
          >
            <CircleCheck size={16} aria-hidden="true" />
            <span>{notice}</span>
            <button
              className={menuStyles.notificationDismiss}
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setNotice("")}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>,
          document.body,
        )}
    </section>
  );
}

function ComponentDrawer({
  selected,
  data,
  reload,
  onSaved,
  onClose,
}: {
  onSaved: () => void;
  onClose: () => void;
  selected?: Ingredient;
  data: Workspace;
  reload: () => Promise<void>;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [id] = useState(() => selected?.id ?? crypto.randomUUID());
  const [name, setName] = useState(selected?.name ?? "");
  const [rows, setRows] = useState<RecipeRow[]>(() => {
    const existing =
      data.preparationRecipes
        ?.filter((r) => r.componentId === selected?.id)
        .map((r) => ({
          ingredientId: r.ingredientId,
          quantity: String(r.quantity),
        })) ?? [];
    return selected ? existing : [{ ingredientId: "", quantity: "" }];
  });
  const [error, setError] = useState("");
  const [showMissing, setShowMissing] = useState(false);
  const { busy, message, save } = usePreparationMutation(reload);
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const rawIngredients = useMemo(
    () => data.ingredients.filter((i) => i.kind !== "prepared"),
    [data.ingredients],
  );

  useEffect(() => {
    heading.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  // Morph: the panel stays full height and grows sideways out of the right
  // edge of the screen; its leading edge starts rounded and flattens as it
  // settles. Closing plays the same shape change back into the edge.
  function morphFrames(): Keyframe[] | null {
    const panel = panelRef.current;
    if (!panel) return null;
    // Measure the panel's resting box, not a frame of a running morph.
    panel.getAnimations().forEach((animation) => animation.cancel());
    const to = panel.getBoundingClientRect();
    const edge = window.innerWidth;
    const frame = (width: number, radius: number) => ({
      top: `${to.top}px`,
      left: `${edge - width}px`,
      width: `${width}px`,
      height: `${to.height}px`,
      right: "auto",
      bottom: "auto",
      borderRadius: `${radius}px 0 0 ${radius}px`,
    });
    return [frame(0, 48), frame(to.width, 0)];
  }

  function prefersReducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  useLayoutEffect(() => {
    if (prefersReducedMotion()) return;
    const frames = morphFrames();
    if (!frames) return;
    panelRef.current?.animate(frames, {
      duration: MORPH_IN_MS,
      easing: "cubic-bezier(0.32, 0.72, 0, 1)",
    });
    formRef.current?.animate(
      [{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 1 }],
      { duration: MORPH_IN_MS, easing: "ease-out" },
    );
    // Runs once when the drawer opens.
  }, []);

  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  function dismiss(after: () => void) {
    if (closingRef.current) return;
    closingRef.current = true;
    const frames = prefersReducedMotion() ? null : morphFrames();
    if (!frames) {
      after();
      return;
    }
    setClosing(true);
    formRef.current?.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 120,
      fill: "forwards",
    });
    const animation = panelRef.current?.animate(frames.reverse(), {
      duration: MORPH_OUT_MS,
      easing: "cubic-bezier(0.32, 0.72, 0, 1)",
      fill: "forwards",
    });
    if (!animation) {
      after();
      return;
    }
    animation.finished.then(after, after);
  }
  const requestClose = () => {
    if (!busy) dismiss(onClose);
  };

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) requestClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  function updateRow(index: number, patch: Partial<RecipeRow>) {
    setError("");
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!rows.length) {
      setError("Add at least one ingredient.");
      return;
    }
    if (rows.some((row) => !row.ingredientId)) {
      setShowMissing(true);
      setError("Choose an ingredient for each row.");
      return;
    }
    void save(
      "preparation/components",
      {
        id,
        name,
        recipes: rows.map((r) => ({ ...r, quantity: Number(r.quantity) })),
      },
      SAVED_MESSAGE,
    ).then((ok) => {
      if (ok) dismiss(onSaved);
    });
  }

  const saveError = message && message !== SAVED_MESSAGE ? message : "";

  return createPortal(
    <div
      className={styles.drawerRoot}
      data-closing={closing || undefined}
      inert={closing || undefined}
    >
      <div
        className={styles.backdrop}
        aria-hidden="true"
        onClick={requestClose}
      />
      <aside
        ref={panelRef}
        className={styles.drawer}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
      >
        <form
          ref={formRef}
          className={styles.drawerForm}
          onSubmit={submit}
          noValidate={false}
        >
          <header className={styles.drawerHeader}>
            <h2 id={headingId} ref={heading} tabIndex={-1}>
              {selected ? "Edit" : "New"} production recipe
            </h2>
            <button
              type="button"
              className={styles.iconButton}
              aria-label="Close"
              onClick={requestClose}
              disabled={busy}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>

          <fieldset className={styles.drawerBody} disabled={busy}>
            <label className={styles.field}>
              <span>Prepared item name</span>
              <input
                required
                maxLength={120}
                value={name}
                placeholder="Cooked rice"
                onChange={(e) => setName(e.target.value)}
              />
            </label>

            <div className={styles.recipeBlock}>
              <p className={styles.recipeIntro}>
                For <strong>1 portion</strong> you need:
              </p>

              {rows.length > 0 && (
                <div className={styles.ingredientHead} aria-hidden="true">
                  <span>Ingredient</span>
                  <span>Amount</span>
                </div>
              )}

              {rows.length === 0 ? (
                <p className={styles.noIngredients}>No ingredients yet.</p>
              ) : (
                <ul className={styles.ingredientList}>
                  {rows.map((row, index) => {
                    const ingredient = rawIngredients.find(
                      (i) => i.id === row.ingredientId,
                    );
                    const taken = new Set(
                      rows
                        .filter((_, i) => i !== index)
                        .map((r) => r.ingredientId),
                    );
                    return (
                      <li key={index} className={styles.ingredientRow}>
                        <IngredientPicker
                          label={`Raw ingredient ${index + 1}`}
                          value={row.ingredientId}
                          options={rawIngredients.filter(
                            (i) => !taken.has(i.id),
                          )}
                          invalid={showMissing && !row.ingredientId}
                          onChange={(ingredientId) =>
                            updateRow(index, { ingredientId })
                          }
                        />
                        <label className={styles.amount}>
                          <input
                            aria-label="Amount per portion"
                            type="number"
                            inputMode="decimal"
                            min="0.0001"
                            max="1000000000"
                            step="0.0001"
                            required
                            placeholder="0"
                            value={row.quantity}
                            onChange={(e) =>
                              updateRow(index, { quantity: e.target.value })
                            }
                          />
                          <span className={styles.unit}>
                            {formatUnitDisplay(ingredient?.unit) || "unit"}
                          </span>
                        </label>
                        <button
                          type="button"
                          className={styles.iconButton}
                          aria-label={`Remove ingredient ${index + 1}`}
                          onClick={() =>
                            setRows((current) =>
                              current.filter((_, i) => i !== index),
                            )
                          }
                        >
                          <X size={16} aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              <button
                type="button"
                className={styles.addButton}
                onClick={() => {
                  setError("");
                  setRows((current) => [
                    ...current,
                    { ingredientId: "", quantity: "" },
                  ]);
                }}
              >
                <Plus size={16} aria-hidden="true" /> Add ingredient
              </button>
            </div>

            {(error || saveError) && (
              <p className={styles.formError} role="alert">
                {error || saveError}
              </p>
            )}
          </fieldset>

          <footer className={styles.drawerFooter}>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={requestClose}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={styles.primaryButton}
              disabled={busy}
            >
              {busy ? "Saving…" : "Save recipe"}
            </button>
          </footer>
        </form>
      </aside>
    </div>,
    document.body,
  );
}

function IngredientPicker({
  label,
  value,
  options,
  invalid,
  onChange,
}: {
  label: string;
  value: string;
  options: Ingredient[];
  invalid: boolean;
  onChange: (id: string) => void;
}) {
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const selected = options.find((o) => o.id === value);
  const matches = query.trim()
    ? options.filter((o) =>
        o.name.toLowerCase().includes(query.trim().toLowerCase()),
      )
    : options;
  const activeIndex = Math.min(active, Math.max(matches.length - 1, 0));

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    function onPointerDown(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function openList() {
    setQuery("");
    setActive(
      Math.max(
        options.findIndex((o) => o.id === value),
        0,
      ),
    );
    setOpen(true);
  }

  function choose(option: Ingredient | undefined) {
    if (!option) return;
    onChange(option.id);
    setOpen(false);
    buttonRef.current?.focus();
  }

  return (
    <div className={styles.picker} ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.pickerTrigger}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${selected?.name ?? "not chosen"}`}
        data-invalid={invalid || undefined}
        data-empty={!selected || undefined}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            openList();
          }
        }}
      >
        <span>{selected?.name ?? "Choose ingredient"}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className={styles.pickerPopover}>
          <div className={styles.pickerSearch}>
            <Search size={15} aria-hidden="true" />
            <input
              ref={searchRef}
              type="text"
              role="combobox"
              aria-label={`Search ${label.toLowerCase()}`}
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={
                matches[activeIndex]
                  ? `${listId}-${matches[activeIndex].id}`
                  : undefined
              }
              placeholder="Search ingredients"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActive((i) => Math.min(i + 1, matches.length - 1));
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActive((i) => Math.max(i - 1, 0));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  choose(matches[activeIndex]);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setOpen(false);
                  buttonRef.current?.focus();
                } else if (event.key === "Tab") {
                  setOpen(false);
                }
              }}
            />
          </div>
          <ul id={listId} role="listbox" aria-label={label}>
            {matches.length === 0 ? (
              <li className={styles.pickerEmpty} role="presentation">
                No matching ingredients
              </li>
            ) : (
              matches.map((option, index) => (
                <li
                  key={option.id}
                  id={`${listId}-${option.id}`}
                  role="option"
                  aria-selected={option.id === value}
                  data-active={index === activeIndex || undefined}
                  onPointerEnter={() => setActive(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(option)}
                >
                  <span>{option.name}</span>
                  <small>{formatUnitDisplay(option.unit)}</small>
                  {option.id === value && (
                    <Check size={15} aria-hidden="true" />
                  )}
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
