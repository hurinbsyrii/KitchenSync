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
  Clock3,
  PackageCheck,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import WorkspaceSidebar from "@/components/workspace-sidebar";
import WorkspaceSearch from "@/components/workspace-search";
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

function malaysiaTimeInput() {
  const date = new Date(Date.now() + 4 * 60 * 60 * 1000);
  return new Date(date.getTime() + 8 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 16);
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

function RecipeAvailability({ items }: { items: PreparationAvailability[] }) {
  return (
    <section
      className="prep-stock-list prep-availability"
      aria-labelledby="prep-availability-title"
    >
      <h2 id="prep-availability-title">What can I prepare?</h2>
      <p>
        Estimates use available ingredients. Recipes can share the same stock.
      </p>
      {items.map((entry) => (
        <details className="prep-stock-group" key={entry.component.id}>
          <summary className="prep-availability-row">
            <span className="prep-stock-name">
              <ChevronRight size={16} aria-hidden="true" />
              <strong>{entry.component.name}</strong>
            </span>
            <span>{availabilityLabel(entry)}</span>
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
      ))}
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
  const [addingBatch, setAddingBatch] = useState(false);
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
          <div className="dash-header">
            <div>
              <h1>Kitchen preparation</h1>
              <p>Use-by times are shown in Malaysia time.</p>
            </div>
            {data?.preparationRecipes !== undefined && tab === "stock" && (
              <div className="dash-header-actions">
                <button
                  className="prep-primary"
                  type="button"
                  aria-haspopup="dialog"
                  disabled={!components.length}
                  onClick={() => {
                    setBatchNotice("");
                    setAddingBatch(true);
                  }}
                >
                  <Plus size={16} aria-hidden="true" /> Add new
                </button>
              </div>
            )}
          </div>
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
          {data && (
            <>
              {data.preparationRecipes === undefined ? (
                <div className="backend-card">
                  <h2>Kitchen preparation needs database setup</h2>
                  <p>
                    The kitchen preparation database migration must be applied
                    before this feature can be used.
                  </p>
                </div>
              ) : (
                <>
                  <div
                    className="prep-views"
                    role="group"
                    aria-label="Preparation views"
                  >
                    {[
                      ["stock", "Prepared stock"],
                      ["history", "History"],
                    ].map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={tab === value}
                        onClick={() => setTab(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {tab === "stock" && (
                    <section aria-label="Prepared stock">
                      <p className="prep-batch-notice" role="status">
                        {batchNotice}
                      </p>
                      {components.length === 0 ? (
                        <div className="backend-card prep-empty">
                          <h2>No production recipes yet</h2>
                          {data.role === "owner" ? (
                            <Link href="/menu?view=components">
                              View Production Recipes
                            </Link>
                          ) : (
                            <p>
                              Ask an owner to add a recipe before preparing a
                              batch.
                            </p>
                          )}
                        </div>
                      ) : (
                        <>
                          <RecipeAvailability items={availability} />
                          <PreparedStock
                            data={data}
                            now={stockAsOf}
                            reload={reload}
                          />
                        </>
                      )}
                      {addingBatch && (
                        <PrepareForm
                          availability={availability}
                          data={data}
                          reload={reload}
                          onClose={() => setAddingBatch(false)}
                          onSaved={setBatchNotice}
                        />
                      )}
                    </section>
                  )}
                  {tab === "history" && <PreparationHistory data={data} />}
                </>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function PreparationHistory({ data }: { data: Workspace }) {
  const ingredients = new Map(data.ingredients.map((item) => [item.id, item]));
  const adjustments = (data.preparationMovements ?? []).filter(
    (movement) =>
      movement.reason === "waste" || movement.reason === "correction",
  );

  return (
    <div className="prep-history-layout">
      <section
        className="backend-card prep-panel"
        aria-labelledby="prep-history-title"
      >
        <h2 id="prep-history-title">Preparation history</h2>
        {!data.preparations?.length && <p>No preparation history yet.</p>}
        {data.preparations?.map((run) => (
          <details className="prep-history" key={run.id}>
            <summary>
              <ChevronRight size={16} aria-hidden="true" />
              <h3>
                {ingredients.get(run.component_id)?.name ?? "Prepared item"} ·{" "}
                {run.portions} portions
              </h3>
              <time dateTime={run.created_at}>
                {formatTime(run.created_at)}
              </time>
            </summary>
            <div className="prep-history-details">
              <dl>
                <div>
                  <dt>Prepared by</dt>
                  <dd>{run.staff_name || "Staff"}</dd>
                </div>
                <div>
                  <dt>Planned yield</dt>
                  <dd>{run.expected_portions} portions</dd>
                </div>
                <div>
                  <dt>Use by</dt>
                  <dd>
                    <time dateTime={run.use_by}>{formatTime(run.use_by)}</time>
                  </dd>
                </div>
              </dl>
              <ul aria-label="Ingredients used">
                {data.preparationMovements
                  ?.filter(
                    (movement) =>
                      movement.preparation_id === run.id &&
                      movement.quantity < 0,
                  )
                  .map((movement) => {
                    const item = ingredients.get(movement.ingredient_id);
                    return (
                      <li key={movement.id}>
                        {item?.name ?? "Ingredient"} ·{" "}
                        {Math.abs(movement.quantity)}{" "}
                        {formatUnitDisplay(item?.unit)} used
                      </li>
                    );
                  })}
              </ul>
            </div>
          </details>
        ))}
      </section>
      <section
        className="backend-card prep-panel"
        aria-labelledby="prep-adjustments-title"
      >
        <h2 id="prep-adjustments-title">Waste &amp; count corrections</h2>
        {!adjustments.length && <p>No adjustments recorded.</p>}
        {adjustments.map((movement) => (
          <article className="prep-adjustment-entry" key={movement.id}>
            <div>
              <strong>
                {ingredients.get(movement.ingredient_id)?.name ??
                  "Prepared item"}
              </strong>
              <span>
                {movement.reason === "waste" ? "Waste" : "Count correction"} ·{" "}
                {movement.quantity > 0 ? "+" : ""}
                {movement.quantity} portions
              </span>
            </div>
            <p>{movement.note || "Recorded from stock & expiry"}</p>
            <small>
              {movement.staff_name || "Staff"} ·{" "}
              <time dateTime={movement.created_at}>
                {formatTime(movement.created_at)}
              </time>
            </small>
          </article>
        ))}
      </section>
    </div>
  );
}

const batchSteps = [
  { label: "Details", heading: "Batch details" },
  { label: "Ingredients", heading: "Ingredients used" },
  { label: "Review", heading: "Review preparation" },
] as const;

function PrepareForm({
  availability,
  data,
  reload,
  onClose,
  onSaved,
}: {
  availability: PreparationAvailability[];
  data: Workspace;
  reload: () => Promise<void>;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [componentId, setComponentId] = useState(
    availability[0]?.component.id ?? "",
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
        <div className="prep-actions prep-dialog-actions">
          <button
            type="button"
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
}: {
  data: Workspace;
  now: number;
  reload: () => Promise<void>;
}) {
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

  if (!batches.length)
    return (
      <div className="backend-card prep-empty">
        <h2>No prepared batches yet</h2>
      </div>
    );

  const indicators = [
    {
      label: "Items available",
      value: [...active.keys()].filter(
        (id) => (ingredients.get(id)?.availableStock ?? 0) > 0,
      ).length,
      Icon: PackageCheck,
    },
    {
      label: "Batches due within 2 hours",
      value: batches.filter(
        ({ batch, deadline }) =>
          batch.quantity > 0 &&
          deadline > now &&
          deadline - now <= expiringSoonMs,
      ).length,
      Icon: Clock3,
    },
    {
      label: "Expired with portions left",
      value: expired.filter(({ batch }) => batch.quantity > 0).length,
      Icon: CircleAlert,
    },
  ];

  return (
    <>
      <dl className="prep-overview" aria-label="Prepared stock summary">
        {indicators.map(({ label, value, Icon }) => (
          <div className="prep-overview-card" key={label}>
            <dt>
              {label}
              <span className="prep-overview-icon">
                <Icon size={16} aria-hidden="true" />
              </span>
            </dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="prep-stock-layout" data-has-expired={expired.length > 0}>
        <section className="prep-stock-list" aria-labelledby="prep-items-title">
          <h2 id="prep-items-title">Prepared items</h2>
          {active.size ? (
            <>
              <div className="prep-stock-columns" aria-hidden="true">
                <span>Prepared item</span>
                <span>Available to use</span>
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
                          <ChevronRight size={16} aria-hidden="true" />
                          <strong>{ingredient?.name ?? "Prepared item"}</strong>
                        </span>
                        <span className="prep-stock-available">
                          <span className="sr-only">Available to use: </span>
                          {ingredient?.availableStock == null ? (
                            "—"
                          ) : (
                            <>
                              <strong>{ingredient.availableStock}</strong>{" "}
                              {ingredient.availableStock === 1
                                ? "portion"
                                : "portions"}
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
            <p>No unexpired batches.</p>
          )}
        </section>
        {!!expired.length && (
          <details className="prep-stock-expired">
            <summary>
              <ChevronRight size={16} aria-hidden="true" />
              <strong>Expired batches</strong>
              <span>{expired.length}</span>
            </summary>
            <div className="prep-stock-batches">
              {expired.map(({ batch, deadline }) => (
                <PreparedBatch
                  key={batch.id}
                  batch={batch}
                  name={ingredients.get(batch.ingredient_id)?.name}
                  deadline={deadline}
                  now={now}
                  reload={reload}
                />
              ))}
            </div>
          </details>
        )}
      </div>
    </>
  );
}

function PreparedBatch({
  batch,
  name = "Prepared item",
  deadline,
  now,
  reload,
}: {
  batch: Batch;
  name?: string;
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
    <article className="prep-batch" aria-label={`${name}, batch ${batchId}`}>
      <div className="prep-batch-info">
        <strong>
          {isExpired && `${name} · `}Batch {batchId}
        </strong>
        <span>
          {batch.quantity} {batch.quantity === 1 ? "portion" : "portions"} left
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
      <div className="prep-actions">
        <button
          type="button"
          disabled={busy || batch.quantity <= 0}
          onClick={() => {
            setMode("waste");
            setQuantity(0);
          }}
        >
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
          Correct count
        </button>
      </div>
      {mode && (
        <form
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
                placeholder="e.g. Unsold at closing"
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <div className="prep-actions">
              <button type="button" onClick={() => setMode("")}>
                Cancel
              </button>
              <button type="submit">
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
