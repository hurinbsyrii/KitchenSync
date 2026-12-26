import type { Ingredient, SavedMenu, Workspace } from "@/lib/backend/types";
import { formatUnitDisplay, parseMeasurementUnit } from "@/lib/units";

export type IngredientCostSource = "receipt" | "estimated";

export type RecipeLineCost = {
  ingredientId: string;
  name: string;
  kind: "raw" | "prepared";
  quantity: number;
  unitLabel: string;
  unitCostCents: number;
  lineCostCents: number;
  source: IngredientCostSource;
};

export type MenuPricingSuggestion = {
  hasValidRecipe: boolean;
  lines: RecipeLineCost[];
  ingredientCostCents: number;
  kitchenOverheadCents: number;
  packagingCostCents: number;
  breakEvenCents: number;
  minimumProfitPriceCents: number;
  recommendedPriceCents: number;
  minimumMarginPercent: number;
  recommendedMarginPercent: number;
  hasEstimatedCosts: boolean;
};

export type MenuPriceEvaluation = {
  status: "below-cost" | "below-minimum" | "profitable" | "optimal";
  profitCents: number;
  marginPercent: number;
};

export const DEFAULT_MENU_OVERHEAD_PERCENT = 15;
export const DEFAULT_MENU_PROFIT_MARGIN_PERCENT = 25;
export const MAX_MENU_DISCOUNT_PERCENT = 90;
const RECOMMENDED_PROFIT_MARGIN_PERCENT = 40;

export function normalizeMenuDiscountPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(MAX_MENU_DISCOUNT_PERCENT, Math.round(value)));
}

export function menuEffectivePriceCents(
  priceCents: number,
  discountPercent = 0,
): number {
  const price = Number.isFinite(priceCents) ? Math.max(0, priceCents) : 0;
  const discount = normalizeMenuDiscountPercent(discountPercent);
  return Math.round((price * (100 - discount)) / 100);
}

function roundUpToTenCents(cents: number): number {
  if (cents <= 0) return 0;
  return Math.ceil(cents / 10) * 10;
}

function estimateFallbackUnitCostCents(ingredient: Ingredient): number {
  const lowerName = ingredient.name.toLowerCase();
  const isProteinOrPremium =
    /chicken|beef|lamb|mutton|fish|salmon|prawn|shrimp|squid|seafood|meat|duck|cheese|butter|coffee|espresso|chocolate|matcha/.test(
      lowerName,
    );
  const isLiquidRich = /oil|milk|cream|syrup|sauce|broth|juice|honey/.test(
    lowerName,
  );
  const parsed = parseMeasurementUnit(ingredient.unit);

  switch (parsed.baseUnit) {
    case "kg":
      return isProteinOrPremium ? 1800 : 800;
    case "g":
      return isProteinOrPremium ? 1.8 : 0.8;
    case "l":
      return isLiquidRich ? 900 : 600;
    case "ml":
      return isLiquidRich ? 0.9 : 0.6;
    case "part": {
      const partLower = parsed.partName.toLowerCase();
      if (partLower.includes("whole")) return 1500;
      if (partLower.includes("half")) return 800;
      return 350;
    }
    case "pack":
      return isProteinOrPremium ? 1200 : 600;
    case "pcs":
    default:
      return isProteinOrPremium ? 250 : 80;
  }
}

