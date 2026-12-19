"use client";

import { useEffect, useState } from "react";
import { BrainCircuit, CircleHelp, PackagePlus } from "lucide-react";
import { api } from "@/lib/backend/client";
import type { Ingredient, Workspace } from "@/lib/backend/types";
import { resolveRawIngredientUnitCost } from "@/lib/menu-pricing";
import {
  buildPurchaseRecommendations,
  DEFAULT_PLANNING_DAYS,
  DEFAULT_SAFETY_DAYS,
  safetyDaysForSettings,
  type DemandSource,
  formatQuantity,
  PLANNING_PERIODS,
  type ForecastDemand,
  type PurchaseRecommendationSettings,
  type SafetyStockMode,
} from "@/lib/purchase-recommendations";
import { formatUnitDisplay } from "@/lib/units";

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
      return "Accepted-order average";
    case "stock-baseline":
      return "Stock-based baseline";
    default:
      return "No usage data";
  }
}

function duration(value: number | null) {
  return value === null ? "No estimate" : `${value.toFixed(1)} days`;
}

export default function PurchaseRecommendations({
  data,
  ingredients,
}: {
  data: Workspace;
  ingredients: Ingredient[];
}) {
  const [forecast, setForecast] = useState<ForecastDemand[] | null>(null);
  const [forecastError, setForecastError] = useState(false);
  const [settings, setSettings] = useState<PurchaseRecommendationSettings>({
    planningDays: DEFAULT_PLANNING_DAYS,
    safetyMode: "days",
    safetyValue: DEFAULT_SAFETY_DAYS,
  });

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
        setForecastError(false);
      },
      () => {
        if (!active) return;
        setForecast([]);
        setForecastError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [data]);

  const unitPrices = new Map<string, number | null>();
  for (const ingredient of ingredients) {
    const resolved = resolveRawIngredientUnitCost(data, ingredient);
    unitPrices.set(
      ingredient.id,
      resolved.source === "receipt" ? resolved.unitCostCents / 100 : null,
    );
  }
  const recommendations = buildPurchaseRecommendations({
    ingredients,
    forecast: forecast ?? [],
    settings,
    unitPrices,
  });
  const currency = data.receipts?.[0]?.receipt.currency || "MYR";
  const safetyDays = safetyDaysForSettings(settings);
  const demandBasis = forecastError
    ? "Demand history is unavailable right now. Stock-based baselines are shown where current stock exists."
    : "Accepted-order averages are used when history exists. Ingredients without history use a clearly labelled stock-based baseline.";

  function updateSafetyValue(value: string) {
    const parsed = Number(value);
    setSettings((current) => ({
      ...current,
      safetyValue: Number.isFinite(parsed)
        ? Math.min(
            current.safetyMode === "days" ? 365 : 100,
            Math.max(0, parsed),
          )
        : 0,
    }));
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
              Plan the stock you need and keep a measured buffer for demand
              changes or supplier delays.
            </p>
          </div>
        </div>
        <div className="purchase-recommendations-controls" role="group">
          <label className="purchase-recommendations-field">
            <span>Planning period</span>
            <select
              aria-label="Planning period"
              value={settings.planningDays}
              onChange={(event) =>
                setSettings((current) => ({
                  ...current,
                  planningDays: Number(event.target.value),
                }))
              }
            >
              {PLANNING_PERIODS.map((days) => (
                <option key={days} value={days}>
                  {days} days
                </option>
              ))}
            </select>
          </label>
          <label className="purchase-recommendations-field">
            <span>Safety stock method</span>
            <select
              aria-label="Safety stock method"
              value={settings.safetyMode}
              onChange={(event) =>
                setSettings((current) => ({
                  ...current,
                  safetyMode: event.target.value as SafetyStockMode,
                }))
              }
            >
              <option value="days">Extra days</option>
              <option value="percentage">Percentage of period</option>
            </select>
          </label>
          <label className="purchase-recommendations-field">
            <span>
              {settings.safetyMode === "days"
                ? "Additional safety days"
                : "Safety percentage"}
            </span>
            <span className="purchase-recommendations-number-input">
              <input
                aria-label={
                  settings.safetyMode === "days"
                    ? "Additional safety days"
                    : "Safety percentage"
                }
                type="number"
                min="0"
                max={settings.safetyMode === "days" ? 365 : 100}
                step="0.5"
                value={settings.safetyValue}
                onChange={(event) => updateSafetyValue(event.target.value)}
              />
              <span aria-hidden="true">
                {settings.safetyMode === "days" ? "days" : "%"}
              </span>
            </span>
          </label>
        </div>
      </header>
      <div className="purchase-recommendations-basis">
        <CircleHelp size={15} aria-hidden="true" />
        <span>{demandBasis}</span>
        {forecast !== null && forecast.length > 0 && (
          <small>
            {forecast.length} ingredient{forecast.length === 1 ? "" : "s"} with
            usage history
          </small>
        )}
      </div>
      {recommendations.length === 0 ? (
        <p className="purchase-recommendations-empty">
          Add a raw ingredient to see its purchase recommendation.
        </p>
      ) : (
        <div className="purchase-recommendations-scroll" tabIndex={0}>
          <table className="purchase-recommendations-table">
            <caption className="inventory-sr-only">
              Purchase recommendations for the selected planning period
            </caption>
            <thead>
              <tr>
                <th scope="col">Ingredient</th>
                <th scope="col">Current available</th>
                <th scope="col">Daily usage</th>
                <th scope="col">Stock duration</th>
                <th scope="col">Planning period</th>
                <th scope="col">Required stock</th>
                <th scope="col">Safety stock</th>
                <th scope="col">Recommended purchase</th>
                <th scope="col">Estimated cost</th>
              </tr>
            </thead>
            <tbody>
              {recommendations.map((recommendation) => (
                <tr key={recommendation.ingredientId}>
                  <th scope="row" className="purchase-recommendation-name">
                    <strong>{recommendation.ingredientName}</strong>
                    <span>
                      {demandSourceLabel(recommendation.demandSource)}
                    </span>
                  </th>
                  <td>
                    {quantity(recommendation.currentStock, recommendation.unit)}
                  </td>
                  <td>
                    {quantity(
                      recommendation.estimatedDailyUsage,
                      recommendation.unit,
                    )}
                  </td>
                  <td>{duration(recommendation.estimatedStockDuration)}</td>
                  <td>{recommendation.planningDays} days</td>
                  <td>
                    {quantity(
                      recommendation.requiredStock,
                      recommendation.unit,
                    )}
                  </td>
                  <td>
                    <span className="purchase-recommendation-safety">
                      {quantity(
                        recommendation.safetyStock,
                        recommendation.unit,
                      )}
                      <small>{recommendation.safetyDays.toFixed(1)} days</small>
                    </span>
                  </td>
                  <td>
                    <strong
                      className="purchase-recommendation-buy"
                      data-zero={recommendation.recommendedPurchase === 0}
                    >
                      <PackagePlus size={15} aria-hidden="true" />
                      {quantity(
                        recommendation.recommendedPurchase,
                        recommendation.unit,
                      )}
                    </strong>
                  </td>
                  <td>
                    {recommendation.estimatedPurchaseCost === null
                      ? "Price unavailable"
                      : money(recommendation.estimatedPurchaseCost, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <footer className="purchase-recommendations-footer">
        <span>
          Daily usage uses accepted-order averages. Without order history, it
          estimates current stock spread over 30 days.
        </span>
        <span>
          Required stock = daily usage × {settings.planningDays} days. Safety
          stock = daily usage × {safetyDays.toFixed(1)} days.
        </span>
        <span>
          Buy = required stock + safety stock − available stock (minimum 0).
          Whole units are rounded up.
        </span>
      </footer>
    </section>
  );
}
