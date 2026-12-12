"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  ChevronDown,
  PackagePlus,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { api } from "@/lib/backend/client";
import type { Batch, Workspace } from "@/lib/backend/types";
import { stockExpiry } from "@/lib/stock-expiry";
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
const malaysiaDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kuala_Lumpur",
});
const quantityFormat = new Intl.NumberFormat("en-MY", {
  maximumFractionDigits: 4,
});

const dayMs = 86_400_000;
const hourMs = 3_600_000;

type Expiry = ReturnType<typeof stockExpiry>;
type Filter =
  "all" | "Expired" | "Expiring soon" | "Available" | "Date unknown";

/** Groups, in the order they appear (the same order as the deadline sort). */
const groups: { status: Expiry["status"]; label: string; filter: Filter }[] = [
  { status: "Expired", label: "Expired", filter: "Expired" },
  { status: "Expiring soon", label: "Use soon", filter: "Expiring soon" },
  { status: "Available", label: "Fresh", filter: "Available" },
  { status: "Date unknown", label: "No expiry date", filter: "Date unknown" },
];

/** A short, human line such as "Expired 3 days ago" or "Expires in 2 h". */
function relativeExpiry(expiry: Expiry, now: number) {
  if (!expiry.value) return "";
  if (expiry.timed) {
    const hours = Math.round((expiry.deadline - now) / hourMs);
    if (Math.abs(hours) < 48) {
      if (hours === 0)
        return expiry.status === "Expired"
          ? "Just expired"
          : "Expires within the hour";
      return hours < 0 ? `Expired ${-hours} h ago` : `Expires in ${hours} h`;
    }
  }
  const day = expiry.timed
    ? malaysiaDay.format(Date.parse(expiry.value))
    : expiry.value;
  const days = Math.round(
    (Date.parse(day) - Date.parse(malaysiaDay.format(now))) / dayMs,
  );
  if (expiry.status === "Expired") {
    if (days >= 0) return "Expired today";
    return days === -1 ? "Expired yesterday" : `Expired ${-days} days ago`;
  }
  if (days <= 0) return "Expires today";
  return days === 1 ? "Expires tomorrow" : `Expires in ${days} days`;
}

