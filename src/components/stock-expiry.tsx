"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, BellRing, Boxes, Clock3, X } from "lucide-react";
import { api } from "@/lib/backend/client";
import type { Batch, Workspace } from "@/lib/backend/types";
import {
  stockExpiry,
  stockExpiryReminder,
  stockLevelReminders,
} from "@/lib/stock-expiry";
import { useDialogBackdrop } from "@/lib/use-dialog-backdrop";
import { formatUnitDisplay } from "@/lib/units";

const stockDate = new Intl.DateTimeFormat("en-MY", {
  timeZone: "Asia/Kuala_Lumpur",
  dateStyle: "medium",
});
const stockDateTime = new Intl.DateTimeFormat("en-MY", {
  timeZone: "Asia/Kuala_Lumpur",
  dateStyle: "medium",
  timeStyle: "short",
});
const quantityFormat = new Intl.NumberFormat("en-MY", {
  maximumFractionDigits: 4,
});

export default function StockExpiryTable({
  data,
  busy,
  reload,
}: {
  data: Workspace;
  busy: boolean;
  reload: () => Promise<void>;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All statuses");
  const [kind, setKind] = useState("all");
  const [saving, setSaving] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const lock = useRef(false);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const ingredients = new Map(data.ingredients.map((item) => [item.id, item]));
  const batches = data.batches
    .filter((batch) => batch.quantity > 0)
    .map((batch) => ({
      batch,
      ingredient: ingredients.get(batch.ingredient_id),
      expiry: stockExpiry(batch, now),
    }))
    .sort(
      (a, b) =>
        a.expiry.deadline - b.expiry.deadline ||
        a.batch.received_date.localeCompare(b.batch.received_date) ||
        a.batch.id.localeCompare(b.batch.id),
    );
  const filtered = batches.filter(({ batch, ingredient, expiry }) => {
    const prepared = ingredient?.kind === "prepared" || !!batch.use_by;
    return (
      `${ingredient?.name ?? "Ingredient"} ${batch.id}`
        .toLowerCase()
        .includes(search.trim().toLowerCase()) &&
      (status === "All statuses" || expiry.status === status) &&
      (kind === "all" || (kind === "prepared" ? prepared : !prepared))
    );
  });
  const disabled = busy || saving || needsRefresh;

  async function refresh() {
    try {
      await reload();
      setNeedsRefresh(false);
      setError("");
    } catch {
      setNeedsRefresh(true);
      setError(
        "Waste was saved, but balances could not be refreshed. Refresh balances before recording more waste.",
      );
    }
  }

  async function discard(batch: Batch, quantity: number, requestId: string) {
    if (lock.current || disabled) return false;
    lock.current = true;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await api("waste", { id: batch.id, quantity, requestId });
      setMessage(
        `Recorded ${quantityFormat.format(quantity)} ${formatUnitDisplay(ingredients.get(batch.ingredient_id)?.unit)} of ${ingredients.get(batch.ingredient_id)?.name ?? "stock"} as waste.`,
      );
      // Once saved, a failed reload must not be reported as a failed discard.
      await refresh();
      return true;
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not record waste. Please try again.",
      );
      return false;
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  return (
    <section
      className="backend-card stock-expiry"
      aria-labelledby="stock-expiry-heading"
    >
      <StockReminder
        ingredients={data.ingredients}
        batches={batches}
        now={now}
      />
      <div className="stock-expiry-heading">
        <div>
          <h2 id="stock-expiry-heading">Stock batches &amp; expiry</h2>
          <p>
            Remaining stock, earliest expiry first. All dates and times are in
            Malaysia time (MYT).
          </p>
        </div>
        <Link href="/inventory" className="stock-expiry-manage">
          Receive stock
        </Link>
      </div>
      <dl className="stock-expiry-summary">
        {[
          ["Batches on hand", batches.length],
          [
            "Expired",
            batches.filter((row) => row.expiry.status === "Expired").length,
          ],
          [
            "Expiring soon",
            batches.filter((row) => row.expiry.status === "Expiring soon")
              .length,
          ],
          [
            "Date unknown",
            batches.filter((row) => row.expiry.status === "Date unknown")
              .length,
          ],
        ].map(([label, count]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{count}</dd>
          </div>
        ))}
      </dl>
      {message && (
        <p className="stock-expiry-feedback" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="stock-expiry-error" role="alert">
          {error}
        </p>
      )}
      {needsRefresh && (
        <button
          type="button"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            try {
              await refresh();
            } finally {
              setSaving(false);
            }
          }}
        >
          Refresh balances
        </button>
      )}
      {batches.length > 0 ? (
        <>
          <div className="stock-expiry-filters">
            <div>
              <label htmlFor="stock-search">Search stock</label>
              <input
                id="stock-search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Ingredient or batch ID"
              />
            </div>
            <div>
              <label htmlFor="stock-kind">Stock type</label>
              <select
                id="stock-kind"
                value={kind}
                onChange={(event) => setKind(event.target.value)}
              >
                <option value="all">All stock</option>
                <option value="raw">Raw stock</option>
                <option value="prepared">Prepared stock</option>
              </select>
            </div>
            <div>
              <label htmlFor="stock-status">Expiry status</label>
              <select
                id="stock-status"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                {[
                  "All statuses",
                  "Expired",
                  "Expiring soon",
                  "Available",
                  "Date unknown",
                ].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </div>
          </div>
          {filtered.length ? (
            <div
              className="stock-expiry-scroll"
              role="region"
              aria-labelledby="stock-expiry-heading"
              tabIndex={0}
            >
              <table className="stock-expiry-table" aria-label="Stock batches">
                <thead>
                  <tr>
                    <th scope="col">Ingredient / batch</th>
                    <th scope="col">Remaining</th>
                    <th scope="col">Received</th>
                    <th scope="col">Expiry / use by</th>
                    <th scope="col">Status</th>
                    <th scope="col">Discard stock</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(({ batch, ingredient, expiry }) => (
                    <WasteRow
                      key={batch.id}
                      batch={batch}
                      name={ingredient?.name ?? "Ingredient"}
                      unit={ingredient?.unit}
                      prepared={
                        ingredient?.kind === "prepared" || !!batch.use_by
                      }
                      expiry={expiry}
                      disabled={disabled}
                      discard={discard}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="stock-expiry-empty">No batches match your filters.</p>
          )}
        </>
      ) : (
        <p className="stock-expiry-empty">
          No stock batches on hand. Receive stock from a receipt or record a
          preparation run.
        </p>
      )}
    </section>
  );
}

type ExpiryBatch = {
  batch: Batch;
  ingredient?: Workspace["ingredients"][number];
  expiry: ReturnType<typeof stockExpiry>;
};

function StockReminder({
  ingredients,
  batches,
  now,
}: {
  ingredients: Workspace["ingredients"];
  batches: ExpiryBatch[];
  now: number;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const reminders = batches.flatMap((entry) => {
    const reminder = stockExpiryReminder(entry.batch, now);
    return reminder ? [{ ...entry, ...reminder }] : [];
  });
  const stockReminders = stockLevelReminders(ingredients);
  const [activeTab, setActiveTab] = useState<"stock" | "expiry">(
    stockReminders.length ? "stock" : "expiry",
  );
  const openOnEntry = useRef(stockReminders.length > 0 || reminders.length > 0);
  const backdrop = useDialogBackdrop(() => dialog.current?.close());
  useEffect(() => {
    const element = dialog.current;
    if (openOnEntry.current && element && !element.open) element.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="stock-reminder-dialog"
      aria-labelledby="stock-reminder-title"
      aria-describedby="stock-reminder-description"
      {...backdrop}
    >
      <header className="stock-reminder-heading">
        <span className="stock-reminder-icon" aria-hidden="true">
          <BellRing size={23} />
        </span>
        <div>
          <span className="stock-reminder-eyebrow">Kitchen check-in</span>
          <h2 id="stock-reminder-title">Stock &amp; expiry reminder</h2>
          <p id="stock-reminder-description">
            Review what needs restocking and what to use next.
          </p>
        </div>
        <button
          type="button"
          aria-label="Close stock reminder"
          className="stock-reminder-close"
          onClick={() => dialog.current?.close()}
        >
          <X size={19} />
        </button>
      </header>
      <div
        className="stock-reminder-tabs"
        role="tablist"
        aria-label="Reminder categories"
        onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
            return;
          event.preventDefault();
          const next =
            event.key === "Home"
              ? "stock"
              : event.key === "End"
                ? "expiry"
                : activeTab === "stock"
                  ? "expiry"
                  : "stock";
          setActiveTab(next);
          event.currentTarget
            .querySelector<HTMLButtonElement>(`[data-reminder-tab="${next}"]`)
            ?.focus();
        }}
      >
        <button
          type="button"
          role="tab"
          id="stock-reminder-stock-tab"
          aria-controls="stock-reminder-stock-panel"
          aria-selected={activeTab === "stock"}
          tabIndex={activeTab === "stock" ? 0 : -1}
          data-reminder-tab="stock"
          onClick={() => setActiveTab("stock")}
        >
          <Boxes size={16} aria-hidden="true" />
          Low stock<span aria-hidden="true">{stockReminders.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          id="stock-reminder-expiry-tab"
          aria-controls="stock-reminder-expiry-panel"
          aria-selected={activeTab === "expiry"}
          tabIndex={activeTab === "expiry" ? 0 : -1}
          data-reminder-tab="expiry"
          onClick={() => setActiveTab("expiry")}
        >
          <Clock3 size={16} aria-hidden="true" />
          Expiry<span aria-hidden="true">{reminders.length}</span>
        </button>
      </div>
      <div className="stock-reminder-content">
        <section
          className="stock-reminder-group"
          role="tabpanel"
          id="stock-reminder-stock-panel"
          aria-labelledby="stock-reminder-stock-tab"
          hidden={activeTab !== "stock"}
          tabIndex={0}
        >
          <h3>
            <span>Stock to replenish</span>
            <small>
              {stockReminders.length}{" "}
              {stockReminders.length === 1 ? "ingredient" : "ingredients"}
            </small>
          </h3>
          {stockReminders.length > 0 ? (
            <>
              <p className="stock-reminder-section-note">
                Restock these ingredients. Out-of-stock items come first.
              </p>
              {(["out", "low"] as const).map((severity) => {
                const entries = stockReminders.filter(
                  (entry) => entry.severity === severity,
                );
                if (!entries.length) return null;
                const label = severity === "out" ? "Out of stock" : "Low stock";
                return (
                  <div
                    key={severity}
                    className="stock-reminder-phase"
                    data-stock={severity}
                  >
                    <ul>
                      {entries.map(({ ingredient, stock, limit }) => {
                        const unit =
                          ingredient.kind === "prepared"
                            ? "portions"
                            : formatUnitDisplay(ingredient.unit);
                        return (
                          <li key={ingredient.id}>
                            <span
                              className="stock-reminder-item-icon"
                              aria-hidden="true"
                            >
                              <Boxes size={18} />
                            </span>
                            <div>
                              <strong>{ingredient.name}</strong>
                              <span className="stock-reminder-detail">
                                {ingredient.kind === "prepared"
                                  ? "Prepared stock"
                                  : "Raw stock"}
                              </span>
                            </div>
                            <div className="stock-reminder-deadline">
                              <span className="stock-reminder-row-status">
                                {label}
                              </span>
                              <strong>
                                {quantityFormat.format(stock)} {unit} in stock
                              </strong>
                              <span className="stock-reminder-detail">
                                Low-stock limit: {quantityFormat.format(limit)}{" "}
                                {unit}
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </>
          ) : (
            <p className="stock-reminder-empty">
              Stock levels look good. Nothing to replenish.
            </p>
          )}
        </section>
        <section
          className="stock-reminder-group"
          role="tabpanel"
          id="stock-reminder-expiry-panel"
          aria-labelledby="stock-reminder-expiry-tab"
          hidden={activeTab !== "expiry"}
          tabIndex={0}
        >
          <h3>
            <span>Batches to use first</span>
            <small>
              {reminders.length} {reminders.length === 1 ? "batch" : "batches"}
            </small>
          </h3>
          {([1, 3, 7] as const).map((phase) => {
            const entries = reminders.filter((entry) => entry.phase === phase);
            if (!entries.length) return null;
            return (
              <div
                key={phase}
                className="stock-reminder-phase"
                data-phase={phase}
              >
                <ul>
                  {entries.map(({ batch, ingredient, expiry, daysLeft }) => (
                    <li key={batch.id}>
                      <span
                        className="stock-reminder-item-icon"
                        aria-hidden="true"
                      >
                        <Clock3 size={18} />
                      </span>
                      <div>
                        <strong>{ingredient?.name ?? "Ingredient"}</strong>
                        <span className="stock-reminder-detail">
                          {quantityFormat.format(batch.quantity)}{" "}
                          {ingredient?.kind === "prepared" || batch.use_by
                            ? "portions"
                            : formatUnitDisplay(ingredient?.unit)}{" "}
                          · Batch {batch.id.slice(-8)}
                        </span>
                      </div>
                      <div className="stock-reminder-deadline">
                        <strong className="stock-reminder-expiry-badge">
                          {daysLeft === 0
                            ? "Expires today"
                            : daysLeft === 1
                              ? "Expires tomorrow"
                              : `Expires in ${daysLeft} days`}
                        </strong>
                        <time dateTime={expiry.value!}>
                          {expiry.timed
                            ? `${stockDateTime.format(Date.parse(expiry.value!))} MYT`
                            : stockDate.format(Date.parse(expiry.value!))}
                        </time>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          {!reminders.length && (
            <p className="stock-reminder-empty">
              No batches are due to expire within 7 days.
            </p>
          )}
        </section>
      </div>
      <footer className="stock-reminder-footer">
        <span>Dates shown in Malaysia time (MYT).</span>
        <button type="button" onClick={() => dialog.current?.close()}>
          Got it <ArrowRight size={16} aria-hidden="true" />
        </button>
      </footer>
    </dialog>
  );
}

function WasteRow({
  batch,
  name,
  unit,
  prepared,
  expiry,
  disabled,
  discard,
}: {
  batch: Batch;
  name: string;
  unit?: string;
  prepared: boolean;
  expiry: ReturnType<typeof stockExpiry>;
  disabled: boolean;
  discard: (
    batch: Batch,
    quantity: number,
    requestId: string,
  ) => Promise<boolean>;
}) {
  const request = useRef<string | null>(null);
  const lock = useRef(false);
  const unitLabel = prepared ? "portions" : formatUnitDisplay(unit);
  const received = Date.parse(batch.received_date);
  return (
    <tr data-status={expiry.status}>
      <th scope="row">
        <span className="stock-expiry-name">
          <span className="stock-expiry-icon" aria-hidden="true">
            <Boxes size={17} />
          </span>
          <span>
            {name}
            <span className="stock-expiry-detail">
              {prepared ? "Prepared stock" : "Raw stock"}
            </span>
            <span className="stock-expiry-detail" title={batch.id}>
              Batch {batch.id.slice(-8)}
            </span>
          </span>
        </span>
      </th>
      <td className="stock-expiry-quantity">
        <strong>{quantityFormat.format(batch.quantity)}</strong>{" "}
        <span>{unitLabel}</span>
      </td>
      <td>
        {Number.isFinite(received) ? (
          <time dateTime={batch.received_date}>
            {stockDate.format(received)}
          </time>
        ) : (
          "Unknown"
        )}
      </td>
      <td className="stock-expiry-date">
        {expiry.value ? (
          <time dateTime={expiry.value}>
            {expiry.timed
              ? `${stockDateTime.format(Date.parse(expiry.value))} MYT`
              : stockDate.format(Date.parse(expiry.value))}
          </time>
        ) : (
          <span className="stock-expiry-detail">No expiry recorded</span>
        )}
      </td>
      <td>
        <span className="stock-expiry-status">{expiry.status}</span>
      </td>
      <td>
        {prepared ? (
          <Link href="/preparation" className="stock-expiry-manage">
            Manage prepared stock
          </Link>
        ) : (
          <form
            className="stock-expiry-discard"
            onSubmit={async (event) => {
              event.preventDefault();
              if (disabled || lock.current) return;
              const form = event.currentTarget;
              const quantity = Number(new FormData(form).get("quantity"));
              if (
                !Number.isFinite(quantity) ||
                quantity <= 0 ||
                quantity > batch.quantity
              )
                return;
              if (
                !window.confirm(
                  `Discard ${quantityFormat.format(quantity)} ${unitLabel} of ${name} from batch ${batch.id.slice(-8)}? This reduces the remaining stock.`,
                )
              )
                return;
              lock.current = true;
              request.current ??= crypto.randomUUID();
              try {
                if (await discard(batch, quantity, request.current)) {
                  request.current = null;
                  form.reset();
                }
              } finally {
                lock.current = false;
              }
            }}
          >
            <input
              aria-label={`Discard quantity for ${name}, batch ${batch.id}`}
              name="quantity"
              type="number"
              step="0.0001"
              min="0.0001"
              max={batch.quantity}
              required
              disabled={disabled}
              onChange={() => {
                request.current = null;
              }}
            />
            <button type="submit" disabled={disabled}>
              Record waste
            </button>
          </form>
        )}
      </td>
    </tr>
  );
}
