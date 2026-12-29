import type { Ingredient, Supplier } from "./backend/types";
import { formatUnitDisplay, parseMeasurementUnit, unitsMatch } from "./units";

/**
 * Purchase planning is derived from existing inventory and forecast data.
 * Settings stay view-local, so this feature does not require a new table.
 */
export const PLANNING_PERIODS = [7, 14, 30] as const;
export const DEFAULT_PLANNING_DAYS = 7;
export const DEFAULT_SAFETY_DAYS = 2;
export const DEFAULT_FALLBACK_COVER_DAYS = 30;

export type PlanningPeriod = (typeof PLANNING_PERIODS)[number];
export type SafetyStockMode = "days" | "percentage";
export type DemandSource =
  "historical-orders" | "stock-baseline" | "unavailable";

export type ForecastDemand = {
  name: string;
  unit: string;
  daily: number;
};

export type PurchaseRecommendationSettings = {
  planningDays: number;
  safetyMode: SafetyStockMode;
  safetyValue: number;
};

export type DailyUsageEstimate = {
  dailyUsage: number;
  source: DemandSource;
  explanation: string;
};

export type PurchaseRecommendation = {
  ingredientId: string;
  ingredientName: string;
  unit: string;
  currentStock: number;
  minimumStock: number;
  estimatedDailyUsage: number;
  estimatedStockDuration: number | null;
  planningDays: number;
  requiredStock: number;
  safetyDays: number;
  safetyStock: number;
  targetStock: number;
  recommendedPurchase: number;
  unitPrice: number | null;
  estimatedPurchaseCost: number | null;
  demandSource: DemandSource;
  demandExplanation: string;
};

function nonNegative(value: number | null | undefined) {
  return Number.isFinite(value) ? Math.max(0, value as number) : 0;
}

function roundQuantity(value: number, unit: string, roundUp = false) {
  const amount = nonNegative(value);
  const { baseUnit } = parseMeasurementUnit(unit);
  if (baseUnit === "pcs" || baseUnit === "pack" || baseUnit === "part") {
    return Math.ceil(amount);
  }
  const scaled = amount * 10_000;
  return Number(
    ((roundUp ? Math.ceil(scaled) : Math.round(scaled)) / 10_000).toFixed(4),
  );
}