export default function StockExpiryTable({
  data,
  busy,
  reload,
  focusedBatchId,
}: {
  data: Workspace;
  busy: boolean;
  reload: () => Promise<void>;
  focusedBatchId?: string;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [saving, setSaving] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [batchSearch, setBatchSearch] = useState("");
  const [batchDate, setBatchDate] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const filterWrapRef = useRef<HTMLDivElement>(null);
  const filterTriggerRef = useRef<HTMLButtonElement>(null);
  const lock = useRef(false);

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
  const focusRow = useCallback((row: HTMLTableRowElement | null) => {
    row?.focus();
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  function changeFilter(next: Filter) {
    if (next === filter) return;
    setFilter(next);
  }

  const ingredients = new Map(data.ingredients.map((item) => [item.id, item]));
  const supplierNames = new Map(
    (data.suppliers ?? []).map((item) => [item.id, item.name]),
  );
  const searchQuery = batchSearch.trim().toLowerCase();
  const batches = data.batches
    .filter((batch) => batch.quantity > 0)
    .map((batch) => ({
      batch,
      ingredient: ingredients.get(batch.ingredient_id),
      expiry: stockExpiry(batch, now),
    }))
    .filter(({ batch, ingredient }) => {
      if (batchDate) {
        const receivedDay = batch.received_date?.slice(0, 10) ?? "";
        const expiryDay = batch.expiry_date?.slice(0, 10) ?? "";
        const useByDay = batch.use_by?.slice(0, 10) ?? "";
        if (
          receivedDay !== batchDate &&
          expiryDay !== batchDate &&
          useByDay !== batchDate
        ) {
          return false;
        }
      }
      if (!searchQuery) return true;
      const supplierName = ingredient
        ? (supplierNames.get(ingredient.supplierId) ?? "")
        : "";
      return `${ingredient?.name ?? ""} ${supplierName} ${ingredient?.unit ?? ""} ${batch.received_date ?? ""}`
        .toLowerCase()
        .includes(searchQuery);
    })
    .sort(
      (a, b) =>
        a.expiry.deadline - b.expiry.deadline ||
        a.batch.received_date.localeCompare(b.batch.received_date) ||
        a.batch.id.localeCompare(b.batch.id),
    );
  const disabled = busy || saving || needsRefresh;
  const count = (status: Filter) =>
    status === "all"
      ? batches.length
      : batches.filter((row) => row.expiry.status === status).length;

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

  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: "All batches" },
    { id: "Expired", label: "Expired" },
    { id: "Expiring soon", label: "Use soon" },
    { id: "Available", label: "Fresh" },
    { id: "Date unknown", label: "No date" },
  ];
  const activeFilterCount =
    (filter !== "all" ? 1 : 0) + (batchDate !== "" ? 1 : 0);
  const shown = groups.filter(
    (group) => filter === "all" || group.filter === filter,
  );

  return (
    <section
      className="backend-card stock-expiry"
      aria-labelledby="stock-expiry-heading"
    >
      <div className="stock-expiry-heading">
        <div>
          <h2 id="stock-expiry-heading">Stock batches &amp; expiry</h2>
          <p>Earliest expiry first. Times are in Malaysia time (MYT).</p>
        </div>
        <Link href="/inventory" className="stock-expiry-receive">
          <PackagePlus size={16} aria-hidden="true" />
          Receive stock
        </Link>
      </div>

      <div className="stock-expiry-toolbar">
        <div className="stock-expiry-filter-dropdown" ref={filterWrapRef}>
          <button
            ref={filterTriggerRef}
            type="button"
            className="stock-expiry-filter-trigger"
            aria-expanded={filterOpen}
            aria-controls="stock-expiry-filter-stack"
            aria-label={
              activeFilterCount > 0
                ? `Filters (${activeFilterCount} active)`
                : "Filters"
            }
            data-active={activeFilterCount > 0 || undefined}
            onClick={() => setFilterOpen((open) => !open)}
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            <span>
              {activeFilterCount === 1 && filter !== "all"
                ? (filters.find((item) => item.id === filter)?.label ??
                  "Filters")
                : "Filters"}
            </span>
            {activeFilterCount > 0 && (
              <span className="stock-expiry-filter-active-badge">
                {activeFilterCount}
              </span>
            )}
            <ChevronDown
              size={15}
              className="stock-expiry-filter-chevron"
              aria-hidden="true"
            />
          </button>
          {filterOpen && (
            <div
              id="stock-expiry-filter-stack"
              className="stock-expiry-filter-stack"
              role="region"
              aria-label="Filter stock batches"
            >
              <div className="stock-expiry-filter-card">
                <p className="stock-expiry-filter-card-title">Batch status</p>
                <div
                  className="stock-expiry-filters"
                  role="group"
                  aria-label="Show batches"
                >
                  {filters.map((item) => {
                    const total = count(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className="stock-expiry-filter"
                        data-filter={item.id}
                        data-empty={total === 0 || undefined}
                        aria-pressed={filter === item.id}
                        onClick={() => changeFilter(item.id)}
                      >
                        <span>{item.label}</span>
                        <strong>{total}</strong>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="stock-expiry-filter-card">
                <p className="stock-expiry-filter-card-title">
                  Received or expiry date
                </p>
                <input
                  type="date"
                  aria-label="Filter by received or expiry date"
                  className="stock-expiry-date-input"
                  value={batchDate}
                  onChange={(event) => setBatchDate(event.target.value)}
                />
              </div>
              {activeFilterCount > 0 && (
                <div className="stock-expiry-filter-card stock-expiry-filter-card-footer">
                  <span>
                    {activeFilterCount}{" "}
                    {activeFilterCount === 1 ? "filter" : "filters"} active
                  </span>
                  <button
                    type="button"
                    className="stock-expiry-filter-reset"
                    onClick={() => {
                      changeFilter("all");
                      setBatchDate("");
                    }}
                  >
                    Reset
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        <label className="stock-expiry-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search batches"
            placeholder="Search ingredient or supplier…"
            value={batchSearch}
            onChange={(event) => setBatchSearch(event.target.value)}
          />
        </label>
      </div>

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
          className="stock-expiry-refresh"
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

      {batches.length === 0 ? (
        <p className="stock-expiry-empty">
          No stock batches on hand. Receive stock from a receipt or record a
          preparation run.
        </p>
      ) : count(filter) === 0 ? (
        <p className="stock-expiry-empty">
          Nothing here right now.{" "}
          <button type="button" onClick={() => changeFilter("all")}>
            Show all batches
          </button>
        </p>
      ) : (
        <div
          className="stock-expiry-scroll"
          role="region"
          aria-labelledby="stock-expiry-heading"
          tabIndex={0}
        >
          <table className="stock-expiry-table" aria-label="Stock batches">
            <thead>
              <tr>
                <th scope="col">Ingredient</th>
                <th scope="col">Remaining</th>
                <th scope="col">Expiry / use by</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            {shown.map((group) => {
              const rows = batches.filter(
                (row) => row.expiry.status === group.status,
              );
              if (rows.length === 0) return null;
              return (
                <tbody
                  key={group.status}
                  className="stock-expiry-group"
                  data-status={group.status}
                >
                  <tr
                    className="stock-expiry-group-row"
                    style={{
                      viewTransitionName: `stock-group-${group.filter.replace(/\W/g, "-")}`,
                    }}
                  >
                    <th scope="rowgroup" colSpan={5}>
                      {group.label}
                      <span className="stock-expiry-group-count">
                        {rows.length} {rows.length === 1 ? "batch" : "batches"}
                      </span>
                    </th>
                  </tr>
                  {rows.map(({ batch, ingredient, expiry }) => (
                    <WasteRow
                      key={batch.id}
                      batch={batch}
                      name={ingredient?.name ?? "Ingredient"}
                      unit={ingredient?.unit}
                      prepared={
                        ingredient?.kind === "prepared" || !!batch.use_by
                      }
                      expiry={expiry}
                      relative={relativeExpiry(expiry, now)}
                      disabled={disabled}
                      discard={discard}
                      focusRow={
                        batch.id === focusedBatchId ? focusRow : undefined
                      }
                    />
                  ))}
                </tbody>
              );
            })}
          </table>
        </div>
      )}
    </section>
  );
}

function WasteRow({
  batch,
  name,
  unit,
  prepared,
  expiry,
  relative,
  disabled,
  discard,
  focusRow,
}: {
  batch: Batch;
  name: string;
  unit?: string;
  prepared: boolean;
  expiry: Expiry;
  relative: string;
  disabled: boolean;
  focusRow?: (row: HTMLTableRowElement | null) => void;
  discard: (
    batch: Batch,
    quantity: number,
    requestId: string,
  ) => Promise<boolean>;
}) {
  const request = useRef<string | null>(null);
  const lock = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const unitLabel = prepared ? "portions" : formatUnitDisplay(unit);
  const received = Date.parse(batch.received_date);
  const panelId = `waste-${batch.id}`;
  const initial = name.trim().charAt(0).toUpperCase() || "?";

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  return (
    <tr
      data-status={expiry.status}
      data-open={open || undefined}
      style={{
        viewTransitionName: `stock-batch-${batch.id.replace(/[^\w-]/g, "-")}`,
      }}
      ref={focusRow}
      tabIndex={focusRow ? -1 : undefined}
    >
      <th scope="row">
        <span className="stock-expiry-name">
          <span className="stock-expiry-icon" aria-hidden="true">
            {initial}
          </span>
          <span>
            {name}
            <span className="stock-expiry-detail">
              {prepared ? "Prepared" : "Raw"} ·{" "}
              <span title={batch.id}>Batch {batch.id.slice(-8)}</span>
              {Number.isFinite(received) && (
                <>
                  {" "}
                  · received{" "}
                  <time dateTime={batch.received_date}>
                    {stockDate.format(received)}
                  </time>
                </>
              )}
            </span>
          </span>
        </span>
      </th>
      <td className="stock-expiry-quantity">
        <strong>{quantityFormat.format(batch.quantity)}</strong>{" "}
        <span>{unitLabel}</span>
      </td>
      <td className="stock-expiry-date">
        {expiry.value ? (
          <>
            <time dateTime={expiry.value}>
              {expiry.timed
                ? `${stockDateTime.format(Date.parse(expiry.value))} MYT`
                : stockDate.format(Date.parse(expiry.value))}
            </time>
            <span className="stock-expiry-relative">{relative}</span>
          </>
        ) : (
          <span className="stock-expiry-detail">No expiry recorded</span>
        )}
      </td>
      <td>
        <span className="stock-expiry-status">{expiry.status}</span>
      </td>
      <td className="stock-expiry-actions">
        {prepared ? (
          <Link href="/preparation" className="stock-expiry-manage">
            Manage prepared stock
            <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        ) : (
          <>
            {!open && (
              <button
                type="button"
                className="stock-expiry-waste-toggle"
                aria-expanded={false}
                aria-controls={panelId}
                disabled={disabled}
                onClick={() => setOpen(true)}
              >
                Record waste
              </button>
            )}
            {open && (
              <form
                id={panelId}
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
                <span className="stock-expiry-discard-field">
                  <input
                    ref={input}
                    aria-label={`Discard quantity for ${name}, batch ${batch.id}`}
                    name="quantity"
                    type="number"
                    step="0.0001"
                    min="0.0001"
                    max={batch.quantity}
                    placeholder="0"
                    required
                    disabled={disabled}
                    onChange={() => {
                      request.current = null;
                    }}
                  />
                  <span aria-hidden="true">{unitLabel}</span>
                </span>
                <button
                  type="button"
                  className="stock-expiry-discard-all"
                  disabled={disabled}
                  onClick={() => {
                    if (!input.current) return;
                    input.current.value = String(batch.quantity);
                    request.current = null;
                  }}
                >
                  All
                </button>
                <button
                  type="submit"
                  className="stock-expiry-discard-save"
                  disabled={disabled}
                >
                  Save waste
                </button>
                <button
                  type="button"
                  className="stock-expiry-discard-cancel"
                  aria-label={`Cancel recording waste for ${name}`}
                  onClick={() => {
                    request.current = null;
                    setOpen(false);
                  }}
                >
                  Cancel
                </button>
              </form>
            )}
          </>
        )}
      </td>
    </tr>
  );
}
