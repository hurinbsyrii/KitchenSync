import { expect, test } from "@playwright/test";
import type { Ingredient } from "../src/lib/backend/types";
import {
  buildPurchaseRecommendations,
  buildSupplierPurchaseList,
  calculatePurchaseRecommendation,
  estimateDailyUsage,
  purchaseExplanationText,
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

test("does not tell staff to buy when the recommendation is zero", () => {
  expect(
    purchaseExplanationText(
      0,
      "Hari Raya is coming, so you may need about 15% more than usual.",
    ),
  ).toBe("Your stock is enough for this plan. No need to buy.");
  expect(purchaseExplanationText(4, "Buy more for the holiday.")).toBe(
    "Buy more for the holiday.",
  );
  expect(purchaseExplanationText(-1, "Buy more.")).toBe(
    "Your stock is enough for this plan. No need to buy.",
  );
});

test("calculates purchases from future demand instead of minimum stock", () => {
  const covered = calculatePurchaseRecommendation({
    ingredient: ingredient({
      name: "anchovy",
      unit: "kg",
      minimumStock: 100,
      currentStock: 52,
    }),
    dailyUsage: 5,
    settings: { planningDays: 7, safetyMode: "days", safetyValue: 2 },
  });
  expect(covered.requiredStock).toBe(35);
  expect(covered.safetyStock).toBe(10);
  expect(covered.targetStock).toBe(45);
  expect(covered.recommendedPurchase).toBe(0);

  const needMore = calculatePurchaseRecommendation({
    ingredient: ingredient({
      name: "anchovy",
      unit: "kg",
      minimumStock: 100,
      currentStock: 10,
    }),
    dailyUsage: 5,
    settings: { planningDays: 7, safetyMode: "days", safetyValue: 2 },
  });
  expect(needMore.targetStock).toBe(45);
  expect(needMore.recommendedPurchase).toBe(35);

  const noDemand = calculatePurchaseRecommendation({
    ingredient: ingredient({
      name: "anchovy",
      unit: "kg",
      minimumStock: 100,
      currentStock: 0,
    }),
    dailyUsage: 0,
    settings: { planningDays: 7, safetyMode: "days", safetyValue: 2 },
  });
  expect(noDemand.targetStock).toBe(0);
  expect(noDemand.recommendedPurchase).toBe(0);
});

test("keeps the demand explanation when available stock covers the target", () => {
  const result = calculatePurchaseRecommendation({
    ingredient: ingredient({
      name: "Chicken",
      unit: "kg",
      minimumStock: 50,
      currentStock: 52,
    }),
    dailyUsage: 5,
    demandSource: "historical-orders",
    demandExplanation: "Based on recent accepted-order demand.",
    settings: { planningDays: 7, safetyMode: "days", safetyValue: 2 },
  });

  expect(result.requiredStock).toBe(35);
  expect(result.safetyStock).toBe(10);
  expect(result.targetStock).toBe(45);
  expect(result.recommendedPurchase).toBe(0);
  expect(result.demandExplanation).toBe(
    "Based on recent accepted-order demand.",
  );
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

test("builds a supplier contact list for ingredients that need buying", () => {
  const settings = {
    planningDays: 7,
    safetyMode: "days" as const,
    safetyValue: 2,
  };
  const recommendationFor = (item: Ingredient, dailyUsage: number) =>
    calculatePurchaseRecommendation({
      ingredient: item,
      dailyUsage,
      settings,
    });
  const ingredients = [
    ingredient({ id: "chicken", name: "Chicken", supplierId: "beta" }),
    ingredient({
      id: "rice",
      name: "Rice",
      supplierId: "alpha",
      currentStock: 20,
    }),
    ingredient({
      id: "oil",
      name: "Oil",
      supplierId: "alpha",
      currentStock: 0,
    }),
    ingredient({
      id: "salt",
      name: "Salt",
      supplierId: "missing",
      currentStock: 0,
    }),
  ];
  const list = buildSupplierPurchaseList({
    recommendations: [
      recommendationFor(ingredients[0], 1),
      recommendationFor(ingredients[1], 1),
      recommendationFor(ingredients[2], 1),
      recommendationFor(ingredients[3], 1),
    ],
    ingredients,
    suppliers: [
      {
        id: "alpha",
        name: "Alpha Foods",
        contactPerson: "Aina",
        phone: "011-1111 2222",
        email: "",
        address: "",
      },
      {
        id: "beta",
        name: "Beta Mart",
        contactPerson: "Bala",
        phone: "019-333 4444",
        email: "",
        address: "",
      },
    ],
  });

  expect(list.map((item) => item.ingredientName)).toEqual([
    "Oil",
    "Chicken",
    "Salt",
  ]);
  expect(list[0]).toMatchObject({
    quantity: 9,
    supplierName: "Alpha Foods",
    supplierContact: "Aina",
    supplierPhone: "011-1111 2222",
  });
  expect(list[1]).toMatchObject({
    quantity: 7,
    supplierName: "Beta Mart",
    supplierPhone: "019-333 4444",
  });
  expect(list[2]).toMatchObject({
    supplierId: null,
    supplierName: "",
    supplierPhone: "",
  });
});