export function resolveRawIngredientUnitCost(
  workspace: Workspace,
  ingredient: Ingredient,
): { unitCostCents: number; source: IngredientCostSource } {
  // 1. Check active batches that carry a positive unit_price.
  const batches = (workspace.batches ?? []) as Array<{
    ingredient_id: string;
    quantity: number;
    unit_price?: number;
  }>;
  let batchTotalCents = 0;
  let batchTotalQty = 0;
  for (const batch of batches) {
    const unitPrice = Number(batch.unit_price ?? 0);
    const qty = Number(batch.quantity ?? 0);
    if (
      batch.ingredient_id === ingredient.id &&
      Number.isFinite(unitPrice) &&
      unitPrice > 0 &&
      Number.isFinite(qty) &&
      qty > 0
    ) {
      batchTotalCents += unitPrice * 100 * qty;
      batchTotalQty += qty;
    }
  }
  if (batchTotalQty > 0) {
    return {
      unitCostCents: batchTotalCents / batchTotalQty,
      source: "receipt",
    };
  }

  // 2. Check confirmed receipts (ordered newest first).
  const targetName = ingredient.name.trim().toLowerCase();
  for (const tx of workspace.receipts ?? []) {
    for (const item of tx.items ?? []) {
      const matchesId =
        item.ingredient_id && item.ingredient_id === ingredient.id;
      const matchesName =
        item.ingredient_name?.trim().toLowerCase() === targetName;
      if (!matchesId && !matchesName) continue;
      const unitPrice = Number(item.unit_price);
      if (Number.isFinite(unitPrice) && unitPrice > 0) {
        return {
          unitCostCents: unitPrice * 100,
          source: "receipt",
        };
      }
    }
  }

  // 3. Fallback to intelligent baseline unit estimate when no paid receipt exists yet.
  return {
    unitCostCents: estimateFallbackUnitCostCents(ingredient),
    source: "estimated",
  };
}

export function resolvePreparedComponentPortionCost(
  workspace: Workspace,
  component: Ingredient,
): { unitCostCents: number; source: IngredientCostSource } {
  const candidateBatches = [
    ...(workspace.preparedBatches ?? []),
    ...(workspace.batches ?? []),
  ];
  const seenBatchIds = new Set<string>();
  let batchTotalCents = 0;
  let batchTotalQty = 0;
  for (const batch of candidateBatches) {
    if (seenBatchIds.has(batch.id)) continue;
    seenBatchIds.add(batch.id);
    const unitPrice = Number(batch.unit_price ?? 0);
    const qty = Number(batch.quantity ?? 0);
    if (
      batch.ingredient_id === component.id &&
      Number.isFinite(unitPrice) &&
      unitPrice > 0 &&
      Number.isFinite(qty) &&
      qty > 0
    ) {
      batchTotalCents += unitPrice * 100 * qty;
      batchTotalQty += qty;
    }
  }
  if (batchTotalQty > 0) {
    return {
      unitCostCents: batchTotalCents / batchTotalQty,
      source: "receipt",
    };
  }

  const prepLines = (workspace.preparationRecipes ?? []).filter(
    (r) => r.componentId === component.id,
  );
  if (prepLines.length === 0) {
    return { unitCostCents: 150, source: "estimated" };
  }

  let totalCents = 0;
  let anyEstimated = false;
  for (const line of prepLines) {
    const raw = workspace.ingredients.find((i) => i.id === line.ingredientId);
    if (!raw || !Number.isFinite(line.quantity) || line.quantity <= 0) continue;
    const { unitCostCents, source } = resolveRawIngredientUnitCost(
      workspace,
      raw,
    );
    if (source === "estimated") anyEstimated = true;
    totalCents += unitCostCents * line.quantity;
  }

  if (totalCents <= 0) {
    return { unitCostCents: 150, source: "estimated" };
  }

  return {
    unitCostCents: totalCents,
    source: anyEstimated ? "estimated" : "receipt",
  };
}

function categoryOverheadAndPackaging(
  category: SavedMenu["category"],
  ingredientCostCents: number,
  overheadPercent: number,
): { kitchenOverheadCents: number; packagingCostCents: number } {
  if (ingredientCostCents <= 0) {
    return { kitchenOverheadCents: 0, packagingCostCents: 0 };
  }
  const minOverhead =
    category === "Main Course"
      ? 80
      : category === "Snacks" || category === "Dessert"
        ? 50
        : 40;
  const kitchenOverheadCents =
    overheadPercent === 0
      ? 0
      : Math.max(
          minOverhead,
          Math.round((ingredientCostCents * overheadPercent) / 100),
        );
  const packagingCostCents =
    category === "Main Course"
      ? 80
      : category === "Snacks" || category === "Dessert"
        ? 60
        : 50;
  return { kitchenOverheadCents, packagingCostCents };
}

