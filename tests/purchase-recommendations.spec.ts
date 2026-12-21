import { expect, test } from "@playwright/test";
import type { Ingredient } from "../src/lib/backend/types";
import {
  buildPurchaseRecommendations,
  calculatePurchaseRecommendation,
  estimateDailyUsage,
  resolveAiPurchaseDemand,
} from "../src/lib/purchase-recommendations";

function ingredient(overrides: Partial<Ingredient> = {}): Ingredient {
  return {
    id: "chicken",
    name: "Chicken",
    unit: "kg",
    unitAmount: 1,
    minimumStock: 0,
    currentStock: 2,
    supplierId: "supplier",
    ...overrides,
  };
}

test("calculates required, safety, and purchase quantities from daily usage", () => {
  const result = calculatePurchaseRecommendation({
    ingredient: ingredient(),
    dailyUsage: 1,
    settings: { planningDays: 7, safetyMode: "days", safetyValue: 2 },
    unitPrice: 12.5,
  });

  expect(result.requiredStock).toBe(7);
  expect(result.safetyStock).toBe(2);
  expect(result.recommendedPurchase).toBe(7);
  expect(result.estimatedStockDuration).toBe(2);
  expect(result.estimatedPurchaseCost).toBe(87.5);
});

test("does not recommend a purchase when available stock covers the target", () => {
  const result = calculatePurchaseRecommendation({
    ingredient: ingredient({ availableStock: 12, currentStock: 14 }),
    dailyUsage: 1,
    settings: { planningDays: 7, safetyMode: "days", safetyValue: 2 },
  });

  expect(result.currentStock).toBe(12);
  expect(result.recommendedPurchase).toBe(0);
});

test("supports percentage safety stock and rounds discrete units upward", () => {
  const liquid = calculatePurchaseRecommendation({
    ingredient: ingredient({
      id: "oil",
      name: "Oil",
      unit: "g",
      currentStock: 5000,
    }),
    dailyUsage: 500,
    settings: { planningDays: 14, safetyMode: "percentage", safetyValue: 25 },
  });
  expect(liquid.safetyDays).toBe(3.5);
  expect(liquid.requiredStock).toBe(7000);
  expect(liquid.safetyStock).toBe(1750);
  expect(liquid.recommendedPurchase).toBe(3750);

  const pieces = calculatePurchaseRecommendation({
    ingredient: ingredient({
      id: "eggs",
      name: "Eggs",
      unit: "pcs",
      currentStock: 2,
    }),
    dailyUsage: 0.4,
    settings: { planningDays: 7, safetyMode: "days", safetyValue: 2 },
  });
  expect(pieces.requiredStock).toBe(3);
  expect(pieces.safetyStock).toBe(1);
  expect(pieces.recommendedPurchase).toBe(2);
});

test("uses matching order history and labels the stock-only fallback", () => {
  const historical = estimateDailyUsage({
    ingredient: ingredient(),
    forecast: [{ name: "Chicken", unit: "kg", daily: 1.25 }],
  });
  expect(historical).toMatchObject({
    dailyUsage: 1.25,
    source: "historical-orders",
  });

  const baseline = estimateDailyUsage({
    ingredient: ingredient({ currentStock: 30 }),
    forecast: [],
  });
  expect(baseline).toMatchObject({
    dailyUsage: 1,
    source: "stock-baseline",
  });

  const unavailable = estimateDailyUsage({
    ingredient: ingredient({ currentStock: 0 }),
    forecast: [],
  });
  expect(unavailable).toMatchObject({
    dailyUsage: 0,
    source: "unavailable",
  });
});

test("falls back to supplied average demand when Gemini returns zero", () => {
  expect(resolveAiPurchaseDemand(0, 1.5, 7)).toBe(10.5);
  expect(resolveAiPurchaseDemand(-1, 1.5, 7)).toBe(10.5);
  expect(resolveAiPurchaseDemand(4, 1.5, 7)).toBe(4);
  expect(resolveAiPurchaseDemand(0, 0, 7)).toBe(0);
});

test("replenishes to configured minimum stock when stock is below it", () => {
  const result = calculatePurchaseRecommendation({
    ingredient: ingredient({
      name: "anchovy",
      unit: "kg",
      minimumStock: 10,
      currentStock: 1,
      availableStock: 0,
    }),
    dailyUsage: 0,
    settings: { planningDays: 7, safetyMode: "days", safetyValue: 2 },
  });
  expect(result.minimumStock).toBe(10);
  expect(result.targetStock).toBe(10);
  expect(result.recommendedPurchase).toBe(10);
  expect(result.demandExplanation).toContain("minimum stock");
});

test("builds one recommendation per ingredient without inventing a price", () => {
  const results = buildPurchaseRecommendations({
    ingredients: [
      ingredient(),
      ingredient({ id: "rice", name: "Rice", currentStock: 10 }),
    ],
    forecast: [{ name: "Chicken", unit: "kg", daily: 1 }],
    settings: { planningDays: 7, safetyMode: "days", safetyValue: 2 },
    unitPrices: new Map([["chicken", 12.5]]),
  });

  expect(results).toHaveLength(2);
  expect(results[0].unitPrice).toBe(12.5);
  expect(results[1].unitPrice).toBeNull();
  expect(results[1].demandSource).toBe("stock-baseline");
});
