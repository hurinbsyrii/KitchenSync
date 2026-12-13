"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import {
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock3,
  CookingPot,
  History,
  PackageCheck,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import WorkspaceSidebar from "@/components/workspace-sidebar";
import { LoadingIndicator } from "@/components/loading-indicator";
import { api } from "@/lib/backend/client";
import { usePreparationMutation } from "@/lib/backend/use-preparation-mutation";
import type { Batch, Ingredient, Workspace } from "@/lib/backend/types";
import { formatUnitDisplay } from "@/lib/units";
import "@/app/employees/new/employee.css";
import "./workspace-dashboard.css";
import "./workspace-modern.css";
import "./preparation.css";

const malaysiaZone = "Asia/Kuala_Lumpur";
const dayInMalaysia = new Intl.DateTimeFormat("en-MY", {
  timeZone: malaysiaZone,
  dateStyle: "medium",
});
const clockInMalaysia = new Intl.DateTimeFormat("en-MY", {
  timeZone: malaysiaZone,
  timeStyle: "short",
});
const dateTimeInMalaysia = new Intl.DateTimeFormat("en-MY", {
  timeZone: malaysiaZone,
  dateStyle: "medium",
  timeStyle: "short",
});
const dayMs = 24 * 60 * 60 * 1000;
const expiringSoonMs = 2 * 60 * 60 * 1000;
const METER_BARS = 14;
const stockQuantity = new Intl.NumberFormat("en-MY", {
  maximumFractionDigits: 4,
});

function formatTime(value: string | number) {
  const timestamp = typeof value === "string" ? Date.parse(value) : value;
  return Number.isFinite(timestamp)
    ? dateTimeInMalaysia.format(timestamp)
    : "No expiry recorded";
}

function formatUseBy(deadline: number, now: number) {
  const day = dayInMalaysia.format(deadline);
  if (day === dayInMalaysia.format(now))
    return `Today, ${clockInMalaysia.format(deadline)}`;
  if (day === dayInMalaysia.format(now + dayMs))
    return `Tomorrow, ${clockInMalaysia.format(deadline)}`;
  return formatTime(deadline);
}

function malaysiaTimeInput(hoursAhead = 4) {
  const date = new Date(Date.now() + hoursAhead * 60 * 60 * 1000);
  return new Date(date.getTime() + 8 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 16);
}
function preparedUnitLabel(unit: string | null | undefined, quantity?: number) {
  if (unit?.startsWith("part")) return formatUnitDisplay(unit);
  return quantity === 1 ? "portion" : "portions";
}
function batchDeadline(batch: Batch) {
  // Date-only expiry includes the entire date in Malaysia, as in stock availability.
  return Math.min(
    batch.use_by ? Date.parse(batch.use_by) : Infinity,
    batch.expiry_date
      ? Date.parse(`${batch.expiry_date}T00:00:00+08:00`) + dayMs
      : Infinity,
  );
}

function preparationAvailability(data: Workspace, components: Ingredient[]) {
  const ingredients = new Map(data.ingredients.map((item) => [item.id, item]));
  return components.map((component) => {
    const recipe = (data.preparationRecipes ?? [])
      .filter((row) => row.componentId === component.id)
      .map((row) => ({ ...row, item: ingredients.get(row.ingredientId) }));
    let maxPortions = null;
    if (
      recipe.length &&
      recipe.every(({ item }) => item?.availableStock != null)
    ) {
      // Compare at the stock and recipe precision before rounding down to whole portions.
      maxPortions = Math.min(
        ...recipe.map(({ item, quantity }) =>
          Math.floor(
            Math.round((item?.availableStock ?? 0) * 10_000) /
              Math.round(quantity * 10_000),
          ),
        ),
      );
    }
    return { component, recipe, maxPortions };
  });
}

type PreparationAvailability = ReturnType<
  typeof preparationAvailability
>[number];

function availabilityLabel({ recipe, maxPortions }: PreparationAvailability) {
  if (!recipe.length) return "Recipe needed";
  if (maxPortions === null) return "Stock unavailable";
  if (maxPortions === 0) return "Less than 1 portion";
  return `Up to ${stockQuantity.format(maxPortions)} ${maxPortions === 1 ? "portion" : "portions"}`;
}

