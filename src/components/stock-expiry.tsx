"use client";

import {
  SearchFilterBar,
  SearchFilterChoice,
} from "@/components/search-filter-bar";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowUpRight,
  ChevronDown,
  Pencil,
  Scissors,
  Trash2,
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
import { lowStockLimit } from "@/lib/stock-limits";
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
type StockOperation = "Waste" | "Conversion";
type ExpiredDisposal = {
  ingredientId: string;
  name: string;
  batchIds: string[];
};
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
  reload,
  focusedBatchId,
  focusedIngredientId,
  onEditIngredient,
  onDeleteIngredient,
  toolbarAction,
}: {
  data: Workspace;
  reload: () => Promise<void>;
  focusedBatchId?: string;
  focusedIngredientId?: string;
  onEditIngredient?: (ingredient: Ingredient, hasBatches: boolean) => void;
  onDeleteIngredient?: (ingredient: Ingredient) => void;
  toolbarAction?: ReactNode;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [saving, setSaving] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState<StockOperation | null>(null);
  const [message, setMessage] = useState<{
    text: string;
    wasteHistory?: boolean;
  } | null>(null);
  const [error, setError] = useState("");
  const [expiredDisposal, setExpiredDisposal] =
    useState<ExpiredDisposal | null>(null);
  const expiredDialog = useRef<HTMLDialogElement>(null);
  const cancelExpiredDisposal = useRef<HTMLButtonElement>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [batchSearch, setBatchSearch] = useState("");
  const [batchDate, setBatchDate] = useState("");
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [expansion, setExpansion] = useState<Record<string, boolean>>({});
  const [splitSources, setSplitSources] = useState<StockSplitSource[]>([]);
  const [conversionBatchId, setConversionBatchId] = useState<string | null>(
    null,
  );
  const conversion = usePreparationMutation(() => refresh("Conversion"));
  const lock = useRef(false);
  const expiredWasteRequests = useRef(new Map<string, string>());

  const focusRow = useCallback((row: HTMLTableRowElement | null) => {
    row?.focus();
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const dialog = expiredDialog.current;
    if (!dialog) return;
    if (expiredDisposal && !dialog.open) {
      dialog.showModal();
      cancelExpiredDisposal.current?.focus();
    } else if (!expiredDisposal && dialog.open) {
      dialog.close();
    }
  }, [expiredDisposal]);

  function changeFilter(next: Filter) {
    if (next === filter) return;
    setFilter(next);
  }

  const ingredients = new Map(
    (data.ingredients ?? []).map((item) => [item.id, item]),
  );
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
  const allBatches = [...byDelivery]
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
    .sort(
      (a, b) =>
        Number(a.expiry.status === "Expired") -
          Number(b.expiry.status === "Expired") ||
        a.expiry.deadline - b.expiry.deadline ||
        a.batch.received_date.localeCompare(b.batch.received_date) ||
        a.key.localeCompare(b.key),
    );
  const batches = allBatches.filter(
    ({
      batch,
      ingredient,
      groupIngredient,
      pieces,
      displayBatchId,
      splitBatches,
    }) => {
      if (
        batchDate &&
        ![batch.received_date, batch.expiry_date, batch.use_by].some(
          (date) => date?.slice(0, 10) === batchDate,
        )
      )
        return false;
      return [
        groupIngredient?.name,
        supplierNames.get(groupIngredient?.supplierId ?? ""),
        ingredient?.name,
        ingredient?.unit,
        supplierNames.get(ingredient?.supplierId ?? ""),
        batch.received_date,
        displayBatchId,
        batch.id,
        ...splitBatches.map((part) => part.id),
        ...pieces.map((part) => part.name),
      ]
        .join(" ")
        .toLowerCase()
        .includes(searchQuery);
    },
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
      setMessage({ text: message });
      setConversionBatchId(null);
    }
  }
  const disabled = saving || needsRefresh !== null || conversion.busy;
  const count = (status: Filter) =>
    status === "all"
      ? batches.length
      : batches.filter((row) => row.expiry.status === status).length;

  async function refresh(operation: StockOperation) {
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
    setMessage(null);
    try {
      await api("waste", { id: batch.id, quantity, requestId });
      setMessage({
        text: `Recorded ${quantityFormat.format(quantity)} ${formatUnitDisplay(ingredients.get(batch.ingredient_id)?.unit)} of ${ingredients.get(batch.ingredient_id)?.name ?? "stock"} as waste.`,
      });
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

  function confirmExpiredStock(ingredientId: string, name: string) {
    if (lock.current || disabled) return;
    const confirmedAt = Date.now();
    const batchIds = [
      ...new Set(
        (groups.get(ingredientId) ?? [])
          .flatMap((row) => [row.batch, ...row.splitBatches])
          .filter(
            (batch) =>
              batch.quantity > 0 &&
              stockExpiry(batch, confirmedAt).status === "Expired",
          )
          .map((batch) => batch.id),
      ),
    ];
    if (batchIds.length) setExpiredDisposal({ ingredientId, name, batchIds });
  }

  async function disposeExpiredStock({
    ingredientId,
    name,
    batchIds,
  }: ExpiredDisposal) {
    if (lock.current || disabled) return;
    setExpiredDisposal(null);

    lock.current = true;
    setSaving(true);
    setError("");
    setMessage(null);
    const requests = expiredWasteRequests.current;
    const requestId = requests.get(ingredientId) ?? crypto.randomUUID();
    requests.set(ingredientId, requestId);
    try {
      const { disposed, failed } = await api<{
        disposed: number;
        failed: number;
      }>("waste/expired", { batchIds, requestId });
      requests.delete(ingredientId);
      if (disposed > 0) {
        setMessage({
          text: `Recorded ${disposed} expired ${disposed === 1 ? "batch" : "batches"} of ${name} as waste.`,
          wasteHistory: true,
        });
      } else if (!failed) {
        setMessage({ text: `No expired stock remains for ${name}.` });
      }
      await refresh("Waste");
      if (failed) {
        const warning = `Could not dispose of ${failed} expired ${failed === 1 ? "batch" : "batches"} of ${name}. Try again to dispose of the remaining expired stock.`;
        setError((current) => [warning, current].filter(Boolean).join(" "));
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not dispose of expired stock. Please try again.",
      );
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
    Number(filter !== "all") + Number(batchDate !== "") + Number(lowStockOnly);
  const configuredIngredients = new Map(
    [...ingredients.values()]
      .filter(
        (ingredient) =>
          ingredient.kind !== "prepared" &&
          !isConvertedRawIngredient(ingredient),
      )
      .map((ingredient) => [ingredient.id, ingredient]),
  );
  const groups = new Map<string, typeof allBatches>(
    [...configuredIngredients.keys()].map((id) => [id, []]),
  );
  for (const row of allBatches) {
    const group = groups.get(row.groupId);
    if (group) group.push(row);
    else groups.set(row.groupId, [row]);
  }
  const matchingRows = new Set(
    batches.filter((row) => filter === "all" || row.expiry.status === filter),
  );
  function summarizeStock(rows: typeof allBatches, stock: Map<string, number>) {
    let pieces = 0;
    for (const row of rows) {
      if (!row.batch.source_batch_id) {
        if (row.converted) pieces += row.batch.quantity;
        else
          stock.set(row.unit, (stock.get(row.unit) ?? 0) + row.batch.quantity);
      }
      for (const part of row.pieces) pieces += part.quantity;
    }
    return { stock, pieces };
  }

  const inventory = [...groups]
    .flatMap(([id, rows]) => {
      const ingredient = configuredIngredients.get(id);
      const name =
        ingredient?.name ?? rows[0].groupIngredient?.name ?? "Ingredient";
      const supplier = ingredient && supplierNames.get(ingredient.supplierId);
      const matchesIngredient =
        ingredient &&
        `${name} ${supplier ?? ""} ${ingredient.unit}`
          .toLowerCase()
          .includes(searchQuery);
      const usable = rows.filter((row) => row.expiry.status !== "Expired");
      const matchingUsable = usable.filter((row) => matchingRows.has(row));
      const matchingExpired = rows.filter(
        (row) => row.expiry.status === "Expired" && matchingRows.has(row),
      );
      const showUsable =
        matchingUsable.length > 0 ||
        (filter === "all" && !batchDate && matchesIngredient);
      if (!showUsable && !matchingExpired.length) return [];

      const unit = formatUnitDisplay(ingredient?.unit);
      const stock = new Map<string, number>();
      if (ingredient)
        stock.set(unit, rows.length ? 0 : ingredient.currentStock);
      const usableStock = summarizeStock(usable, stock);
      const hasStock =
        usableStock.pieces > 0 ||
        [...stock.values()].some((quantity) => quantity > 0);
      const minimum =
        ingredient && lowStockLimit(ingredient.unit, ingredient.minimumStock);
      const low = minimum !== undefined && (stock.get(unit) ?? 0) <= minimum;
      if (lowStockOnly && !low) return [];
      const usableSummary = {
        ...usableStock,
        rows: matchingUsable,
        expiry: usable.find((row) => row.expiry.value)?.expiry,
        undatedBatches: usable.filter((row) => !row.expiry.value).length,
      };

      return [
        {
          id,
          ingredient,
          name,
          supplier,
          minimum,
          unit,
          low,
          usable: showUsable && hasStock ? usableSummary : undefined,
          empty: showUsable && !hasStock ? usableSummary : undefined,
          expired: matchingExpired.length
            ? {
                ...summarizeStock(matchingExpired, new Map()),
                rows: matchingExpired,
                expiry: matchingExpired[0].expiry,
                undatedBatches: 0,
              }
            : undefined,
        },
      ];
    })
    .sort(
      (a, b) => Number(b.low) - Number(a.low) || a.name.localeCompare(b.name),
    );
  const sections = [
    {
      status: "usable",
      label: "Available stock",
      headingId: "inventory-available-stock",
      expiryLabel: "Next expiry / use by",
      badges: [
        { status: "Expiring soon", label: "expiring soon" },
        { status: "Date unknown", label: "no expiry date" },
      ],
    },
    {
      status: "empty",
      label: "Out of stock",
      headingId: "inventory-out-of-stock",
      expiryLabel: "Next expiry / use by",
      badges: [],
    },
    {
      status: "expired",
      label: "Expired stock",
      headingId: "inventory-expired-stock",
      expiryLabel: "Oldest expiry / use by",
      badges: [],
    },
  ] as const;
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
        <h2 id="stock-expiry-heading">Ingredients and batches</h2>
        <p>
          Expand an ingredient to see its batches and expiry dates in Malaysia
          time (MYT).
        </p>
      </div>
      <div className="stock-expiry-toolbar">
        <SearchFilterBar
          label="Search inventory"
          placeholder="Search ingredient or supplier…"
          value={batchSearch}
          onChange={setBatchSearch}
          historyKey={`ks-stock-searches:${data.company?.id ?? "workspace"}`}
          suggestions={inventory.map(({ id, name, supplier }) => ({
            key: id,
            name,
            category: supplier,
          }))}
          matchLabel="Matching ingredients"
          activeFilterCount={activeFilterCount}
          onClearFilters={() => {
            changeFilter("all");
            setBatchDate("");
            setLowStockOnly(false);
          }}
        >
          <SearchFilterChoice
            floating
            label="Batch status"
            value={filter}
            defaultValue="all"
            onChange={changeFilter}
            options={filters.map(({ id, label }) => [
              id,
              `${label} (${count(id)})`,
            ])}
          />
          <SearchFilterChoice
            floating
            label="Stock level"
            value={lowStockOnly ? "low" : "all"}
            defaultValue="all"
            onChange={(value) => setLowStockOnly(value === "low")}
            options={[
              ["all", "All stock levels"],
              ["low", "Low or out of stock"],
            ]}
          />
          <label>
            Received or expiry date
            <input
              type="date"
              aria-label="Filter by received or expiry date"
              value={batchDate}
              onChange={(event) => setBatchDate(event.target.value)}
            />
          </label>
        </SearchFilterBar>
        {toolbarAction}
      </div>

      {message && (
        <p className="stock-expiry-feedback" role="status">
          {message.text}
          {message.wasteHistory && (
            <Link href="/inventory/waste-history">View waste history</Link>
          )}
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

      {inventory.length === 0 ? (
        <p className="stock-expiry-empty">
          {hasFilters ? (
            <>
              No ingredients or batches match your search or filters.{" "}
              <button
                type="button"
                onClick={() => {
                  changeFilter("all");
                  setBatchDate("");
                  setLowStockOnly(false);
                  setBatchSearch("");
                }}
              >
                Clear filters
              </button>
            </>
          ) : (
            "No ingredients yet. Add a supplier and an ingredient to start tracking stock."
          )}
        </p>
      ) : (
        sections.map(({ status, label, headingId, expiryLabel, badges }) => {
          const isUsable = status === "usable";
          const isExpired = status === "expired";
          const isEmpty = status === "empty";
          const entries = inventory.flatMap((entry) => {
            const summary = entry[status];
            return summary ? [{ ...entry, ...summary }] : [];
          });
          if (!entries.length) return null;
          const totalBatches = entries.reduce(
            (total, entry) => total + entry.rows.length,
            0,
          );

          return (
            <section
              key={status}
              className="stock-expiry-section"
              data-stock-section={status}
              aria-labelledby={headingId}
            >
              <div className="stock-expiry-section-heading">
                <h3 id={headingId} tabIndex={-1}>
                  {label}
                </h3>
                <div className="stock-expiry-header-status">
                  {totalBatches > 0 && (
                    <span
                      className="stock-expiry-status"
                      data-status={isUsable ? "Available" : "Expired"}
                    >
                      {totalBatches} {isUsable ? "available" : "expired"}{" "}
                      {totalBatches === 1 ? "batch" : "batches"}
                    </span>
                  )}
                  {badges.map((badge) => {
                    const total = entries.reduce(
                      (sum, entry) =>
                        sum +
                        entry.rows.filter(
                          (row) => row.expiry.status === badge.status,
                        ).length,
                      0,
                    );
                    return (
                      total > 0 && (
                        <span
                          key={badge.status}
                          className="stock-expiry-status"
                          data-status={badge.status}
                        >
                          {total} {badge.label}
                        </span>
                      )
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
                <table
                  className="stock-expiry-table"
                  aria-labelledby={headingId}
                >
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
                  {entries.map(
                    ({
                      id: ingredientId,
                      ingredient,
                      name,
                      supplier,
                      rows,
                      stock,
                      pieces,
                      minimum,
                      unit,
                      low,
                      expiry,
                      undatedBatches,
                    }) => {
                      const focusedIngredient =
                        !isExpired && ingredientId === focusedIngredientId;
                      const groupKey = `${status}:${ingredientId}`;
                      const expanded =
                        expansion[groupKey] ??
                        (rows.length > 0 &&
                          (focusedIngredient ||
                            (focusedRow !== undefined &&
                              rows.includes(focusedRow))));
                      const ingredientLabel = (
                        <span>
                          {name}
                          {supplier && (
                            <span className="stock-expiry-detail">
                              {supplier}
                            </span>
                          )}
                          <span className="stock-expiry-detail">
                            {rows.length}{" "}
                            {hasFilters && rows.length > 0 ? "matching " : ""}
                            {rows.length === 1 ? "batch" : "batches"}
                          </span>
                        </span>
                      );
                      return (
                        <tbody
                          key={ingredientId}
                          className="stock-expiry-ingredient"
                        >
                          <tr
                            className="stock-expiry-summary"
                            data-expanded={expanded || undefined}
                            ref={
                              focusedIngredient && !focusedRow
                                ? focusRow
                                : undefined
                            }
                            tabIndex={
                              focusedIngredient && !focusedRow ? -1 : undefined
                            }
                          >
                            <th scope="row">
                              {rows.length ? (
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
                                  {ingredientLabel}
                                </button>
                              ) : (
                                ingredientLabel
                              )}
                            </th>
                            <td className="stock-expiry-quantity">
                              <span className="stock-expiry-mobile-label">
                                Remaining
                              </span>
                              <div className="stock-expiry-balance">
                                {[...stock].map(([stockUnit, quantity]) => (
                                  <StockBalanceLine
                                    key={stockUnit}
                                    quantity={quantity}
                                    unit={stockUnit}
                                    label={pieces > 0 ? "Raw" : undefined}
                                  />
                                ))}
                                {pieces > 0 && (
                                  <StockBalanceLine
                                    quantity={pieces}
                                    unit="pcs"
                                    label="Converted"
                                  />
                                )}
                                {!stock.size && !pieces && <span>—</span>}
                              </div>
                              {!isExpired &&
                                (minimum !== undefined || low || isEmpty) && (
                                  <div className="stock-expiry-balance-detail">
                                    {minimum !== undefined && (
                                      <span className="stock-expiry-balance-minimum">
                                        Min. {quantityFormat.format(minimum)}{" "}
                                        {unit}
                                      </span>
                                    )}
                                    {(low || isEmpty) && (
                                      <span
                                        className={`inventory-stock-badge ${isEmpty ? "inventory-stock-out" : "inventory-stock-low"}`}
                                      >
                                        {isEmpty ? "Out of stock" : "Low stock"}
                                      </span>
                                    )}
                                  </div>
                                )}
                            </td>
                            <td className="stock-expiry-date">
                              <span className="stock-expiry-mobile-label">
                                {expiryLabel}
                              </span>
                              {expiry ? (
                                <>
                                  <BatchExpiryDate expiry={expiry} now={now} />
                                  {undatedBatches > 0 && (
                                    <span className="stock-expiry-detail">
                                      {undatedBatches}{" "}
                                      {undatedBatches === 1
                                        ? "batch"
                                        : "batches"}{" "}
                                      missing expiry date
                                    </span>
                                  )}
                                </>
                              ) : (
                                <span className="stock-expiry-detail">
                                  {isEmpty ? "—" : "Expiry date not recorded"}
                                </span>
                              )}
                            </td>
                            <td className="stock-expiry-actions">
                              {isExpired && (
                                <div className="stock-expiry-action-buttons">
                                  <button
                                    type="button"
                                    className="stock-expiry-dispose-all"
                                    aria-label={`Dispose all expired stock for ${name}`}
                                    disabled={disabled}
                                    onClick={() =>
                                      confirmExpiredStock(ingredientId, name)
                                    }
                                  >
                                    Dispose all
                                  </button>
                                </div>
                              )}
                              {!isExpired &&
                                ingredient &&
                                onEditIngredient &&
                                onDeleteIngredient && (
                                  <div className="stock-expiry-action-buttons">
                                    <button
                                      type="button"
                                      aria-label={`Edit ${name}`}
                                      onClick={() =>
                                        onEditIngredient(
                                          ingredient,
                                          Boolean(
                                            groups.get(ingredientId)?.length,
                                          ),
                                        )
                                      }
                                    >
                                      <Pencil size={15} aria-hidden="true" />{" "}
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Delete ${name}`}
                                      onClick={() =>
                                        onDeleteIngredient(ingredient)
                                      }
                                    >
                                      <Trash2 size={15} aria-hidden="true" />
                                    </button>
                                  </div>
                                )}
                            </td>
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
                              const wasteBatches: WasteBatch[] =
                                splitBatches.map((child) => ({
                                  batch: child,
                                  name:
                                    splitByRun.get(child.preparation_id ?? "")
                                      ?.partName ??
                                    ingredients.get(child.ingredient_id)
                                      ?.name ??
                                    "Raw pieces",
                                  unit: "pcs",
                                }));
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
                                  converted={converted}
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
                    },
                  )}
                </table>
              </div>
            </section>
          );
        })
      )}
      <dialog
        ref={expiredDialog}
        className="inventory-dialog stock-expiry-confirmation"
        aria-labelledby="expired-disposal-title"
        aria-describedby="expired-disposal-summary expired-disposal-note"
        onCancel={() => setExpiredDisposal(null)}
      >
        {expiredDisposal && (
          <>
            <header className="inventory-dialog-heading">
              <span className="inventory-dialog-icon" aria-hidden="true">
                <Trash2 size={20} />
              </span>
              <h2 id="expired-disposal-title">Dispose of expired stock?</h2>
            </header>
            <div className="inventory-dialog-content">
              <div
                id="expired-disposal-summary"
                className="stock-expiry-confirmation-summary"
              >
                <strong>{expiredDisposal.name}</strong>
                <span>
                  {expiredDisposal.batchIds.length} expired{" "}
                  {expiredDisposal.batchIds.length === 1 ? "batch" : "batches"}
                </span>
              </div>
              <p id="expired-disposal-note">
                All expired batches for this ingredient, including any hidden by
                filters, will be recorded in Waste History with the reason{" "}
                <strong>Expired</strong>.
              </p>
            </div>
            <footer className="inventory-dialog-footer">
              <button
                ref={cancelExpiredDisposal}
                type="button"
                className="inventory-secondary"
                onClick={() => setExpiredDisposal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="inventory-danger"
                disabled={disabled}
                onClick={() => void disposeExpiredStock(expiredDisposal)}
              >
                Dispose all
              </button>
            </footer>
          </>
        )}
      </dialog>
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
    return (
      <span className="stock-expiry-detail">Expiry date not recorded</span>
    );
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

function StockBalanceLine({
  quantity,
  unit,
  label,
  partName,
}: {
  quantity: number;
  unit: string;
  label?: "Raw" | "Converted" | "Prepared";
  partName?: string;
}) {
  return (
    <div
      className="stock-expiry-balance-line"
      data-converted={label === "Converted" || undefined}
    >
      <span className="stock-expiry-balance-amount">
        <strong>{quantityFormat.format(quantity)}</strong> {unit}
      </span>
      {label && <span className="stock-expiry-balance-label">{label}</span>}
      {partName && partName.toLowerCase() !== "pcs" && (
        <span className="stock-expiry-balance-part">{partName}</span>
      )}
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
  converted,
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
  converted: boolean;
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
        {wasteBatches.filter(({batch:child})=>child.id!==displayBatchId).map(({batch:child,name})=>(
          <span key={child.id} className="stock-expiry-detail" title={child.id}>{name} · Batch {child.id.slice(-8)}</span>
        ))}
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
        <span className="stock-expiry-mobile-label">Remaining</span>
        <div className="stock-expiry-balance">
          {!batch.source_batch_id && (
            <StockBalanceLine
              quantity={batch.quantity}
              unit={unit}
              label={prepared ? "Prepared" : converted ? "Converted" : "Raw"}
            />
          )}
          {pieces.map((part) => (
            <StockBalanceLine
              key={part.id}
              quantity={part.quantity}
              unit="pcs"
              label="Converted"
              partName={part.name}
            />
          ))}
        </div>
      </td>
      <td className="stock-expiry-date">
        <BatchExpiryDate expiry={expiry} now={now} />
      </td>
      <td className="stock-expiry-actions">
        <div className="stock-expiry-action-buttons">
          {prepared && expiry.status !== "Expired" && (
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
          {target && expiry.status !== "Expired" && (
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
