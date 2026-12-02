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
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock3,
  CookingPot,
  History,
  PackageCheck,
  Pencil,
  Plus,
  Scissors,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import WorkspaceSidebar from "@/components/workspace-sidebar";
import WorkspaceSearch from "@/components/workspace-search";
import { LoadingIndicator } from "@/components/loading-indicator";
import { api } from "@/lib/backend/client";
import { usePreparationMutation } from "@/lib/backend/use-preparation-mutation";
import type { Batch, Ingredient, Workspace } from "@/lib/backend/types";
import {
  allocateEqualPartPrices,
  buildSplitPartDrafts,
  type SplitPartDraft,
} from "@/lib/preparation-split";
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
const stockQuantity = new Intl.NumberFormat("en-MY", {
  maximumFractionDigits: 4,
});

function formatTime(value: string | number) {
  return dateTimeInMalaysia.format(
    typeof value === "string" ? new Date(value) : value,
  );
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
}: {
  items: PreparationAvailability[];
  onPrepare: (componentId: string) => void;
}) {
  return (
    <section
      className="prep-card prep-availability"
      aria-labelledby="prep-availability-title"
    >
      <header className="prep-card-head">
        <div>
          <h2 id="prep-availability-title">What can I prepare?</h2>
          <p>Based on ingredients in stock. Recipes can share ingredients.</p>
        </div>
      </header>
      <ul className="prep-avail-list">
        {items.map((entry) => {
          const canMake = (entry.maxPortions ?? 0) > 0;
          return (
            <li key={entry.component.id}>
              <details className="prep-avail-item">
                <summary>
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

export default function PreparationPage() {
  const [{ data, stockAsOf }, setWorkspace] = useState<{
    data: Workspace | null;
    stockAsOf: number;
  }>({ data: null, stockAsOf: 0 });
  const [error, setError] = useState("");
  const [tab, setTab] = useState("stock");
  const [addingBatch, setAddingBatch] = useState<string | null>(null);
  const [splittingRaw, setSplittingRaw] = useState(false);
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
  const rawIngredients =
    data?.ingredients.filter((i) => (i.kind ?? "raw") === "raw") ?? [];
  const availability =
    data && tab === "stock" ? preparationAvailability(data, components) : [];
  const ready = data?.preparationRecipes !== undefined;

  function openPrepare(componentId = "") {
    setBatchNotice("");
    setAddingBatch(componentId);
  }

  function openSplit() {
    setBatchNotice("");
    setSplittingRaw(true);
  }

  return (
    <div className="employee-workspace backend-workspace prep-workspace">
      <a className="employee-skip" href="#preparation-main">
        Skip to main content
      </a>
      <WorkspaceSidebar active="preparation" />
      <div className="employee-body">
        <header className="employee-topbar">
          <WorkspaceSearch role={data?.role} />
          <span className="employee-owner-badge">
            <ShieldCheck size={14} aria-hidden="true" />
            {data?.company.name || "Kitchen workspace"}
          </span>
        </header>
        <main
          className="employee-main backend-main preparation-main"
          id="preparation-main"
        >
          <div className="prep-header">
            <div>
              <h1>Kitchen preparation</h1>
              <p>
                See what&apos;s ready, what you can make next, and what needs
                attention. Times are in Malaysia time.
              </p>
            </div>
            {ready && tab === "stock" && (
              <div className="prep-header-actions">
                <button
                  className="prep-button"
                  type="button"
                  aria-haspopup="dialog"
                  disabled={!rawIngredients.length}
                  onClick={openSplit}
                >
                  <Scissors size={16} aria-hidden="true" /> Split into parts
                </button>
                <button
                  className="prep-button"
                  data-variant="primary"
                  type="button"
                  aria-haspopup="dialog"
                  disabled={!components.length}
                  onClick={() => openPrepare()}
                >
                  <Plus size={16} aria-hidden="true" /> Prepare batch
                </button>
              </div>
            )}
          </div>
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
                  <p>
                    Production recipes tell the kitchen what goes into prepped
                    items like cooked rice or sauces.
                  </p>
                  {rawIngredients.length > 0 && (
                    <p>
                      Buying whole items in kg? Use{" "}
                      <button
                        type="button"
                        className="prep-inline-link"
                        onClick={openSplit}
                      >
                        Split into parts
                      </button>{" "}
                      to cut raw stock into counted parts.
                    </p>
                  )}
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
              {splittingRaw && (
                <SplitIntoPartsDialog
                  data={data}
                  rawIngredients={rawIngredients}
                  reload={reload}
                  onClose={() => setSplittingRaw(false)}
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
  const ingredients = new Map(data.ingredients.map((item) => [item.id, item]));
  const runs = data.preparations ?? [];
  const adjustments = (data.preparationMovements ?? []).filter(
    (movement) =>
      movement.reason === "waste" || movement.reason === "correction",
  );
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
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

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
          <p>Every batch prepared, and every waste or count correction.</p>
        </div>
        <div className="prep-filters" role="group" aria-label="Filter history">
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
      </header>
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
    const success =
      "Batch prepared. Ingredients deducted and prepared portions added.";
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
}: {
  data: Workspace;
  now: number;
  reload: () => Promise<void>;
  availability: PreparationAvailability[];
  onPrepare: (componentId?: string) => void;
}) {
  const expiredRef = useRef<HTMLDetailsElement>(null);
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

  const dueSoon = batches.filter(
    ({ batch, deadline }) =>
      batch.quantity > 0 && deadline > now && deadline - now <= expiringSoonMs,
  ).length;
  const expiredLeft = expired.filter(({ batch }) => batch.quantity > 0).length;
  const indicators = [
    {
      label: "Items ready to use",
      value: [...active.keys()].filter(
        (id) => (ingredients.get(id)?.availableStock ?? 0) > 0,
      ).length,
      Icon: PackageCheck,
      tone: "ok",
    },
    {
      label: "Use within 2 hours",
      value: dueSoon,
      Icon: Clock3,
      tone: dueSoon ? "warn" : "neutral",
    },
    {
      label: "Expired with portions left",
      value: expiredLeft,
      Icon: CircleAlert,
      tone: expiredLeft ? "danger" : "neutral",
    },
  ];

  function reviewExpired() {
    const panel = expiredRef.current;
    if (!panel) return;
    panel.open = true;
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
    panel.querySelector("summary")?.focus({ preventScroll: true });
  }

  return (
    <>
      <dl className="prep-overview" aria-label="Prepared stock summary">
        {indicators.map(({ label, value, Icon, tone }) => (
          <div className="prep-overview-card" data-tone={tone} key={label}>
            <dt>
              <span className="prep-overview-icon">
                <Icon size={16} aria-hidden="true" />
              </span>
              {label}
            </dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      {expiredLeft > 0 && (
        <div className="prep-alert" role="note">
          <CircleAlert size={18} aria-hidden="true" />
          <p>
            <strong>
              {expiredLeft} expired{" "}
              {expiredLeft === 1 ? "batch still has" : "batches still have"}{" "}
              portions.
            </strong>{" "}
            Record waste or correct the count so stock stays accurate.
          </p>
          <button type="button" onClick={reviewExpired}>
            Review
          </button>
        </div>
      )}

      <div className="prep-grid">
        <div className="prep-grid-main">
          <section
            className="prep-card prep-stock-list"
            aria-labelledby="prep-items-title"
          >
            <header className="prep-card-head">
              <div>
                <h2 id="prep-items-title">Prepared items</h2>
                <p>Soonest use-by first. Open an item to manage its batches.</p>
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
                        <summary className="prep-stock-columns">
                          <span className="prep-stock-name">
                            <ChevronRight
                              className="prep-chevron"
                              size={16}
                              aria-hidden="true"
                            />
                            <strong>
                              {ingredient?.name ?? "Prepared item"}
                            </strong>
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
                <p>
                  <strong>Nothing prepared right now.</strong> Prepared batches
                  show up here with their use-by times.
                </p>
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
            <details className="prep-card prep-stock-expired" ref={expiredRef}>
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
                <small>Past their use-by. Don&apos;t serve these.</small>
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

        <RecipeAvailability items={availability} onPrepare={onPrepare} />
      </div>
    </>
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

function SplitIntoPartsDialog({
  data,
  rawIngredients,
  reload,
  onClose,
  onSaved,
}: {
  data: Workspace;
  rawIngredients: Ingredient[];
  reload: () => Promise<void>;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const preferred =
    rawIngredients.find((i) => /chicken|duck|poultry|ayam/i.test(i.name)) ??
    rawIngredients.find((i) => i.unit === "kg") ??
    rawIngredients[0];

  const [sourceId, setSourceId] = useState(preferred?.id ?? "");
  const selectedSource =
    rawIngredients.find((i) => i.id === sourceId) ?? preferred;
  const available = selectedSource?.availableStock ?? 0;
  const [sourceQuantity, setSourceQuantity] = useState(() =>
    available > 0 ? String(Math.min(10, available)) : "1",
  );
  const [useBy, setUseBy] = useState(() => malaysiaTimeInput(48));
  const [rows, setRows] = useState<SplitPartDraft[]>(() =>
    selectedSource
      ? buildSplitPartDrafts(
          data,
          selectedSource,
          available > 0 ? Math.min(10, available) : 1,
        ).rows
      : [],
  );
  const [validationError, setValidationError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { busy, message, save } = usePreparationMutation(reload);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
    heading.current?.focus();
  }, []);

  const parsedSourceQty = Number(sourceQuantity);
  const pricingInfo = selectedSource
    ? buildSplitPartDrafts(data, selectedSource, parsedSourceQty)
    : {
        unitCostCents: 0,
        unitCostSource: "estimated" as const,
        totalCostCents: 0,
      };

  const totalPartsCount = rows.reduce((sum, row) => {
    const q = Number(row.quantity);
    return Number.isFinite(q) && q > 0 ? sum + q : sum;
  }, 0);
  const allocatedCostCents = rows.reduce((sum, row) => {
    const q = Number(row.quantity);
    const p = Number(row.unitPrice);
    if (!Number.isFinite(q) || q <= 0 || !Number.isFinite(p) || p < 0)
      return sum;
    return sum + Math.round(q * p * 100);
  }, 0);
  const shortage =
    !selectedSource ||
    !Number.isFinite(parsedSourceQty) ||
    parsedSourceQty <= 0 ||
    parsedSourceQty > available;

  function reselectIngredient(nextId: string) {
    const nextIng = rawIngredients.find((i) => i.id === nextId);
    setSourceId(nextId);
    setValidationError("");
    if (!nextIng) return;
    const nextQty =
      (nextIng.availableStock ?? 0) > 0
        ? Math.min(10, nextIng.availableStock ?? 1)
        : 1;
    setSourceQuantity(String(nextQty));
    setRows(buildSplitPartDrafts(data, nextIng, nextQty).rows);
  }

  function updateSourceQty(nextQtyStr: string) {
    setSourceQuantity(nextQtyStr);
    setValidationError("");
    if (!selectedSource) return;
    const nextTotalCents = Math.round(
      pricingInfo.unitCostCents *
        (Number.isFinite(Number(nextQtyStr)) && Number(nextQtyStr) > 0
          ? Number(nextQtyStr)
          : 0),
    );
    setRows((current) => allocateEqualPartPrices(current, nextTotalCents));
  }

  function updatePartRow(
    id: string,
    patch: Partial<
      Pick<
        SplitPartDraft,
        "partName" | "quantity" | "unitPrice" | "customPrice"
      >
    >,
  ) {
    setValidationError("");
    setRows((current) => {
      const updated = current.map((row) =>
        row.id === id ? { ...row, ...patch } : row,
      );
      if (patch.quantity !== undefined) {
        return allocateEqualPartPrices(updated, pricingInfo.totalCostCents);
      }
      return updated;
    });
  }

  function addPartRow() {
    setValidationError("");
    setRows((current) =>
      allocateEqualPartPrices(
        [
          ...current,
          {
            id: crypto.randomUUID(),
            partName: "",
            quantity: "1",
            unitPrice: "0.00",
            customPrice: false,
          },
        ],
        pricingInfo.totalCostCents,
      ),
    );
  }

  function removePartRow(id: string) {
    setValidationError("");
    setRows((current) =>
      allocateEqualPartPrices(
        current.filter((row) => row.id !== id),
        pricingInfo.totalCostCents,
      ),
    );
  }

  function resetEqualCosts() {
    setValidationError("");
    setRows((current) =>
      allocateEqualPartPrices(
        current.map((row) => ({ ...row, customPrice: false })),
        pricingInfo.totalCostCents,
      ),
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !selectedSource) return;
    if (shortage) {
      setValidationError(
        `Not enough available ${selectedSource.name}. Available: ${stockQuantity.format(available)} ${formatUnitDisplay(selectedSource.unit)}.`,
      );
      return;
    }
    const cleanNames = rows.map((r) => r.partName.trim().replace(/\s+/g, " "));
    if (cleanNames.some((n) => !n || /[()]/.test(n))) {
      setValidationError(
        "Enter a part name (without parentheses) for every cut.",
      );
      return;
    }
    if (
      new Set(cleanNames.map((n) => n.toLowerCase())).size !== cleanNames.length
    ) {
      setValidationError("Combine duplicate part names.");
      return;
    }
    const success = `Split ${stockQuantity.format(parsedSourceQty)} ${formatUnitDisplay(selectedSource.unit)} of ${selectedSource.name} into ${stockQuantity.format(totalPartsCount)} counted parts.`;
    if (
      await save(
        "preparation/split",
        {
          sourceIngredientId: selectedSource.id,
          sourceQuantity: parsedSourceQty,
          useBy: new Date(`${useBy}:00+08:00`).toISOString(),
          parts: rows.map((row, index) => ({
            partName: cleanNames[index],
            quantity: Number(row.quantity),
            unitPrice: Number(row.unitPrice),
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
      className="prep-batch-dialog prep-split-dialog"
      aria-labelledby="prep-split-title"
      onClose={onClose}
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
    >
      <header className="prep-dialog-heading">
        <h2 id="prep-split-title" ref={heading} tabIndex={-1}>
          Split raw stock into parts
        </h2>
        <button
          type="button"
          aria-label="Close"
          disabled={busy}
          onClick={() => {
            if (!busy) dialog.current?.close();
          }}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <p className="prep-split-intro">
        Convert a bulk raw ingredient (such as whole chicken in kg) into counted
        sellable parts with automatic cost per part and saved presets.
      </p>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <div className="prep-portion-fields">
            <label>
              Raw ingredient
              <select
                required
                value={selectedSource?.id ?? ""}
                onChange={(e) => reselectIngredient(e.target.value)}
              >
                {rawIngredients.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} (
                    {stockQuantity.format(item.availableStock ?? 0)}{" "}
                    {formatUnitDisplay(item.unit)} available)
                  </option>
                ))}
              </select>
            </label>
            <label>
              Quantity to cut ({formatUnitDisplay(selectedSource?.unit)})
              <input
                type="number"
                min="0.0001"
                max={available > 0 ? available : 1000000}
                step="0.0001"
                required
                value={sourceQuantity}
                onChange={(e) => updateSourceQty(e.target.value)}
              />
            </label>
          </div>
          <label>
            Chilled use by (Malaysia time · defaults to 48 hours)
            <input
              type="datetime-local"
              required
              value={useBy}
              onChange={(e) => setUseBy(e.target.value)}
            />
          </label>

          <div className="prep-split-summary">
            <div>
              <span>
                Raw batch cost (
                {pricingInfo.unitCostSource === "receipt"
                  ? "from receipts"
                  : "baseline est."}
                )
              </span>
              <strong>
                RM {(pricingInfo.totalCostCents / 100).toFixed(2)}
              </strong>
            </div>
            <div>
              <span>Total output</span>
              <strong>{stockQuantity.format(totalPartsCount)} parts</strong>
            </div>
            <div>
              <span>Allocated parts value</span>
              <strong>RM {(allocatedCostCents / 100).toFixed(2)}</strong>
            </div>
          </div>

          <div className="prep-split-header">
            <strong>Parts produced</strong>
            <div className="prep-split-header-actions">
              <button
                type="button"
                className="prep-inline-btn"
                onClick={resetEqualCosts}
              >
                Equalize costs
              </button>
              <button
                type="button"
                className="prep-inline-btn"
                disabled={rows.length >= 24}
                onClick={addPartRow}
              >
                <Plus size={14} aria-hidden="true" /> Add part
              </button>
            </div>
          </div>

          <div className="prep-split-rows">
            {rows.map((row, index) => (
              <div className="prep-split-row" key={row.id}>
                <label>
                  <span>Part {index + 1}</span>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    placeholder="e.g. drumstick"
                    value={row.partName}
                    onChange={(e) =>
                      updatePartRow(row.id, { partName: e.target.value })
                    }
                  />
                </label>
                <label>
                  <span>Pieces</span>
                  <input
                    type="number"
                    min="0.0001"
                    max="1000000"
                    step="0.0001"
                    required
                    value={row.quantity}
                    onChange={(e) =>
                      updatePartRow(row.id, { quantity: e.target.value })
                    }
                  />
                </label>
                <label>
                  <span>Cost / part (RM)</span>
                  <input
                    type="number"
                    min="0"
                    max="1000000"
                    step="0.01"
                    required
                    value={row.unitPrice}
                    onChange={(e) =>
                      updatePartRow(row.id, {
                        unitPrice: e.target.value,
                        customPrice: true,
                      })
                    }
                  />
                </label>
                <button
                  type="button"
                  className="prep-split-remove"
                  aria-label={`Remove part ${row.partName || index + 1}`}
                  disabled={rows.length <= 1}
                  onClick={() => removePartRow(row.id)}
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </fieldset>
        {(validationError || message) && (
          <p className="backend-message" role="alert">
            {validationError || message}
          </p>
        )}
        <div className="prep-dialog-actions">
          <button
            type="button"
            className="prep-button"
            disabled={busy}
            onClick={() => {
              if (!busy) dialog.current?.close();
            }}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="prep-button"
            data-variant="primary"
            disabled={busy || shortage || rows.length === 0}
          >
            {busy ? "Splitting…" : "Confirm split"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