export function calculateMenuPricing(
  workspace: Workspace,
  recipes: Array<{ ingredientId: string; quantity: number }>,
  category: SavedMenu["category"] = "Main Course",
): MenuPricingSuggestion {
  const lines: RecipeLineCost[] = [];
  for (const recipe of recipes) {
    if (
      !recipe.ingredientId ||
      !Number.isFinite(recipe.quantity) ||
      recipe.quantity <= 0
    ) {
      continue;
    }
    const ingredient = workspace.ingredients.find(
      (item) => item.id === recipe.ingredientId,
    );
    if (!ingredient) continue;

    const kind = ingredient.kind === "prepared" ? "prepared" : "raw";
    const { unitCostCents, source } =
      kind === "prepared"
        ? resolvePreparedComponentPortionCost(workspace, ingredient)
        : resolveRawIngredientUnitCost(workspace, ingredient);

    const lineCostCents = Math.max(
      1,
      Math.round(unitCostCents * recipe.quantity),
    );
    lines.push({
      ingredientId: ingredient.id,
      name: ingredient.name,
      kind,
      quantity: recipe.quantity,
      unitLabel:
        kind === "prepared"
          ? ingredient.unit?.startsWith("part")
            ? formatUnitDisplay(ingredient.unit)
            : "portions"
          : formatUnitDisplay(ingredient.unit),
      unitCostCents: Math.round(unitCostCents * 100) / 100,
      lineCostCents,
      source,
    });
  }

  const ingredientCostCents = lines.reduce(
    (sum, line) => sum + line.lineCostCents,
    0,
  );
  const overheadPercent =
    workspace.company?.menu_overhead_percent ?? DEFAULT_MENU_OVERHEAD_PERCENT;
  const minimumMarginPercent =
    workspace.company?.menu_profit_margin_percent ??
    DEFAULT_MENU_PROFIT_MARGIN_PERCENT;
  const recommendedMarginPercent = Math.max(
    RECOMMENDED_PROFIT_MARGIN_PERCENT,
    minimumMarginPercent,
  );
  const { kitchenOverheadCents, packagingCostCents } =
    categoryOverheadAndPackaging(
      category,
      ingredientCostCents,
      overheadPercent,
    );
  const breakEvenCents =
    ingredientCostCents + kitchenOverheadCents + packagingCostCents;

  const priceAtMargin = (percent: number) =>
    (breakEvenCents * 10000) / (10000 - Math.round(percent * 100));
  const minimumProfitPriceCents = roundUpToTenCents(
    priceAtMargin(minimumMarginPercent),
  );
  const recommendedPriceCents = roundUpToTenCents(
    Math.max(
      minimumProfitPriceCents + 50,
      priceAtMargin(recommendedMarginPercent),
    ),
  );

  return {
    hasValidRecipe: lines.length > 0,
    lines,
    ingredientCostCents,
    kitchenOverheadCents,
    packagingCostCents,
    breakEvenCents,
    minimumProfitPriceCents,
    recommendedPriceCents,
    minimumMarginPercent,
    recommendedMarginPercent,
    hasEstimatedCosts: lines.some((line) => line.source === "estimated"),
  };
}

export function evaluateMenuPrice(
  enteredPriceCents: number,
  pricing: MenuPricingSuggestion,
): MenuPriceEvaluation {
  const profitCents = Math.round(enteredPriceCents - pricing.breakEvenCents);
  const marginPercent =
    enteredPriceCents > 0
      ? Math.round((profitCents / enteredPriceCents) * 100)
      : -100;

  if (enteredPriceCents < pricing.breakEvenCents) {
    return { status: "below-cost", profitCents, marginPercent };
  }
  if (enteredPriceCents < pricing.minimumProfitPriceCents) {
    return { status: "below-minimum", profitCents, marginPercent };
  }
  if (enteredPriceCents < pricing.recommendedPriceCents) {
    return { status: "profitable", profitCents, marginPercent };
  }
  return { status: "optimal", profitCents, marginPercent };
}
