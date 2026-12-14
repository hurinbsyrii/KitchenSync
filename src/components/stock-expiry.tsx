"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  ChevronDown,
  PackagePlus,
  Scissors,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { api } from "@/lib/backend/client";
import { usePreparationMutation } from "@/lib/backend/use-preparation-mutation";
import StockConversionDialog from "@/components/stock-conversion-dialog";
import type { StockConversion } from "@/lib/inventory";
import { resolveRawIngredientUnitCost } from "@/lib/menu-pricing";
import type {
  Batch,
  Ingredient,
  StockSplitSource,
  Workspace,
} from "@/lib/backend/types";
import { isConvertedRawIngredient, stockExpiry } from "@/lib/stock-expiry";
import { formatUnitDisplay, parseMeasurementUnit } from "@/lib/units";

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
type ConvertedStock = { id: string; name: string; quantity: number };
type WasteBatch = { batch: Batch; name: string; unit: string };
type StockBatch = {
  batch: Batch;
  ingredient?: Ingredient;
  splitBatches: Batch[];
};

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
  const [needsRefresh, setNeedsRefresh] = useState<
    "Waste" | "Conversion" | null
  >(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [batchSearch, setBatchSearch] = useState("");
  const [batchDate, setBatchDate] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [expansion, setExpansion] = useState<Record<string, boolean>>({});
  const [splitSources, setSplitSources] = useState<StockSplitSource[]>([]);
  const [conversionBatchId, setConversionBatchId] = useState<string | null>(
    null,
  );
  const conversion = usePreparationMutation(() => refresh("Conversion"));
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
  const splitRunKey = [
    ...new Set(
      data.batches.flatMap((batch) => {
        const ingredient = ingredients.get(batch.ingredient_id);
        return batch.quantity > 0 &&
          batch.preparation_id &&
          (batch.source_batch_id ||
            parseMeasurementUnit(ingredient?.unit).partName)
          ? [batch.preparation_id]
          : [];
      }),
    ),
  ]
    .sort()
    .join(",");
  useEffect(() => {
    if (!splitRunKey) return;
    let active = true;
    const ids = splitRunKey.split(",");
    const requests = [];
    for (let start = 0; start < ids.length; start += 100) {
      const params = new URLSearchParams();
      for (const id of ids.slice(start, start + 100)) params.append("run", id);
      requests.push(api<StockSplitSource[]>(`stock/split-sources?${params}`));
    }
    void Promise.all(requests).then(
      (results) => {
        if (active) setSplitSources(results.flat());
      },
      () => {
        /* A stock batch stays visible if its source cannot be loaded. */
      },
    );
    return () => {
      active = false;
    };
  }, [splitRunKey]);

  const splitByRun = new Map(splitSources.map((entry) => [entry.id, entry]));
  const supplierNames = new Map(
    (data.suppliers ?? []).map((item) => [item.id, item.name]),
  );
  const searchQuery = batchSearch.trim().toLowerCase();
  const batchById = new Map(data.batches.map((batch) => [batch.id, batch]));
  const byDelivery = new Map<string, StockBatch>();
  for (const batch of data.batches) {
    if (batch.quantity <= 0) continue;
    const source = batchById.get(batch.source_batch_id ?? "");
    const expiry = stockExpiry(batch, now);
    const delivery =
      source && stockExpiry(source, now).deadline !== expiry.deadline
        ? batch.id
        : (batch.source_batch_id ?? batch.id);
    const key = `${delivery}:${expiry.deadline}`;
    let row = byDelivery.get(key);
    if (!row) {
      const split = splitByRun.get(batch.preparation_id ?? "");
      row = {
        batch,
        ingredient: ingredients.get(
          split?.sourceIngredientId ?? batch.ingredient_id,
        ),
        splitBatches: [],
      };
      byDelivery.set(key, row);
    }
    if (batch.source_batch_id) row.splitBatches.push(batch);
    else {
      row.batch = batch;
      row.ingredient = ingredients.get(batch.ingredient_id);
    }
  }
  const batches = [...byDelivery]
    .map(([key, { batch, ingredient, splitBatches }]) => {
      const split = splitByRun.get(batch.preparation_id ?? "");
      const groupId =
        split?.sourceIngredientId ?? ingredient?.id ?? batch.ingredient_id;
      const groupIngredient = ingredients.get(groupId) ?? ingredient;
      const converted = Boolean(
        batch.source_batch_id || split || isConvertedRawIngredient(ingredient),
      );
      const prepared =
        !converted &&
        (ingredient?.kind ? ingredient.kind === "prepared" : !!batch.use_by);
      const unit = converted
        ? "pcs"
        : prepared
          ? "portions"
          : formatUnitDisplay(ingredient?.unit);
      const parts = new Map<string, ConvertedStock>();
      for (const child of splitBatches) {
        const split = splitByRun.get(child.preparation_id ?? "");
        const component = ingredients.get(child.ingredient_id);
        const name =
          split?.partName ?? parseMeasurementUnit(component?.unit).partName;
        const current = parts.get(child.ingredient_id);
        if (current) current.quantity += child.quantity;
        else
          parts.set(child.ingredient_id, {
            id: child.ingredient_id,
            name,
            quantity: child.quantity,
          });
      }
      return {
        key,
        displayBatchId: key.slice(0, key.lastIndexOf(":")),
        groupId,
        groupIngredient,
        batch,
        ingredient,
        converted,
        prepared,
        unit,
        splitBatches,
        pieces: [...parts.values()],
        expiry: stockExpiry(batch, now),
      };
    })
    .filter(({ batch, ingredient, groupIngredient, pieces }) => {
      if (batchDate) {
        const receivedDay = batch.received_date?.slice(0, 10) ?? "";
        const expiryDay = batch.expiry_date?.slice(0, 10) ?? "";
        const useByDay = batch.use_by?.slice(0, 10) ?? "";
        if (
          receivedDay !== batchDate &&
          expiryDay !== batchDate &&
          useByDay !== batchDate
        )
          return false;
      }
      if (!searchQuery) return true;
      return [
        groupIngredient?.name,
        supplierNames.get(groupIngredient?.supplierId ?? ""),
        ingredient?.name,
        ingredient?.unit,
        supplierNames.get(ingredient?.supplierId ?? ""),
        batch.received_date,
        ...pieces.map((part) => part.name),
      ]
        .join(" ")
        .toLowerCase()
        .includes(searchQuery);
    })
    .sort(
      (a, b) =>
        a.expiry.deadline - b.expiry.deadline ||
        a.batch.received_date.localeCompare(b.batch.received_date) ||
        a.key.localeCompare(b.key),
    );
  const selectedBatch = data.batches.find(
    (batch) => batch.id === conversionBatchId,
  );
  const selectedIngredient =
    selectedBatch && ingredients.get(selectedBatch.ingredient_id);
  const selectedExpiry = selectedBatch && stockExpiry(selectedBatch, now);
  async function convertBatch(data: StockConversion) {
    if (!selectedBatch || !selectedIngredient) return;
    const message = `Converted stock from ${selectedIngredient.name}.`;
    if (
      await conversion.save(
        "preparation/split",
        {
          ...data,
          sourceIngredientId: selectedIngredient.id,
          sourceBatchId: selectedBatch.id,
        },
        message,
      )
    ) {
      setMessage(message);
      setConversionBatchId(null);
    }
  }
  const disabled = busy || saving || needsRefresh !== null || conversion.busy;
  const count = (status: Filter) =>
    status === "all"
      ? batches.length
      : batches.filter((row) => row.expiry.status === status).length;

  async function refresh(operation: "Waste" | "Conversion") {
    try {
      await reload();
      setNeedsRefresh(null);
      setError("");
    } catch {
      setNeedsRefresh(operation);
      setError(
        `${operation} was saved, but balances could not be refreshed. Refresh balances before making another stock change.`,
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
      await refresh("Waste");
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
    { id: "Available", label: "Fresh" },
    { id: "Expiring soon", label: "Use soon" },
    { id: "Date unknown", label: "No date" },
    { id: "Expired", label: "Expired" },
  ];
  const activeFilterCount =
    (filter !== "all" ? 1 : 0) + (batchDate !== "" ? 1 : 0);
  const usableIngredients = new Map<string, typeof batches>();
  const expiredIngredients = new Map<string, typeof batches>();
  for (const row of batches) {
    if (filter !== "all" && row.expiry.status !== filter) continue;
    const ingredientsByStatus =
      row.expiry.status === "Expired" ? expiredIngredients : usableIngredients;
    const rows = ingredientsByStatus.get(row.groupId);
    if (rows) rows.push(row);
    else ingredientsByStatus.set(row.groupId, [row]);
  }
  const sections = [
    {
      id: "usable-stock",
      label: "Usable stock",
      expiryLabel: "Next expiry / use by",
      ingredients: usableIngredients,
      badges: [
        { status: "Available", label: "available" },
        { status: "Expiring soon", label: "use soon" },
        { status: "Date unknown", label: "no expiry date" },
      ] as const,
    },
    {
      id: "expired-stock",
      label: "Expired stock",
      expiryLabel: "Oldest expiry / use by",
      ingredients: expiredIngredients,
      badges: [{ status: "Expired", label: "expired" }] as const,
    },
  ].filter(({ ingredients }) => ingredients.size > 0);
  const focusedRow = focusedBatchId
    ? (batches.find(
        (row) =>
          row.batch.id === focusedBatchId ||
          row.splitBatches.some((child) => child.id === focusedBatchId),
      ) ?? batches.find((row) => row.displayBatchId === focusedBatchId))
    : undefined;
  const hasFilters = activeFilterCount > 0 || searchQuery !== "";

  return (
    <section
      className="backend-card stock-expiry"
      aria-labelledby="stock-expiry-heading"
    >
      <div className="stock-expiry-heading">
        <div>
          <h2 id="stock-expiry-heading">Stock batches &amp; expiry</h2>
          <p>
            Expand an ingredient to see its batches. Times are in Malaysia time
            (MYT).
          </p>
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
              await refresh(needsRefresh);
            } finally {
              setSaving(false);
            }
          }}
        >
          Refresh balances
        </button>
      )}

      {sections.length === 0 ? (
        <p className="stock-expiry-empty">
          {hasFilters ? (
            <>
              No batches match your search or filters.{" "}
              <button
                type="button"
                onClick={() => {
                  changeFilter("all");
                  setBatchDate("");
                  setBatchSearch("");
                }}
              >
                Clear filters
              </button>
            </>
          ) : (
            "No stock batches on hand. Receive stock from a receipt or record a preparation run."
          )}
        </p>
      ) : (
        sections.map(
          ({
            id,
            label,
            expiryLabel,
            ingredients: rowsByIngredient,
            badges,
          }) => (
            <section
              className="stock-expiry-section"
              key={id}
              aria-labelledby={id}
            >
              <div className="stock-expiry-section-heading">
                <h3 id={id}>{label}</h3>
                <div className="stock-expiry-header-status">
                  {badges.map(({ status, label }) => {
                    const total = count(status);
                    if (!total || (filter !== "all" && filter !== status))
                      return null;
                    return (
                      <span
                        key={status}
                        className="stock-expiry-status"
                        data-status={status}
                      >
                        {total} {label}
                      </span>
                    );
                  })}
                </div>
              </div>
              <div
                className="stock-expiry-scroll"
                tabIndex={0}
                role="region"
                aria-label={`${label} table`}
              >
                <table className="stock-expiry-table" aria-labelledby={id}>
                  <thead>
                    <tr>
                      <th scope="col">Ingredient</th>
                      <th scope="col">Remaining</th>
                      <th scope="col">{expiryLabel}</th>
                      <th scope="col" className="stock-expiry-actions-heading">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  {[...rowsByIngredient].map(([ingredientId, rows]) => {
                    const name = rows[0].groupIngredient?.name ?? "Ingredient";
                    const groupKey = `${id}-${ingredientId}`;
                    const expanded =
                      expansion[groupKey] ??
                      (focusedRow?.groupId === ingredientId &&
                        rows.includes(focusedRow));
                    const stock = new Map<string, number>();
                    const firstExpiry = rows.find(
                      ({ expiry }) => expiry.value,
                    )?.expiry;
                    for (const row of rows) {
                      if (!row.batch.source_batch_id) {
                        stock.set(
                          row.unit,
                          (stock.get(row.unit) ?? 0) + row.batch.quantity,
                        );
                      }
                      for (const part of row.pieces) {
                        stock.set(
                          "pcs",
                          (stock.get("pcs") ?? 0) + part.quantity,
                        );
                      }
                    }
                    return (
                      <tbody
                        key={ingredientId}
                        className="stock-expiry-ingredient"
                      >
                        <tr
                          className="stock-expiry-summary"
                          data-expanded={expanded || undefined}
                        >
                          <th scope="row">
                            <button
                              type="button"
                              className="stock-expiry-expand"
                              aria-expanded={expanded}
                              onClick={() =>
                                setExpansion((current) => ({
                                  ...current,
                                  [groupKey]: !expanded,
                                }))
                              }
                            >
                              <ChevronDown size={16} aria-hidden="true" />
                              <span>
                                {name}
                                <span className="stock-expiry-detail">
                                  {rows.length} {hasFilters ? "matching " : ""}
                                  {rows.length === 1 ? "batch" : "batches"}
                                </span>
                              </span>
                            </button>
                          </th>
                          <td className="stock-expiry-quantity">
                            <span className="stock-expiry-mobile-label">
                              Remaining
                            </span>
                            {stock.size ? (
                              [...stock].map(([unit, quantity]) => (
                                <div key={unit}>
                                  <strong>
                                    {quantityFormat.format(quantity)}
                                  </strong>{" "}
                                  {unit}
                                </div>
                              ))
                            ) : (
                              <span>—</span>
                            )}
                          </td>
                          <td className="stock-expiry-date">
                            <span className="stock-expiry-mobile-label">
                              {expiryLabel}
                            </span>
                            {firstExpiry ? (
                              <BatchExpiryDate expiry={firstExpiry} now={now} />
                            ) : (
                              <span className="stock-expiry-detail">
                                No upcoming expiry
                              </span>
                            )}
                          </td>
                          <td className="stock-expiry-summary-actions" />
                        </tr>
                        {expanded &&
                          rows.map((row) => {
                            const {
                              key,
                              displayBatchId,
                              batch,
                              ingredient,
                              prepared,
                              converted,
                              unit,
                              expiry,
                              splitBatches,
                              pieces,
                            } = row;
                            const wasteBatches: WasteBatch[] = splitBatches.map(
                              (child) => ({
                                batch: child,
                                name:
                                  splitByRun.get(child.preparation_id ?? "")
                                    ?.partName ??
                                  ingredients.get(child.ingredient_id)?.name ??
                                  "Raw pieces",
                                unit: "pcs",
                              }),
                            );
                            if (!prepared && !batch.source_batch_id) {
                              wasteBatches.unshift({
                                batch,
                                name: ingredient?.name ?? "Ingredient",
                                unit,
                              });
                            }
                            return (
                              <WasteRow
                                key={key}
                                batch={batch}
                                displayBatchId={displayBatchId}
                                name={ingredient?.name ?? name}
                                variant={
                                  ingredient?.id !== ingredientId
                                    ? ingredient?.name
                                    : undefined
                                }
                                unit={unit}
                                prepared={prepared}
                                pieces={pieces}
                                wasteBatches={wasteBatches}
                                expiry={expiry}
                                now={now}
                                disabled={disabled}
                                discard={discard}
                                onConvert={
                                  !prepared &&
                                  !converted &&
                                  ingredient &&
                                  expiry.status !== "Expired"
                                    ? () => {
                                        conversion.clearMessage();
                                        setConversionBatchId(batch.id);
                                      }
                                    : undefined
                                }
                                focusRow={
                                  row === focusedRow ? focusRow : undefined
                                }
                              />
                            );
                          })}
                      </tbody>
                    );
                  })}
                </table>
              </div>
            </section>
          ),
        )
      )}
      {selectedBatch && selectedIngredient && selectedExpiry && (
        <StockConversionDialog
          key={selectedBatch.id}
          name={selectedIngredient.name}
          unit={selectedIngredient.unit}
          available={
            selectedExpiry.status === "Expired"
              ? 0
              : Math.max(
                  0,
                  Math.min(
                    selectedBatch.quantity,
                    selectedIngredient.availableStock ?? selectedBatch.quantity,
                  ),
                )
          }
          unitPrice={
            selectedBatch.unit_price ??
            resolveRawIngredientUnitCost(data, selectedIngredient)
              .unitCostCents / 100
          }
          expiryLabel={
            selectedExpiry.value
              ? `Expires ${selectedExpiry.timed ? stockDateTime.format(Date.parse(selectedExpiry.value)) : stockDate.format(Date.parse(selectedExpiry.value))}`
              : "No expiry recorded"
          }
          busy={conversion.busy}
          error={conversion.message}
          onClose={() => setConversionBatchId(null)}
          onConfirm={convertBatch}
        />
      )}
    </section>
  );
}

