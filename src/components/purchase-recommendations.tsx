"use client";

import { useEffect, useState } from "react";
import { BrainCircuit, PackagePlus } from "lucide-react";
import { api } from "@/lib/backend/client";
import type { Ingredient, Workspace } from "@/lib/backend/types";
import {
  buildPurchaseRecommendations,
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
} from "@/lib/purchase-recommendations";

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

function demandSourceLabel(
  source: DemandSource | string,
  minimumStockDriven = false,
) {
  if (minimumStockDriven) return "Minimum stock target";
  switch (source) {
    case "historical-orders":
      return "Gemini forecast from accepted orders";
    case "stock-baseline":
      return "Estimate from available stock";
    default:
      return "No usage data";
  }
}

function recentIngredientHistory(data: Workspace, ingredientId: string) {
  const dailyUsage = new Map<string, number>();
  const today = new Date();
  for (let offset = 0; offset < 30; offset += 1) {
    const date = new Date(
      Date.UTC(
        today.getUTCFullYear(),
        today.getUTCMonth(),
        today.getUTCDate() - offset,
      ),
    )
      .toISOString()
      .slice(0, 10);
    dailyUsage.set(date, 0);
  }
  for (const order of data.orders) {
    if (
      !["CONFIRMED", "PREPARING", "READY", "COMPLETED"].includes(order.status)
    )
      continue;
    const date = order.createdAt.slice(0, 10);
    if (!dailyUsage.has(date)) continue;
    for (const line of order.lines) {
      const recipe =
        data.menu.find((menuItem) => menuItem.id === line.itemId)?.recipes ??
        [];
      const requirement = recipe.find(
        (item) => item.ingredientId === ingredientId,
      );
      if (requirement)
        dailyUsage.set(
          date,
          (dailyUsage.get(date) ?? 0) + requirement.quantity * line.quantity,
        );
    }
  }
  return Array.from(dailyUsage, ([date, quantity]) => ({
    date,
    quantity,
  })).reverse();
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
  const [now] = useState(() => Date.now());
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
  const currency = data.receipts?.[0]?.receipt.currency || "MYR";
  async function generateAiRecommendation() {
    setAiBusy(true);
    setAiError("");
    setHasGenerated(false);
    setAiItems(null);
    try {
      const response = await fetch("/api/ai/purchase-recommendations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          days: settings.planningDays,
          ingredients: ingredients.map((ingredient) => {
            const usage = estimateDailyUsage({
              ingredient,
              forecast: forecast ?? [],
            });
            const recentDailyUsage = recentIngredientHistory(
              data,
              ingredient.id,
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
        throw new Error(
          payload.error ||
            "Gemini is unavailable. Average-based estimates are shown.",
        );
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
            ? recentIngredientHistory(data, ingredient.id)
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
        throw new Error(
          "Gemini response was incomplete. Average-based estimates are shown.",
        );
      setAiItems(next);
      setGeneratedAt(payload.generatedAt ?? new Date().toISOString());
      setHasGenerated(true);
    } catch (error) {
      setAiItems(null);
      setAiError(
        error instanceof Error
          ? error.message
          : "Gemini is unavailable. Average-based estimates are shown.",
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
            ? "Generating with Gemini…"
            : aiItems
              ? "Refresh AI recommendation"
              : "Generate AI recommendation"}
        </button>
        {aiItems && (
          <span>
            Gemini forecast
            {generatedAt ? ` · ${new Date(generatedAt).toLocaleString()}` : ""}
          </span>
        )}
      </div>
      {aiBusy && (
        <div className="purchase-ai-loading" role="status" aria-live="polite">
          <div className="purchase-ai-progress-track">
            <span />
          </div>
          <p>
            Gemini is reviewing order history and preparing your purchase
            recommendations…
          </p>
        </div>
      )}
      {hasGenerated && aiError && (
        <p className="purchase-ai-error" role="status">
          {aiError} Showing the average-based estimates.
        </p>
      )}
      {hasGenerated && recommendations.length === 0 ? (
        <p className="purchase-recommendations-empty">
          Add a raw ingredient to see its purchase recommendation.
        </p>
      ) : hasGenerated ? (
        <div className="purchase-recommendation-list">
          {recommendations.map((recommendation) => (
            <article
              className="purchase-recommendation-card"
              key={recommendation.ingredientId}
            >
              <div className="purchase-recommendation-card-heading">
                <div className="purchase-recommendation-name">
                  <strong>{recommendation.ingredientName}</strong>
                  <span>
                    {recommendation.planningDays}-day plan ·{" "}
                    {demandSourceLabel(
                      recommendation.demandSource,
                      recommendation.minimumStock >
                        recommendation.requiredStock +
                          recommendation.safetyStock,
                    )}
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
