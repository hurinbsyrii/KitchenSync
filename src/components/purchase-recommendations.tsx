"use client";

import { useEffect, useState } from "react";
import {
  BrainCircuit,
  CalendarDays,
  ClipboardList,
  PackagePlus,
  Phone,
  TrendingUp,
} from "lucide-react";
import { api } from "@/lib/backend/client";
import type { Ingredient, Workspace } from "@/lib/backend/types";
import {
  buildCurrentSituation,
  recentIngredientHistory,
  type CurrentSituation,
} from "@/lib/demand-situation";
import { buildFestiveDemandGuidance } from "@/lib/festive-demand";
import {
  buildMalaysiaCalendarContext,
  formatMalaysiaCalendarDate,
  malaysiaToday,
} from "@/lib/malaysia-calendar";
import {
  buildPurchaseRecommendations,
  buildSupplierPurchaseList,
  DEFAULT_PLANNING_DAYS,
  DEFAULT_SAFETY_DAYS,
  type DemandSource,
  formatQuantity,
  PLANNING_PERIODS,
  type ForecastDemand,
  type PurchaseRecommendationSettings,
} from "@/lib/purchase-recommendations";
import { formatUnitDisplay } from "@/lib/units";
import { stockExpiry } from "@/lib/stock-expiry";
import {
  resolveAiPurchaseDemand,
  calculatePurchaseRecommendation,
  estimateDailyUsage,
  purchaseExplanationText,
  type SupplierPurchaseItem,
} from "@/lib/purchase-recommendations";
import { SupplierPurchasePreview } from "./supplier-purchase-preview";

type ForecastResponse = {
  items?: ForecastDemand[];
  orders?: number;
  days?: number;
};