export function formatQuantity(value: number) {
  return value.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function safetyDaysForSettings(
  settings: PurchaseRecommendationSettings,
) {
  const planningDays = Math.max(1, nonNegative(settings.planningDays));
  const value = nonNegative(settings.safetyValue);
  return settings.safetyMode === "percentage"
    ? (planningDays * value) / 100
    : value;
}

export function estimateDailyUsage({
  ingredient,
  forecast,
  fallbackCoverDays = DEFAULT_FALLBACK_COVER_DAYS,
}: {
  ingredient: Ingredient;
  forecast: ForecastDemand[];
  fallbackCoverDays?: number;
}): DailyUsageEstimate {
  const historical = forecast.find(
    (item) =>
      item.name.trim().toLowerCase() === ingredient.name.trim().toLowerCase() &&
      unitsMatch(item.unit, ingredient.unit),
  );
  const historicalDaily = nonNegative(historical?.daily);
  if (historicalDaily > 0) {
    return {
      dailyUsage: historicalDaily,
      source: "historical-orders",
      explanation:
        "Based on the daily average of accepted-order ingredient usage.",
    };
  }

  const stock = nonNegative(
    ingredient.availableStock ?? ingredient.currentStock,
  );
  const coverDays = nonNegative(fallbackCoverDays);
  if (stock > 0 && coverDays > 0) {
    return {
      dailyUsage: stock / coverDays,
      source: "stock-baseline",
      explanation: `No accepted-order usage was found. The estimate uses current stock spread over ${coverDays} days as a conservative baseline.`,
    };
  }

  return {
    dailyUsage: 0,
    source: "unavailable",
    explanation:
      "There is no accepted-order or stock-based usage estimate yet, so no purchase is recommended.",
  };
}

// Gemini can return zero demand when order history is missing or too sparse
// even though a usable baseline exists. In that case keep the baseline plan.
export function resolveAiPurchaseDemand(
  predictedDemand: number,
  dailyUsage: number,
  planningDays: number,
) {
  if (Number.isFinite(predictedDemand) && predictedDemand > 0)
    return predictedDemand;
  const baseline =
    nonNegative(dailyUsage) * Math.max(1, nonNegative(planningDays));
  return baseline > 0 ? baseline : 0;
}

/** Keeps explanations consistent with the final purchase recommendation. */
export function purchaseExplanationText(
  recommendedPurchase: number,
  demandExplanation: string,
) {
  if (!Number.isFinite(recommendedPurchase) || recommendedPurchase <= 0)
    return "Your stock is enough for this plan. No need to buy.";
  return demandExplanation;
}

export function calculatePurchaseRecommendation({
  ingredient,
  dailyUsage,
  demandSource = "unavailable",
  demandExplanation = "",
  settings,
  unitPrice = null,
  safetyStockOverride,
}: {
  ingredient: Ingredient;
  dailyUsage: number;
  demandSource?: DemandSource;
  demandExplanation?: string;
  settings: PurchaseRecommendationSettings;
  unitPrice?: number | null;
  safetyStockOverride?: number;
}): PurchaseRecommendation {
  const unit = formatUnitDisplay(ingredient.unit);
  const currentStock = roundQuantity(
    nonNegative(ingredient.availableStock ?? ingredient.currentStock),
    unit,
  );
  const minimumStock = roundQuantity(
    nonNegative(ingredient.minimumStock),
    unit,
  );
  const estimatedDailyUsage = nonNegative(dailyUsage);
  const planningDays = Math.max(1, nonNegative(settings.planningDays));
  const safetyDays = safetyDaysForSettings({ ...settings, planningDays });
  const requiredStock = roundQuantity(estimatedDailyUsage * planningDays, unit);
  const safetyStock = roundQuantity(
    safetyStockOverride ?? estimatedDailyUsage * safetyDays,
    unit,
  );
  // Purchases are driven by future demand for the planning period plus the
  // safety buffer. Minimum stock is only used by inventory low-stock alerts.
  const targetStock = requiredStock + safetyStock;
  const recommendedPurchase = roundQuantity(
    Math.max(0, targetStock - currentStock),
    unit,
    true,
  );
  const cleanUnitPrice =
    unitPrice !== null && Number.isFinite(unitPrice) && unitPrice >= 0
      ? unitPrice
      : null;

  return {
    ingredientId: ingredient.id,
    ingredientName: ingredient.name,
    unit,
    currentStock,
    minimumStock,
    estimatedDailyUsage,
    estimatedStockDuration:
      estimatedDailyUsage > 0 ? currentStock / estimatedDailyUsage : null,
    planningDays,
    requiredStock,
    safetyDays,
    safetyStock,
    targetStock,
    recommendedPurchase,
    unitPrice: cleanUnitPrice,
    estimatedPurchaseCost:
      cleanUnitPrice === null
        ? null
        : Number((recommendedPurchase * cleanUnitPrice).toFixed(2)),
    demandSource,
    demandExplanation,
  };
}

export function buildPurchaseRecommendations({
  ingredients,
  forecast,
  settings,
  unitPrices = new Map(),
  fallbackCoverDays = DEFAULT_FALLBACK_COVER_DAYS,
}: {
  ingredients: Ingredient[];
  forecast: ForecastDemand[];
  settings: PurchaseRecommendationSettings;
  unitPrices?: Map<string, number | null>;
  fallbackCoverDays?: number;
}) {
  return ingredients.map((ingredient) => {
    const usage = estimateDailyUsage({
      ingredient,
      forecast,
      fallbackCoverDays,
    });
    return calculatePurchaseRecommendation({
      ingredient,
      dailyUsage: usage.dailyUsage,
      demandSource: usage.source,
      demandExplanation: usage.explanation,
      settings,
      unitPrice: unitPrices.get(ingredient.id) ?? null,
    });
  });
}

export type SupplierPurchaseItem = {
  ingredientId: string;
  ingredientName: string;
  quantity: number;
  unit: string;
  unitPrice: number | null;
  estimatedCost: number | null;
  supplierId: string | null;
  supplierName: string;
  supplierContact: string;
  supplierPhone: string;
};

/**
 * Turns positive purchase recommendations into a supplier contact list.
 * Ingredients are grouped by supplier so one phone call can cover everything
 * that supplier provides.
 */
export function buildSupplierPurchaseList({
  recommendations,
  ingredients,
  suppliers,
}: {
  recommendations: PurchaseRecommendation[];
  ingredients: Ingredient[];
  suppliers: Supplier[];
}): SupplierPurchaseItem[] {
  const ingredientById = new Map(
    ingredients.map((ingredient) => [ingredient.id, ingredient]),
  );
  const supplierById = new Map(
    suppliers.map((supplier) => [supplier.id, supplier]),
  );
  return recommendations
    .filter((recommendation) => recommendation.recommendedPurchase > 0)
    .map((recommendation) => {
      const ingredient = ingredientById.get(recommendation.ingredientId);
      const supplier =
        ingredient?.supplierId !== undefined
          ? supplierById.get(ingredient.supplierId)
          : undefined;
      return {
        ingredientId: recommendation.ingredientId,
        ingredientName: recommendation.ingredientName,
        quantity: recommendation.recommendedPurchase,
        unit: recommendation.unit,
        unitPrice: recommendation.unitPrice,
        estimatedCost: recommendation.estimatedPurchaseCost,
        supplierId: supplier?.id ?? null,
        supplierName: supplier?.name.trim() ?? "",
        supplierContact: supplier?.contactPerson.trim() ?? "",
        supplierPhone: supplier?.phone.trim() ?? "",
      };
    })
    .sort((left, right) => {
      const leftSupplier = left.supplierName || "\uffff";
      const rightSupplier = right.supplierName || "\uffff";
      return (
        leftSupplier.localeCompare(rightSupplier, undefined, {
          sensitivity: "base",
        }) ||
        left.ingredientName.localeCompare(right.ingredientName, undefined, {
          sensitivity: "base",
        })
      );
    });
}
