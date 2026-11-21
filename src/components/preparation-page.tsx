"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { ChefHat, ChevronRight, Plus } from "lucide-react";
import WorkspaceSidebar from "@/components/workspace-sidebar";
import { LoadingIndicator } from "@/components/loading-indicator";
import { api } from "@/lib/backend/client";
import type { Batch, Ingredient, Workspace } from "@/lib/backend/types";
import { formatUnitDisplay } from "@/lib/units";
import "@/app/employees/new/employee.css";
import "./workspace-dashboard.css";
import "./workspace-modern.css";
import "./preparation.css";

function formatTime(value: string) {
  return new Intl.DateTimeFormat("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
function malaysiaTimeInput() {
  const date = new Date(Date.now() + 4 * 60 * 60 * 1000);
  return new Date(date.getTime() + 8 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 16);
}
function expired(batch: Batch) {
  return !!batch.use_by && Date.parse(batch.use_by) <= Date.now();
}
function useMutation(reload: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  const request = useRef({ key: "", id: "" });
  async function save(path: string, data: object, success: string) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setMessage("");
    const key = JSON.stringify({ path, data });
    if (request.current.key !== key)
      request.current = { key, id: crypto.randomUUID() };
    try {
      await api(path, { ...data, requestId: request.current.id });
      await reload();
      request.current = { key: "", id: "" };
      setMessage(success);
      return true;
    } catch (cause) {
      setMessage(
        cause instanceof Error
          ? cause.message
          : "Could not save. Please try again.",
      );
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, message, save };
}

export default function PreparationPage() {
  const [data, setData] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("prepare");
  const [componentId, setComponentId] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const reload = useCallback(async () => {
    const next = await api<Workspace>("workspace");
    setData(next);
    setError("");
  }, []);
  useEffect(() => {
    let active = true;
    void api<Workspace>("workspace")
      .then((next) => {
        if (active) setData(next);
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
  const selected =
    components.find((i) => i.id === componentId) ?? components[0];
  return (
    <div className="employee-workspace backend-workspace prep-workspace">
      <a className="employee-skip" href="#preparation-main">
        Skip to main content
      </a>
      <WorkspaceSidebar active="preparation" />
      <div className="employee-body">
        <header className="employee-topbar">
          <nav aria-label="Breadcrumb">
            <Link href="/dashboard">Workspace</Link>
            <ChevronRight size={13} />
            <strong>Kitchen preparation</strong>
          </nav>
        </header>
        <main
          className="employee-main backend-main preparation-main"
          id="preparation-main"
        >
          <div className="employee-heading backend-heading">
            <div>
              <h1>Kitchen preparation</h1>
              <p>
                Cook rice, sauces, and soup ahead. Keep chicken and other
                ingredients ready to cook on demand.
              </p>
            </div>
            <span className="employee-heading-icon">
              <ChefHat size={28} />
            </span>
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
                    className="prep-tabs"
                    role="group"
                    aria-label="Preparation views"
                  >
                    {[
                      ["prepare", "Prepare batches"],
                      ["stock", "Prepared stock"],
                      ["history", "History"],
                      ...(data.role === "owner"
                        ? [["components", "Component recipes"]]
                        : []),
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
                  {!components.length && (
                    <div className="backend-card">
                      <h2>Start with something you cook ahead</h2>
                      <p>
                        Create “Cooked rice”, define the raw rice needed for one
                        portion, then prepare your first batch.
                      </p>
                      {data.role === "owner" ? (
                        <button onClick={() => setTab("components")}>
                          <Plus size={16} /> Create a component
                        </button>
                      ) : (
                        <p>Ask an owner to add a component recipe first.</p>
                      )}
                    </div>
                  )}
                  {tab === "prepare" && selected && (
                    <>
                      <div className="backend-card">
                        <label>
                          What are you preparing?
                          <select
                            value={selected.id}
                            onChange={(e) => setComponentId(e.target.value)}
                          >
                            {components.map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <PrepareForm
                        key={selected.id}
                        component={selected}
                        data={data}
                        reload={reload}
                      />
                    </>
                  )}
                  {tab === "components" && data.role === "owner" && (
                    <div className="prep-layout">
                      <div className="backend-card">
                        <h2>Component recipes</h2>
                        <p>
                          A component is prepared stock, measured in portions.
                          Its recipe uses raw ingredients only.
                        </p>
                        <button type="button" onClick={() => setEditing(null)}>
                          New component
                        </button>
                        {components.map((i) => (
                          <button
                            className="prep-component"
                            type="button"
                            key={i.id}
                            aria-pressed={editing === i.id}
                            onClick={() => setEditing(i.id)}
                          >
                            {i.name}
                            <span>
                              {i.availableStock ?? 0} portions available
                            </span>
                          </button>
                        ))}
                      </div>
                      <ComponentForm
                        key={editing ?? "new"}
                        onSaved={setEditing}
                        selected={components.find((i) => i.id === editing)}
                        data={data}
                        reload={reload}
                      />
                    </div>
                  )}
                  {tab === "stock" && (
                    <div className="backend-card">
                      <h2>Prepared stock</h2>
                      <p>
                        Use-by times are shown in Malaysia time. Expired
                        portions are excluded from menu availability. Record
                        leftovers as waste or correct a count with a reason.
                      </p>
                      {!data.preparedBatches?.length && (
                        <p>No prepared batches yet.</p>
                      )}
                      {data.preparedBatches?.map((batch) => (
                        <PreparedBatch
                          key={batch.id}
                          batch={batch}
                          data={data}
                          reload={reload}
                        />
                      ))}
                    </div>
                  )}
                  {tab === "history" && (
                    <div className="backend-card">
                      <h2>Preparation history</h2>
                      <p>
                        Ingredients used, portions produced, waste, and
                        corrections are recorded separately.
                      </p>
                      {!data.preparations?.length && (
                        <p>No preparation history yet.</p>
                      )}
                      {data.preparations?.map((run) => (
                        <article className="prep-history" key={run.id}>
                          <h3>
                            {
                              data.ingredients.find(
                                (i) => i.id === run.component_id,
                              )?.name
                            }{" "}
                            · {run.portions} portions
                          </h3>
                          <p>
                            {formatTime(run.created_at)} ·{" "}
                            {run.staff_name || "Staff"} · Use by{" "}
                            {formatTime(run.use_by)}
                          </p>
                          <p>
                            Planned yield: {run.expected_portions} portions.
                            Actual yield: {run.portions} portions.
                          </p>
                          <ul>
                            {data.preparationMovements
                              ?.filter(
                                (m) =>
                                  m.preparation_id === run.id && m.quantity < 0,
                              )
                              .map((m) => (
                                <li key={m.id}>
                                  {
                                    data.ingredients.find(
                                      (i) => i.id === m.ingredient_id,
                                    )?.name
                                  }
                                  : {Math.abs(m.quantity)}{" "}
                                  {formatUnitDisplay(
                                    data.ingredients.find(
                                      (i) => i.id === m.ingredient_id,
                                    )?.unit,
                                  )}{" "}
                                  used
                                </li>
                              ))}
                          </ul>
                        </article>
                      ))}
                      <h2>Waste &amp; count corrections</h2>
                      {data.preparationMovements
                        ?.filter((m) =>
                          ["waste", "correction"].includes(m.reason),
                        )
                        .map((m) => (
                          <article className="prep-history" key={m.id}>
                            <strong>
                              {
                                data.ingredients.find(
                                  (i) => i.id === m.ingredient_id,
                                )?.name
                              }{" "}
                              · {m.quantity > 0 ? "+" : ""}
                              {m.quantity} portions · {m.reason}
                            </strong>
                            <p>
                              {m.note || "Recorded from stock & expiry"} ·{" "}
                              {m.staff_name || "Staff"} ·{" "}
                              {formatTime(m.created_at)}
                            </p>
                          </article>
                        ))}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function ComponentForm({
  selected,
  data,
  reload,
  onSaved,
}: {
  onSaved: (id: string) => void;
  selected?: Ingredient;
  data: Workspace;
  reload: () => Promise<void>;
}) {
  const [id] = useState(() => selected?.id ?? crypto.randomUUID());
  const [name, setName] = useState(selected?.name ?? "");
  const [recipes, setRecipes] = useState(
    () =>
      data.preparationRecipes
        ?.filter((r) => r.componentId === selected?.id)
        .map((r) => ({
          ingredientId: r.ingredientId,
          quantity: String(r.quantity),
        })) ?? [],
  );
  const { busy, message, save } = useMutation(reload);
  return (
    <form
      className="backend-card"
      onSubmit={(e) => {
        e.preventDefault();
        void save(
          "preparation/components",
          {
            id,
            name,
            recipes: recipes.map((r) => ({
              ...r,
              quantity: Number(r.quantity),
            })),
          },
          "Component recipe saved.",
        ).then((ok) => {
          if (ok) onSaved(id);
        });
      }}
    >
      <h2>{selected ? "Edit" : "New"} component recipe</h2>
      <fieldset disabled={busy}>
        <label>
          Component name
          <input
            required
            maxLength={120}
            value={name}
            placeholder="e.g. Cooked rice"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <p>
          Enter the raw ingredients for <strong>one prepared portion</strong>.
          For 5 kg rice yielding 50 portions, use 0.1 kg rice per portion.
        </p>
        {recipes.map((r, index) => (
          <div className="prep-recipe" key={index}>
            <label>
              Raw ingredient {index + 1}
              <select
                required
                value={r.ingredientId}
                onChange={(e) =>
                  setRecipes((rows) =>
                    rows.map((row, i) =>
                      i === index
                        ? { ...row, ingredientId: e.target.value }
                        : row,
                    ),
                  )
                }
              >
                <option value="">Choose raw ingredient</option>
                {data.ingredients
                  .filter((i) => i.kind !== "prepared")
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} ({formatUnitDisplay(i.unit)})
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Amount per portion
              <input
                type="number"
                min="0.0001"
                max="1000000000"
                step="0.0001"
                required
                value={r.quantity}
                onChange={(e) =>
                  setRecipes((rows) =>
                    rows.map((row, i) =>
                      i === index ? { ...row, quantity: e.target.value } : row,
                    ),
                  )
                }
              />
            </label>
            <button
              type="button"
              aria-label={`Remove raw ingredient ${index + 1}`}
              onClick={() =>
                setRecipes((rows) => rows.filter((_, i) => i !== index))
              }
            >
              Remove
            </button>
          </div>
        ))}
        <div className="prep-actions">
          <button
            type="button"
            onClick={() =>
              setRecipes((rows) => [
                ...rows,
                { ingredientId: "", quantity: "" },
              ])
            }
          >
            Add raw ingredient
          </button>
          <button type="submit" disabled={!recipes.length}>
            {busy ? "Saving…" : "Save component recipe"}
          </button>
        </div>
      </fieldset>
      <p role="status">{message}</p>
    </form>
  );
}

function PrepareForm({
  component,
  data,
  reload,
}: {
  component: Ingredient;
  data: Workspace;
  reload: () => Promise<void>;
}) {
  const recipe = (data.preparationRecipes ?? []).filter(
    (r) => r.componentId === component.id,
  );
  const [planned, setPlanned] = useState(50);
  const [portions, setPortions] = useState(50);
  const [ingredients, setIngredients] = useState(() =>
    recipe.map((r) => ({
      ingredientId: r.ingredientId,
      quantity: String(Number((r.quantity * 50).toFixed(4))),
    })),
  );
  const [useBy, setUseBy] = useState(malaysiaTimeInput);
  const [review, setReview] = useState(false);
  const { busy, message, save } = useMutation(reload);
  const shortage = ingredients.some(
    (r) =>
      (data.ingredients.find((i) => i.id === r.ingredientId)?.availableStock ??
        0) < Number(r.quantity),
  );
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!review) {
      setReview(true);
      return;
    }
    if (
      await save(
        "preparation/batches",
        {
          componentId: component.id,
          expectedPortions: planned,
          portions,
          useBy: new Date(`${useBy}:00+08:00`).toISOString(),
          ingredients: ingredients.map((r) => ({
            ...r,
            quantity: Number(r.quantity),
          })),
        },
        "Batch prepared. Ingredients deducted and prepared portions added.",
      )
    )
      setReview(false);
  }
  return (
    <form className="backend-card" onSubmit={submit}>
      <h2>{review ? "Review preparation" : `Prepare ${component.name}`}</h2>
      <p>
        Confirm after cooking. Record the actual ingredient usage and portions
        produced.
      </p>
      <fieldset disabled={busy || review}>
        <div className="prep-layout">
          <label>
            Planned portions
            <input
              type="number"
              min="0.0001"
              max="1000000"
              step="0.0001"
              required
              value={planned}
              onChange={(e) => {
                const n = Number(e.target.value);
                setPlanned(n);
                setPortions(n);
                setIngredients(
                  recipe.map((r) => ({
                    ingredientId: r.ingredientId,
                    quantity: String(Number((r.quantity * n).toFixed(4))),
                  })),
                );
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
              onChange={(e) => setPortions(Number(e.target.value))}
            />
          </label>
        </div>
        <label>
          Use by (Malaysia time)
          <input
            type="datetime-local"
            required
            value={useBy}
            onChange={(e) => setUseBy(e.target.value)}
          />
        </label>
        <h3>Ingredients used</h3>
        {ingredients.map((r, index) => {
          const ingredient = data.ingredients.find(
            (i) => i.id === r.ingredientId,
          );
          return (
            <label key={r.ingredientId}>
              {ingredient?.name} ({formatUnitDisplay(ingredient?.unit)})
              <input
                required
                type="number"
                min="0.0001"
                max="1000000000"
                step="0.0001"
                value={r.quantity}
                onChange={(e) =>
                  setIngredients((rows) =>
                    rows.map((row, i) =>
                      i === index ? { ...row, quantity: e.target.value } : row,
                    ),
                  )
                }
              />
              <small>
                {ingredient?.availableStock ?? 0}{" "}
                {formatUnitDisplay(ingredient?.unit)} available after pending
                orders
              </small>
            </label>
          );
        })}
      </fieldset>
      {shortage && (
        <p className="backend-message" role="alert">
          Not enough unexpired, unreserved ingredients. Receive stock or reduce
          this batch.
        </p>
      )}
      {review && (
        <div className="prep-review">
          <strong>
            Add {portions} portions of {component.name}
          </strong>
          <p>
            Use by {formatTime(new Date(`${useBy}:00+08:00`).toISOString())}.
            Confirmation deducts the ingredients above once.
          </p>
        </div>
      )}
      <div className="prep-actions">
        {review && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setReview(false)}
          >
            Back to edit
          </button>
        )}
        <button
          type="submit"
          disabled={busy || shortage || !ingredients.length}
        >
          {busy
            ? "Preparing…"
            : review
              ? "Confirm preparation"
              : "Review batch"}
        </button>
      </div>
      <p role="status">{message}</p>
    </form>
  );
}

function PreparedBatch({
  batch,
  data,
  reload,
}: {
  batch: Batch;
  data: Workspace;
  reload: () => Promise<void>;
}) {
  const [mode, setMode] = useState("");
  const [quantity, setQuantity] = useState(0);
  const [note, setNote] = useState("");
  const { busy, message, save } = useMutation(reload);
  const ingredient = data.ingredients.find((i) => i.id === batch.ingredient_id);
  return (
    <article className="prep-batch">
      <div>
        <h3>{ingredient?.name}</h3>
        <p>
          <strong>{batch.quantity} portions left</strong> ·{" "}
          {expired(batch) ? "Expired" : "Prepared"} · Use by{" "}
          {batch.use_by ? formatTime(batch.use_by) : "—"}
        </p>
        <small>
          Batch {batch.id.slice(0, 8)} · {ingredient?.availableStock ?? 0}{" "}
          portions available across unexpired batches, after pending orders
        </small>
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
                    : expired(batch)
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
      <p role="status">{message}</p>
    </article>
  );
}