function RecipeAvailability({
  items,
  onPrepare,
  focusedIngredientId,
  focusItem,
}: {
  items: PreparationAvailability[];
  onPrepare: (componentId: string) => void;
  focusedIngredientId?: string;
  focusItem: (item: HTMLElement | null) => void;
}) {
  return (
    <section
      className="prep-tile prep-tile--avail prep-availability"
      aria-labelledby="prep-availability-title"
    >
      <header className="prep-card-head">
        <div>
          <h2 id="prep-availability-title">What can I prepare?</h2>
        </div>
      </header>
      <ul className="prep-avail-list">
        {items.map((entry) => {
          const canMake = (entry.maxPortions ?? 0) > 0;
          return (
            <li key={entry.component.id}>
              <details className="prep-avail-item">
                <summary
                  ref={
                    entry.component.id === focusedIngredientId
                      ? focusItem
                      : undefined
                  }
                >
                  <ChevronRight
                    className="prep-chevron"
                    size={16}
                    aria-hidden="true"
                  />
                  <span className="prep-avail-name">
                    {entry.component.name}
                  </span>
                  <span
                    className="prep-capacity"
                    data-tone={canMake ? "ok" : "none"}
                  >
                    {availabilityLabel(entry)}
                  </span>
                </summary>
                {entry.recipe.length ? (
                  <dl className="prep-availability-ingredients">
                    {entry.recipe.map(({ ingredientId, item, quantity }) => {
                      const unit = formatUnitDisplay(item?.unit);
                      return (
                        <div key={ingredientId}>
                          <dt>{item?.name ?? "Ingredient"}</dt>
                          <dd>
                            {item?.availableStock == null
                              ? "Stock unavailable"
                              : `${stockQuantity.format(item.availableStock)} ${unit} available`}
                            {" · "}
                            {stockQuantity.format(quantity)} {unit} per portion
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                ) : (
                  <p className="prep-availability-ingredients">
                    This item has no production recipe yet.
                  </p>
                )}
              </details>
              {canMake && (
                <button
                  type="button"
                  className="prep-row-action"
                  aria-haspopup="dialog"
                  aria-label={`Prepare ${entry.component.name}`}
                  onClick={() => onPrepare(entry.component.id)}
                >
                  Prepare
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function PreparationPage({
  focusedIngredientId,
}: {
  focusedIngredientId?: string;
}) {
  const [{ data, stockAsOf }, setWorkspace] = useState<{
    data: Workspace | null;
    stockAsOf: number;
  }>({ data: null, stockAsOf: 0 });
  const [error, setError] = useState("");
  const [tab, setTab] = useState("stock");
  const [addingBatch, setAddingBatch] = useState<string | null>(null);
  const [batchNotice, setBatchNotice] = useState("");
  const reload = useCallback(async () => {
    const next = await api<Workspace>("workspace");
    setWorkspace({ data: next, stockAsOf: Date.now() });
    setError("");
  }, []);
  useEffect(() => {
    let active = true;
    void api<Workspace>("workspace")
      .then((next) => {
        if (active) setWorkspace({ data: next, stockAsOf: Date.now() });
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message);
      });
    const refresh = () =>
      void reload().catch((cause: Error) => {
        if (active) setError(cause.message);
      });
    window.addEventListener("focus", refresh);
    const timer = window.setInterval(refresh, 30000);
    return () => {
      window.clearInterval(timer);
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, [reload]);
  const components =
    data?.ingredients.filter((i) => i.kind === "prepared") ?? [];
  const availability =
    data && tab === "stock" ? preparationAvailability(data, components) : [];
  const ready = data?.preparationRecipes !== undefined;

  function openPrepare(componentId = "") {
    setBatchNotice("");
    setAddingBatch(componentId);
  }

  return (
    <div className="employee-workspace backend-workspace prep-workspace">
      <a className="employee-skip" href="#preparation-main">
        Skip to main content
      </a>
      <WorkspaceSidebar active="preparation" />
      <div className="employee-body">
        <header className="employee-topbar">
          <h1 className="workspace-topbar-title">Kitchen preparation</h1>
          <span className="employee-owner-badge">
            <ShieldCheck size={14} aria-hidden="true" />
            {data?.company.name || "Kitchen workspace"}
          </span>
        </header>
        <main
          className="employee-main backend-main preparation-main"
          id="preparation-main"
        >
          {ready && (
            <div
              className="prep-views"
              role="group"
              aria-label="Preparation views"
            >
              {[
                ["stock", "Prepared stock", PackageCheck],
                ["history", "History", History],
              ].map(([value, label, Icon]) => (
                <button
                  key={value as string}
                  type="button"
                  aria-pressed={tab === value}
                  onClick={() => setTab(value as string)}
                >
                  <Icon size={16} aria-hidden="true" />
                  {label as string}
                </button>
              ))}
            </div>
          )}
          {error && (
            <p className="backend-message" role="alert">
              {error}{" "}
              <button
                onClick={() =>
                  void reload().catch((e: Error) => setError(e.message))
                }
              >
                Retry
              </button>
            </p>
          )}
          {!data && !error && <LoadingIndicator />}
          {data && !ready && (
            <div className="prep-card prep-empty">
              <h2>Kitchen preparation needs database setup</h2>
              <p>
                The kitchen preparation database migration must be applied
                before this feature can be used.
              </p>
            </div>
          )}
          {data && ready && tab === "stock" && (
            <section className="prep-stock-tab" aria-label="Prepared stock">
              <p className="prep-batch-notice" role="status">
                {batchNotice && <CircleCheck size={16} aria-hidden="true" />}
                {batchNotice}
              </p>
              {components.length === 0 ? (
                <div className="prep-card prep-empty">
                  <span className="prep-empty-icon" aria-hidden="true">
                    <CookingPot size={24} />
                  </span>
                  <h2>No production recipes yet</h2>
                  {data.role === "owner" ? (
                    <Link
                      className="prep-button"
                      data-variant="primary"
                      href="/menu?view=components"
                    >
                      View Production Recipes
                    </Link>
                  ) : (
                    <p>
                      Ask an owner to add a recipe before preparing a batch.
                    </p>
                  )}
                </div>
              ) : (
                <PreparedStock
                  data={data}
                  now={stockAsOf}
                  reload={reload}
                  availability={availability}
                  onPrepare={openPrepare}
                  canPrepare={components.length > 0}
                  focusedIngredientId={focusedIngredientId}
                />
              )}
              {addingBatch !== null && (
                <PrepareForm
                  availability={availability}
                  initialComponentId={addingBatch}
                  data={data}
                  reload={reload}
                  onClose={() => setAddingBatch(null)}
                  onSaved={setBatchNotice}
                />
              )}
            </section>
          )}
          {data && ready && tab === "history" && (
            <PreparationHistory data={data} now={stockAsOf} />
          )}
        </main>
      </div>
    </div>
  );
}

type ActivityFilter = "all" | "prepared" | "adjustments";

function PreparationHistory({ data, now }: { data: Workspace; now: number }) {
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [historySearch, setHistorySearch] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const filterWrapRef = useRef<HTMLDivElement>(null);
  const filterTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!filterOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (!filterWrapRef.current?.contains(event.target as Node)) {
        setFilterOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setFilterOpen(false);
        filterTriggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [filterOpen]);
  const ingredients = new Map(data.ingredients.map((item) => [item.id, item]));
  const runs = (data.preparations ?? []).filter(
    (run) => ingredients.get(run.component_id)?.kind !== "raw",
  );
  const adjustments = (data.preparationMovements ?? []).filter(
    (movement) =>
      movement.reason === "waste" || movement.reason === "correction",
  );
  const historyQuery = historySearch.trim().toLowerCase();
  const entries = [
    ...(filter === "adjustments"
      ? []
      : runs.map((run) => ({
          kind: "run" as const,
          at: run.created_at,
          run,
        }))),
    ...(filter === "prepared"
      ? []
      : adjustments.map((movement) => ({
          kind: "adjustment" as const,
          at: movement.created_at,
          movement,
        }))),
  ]
    .filter((entry) => {
      if (!historyQuery) return true;
      const itemId =
        entry.kind === "run"
          ? entry.run.component_id
          : entry.movement.ingredient_id;
      const itemName = ingredients.get(itemId)?.name ?? "";
      const note =
        entry.kind === "adjustment" ? (entry.movement.note ?? "") : "";
      return `${itemName} ${note}`.toLowerCase().includes(historyQuery);
    })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const groups: { day: string; items: typeof entries }[] = [];
  for (const entry of entries) {
    const day = dayInMalaysia.format(new Date(entry.at));
    const label =
      day === dayInMalaysia.format(now)
        ? "Today"
        : day === dayInMalaysia.format(now - dayMs)
          ? "Yesterday"
          : day;
    const last = groups[groups.length - 1];
    if (last?.day === label) last.items.push(entry);
    else groups.push({ day: label, items: [entry] });
  }

  const filters: [ActivityFilter, string, number][] = [
    ["all", "All", runs.length + adjustments.length],
    ["prepared", "Prepared", runs.length],
    ["adjustments", "Waste & corrections", adjustments.length],
  ];

  return (
    <section
      className="prep-card prep-history-feed"
      aria-labelledby="prep-history-title"
    >
      <header className="prep-card-head">
        <div>
          <h2 id="prep-history-title">Preparation history</h2>
        </div>
      </header>
      <div className="prep-history-toolbar">
        <div className="prep-filter-dropdown" ref={filterWrapRef}>
          <button
            ref={filterTriggerRef}
            type="button"
            className="prep-filter-trigger"
            aria-expanded={filterOpen}
            aria-controls="prep-history-filter-stack"
            aria-label={filter !== "all" ? "Filters (1 active)" : "Filters"}
            data-active={filter !== "all" || undefined}
            onClick={() => setFilterOpen((open) => !open)}
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            <span>
              {filter === "all"
                ? "Filters"
                : (filters.find(([value]) => value === filter)?.[1] ??
                  "Filters")}
            </span>
            {filter !== "all" && (
              <span className="prep-filter-active-badge">1</span>
            )}
            <ChevronDown
              size={15}
              className="prep-filter-chevron"
              aria-hidden="true"
            />
          </button>
          {filterOpen && (
            <div
              id="prep-history-filter-stack"
              className="prep-filter-stack"
              role="region"
              aria-label="Filter preparation history"
            >
              <div className="prep-filter-card">
                <p className="prep-filter-card-title">Activity</p>
                <div
                  className="prep-filters"
                  role="group"
                  aria-label="Filter history"
                >
                  {filters.map(([value, label, count]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={filter === value}
                      onClick={() => setFilter(value)}
                    >
                      {label}
                      <span className="prep-filter-count">{count}</span>
                    </button>
                  ))}
                </div>
              </div>
              {filter !== "all" && (
                <div className="prep-filter-card prep-filter-card-footer">
                  <span>1 filter active</span>
                  <button
                    type="button"
                    className="prep-filter-reset"
                    onClick={() => setFilter("all")}
                  >
                    Reset
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        <label className="prep-history-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search preparation history"
            placeholder="Search prepared items or notes…"
            value={historySearch}
            onChange={(event) => setHistorySearch(event.target.value)}
          />
        </label>
      </div>
      {groups.length === 0 ? (
        <p className="prep-card-empty">
          {filter === "adjustments"
            ? "No waste or count corrections recorded."
            : "No preparation history yet."}
        </p>
      ) : (
        groups.map((group) => (
          <div className="prep-feed-day" key={group.day}>
            <h3 className="prep-feed-date">{group.day}</h3>
            <ul className="prep-feed">
              {group.items.map((entry) =>
                entry.kind === "run" ? (
                  <li key={entry.run.id}>
                    <HistoryRun
                      data={data}
                      ingredients={ingredients}
                      run={entry.run}
                    />
                  </li>
                ) : (
                  <li key={entry.movement.id}>
                    <article className="prep-adjustment-entry">
                      <span
                        className="prep-feed-icon"
                        data-kind={entry.movement.reason}
                        aria-hidden="true"
                      >
                        {entry.movement.reason === "waste" ? (
                          <Trash2 size={15} />
                        ) : (
                          <Pencil size={15} />
                        )}
                      </span>
                      <div className="prep-feed-body">
                        <div className="prep-feed-line">
                          <strong>
                            {ingredients.get(entry.movement.ingredient_id)
                              ?.name ?? "Prepared item"}
                          </strong>
                          <span
                            className="prep-feed-tag"
                            data-kind={entry.movement.reason}
                          >
                            {entry.movement.reason === "waste"
                              ? "Waste"
                              : "Count correction"}
                          </span>
                          <span className="prep-feed-qty">
                            {entry.movement.quantity > 0 ? "+" : ""}
                            {entry.movement.quantity} portions
                          </span>
                        </div>
                        <p>
                          {entry.movement.note ||
                            "Recorded from stock & expiry"}
                        </p>
                        <small>
                          {entry.movement.staff_name || "Staff"} ·{" "}
                          <time dateTime={entry.movement.created_at}>
                            {clockInMalaysia.format(
                              new Date(entry.movement.created_at),
                            )}
                          </time>
                        </small>
                      </div>
                    </article>
                  </li>
                ),
              )}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

function HistoryRun({
  data,
  ingredients,
  run,
}: {
  data: Workspace;
  ingredients: Map<string, Ingredient>;
  run: NonNullable<Workspace["preparations"]>[number];
}) {
  const comp = ingredients.get(run.component_id);
  const used = (data.preparationMovements ?? []).filter(
    (movement) => movement.preparation_id === run.id && movement.quantity < 0,
  );
  return (
    <details className="prep-history">
      <summary>
        <span
          className="prep-feed-icon"
          data-kind="prepared"
          aria-hidden="true"
        >
          <CookingPot size={15} />
        </span>
        <span className="prep-feed-body">
          <h4>
            {comp?.name ?? "Prepared item"} · {run.portions}{" "}
            {preparedUnitLabel(comp?.unit, run.portions)}
          </h4>
          <small>
            Prepared by {run.staff_name || "Staff"} ·{" "}
            <time dateTime={run.created_at}>
              {clockInMalaysia.format(new Date(run.created_at))}
            </time>
          </small>
        </span>
        <ChevronRight className="prep-chevron" size={16} aria-hidden="true" />
      </summary>
      <div className="prep-history-details">
        <dl>
          <div>
            <dt>Planned yield</dt>
            <dd>
              {run.expected_portions}{" "}
              {preparedUnitLabel(comp?.unit, run.expected_portions)}
            </dd>
          </div>
          <div>
            <dt>Use by</dt>
            <dd>
              <time dateTime={run.use_by}>{formatTime(run.use_by)}</time>
            </dd>
          </div>
        </dl>
        {used.length > 0 && (
          <ul aria-label="Ingredients used">
            {used.map((movement) => {
              const item = ingredients.get(movement.ingredient_id);
              return (
                <li key={movement.id}>
                  <span>{item?.name ?? "Ingredient"}</span>
                  <span>
                    {Math.abs(movement.quantity)}{" "}
                    {formatUnitDisplay(item?.unit)} used
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </details>
  );
}

const batchSteps = [
  { label: "Details", heading: "Batch details" },
  { label: "Ingredients", heading: "Ingredients used" },
  { label: "Review", heading: "Review preparation" },
] as const;

function PrepareForm({
  availability,
  initialComponentId,
  data,
  reload,
  onClose,
  onSaved,
}: {
  availability: PreparationAvailability[];
  initialComponentId?: string;
  data: Workspace;
  reload: () => Promise<void>;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [componentId, setComponentId] = useState(
    initialComponentId || availability[0]?.component.id || "",
  );
  const [planned, setPlanned] = useState("50");
  const [portions, setPortions] = useState("50");
  const [useBy, setUseBy] = useState(malaysiaTimeInput);
  const [ingredients, setIngredients] = useState(() =>
    recipeQuantities(componentId, planned),
  );
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { busy, message, save } = usePreparationMutation(reload);
  const selected = availability.find(
    ({ component }) => component.id === componentId,
  );
  const component = selected?.component;
  const lines = ingredients.map((row) => ({
    ...row,
    item: data.ingredients.find((item) => item.id === row.ingredientId),
  }));
  const shortage = lines.some(
    ({ item, quantity }) => (item?.availableStock ?? 0) < Number(quantity),
  );

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  useEffect(() => {
    heading.current?.focus();
  }, [step]);

  function recipeQuantities(id: string, yieldValue: string) {
    const recipe =
      availability.find(({ component }) => component.id === id)?.recipe ?? [];
    return recipe.map((row) => ({
      ingredientId: row.ingredientId,
      quantity: String(Number((row.quantity * Number(yieldValue)).toFixed(4))),
    }));
  }

  function close() {
    if (!busy) dialog.current?.close();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !component) return;
    if (step === 0) {
      setStep(1);
      return;
    }
    if (!ingredients.length) return;
    if (step === 1) {
      if (!shortage) setStep(2);
      return;
    }
    const success = "Batch prepared.";
    if (
      await save(
        "preparation/batches",
        {
          componentId,
          expectedPortions: Number(planned),
          portions: Number(portions),
          useBy: new Date(`${useBy}:00+08:00`).toISOString(),
          ingredients: ingredients.map(({ ingredientId, quantity }) => ({
            ingredientId,
            quantity: Number(quantity),
          })),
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
      className="prep-batch-dialog"
      aria-labelledby="prep-batch-title"
      onClose={onClose}
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
    >
      <header className="prep-dialog-heading">
        <h2 id="prep-batch-title">Add prepared batch</h2>
        <button
          type="button"
          aria-label="Close"
          disabled={busy}
          onClick={close}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <ol className="prep-step-list" aria-label="Batch preparation steps">
        {batchSteps.map(({ label }, index) => (
          <li key={label} aria-current={step === index ? "step" : undefined}>
            <span>{index + 1}</span> {label}
          </li>
        ))}
      </ol>
      <form onSubmit={submit}>
        <h3 className="prep-step-heading" ref={heading} tabIndex={-1}>
          {batchSteps[step].heading}
        </h3>
        {step === 0 && (
          <fieldset>
            <label>
              What are you preparing?
              <select
                required
                value={component?.id ?? ""}
                onChange={(event) => {
                  const id = event.target.value;
                  setComponentId(id);
                  setIngredients(recipeQuantities(id, planned));
                }}
              >
                {!component && <option value="">Choose a component</option>}
                {availability.map((entry) => (
                  <option key={entry.component.id} value={entry.component.id}>
                    {entry.component.name} — {availabilityLabel(entry)}
                  </option>
                ))}
              </select>
            </label>
            <div className="prep-portion-fields">
              <label>
                Planned portions
                <input
                  type="number"
                  min="0.0001"
                  max="1000000"
                  step="0.0001"
                  required
                  value={planned}
                  onChange={(event) => {
                    const value = event.target.value;
                    setPlanned(value);
                    setPortions(value);
                    setIngredients(recipeQuantities(componentId, value));
                  }}
                />
              </label>
              <label>
                Actual portions produced
                <input
                  type="number"
                  min="0.0001"
                  max="1000000"
                  step="0.0001"
                  required
                  value={portions}
                  onChange={(event) => setPortions(event.target.value)}
                />
              </label>
            </div>
            <label>
              Use by (Malaysia time)
              <input
                type="datetime-local"
                required
                value={useBy}
                onChange={(event) => setUseBy(event.target.value)}
              />
            </label>
          </fieldset>
        )}
        {step === 1 && (
          <fieldset>
            {lines.map(({ ingredientId, item, quantity }) => (
              <label key={ingredientId}>
                {item?.name ?? "Ingredient"} ({formatUnitDisplay(item?.unit)})
                <input
                  required
                  type="number"
                  min="0.0001"
                  max="1000000000"
                  step="0.0001"
                  value={quantity}
                  onChange={(event) =>
                    setIngredients((rows) =>
                      rows.map((row) =>
                        row.ingredientId === ingredientId
                          ? { ...row, quantity: event.target.value }
                          : row,
                      ),
                    )
                  }
                />
                <small>
                  {item?.availableStock ?? 0} {formatUnitDisplay(item?.unit)}{" "}
                  available
                </small>
              </label>
            ))}
            {!ingredients.length && (
              <p className="backend-message">
                This item needs a production recipe.
              </p>
            )}
            {shortage && (
              <p className="backend-message" role="alert">
                Not enough available ingredients. Reduce the batch or check
                stock.
              </p>
            )}
          </fieldset>
        )}
        {step === 2 && (
          <div className="prep-review">
            <strong>
              Add {portions} portions of {component?.name}
            </strong>
            <p>Planned: {planned} portions</p>
            <p>
              Use by {formatTime(new Date(`${useBy}:00+08:00`).toISOString())}
            </p>
            <dl
              className="prep-review-ingredients"
              aria-label="Ingredients to deduct"
            >
              {lines.map(({ ingredientId, item, quantity }) => (
                <div key={ingredientId}>
                  <dt>{item?.name ?? "Ingredient"}</dt>
                  <dd>
                    {quantity} {formatUnitDisplay(item?.unit)}
                  </dd>
                </div>
              ))}
            </dl>
            <p>Confirm after cooking to deduct these ingredients from stock.</p>
          </div>
        )}
        {message && step === 2 && (
          <p className="backend-message" role="alert">
            {message}
          </p>
        )}
        <div className="prep-dialog-actions">
          <button
            type="button"
            className="prep-button"
            disabled={busy}
            onClick={() => {
              if (step === 0) close();
              else setStep(step === 2 ? 1 : 0);
            }}
          >
            {step === 0 ? "Cancel" : "Back"}
          </button>
          <button
            type="submit"
            className="prep-button"
            data-variant="primary"
            disabled={
              busy ||
              !component ||
              (step === 1 && (shortage || !ingredients.length))
            }
          >
            {step === 0
              ? "Next"
              : step === 1
                ? "Review batch"
                : busy
                  ? "Preparing…"
                  : "Confirm preparation"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function PreparedStock({
  data,
  now,
  reload,
  availability,
  onPrepare,
  canPrepare,
  focusedIngredientId,
}: {
  data: Workspace;
  now: number;
  reload: () => Promise<void>;
  availability: PreparationAvailability[];
  onPrepare: (componentId?: string) => void;
  canPrepare: boolean;
  focusedIngredientId?: string;
}) {
  const focusItem = useCallback((item: HTMLElement | null) => {
    item?.focus();
  }, []);
  const batches = [...(data.preparedBatches ?? [])]
    .map((batch) => ({ batch, deadline: batchDeadline(batch) }))
    .sort((a, b) => a.deadline - b.deadline);
  const ingredients = new Map(data.ingredients.map((item) => [item.id, item]));
  const active = new Map<string, { next: number; batches: typeof batches }>();
  const expired: typeof batches = [];

  for (const entry of batches) {
    if (entry.deadline <= now) {
      expired.push(entry);
      continue;
    }
    const id = entry.batch.ingredient_id;
    const item = active.get(id) ?? { next: Infinity, batches: [] };
    item.batches.push(entry);
    if (entry.batch.quantity > 0)
      item.next = Math.min(item.next, entry.deadline);
    active.set(id, item);
  }

  const withPortions = batches.filter(({ batch }) => batch.quantity > 0);
  const soonBatches = withPortions.filter(
    ({ deadline }) => deadline > now && deadline - now <= expiringSoonMs,
  );
  const expiredBatches = withPortions.filter(({ deadline }) => deadline <= now);
  const preparedItems = data.ingredients.filter(
    (item) => item.kind === "prepared",
  );
  const readyItems = [...active.keys()].filter(
    (id) => (ingredients.get(id)?.availableStock ?? 0) > 0,
  );
  const readyPortions = readyItems.reduce(
    (sum, id) => sum + (ingredients.get(id)?.availableStock ?? 0),
    0,
  );
  const portionsOf = (list: typeof batches) =>
    list.reduce((sum, { batch }) => sum + batch.quantity, 0);
  const portionLabel = (count: number) =>
    `${stockQuantity.format(count)} ${count === 1 ? "portion" : "portions"}`;
  const indicators = [
    {
      key: "ready",
      label: "Ready to use",
      value: readyItems.length,
      Icon: PackageCheck,
      tone: "ok",
      meta: portionLabel(readyPortions),
      share: readyItems.length / Math.max(preparedItems.length, 1),
    },
    {
      key: "soon",
      label: "Expiring in 2h",
      value: soonBatches.length,
      Icon: Clock3,
      tone: soonBatches.length ? "warn" : "neutral",
      meta: portionLabel(portionsOf(soonBatches)),
      share: soonBatches.length / Math.max(withPortions.length, 1),
    },
    {
      key: "expired",
      label: "Expired",
      value: expiredBatches.length,
      Icon: CircleAlert,
      tone: expiredBatches.length ? "danger" : "neutral",
      meta: portionLabel(portionsOf(expiredBatches)),
      share: expiredBatches.length / Math.max(withPortions.length, 1),
    },
  ];

  return (
    <div className="prep-bento">
      <dl className="prep-overview" aria-label="Prepared stock summary">
        {indicators.map(({ key, label, value, Icon, tone, meta, share }) => (
          <div
            className={`prep-tile prep-overview-card prep-tile--${key}`}
            data-tone={tone}
            key={key}
          >
            <dt>
              {label}
              <span className="prep-overview-icon">
                <Icon size={15} aria-hidden="true" />
              </span>
            </dt>
            <dd className="prep-overview-value">{value}</dd>
            <dd className="prep-overview-foot">
              <span>{meta}</span>
              <span className="prep-meter" aria-hidden="true">
                {Array.from({ length: METER_BARS }, (_, index) => (
                  <i
                    key={index}
                    data-on={
                      index < Math.round(share * METER_BARS) || undefined
                    }
                  />
                ))}
              </span>
            </dd>
          </div>
        ))}
      </dl>

      <div className="prep-tile prep-tile--cta">
        <span className="prep-tile-label">Quick actions</span>
        <div className="prep-tile-cta-actions">
          <button
            className="prep-button"
            data-variant="primary"
            type="button"
            aria-haspopup="dialog"
            disabled={!canPrepare}
            onClick={() => onPrepare()}
          >
            <Plus size={16} aria-hidden="true" /> Prepare batch
          </button>
        </div>
      </div>

      <div className="prep-tile prep-tile--stock">
        <section className="prep-stock-list" aria-labelledby="prep-items-title">
          <header className="prep-card-head">
            <div>
              <h2 id="prep-items-title">Prepared items</h2>
            </div>
          </header>
          {active.size ? (
            <>
              <div className="prep-stock-columns" aria-hidden="true">
                <span>Prepared item</span>
                <span>Available</span>
                <span>Next use-by</span>
              </div>
              {[...active]
                .sort(
                  ([a, first], [b, second]) =>
                    first.next - second.next ||
                    (ingredients.get(a)?.name ?? "").localeCompare(
                      ingredients.get(b)?.name ?? "",
                    ),
                )
                .map(([id, item]) => {
                  const ingredient = ingredients.get(id);
                  const soon = item.next - now <= expiringSoonMs;
                  return (
                    <details className="prep-stock-group" key={id}>
                      <summary
                        className="prep-stock-columns"
                        ref={id === focusedIngredientId ? focusItem : undefined}
                      >
                        <span className="prep-stock-name">
                          <ChevronRight
                            className="prep-chevron"
                            size={16}
                            aria-hidden="true"
                          />
                          <strong>{ingredient?.name ?? "Prepared item"}</strong>
                        </span>
                        <span className="prep-stock-available">
                          <span className="sr-only">Available to use: </span>
                          {ingredient?.availableStock == null ? (
                            "—"
                          ) : (
                            <>
                              <strong>{ingredient.availableStock}</strong>{" "}
                              {preparedUnitLabel(
                                ingredient.unit,
                                ingredient.availableStock,
                              )}
                            </>
                          )}
                        </span>
                        <span
                          className="prep-stock-deadline"
                          data-soon={soon || undefined}
                        >
                          <span className="sr-only">Next use-by: </span>
                          {Number.isFinite(item.next) ? (
                            <time
                              dateTime={new Date(item.next).toISOString()}
                              title={formatTime(item.next)}
                            >
                              {formatUseBy(item.next, now)}
                            </time>
                          ) : (
                            "—"
                          )}
                          {soon && <small>Expiring soon</small>}
                        </span>
                      </summary>
                      <div className="prep-stock-batches">
                        {item.batches.map(({ batch, deadline }) => (
                          <PreparedBatch
                            key={batch.id}
                            batch={batch}
                            name={ingredient?.name}
                            unit={ingredient?.unit}
                            deadline={deadline}
                            now={now}
                            reload={reload}
                          />
                        ))}
                      </div>
                    </details>
                  );
                })}
            </>
          ) : (
            <div className="prep-card-empty">
              <p>Nothing prepared yet.</p>
              <button
                type="button"
                className="prep-button"
                aria-haspopup="dialog"
                onClick={() => onPrepare()}
              >
                <Plus size={16} aria-hidden="true" /> Prepare a batch
              </button>
            </div>
          )}
        </section>

        {!!expired.length && (
          <details className="prep-stock-expired">
            <summary>
              <ChevronRight
                className="prep-chevron"
                size={16}
                aria-hidden="true"
              />
              <strong>Expired batches</strong>
              <span className="prep-count" data-tone="danger">
                {expired.length}
              </span>
            </summary>
            <div className="prep-stock-batches">
              {expired.map(({ batch, deadline }) => {
                const comp = ingredients.get(batch.ingredient_id);
                return (
                  <PreparedBatch
                    key={batch.id}
                    batch={batch}
                    name={comp?.name}
                    unit={comp?.unit}
                    deadline={deadline}
                    now={now}
                    reload={reload}
                  />
                );
              })}
            </div>
          </details>
        )}
      </div>

      <RecipeAvailability
        items={availability}
        onPrepare={onPrepare}
        focusedIngredientId={
          focusedIngredientId && !active.has(focusedIngredientId)
            ? focusedIngredientId
            : undefined
        }
        focusItem={focusItem}
      />
    </div>
  );
}

function PreparedBatch({
  batch,
  name = "Prepared item",
  unit = "pcs",
  deadline,
  now,
  reload,
}: {
  batch: Batch;
  name?: string;
  unit?: string;
  deadline: number;
  now: number;
  reload: () => Promise<void>;
}) {
  const [mode, setMode] = useState("");
  const [quantity, setQuantity] = useState(0);
  const [note, setNote] = useState("");
  const { busy, message, save } = usePreparationMutation(reload);
  const batchId = batch.id.slice(0, 8);
  const isExpired = deadline <= now;
  return (
    <article
      className="prep-batch"
      data-expired={isExpired || undefined}
      aria-label={`${name}, batch ${batchId}`}
    >
      <div className="prep-batch-row">
        <div className="prep-batch-info">
          <strong>
            {isExpired && `${name} · `}Batch {batchId}
          </strong>
          <span>
            {batch.quantity} {preparedUnitLabel(unit, batch.quantity)} left
          </span>
          {Number.isFinite(deadline) && (
            <span>
              {isExpired ? "Expired " : "Use by "}
              <time
                dateTime={new Date(deadline).toISOString()}
                title={formatTime(deadline)}
              >
                {formatUseBy(deadline, now)}
              </time>
            </span>
          )}
        </div>
        {!mode && (
          <div className="prep-batch-actions">
            <button
              type="button"
              disabled={busy || batch.quantity <= 0}
              onClick={() => {
                setMode("waste");
                setQuantity(0);
              }}
            >
              <Trash2 size={14} aria-hidden="true" />
              Record waste
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setMode("correction");
                setQuantity(batch.quantity);
              }}
            >
              <Pencil size={14} aria-hidden="true" />
              Correct count
            </button>
          </div>
        )}
      </div>
      {mode && (
        <form
          className="prep-batch-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await save(
                "preparation/adjustments",
                {
                  batchId: batch.id,
                  quantity:
                    mode === "waste"
                      ? Number((batch.quantity - quantity).toFixed(4))
                      : quantity,
                  reason: mode,
                  note,
                },
                mode === "waste" ? "Waste recorded." : "Count corrected.",
              )
            ) {
              setMode("");
              setNote("");
            }
          }}
        >
          <fieldset disabled={busy}>
            <label>
              {mode === "waste"
                ? "Portions to discard"
                : "Actual portions remaining"}
              <input
                type="number"
                step="0.0001"
                min={mode === "waste" ? "0.0001" : "0"}
                max={
                  mode === "waste"
                    ? batch.quantity
                    : isExpired
                      ? batch.quantity
                      : 1000000000
                }
                required
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
              />
            </label>
            <label>
              Reason
              <input
                required
                maxLength={500}
                value={note}
                placeholder={
                  mode === "waste" ? "Unsold at closing" : "Recounted at close"
                }
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <div className="prep-batch-form-actions">
              <button
                type="button"
                className="prep-button"
                onClick={() => setMode("")}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="prep-button"
                data-variant={mode === "waste" ? "danger" : "primary"}
              >
                {busy
                  ? "Saving…"
                  : mode === "waste"
                    ? "Confirm waste"
                    : "Save corrected count"}
              </button>
            </div>
          </fieldset>
        </form>
      )}
      <p className="prep-batch-notice" role="status">
        {message}
      </p>
    </article>
  );
}