// Reuse the existing forecast and receipt pricing endpoints; recommendations
// recalculate in the browser whenever the planning controls change.
function money(value: number, currency: string) {
  return `${currency} ${value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function quantity(value: number, unit: string) {
  return `${formatQuantity(value)} ${formatUnitDisplay(unit)}`.trim();
}

function demandSourceLabel(source: DemandSource | string) {
  switch (source) {
    case "historical-orders":
      return "Based on your recent orders";
    case "stock-baseline":
      return "Based on the stock you have";
    default:
      return "Not enough order data";
  }
}

function orderCountLabel(count: number) {
  return `${count} ${count === 1 ? "order" : "orders"}`;
}

function situationOrderSummary(situation: CurrentSituation) {
  const recent = situation.acceptedOrdersLast7Days;
  const previous = situation.acceptedOrdersPrevious7Days;
  if (recent === 0 && previous === 0) return "No orders in the last 7 days.";
  if (previous === 0)
    return `${orderCountLabel(recent)} in the last 7 days. There were no orders the week before.`;
  if (situation.direction === "rising")
    return `${orderCountLabel(recent)} in the last 7 days. That is more than the week before (${orderCountLabel(previous)}).`;
  if (situation.direction === "falling")
    return `${orderCountLabel(recent)} in the last 7 days. That is fewer than the week before (${orderCountLabel(previous)}).`;
  return `${orderCountLabel(recent)} in the last 7 days. About the same as the week before (${orderCountLabel(previous)}).`;
}

function currentOrdersSummary(situation: CurrentSituation) {
  const unfinished = situation.openOrders;
  const waiting = situation.pendingOrders;
  if (unfinished === 0 && waiting === 0)
    return "No orders are waiting to be finished or approved.";
  const parts: string[] = [];
  if (unfinished > 0)
    parts.push(`${orderCountLabel(unfinished)} not finished yet`);
  if (waiting > 0)
    parts.push(`${orderCountLabel(waiting)} waiting for approval`);
  return `${parts.join(", ")}.`;
}

function planBasisSummary(planningDays: number) {
  if (planningDays >= 30)
    return "For this 30-day plan, it looks at your recent orders, how much of each ingredient you used in the last 30 days, plus any Malaysian holidays in the next 30 days.";
  return `For this ${planningDays}-day plan, it looks at your recent orders, how much of each ingredient you used in the last ${planningDays} days and before that, plus any Malaysian holidays in the next ${planningDays} days.`;
}

function festiveGuideText(changePercent: number) {
  const percent = Math.round(Math.abs(changePercent));
  if (percent < 1)
    return "Holiday effect: orders should look like a normal week.";
  if (changePercent > 0)
    return `Holiday effect: orders may be about ${percent}% more than the last 7 days.`;
  return `Holiday effect: orders may be about ${percent}% less than the last 7 days.`;
}

function automaticSafetyStock(history: number[], dailyUsage: number) {
  if (
    history.length < 7 ||
    (history.every((value) => value === 0) && dailyUsage > 0)
  )
    return dailyUsage * DEFAULT_SAFETY_DAYS;
  const mean = history.reduce((sum, value) => sum + value, 0) / history.length;
  const variance =
    history.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
    (history.length - 1);
  const variabilityBuffer =
    1.65 * Math.sqrt(variance) * Math.sqrt(DEFAULT_SAFETY_DAYS);
  return Math.max(mean * DEFAULT_SAFETY_DAYS, variabilityBuffer);
}

function latestReceiptUnitPrice(data: Workspace, ingredient: Ingredient) {
  const target = ingredient.name.trim().toLowerCase();
  const matchingItems = data.receipts.flatMap((receipt) =>
    receipt.items
      .filter(
        (item) =>
          item.ingredient_id === ingredient.id ||
          (!item.ingredient_id &&
            item.ingredient_name?.trim().toLowerCase() === target),
      )
      .map((item) => ({
        date: item.received_date || receipt.receipt.purchase_date,
        price: Number(item.unit_price),
      }))
      .filter((item) => Number.isFinite(item.price) && item.price > 0),
  );
  matchingItems.sort((left, right) => right.date.localeCompare(left.date));
  return matchingItems[0]?.price ?? null;
}

export default function PurchaseRecommendations({
  data,
  ingredients,
}: {
  data: Workspace;
  ingredients: Ingredient[];
}) {
  const [forecast, setForecast] = useState<ForecastDemand[] | null>(null);
  const [aiItems, setAiItems] = useState<Record<
    string,
    { predictedDemand: number; safetyStock: number; explanation: string }
  > | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState("");
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [hasGenerated, setHasGenerated] = useState(false);
  const [supplierListOpen, setSupplierListOpen] = useState(false);
  const [now] = useState(() => Date.now());
  const [calendarToday] = useState(() => malaysiaToday());
  const [settings, setSettings] = useState<PurchaseRecommendationSettings>({
    planningDays: DEFAULT_PLANNING_DAYS,
    safetyMode: "days",
    safetyValue: DEFAULT_SAFETY_DAYS,
  });

  // Batch stock is the live inventory balance. Older ingredient records can
  // have a stale currentStock value, so use usable batch quantities whenever
  // batches are present in the workspace response.
  const usableStock = new Map<string, number>();
  for (const batch of data.batches ?? []) {
    if (batch.source_batch_id || batch.quantity <= 0) continue;
    if (stockExpiry(batch, now).status === "Expired") continue;
    usableStock.set(
      batch.ingredient_id,
      (usableStock.get(batch.ingredient_id) ?? 0) + batch.quantity,
    );
  }
  function stockFor(ingredient: Ingredient) {
    return usableStock.has(ingredient.id)
      ? usableStock.get(ingredient.id)!
      : (ingredient.availableStock ?? ingredient.currentStock);
  }

  useEffect(() => {
    let active = true;
    void api<ForecastResponse>("forecast").then(
      (result) => {
        if (!active) return;
        setForecast(
          Array.isArray(result?.items)
            ? result.items.filter(
                (item) =>
                  typeof item?.name === "string" &&
                  typeof item?.unit === "string" &&
                  Number.isFinite(item?.daily),
              )
            : [],
        );
      },
      () => {
        if (!active) return;
        setForecast([]);
      },
    );
    return () => {
      active = false;
    };
  }, [data]);

  const unitPrices = new Map<string, number | null>();
  for (const ingredient of ingredients) {
    unitPrices.set(ingredient.id, latestReceiptUnitPrice(data, ingredient));
  }
  const baselineRecommendations = buildPurchaseRecommendations({
    ingredients: ingredients.map((ingredient) => ({
      ...ingredient,
      availableStock: stockFor(ingredient),
    })),
    forecast: forecast ?? [],
    settings,
    unitPrices,
  });
  const recommendations = aiItems
    ? ingredients.map((ingredient) => {
        const estimate = aiItems[ingredient.id];
        const baseline = baselineRecommendations.find(
          (item) => item.ingredientId === ingredient.id,
        )!;
        const predictedDemand = resolveAiPurchaseDemand(
          estimate.predictedDemand,
          baseline.estimatedDailyUsage,
          settings.planningDays,
        );
        return estimate
          ? calculatePurchaseRecommendation({
              ingredient: {
                ...ingredient,
                availableStock: stockFor(ingredient),
              },
              dailyUsage: predictedDemand / settings.planningDays,
              demandSource:
                baseline.demandSource === "historical-orders"
                  ? "historical-orders"
                  : baseline.demandSource,
              demandExplanation: estimate.explanation,
              settings,
              unitPrice: unitPrices.get(ingredient.id) ?? null,
              safetyStockOverride: estimate.safetyStock,
            })
          : baseline;
      })
    : baselineRecommendations;
  // Only show ingredients that actually need buying; 0 kg items are hidden.
  const purchaseRecommendations = recommendations.filter(
    (recommendation) => recommendation.recommendedPurchase > 0,
  );
  const currency = data.receipts?.[0]?.receipt.currency || "MYR";
  const supplierPurchaseList = buildSupplierPurchaseList({
    recommendations: purchaseRecommendations,
    ingredients,
    suppliers: data.suppliers,
  });
  type SupplierGroup = {
    key: string;
    supplierId: string | null;
    supplierName: string;
    supplierContact: string;
    supplierPhone: string;
    supplierEmail: string;
    supplierAddress: string;
    items: SupplierPurchaseItem[];
  };
  const supplierGroups = Array.from(
    supplierPurchaseList
      .reduce((groups, item) => {
        const key = item.supplierId ?? "__unassigned__";
        let group = groups.get(key);
        if (!group) {
          const supplier = item.supplierId
            ? data.suppliers.find((entry) => entry.id === item.supplierId)
            : undefined;
          group = {
            key,
            supplierId: item.supplierId,
            supplierName: item.supplierName,
            supplierContact: item.supplierContact,
            supplierPhone: item.supplierPhone,
            supplierEmail: supplier?.email.trim() ?? "",
            supplierAddress: supplier?.address.trim() ?? "",
            items: [],
          };
          groups.set(key, group);
        }
        group.items.push(item);
        return groups;
      }, new Map<string, SupplierGroup>())
      .values(),
  );
  const calendarPreview = buildMalaysiaCalendarContext({
    days: settings.planningDays,
    today: calendarToday,
    startDate: calendarToday,
  });
  const holidaySummary = calendarPreview.holidaysInPeriod
    .map(
      (holiday) =>
        `${holiday.name} (${formatMalaysiaCalendarDate(
          holiday.date,
          "day-month",
        )}${holiday.scope === "state" ? ", state holiday" : ""})`,
    )
    .join(" · ");
  const festiveGuidance = buildFestiveDemandGuidance({
    today: calendarToday,
    days: settings.planningDays,
  });
  const currentSituation = buildCurrentSituation({
    orders: data.orders,
    today: calendarToday,
  });
  async function generateAiRecommendation() {
    setAiBusy(true);
    setAiError("");
    setHasGenerated(false);
    setSupplierListOpen(false);
    setAiItems(null);
    try {
      const response = await fetch("/api/ai/purchase-recommendations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          days: settings.planningDays,
          situation: {
            openOrders: currentSituation.openOrders,
            pendingOrders: currentSituation.pendingOrders,
            acceptedOrdersLast7Days: currentSituation.acceptedOrdersLast7Days,
            acceptedOrdersPrevious7Days:
              currentSituation.acceptedOrdersPrevious7Days,
          },
          ingredients: ingredients.map((ingredient) => {
            const usage = estimateDailyUsage({
              ingredient,
              forecast: forecast ?? [],
            });
            const recentDailyUsage = recentIngredientHistory(
              data,
              ingredient.id,
              calendarToday,
            );
            const safetyStock = automaticSafetyStock(
              usage.source === "historical-orders"
                ? recentDailyUsage.map((entry) => entry.quantity)
                : [],
              usage.dailyUsage,
            );
            return {
              id: ingredient.id,
              name: ingredient.name,
              unit: formatUnitDisplay(ingredient.unit),
              dailyUsage: usage.dailyUsage,
              safetyStock,
              usableStock: stockFor(ingredient),
              unitPrice: unitPrices.get(ingredient.id) ?? null,
              recentDailyUsage:
                usage.source === "historical-orders" ? recentDailyUsage : [],
            };
          }),
        }),
      });
      const payload = await response.json();
      if (!response.ok)
        throw new Error(payload.error || "Could not update suggestions.");
      const next: Record<
        string,
        { predictedDemand: number; safetyStock: number; explanation: string }
      > = {};
      for (const item of payload.items ?? []) {
        if (
          typeof item.ingredientId === "string" &&
          Number.isFinite(item.predictedDemand) &&
          typeof item.explanation === "string"
        ) {
          const ingredient = ingredients.find(
            (candidate) => candidate.id === item.ingredientId,
          );
          const usage = ingredient
            ? estimateDailyUsage({ ingredient, forecast: forecast ?? [] })
            : null;
          const history = ingredient
            ? recentIngredientHistory(data, ingredient.id, calendarToday)
            : [];
          next[item.ingredientId] = {
            predictedDemand: item.predictedDemand,
            safetyStock: automaticSafetyStock(
              usage?.source === "historical-orders"
                ? history.map((entry) => entry.quantity)
                : [],
              usage?.dailyUsage ?? 0,
            ),
            explanation: item.explanation,
          };
        }
      }
      if (Object.keys(next).length !== ingredients.length)
        throw new Error("Some suggestions were missing.");
      setAiItems(next);
      setGeneratedAt(payload.generatedAt ?? new Date().toISOString());
      setHasGenerated(true);
    } catch (error) {
      setAiItems(null);
      setAiError(
        error instanceof Error
          ? error.message
          : "Could not update suggestions.",
      );
      setHasGenerated(true);
    } finally {
      setAiBusy(false);
    }
  }

  return (
    <section
      className="purchase-recommendations"
      aria-labelledby="purchase-recommendations-heading"
    >
      <header className="purchase-recommendations-header">
        <div className="purchase-recommendations-title">
          <span className="purchase-recommendations-icon" aria-hidden="true">
            <BrainCircuit size={19} />
          </span>
          <div>
            <h2 id="purchase-recommendations-heading">
              AI recommended purchase quantities
            </h2>
            <p>
              Safety stock adjusts to recent demand variation, with a two-day
              buffer for supplier delays.
            </p>
          </div>
        </div>
        <div
          className="purchase-recommendations-controls purchase-recommendations-period-only"
          role="group"
        >
          <label className="purchase-recommendations-field">
            <span>Planning period</span>
            <select
              aria-label="Planning period"
              value={settings.planningDays}
              onChange={(event) => {
                setHasGenerated(false);
                setSupplierListOpen(false);
                setAiItems(null);
                setSettings((current) => ({
                  ...current,
                  planningDays: Number(event.target.value),
                }));
              }}
            >
              {PLANNING_PERIODS.map((days) => (
                <option key={days} value={days}>
                  {days} days
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="purchase-context-notes">
          <div className="purchase-calendar-note">
            <CalendarDays size={16} aria-hidden="true" />
            <div>
              <strong>Malaysia holidays checked</strong>
              <span>
                {formatMalaysiaCalendarDate(
                  calendarPreview.planningPeriod.startDate,
                )}{" "}
                –{" "}
                {formatMalaysiaCalendarDate(
                  calendarPreview.planningPeriod.endDate,
                )}{" "}
                · {calendarPreview.weekendDays} weekend{" "}
                {calendarPreview.weekendDays === 1 ? "day" : "days"} ·{" "}
                {calendarPreview.holidaysInPeriod.length > 0
                  ? holidaySummary
                  : "No public holidays in this window"}
              </span>
              <span className="purchase-calendar-guide">
                {festiveGuideText(festiveGuidance.suggestedChangePercent)}
              </span>
            </div>
          </div>
          <div className="purchase-calendar-note purchase-situation-note">
            <TrendingUp size={16} aria-hidden="true" />
            <div>
              <strong>Orders and ingredient use now</strong>
              <span>
                Right now: {situationOrderSummary(currentSituation)}{" "}
                {currentOrdersSummary(currentSituation)}
              </span>
              <span>{planBasisSummary(settings.planningDays)}</span>
            </div>
          </div>
        </div>
      </header>
      <div className="purchase-ai-action-row">
        <button
          type="button"
          className="inventory-primary purchase-ai-button"
          disabled={aiBusy || forecast === null || ingredients.length === 0}
          onClick={() => void generateAiRecommendation()}
        >
          <BrainCircuit size={16} aria-hidden="true" />{" "}
          {aiBusy
            ? "Checking recent orders…"
            : aiItems
              ? "Refresh AI recommendation"
              : "Generate AI recommendation"}
        </button>
        {hasGenerated && purchaseRecommendations.length > 0 && (
          <button
            type="button"
            className="inventory-primary purchase-ai-button"
            aria-expanded={supplierListOpen}
            aria-controls="purchase-supplier-list"
            onClick={() => setSupplierListOpen((open) => !open)}
          >
            <ClipboardList size={16} aria-hidden="true" />{" "}
            {supplierListOpen ? "Hide supplier list" : "Generate supplier list"}
          </button>
        )}
        {aiItems && (
          <span>
            Updated
            {generatedAt ? ` · ${new Date(generatedAt).toLocaleString()}` : ""}
          </span>
        )}
      </div>
      {hasGenerated && supplierListOpen && (
        <section
          id="purchase-supplier-list"
          className="purchase-supplier-list"
          aria-labelledby="purchase-supplier-list-heading"
        >
          <div className="purchase-supplier-list-heading">
            <h3 id="purchase-supplier-list-heading">Supplier purchase list</h3>
            <p>
              {supplierPurchaseList.length === 0
                ? "No ingredients need purchasing for this plan."
                : `${supplierPurchaseList.length} ${
                    supplierPurchaseList.length === 1
                      ? "ingredient"
                      : "ingredients"
                  } to buy, grouped by supplier.`}
            </p>
          </div>
          {supplierGroups.length > 0 && (
            <div className="purchase-supplier-groups">
              {supplierGroups.map((group) => (
                <section
                  key={group.key}
                  className="purchase-supplier-group"
                  aria-label={
                    group.supplierName
                      ? `Supplier ${group.supplierName}`
                      : "No supplier assigned"
                  }
                >
                  <div className="purchase-supplier-group-heading">
                    <div className="purchase-supplier-group-info">
                      {group.supplierName ? (
                        <strong>{group.supplierName}</strong>
                      ) : (
                        <strong className="purchase-supplier-missing">
                          No supplier assigned
                        </strong>
                      )}
                      <div className="purchase-supplier-group-meta">
                        {group.supplierContact && (
                          <span>{group.supplierContact}</span>
                        )}
                        {group.supplierPhone ? (
                          <a
                            href={`tel:${group.supplierPhone.replace(/[^+\d]/g, "")}`}
                          >
                            <Phone size={14} aria-hidden="true" />
                            {group.supplierPhone}
                          </a>
                        ) : (
                          <span className="purchase-supplier-missing">
                            Phone unavailable
                          </span>
                        )}
                      </div>
                    </div>
                    {group.supplierId && (
                      <SupplierPurchasePreview
                        company={data.company}
                        supplier={{
                          name: group.supplierName,
                          contactPerson: group.supplierContact,
                          phone: group.supplierPhone,
                          email: group.supplierEmail,
                          address: group.supplierAddress,
                        }}
                        items={group.items}
                        planningDays={settings.planningDays}
                        currency={currency}
                      />
                    )}
                  </div>
                  <div className="purchase-supplier-list-scroll">
                    <table className="purchase-supplier-list-table">
                      <thead>
                        <tr>
                          <th scope="col">Ingredient</th>
                          <th scope="col">Buy quantity</th>
                          <th scope="col">Unit price</th>
                          <th scope="col">Est. cost</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.items.map((item) => (
                          <tr key={item.ingredientId}>
                            <th scope="row">{item.ingredientName}</th>
                            <td data-label="Buy quantity">
                              {quantity(item.quantity, item.unit)}
                            </td>
                            <td data-label="Unit price">
                              {item.unitPrice === null
                                ? "Price unavailable"
                                : money(item.unitPrice, currency)}
                            </td>
                            <td data-label="Est. cost">
                              {item.estimatedCost === null
                                ? "Price unavailable"
                                : money(item.estimatedCost, currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ))}
            </div>
          )}
        </section>
      )}
      {aiBusy && (
        <div className="purchase-ai-loading" role="status" aria-live="polite">
          <div className="purchase-ai-progress-track">
            <span />
          </div>
          <p>
            Checking recent orders, current stock, and Malaysian holidays to
            prepare your purchase suggestions…
          </p>
        </div>
      )}
      {hasGenerated && aiError && (
        <p className="purchase-ai-error" role="status">
          {aiError} Showing the usual average instead.
        </p>
      )}
      {hasGenerated && purchaseRecommendations.length === 0 ? (
        <p className="purchase-recommendations-empty">
          {recommendations.length === 0
            ? "Add a raw ingredient to see its purchase recommendation."
            : "Your stock is enough for this plan. No need to buy."}
        </p>
      ) : hasGenerated ? (
        <div className="purchase-recommendation-list">
          {purchaseRecommendations.map((recommendation) => (
            <article
              className="purchase-recommendation-card"
              key={recommendation.ingredientId}
            >
              <div className="purchase-recommendation-card-heading">
                <div className="purchase-recommendation-name">
                  <strong>{recommendation.ingredientName}</strong>
                  <span>
                    {recommendation.planningDays}-day plan ·{" "}
                    {demandSourceLabel(recommendation.demandSource)}
                  </span>
                </div>
              </div>
              <div className="purchase-recommendation-summary">
                <span>
                  <strong>AI demand</strong>
                  {quantity(recommendation.requiredStock, recommendation.unit)}
                </span>
                <span>
                  <strong>Safety stock</strong>
                  {quantity(recommendation.safetyStock, recommendation.unit)}
                </span>
                <span>
                  <strong>Usable stock</strong>
                  {quantity(recommendation.currentStock, recommendation.unit)}
                </span>
              </div>
              {aiItems?.[recommendation.ingredientId] && (
                <p className="purchase-recommendation-explanation">
                  {purchaseExplanationText(
                    recommendation.recommendedPurchase,
                    recommendation.demandExplanation,
                  )}
                </p>
              )}
              <div
                className="purchase-recommendation-result"
                data-zero={recommendation.recommendedPurchase === 0}
              >
                <span>Recommended purchase</span>
                <strong>
                  <PackagePlus size={16} aria-hidden="true" />
                  {quantity(
                    recommendation.recommendedPurchase,
                    recommendation.unit,
                  )}
                </strong>
                <small>
                  {recommendation.estimatedPurchaseCost === null
                    ? "Price unavailable"
                    : `Est. ${money(recommendation.estimatedPurchaseCost, currency)}`}
                </small>
              </div>
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}