function BatchExpiryDate({ expiry, now }: { expiry: Expiry; now: number }) {
  if (!expiry.value)
    return <span className="stock-expiry-detail">No expiry recorded</span>;
  return (
    <div className="stock-expiry-deadline" data-status={expiry.status}>
      <span className="stock-expiry-relative">
        {relativeExpiry(expiry, now)}
      </span>
      <time dateTime={expiry.value}>
        {expiry.timed
          ? `Use by ${stockDateTime.format(Date.parse(expiry.value))} MYT`
          : stockDate.format(Date.parse(expiry.value))}
      </time>
    </div>
  );
}

function WasteRow({
  batch,
  name,
  variant,
  displayBatchId,
  pieces,
  wasteBatches,
  onConvert,
  unit,
  prepared,
  expiry,
  now,
  disabled,
  discard,
  focusRow,
}: {
  batch: Batch;
  name: string;
  variant?: string;
  displayBatchId: string;
  pieces: ConvertedStock[];
  wasteBatches: WasteBatch[];
  onConvert?: () => void;
  unit: string;
  prepared: boolean;
  expiry: Expiry;
  now: number;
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
  const [wasteBatchId, setWasteBatchId] = useState("");
  const target =
    wasteBatches.find(({ batch }) => batch.id === wasteBatchId) ??
    wasteBatches[0];
  const received = Date.parse(batch.received_date);
  const panelId = `waste-${batch.id}`;

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  return (
    <tr
      className="stock-expiry-batch"
      data-status={expiry.status}
      data-open={open || undefined}
      ref={focusRow}
      tabIndex={focusRow ? -1 : undefined}
    >
      <th scope="row">
        <span className="sr-only">{name} </span>
        <span title={displayBatchId}>Batch {displayBatchId.slice(-8)}</span>
        <span className="stock-expiry-detail">
          {variant ?? (prepared ? "Prepared" : "Raw")}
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
      </th>
      <td className="stock-expiry-quantity">
        {!batch.source_batch_id && (
          <div>
            <strong>{quantityFormat.format(batch.quantity)}</strong>{" "}
            <span>
              {unit}
              {pieces.length ? " raw" : ""}
            </span>
          </div>
        )}
        {pieces.map((part) => (
          <div key={part.id}>
            <strong>{quantityFormat.format(part.quantity)}</strong>{" "}
            <span>
              pcs
              {part.name && part.name.toLowerCase() !== "pcs"
                ? ` · ${part.name}`
                : ""}
            </span>
          </div>
        ))}
      </td>
      <td className="stock-expiry-date">
        <BatchExpiryDate expiry={expiry} now={now} />
      </td>
      <td className="stock-expiry-actions">
        <div className="stock-expiry-action-buttons">
          {prepared && (
            <Link href="/preparation" className="stock-expiry-manage">
              Manage prepared stock
              <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          )}
          {onConvert && (
            <button
              type="button"
              className="stock-expiry-manage"
              disabled={disabled}
              aria-haspopup="dialog"
              onClick={onConvert}
            >
              Split ingredient
              <Scissors size={14} aria-hidden="true" />
            </button>
          )}
          {target && (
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
                      quantity > target.batch.quantity
                    )
                      return;
                    if (
                      !window.confirm(
                        `Discard ${quantityFormat.format(quantity)} ${target.unit} of ${target.name} from batch ${target.batch.id.slice(-8)}? This reduces the remaining stock.`,
                      )
                    )
                      return;
                    lock.current = true;
                    request.current ??= crypto.randomUUID();
                    try {
                      if (
                        await discard(target.batch, quantity, request.current)
                      ) {
                        request.current = null;
                        form.reset();
                      }
                    } finally {
                      lock.current = false;
                    }
                  }}
                >
                  {wasteBatches.length > 1 && (
                    <select
                      aria-label={`Stock to discard for ${name}`}
                      value={target.batch.id}
                      disabled={disabled}
                      onChange={(event) => {
                        setWasteBatchId(event.target.value);
                        request.current = null;
                        if (input.current) input.current.value = "";
                      }}
                    >
                      {wasteBatches.map(({ batch, name, unit }) => (
                        <option key={batch.id} value={batch.id}>
                          {name} · {quantityFormat.format(batch.quantity)}{" "}
                          {unit} · {batch.id.slice(-8)}
                        </option>
                      ))}
                    </select>
                  )}
                  <span className="stock-expiry-discard-field">
                    <input
                      ref={input}
                      aria-label={`Discard quantity for ${target.name}, batch ${target.batch.id}`}
                      name="quantity"
                      type="number"
                      step="0.0001"
                      min="0.0001"
                      max={target.batch.quantity}
                      placeholder="0"
                      required
                      disabled={disabled}
                      onChange={() => {
                        request.current = null;
                      }}
                    />
                    <span aria-hidden="true">{target.unit}</span>
                  </span>
                  <button
                    type="button"
                    className="stock-expiry-discard-all"
                    disabled={disabled}
                    onClick={() => {
                      if (!input.current) return;
                      input.current.value = String(target.batch.quantity);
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
        </div>
      </td>
    </tr>
  );
}
