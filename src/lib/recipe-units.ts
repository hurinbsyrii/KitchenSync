import type { Ingredient } from "@/lib/backend/types";
import { formatUnitDisplay } from "@/lib/units";

export type RecipeUnitPreference = {
  recipeUnit: string;
  pcsPerStockUnit?: string;
};

export function stockUnitForIngredient(
  ingredient: Ingredient | undefined,
): string {
  if (!ingredient) return "";
  if (ingredient.kind === "prepared" && !ingredient.unit?.startsWith("part")) {
    return "portions";
  }
  return formatUnitDisplay(ingredient.unit).toLowerCase();
}

export function recipeUnitOptions(
  ingredient: Ingredient | undefined,
): string[] {
  const stockUnit = stockUnitForIngredient(ingredient);
  if (!stockUnit) return [];
  switch (stockUnit) {
    case "kg":
      return ["kg", "g", "pcs"];
    case "g":
      return ["g", "kg", "pcs"];
    case "l":
      return ["l", "ml", "pcs"];
    case "ml":
      return ["ml", "l", "pcs"];
    case "pack":
      return ["pack", "pcs"];
    default:
      return [stockUnit];
  }
}

export function isPcsConversionNeeded(
  recipeUnit: string,
  stockUnit: string,
): boolean {
  return (
    recipeUnit === "pcs" &&
    stockUnit !== "" &&
    stockUnit !== "pcs" &&
    stockUnit !== "portions"
  );
}

export function roundStockQuantity(value: number): number {
  return Number(value.toFixed(4));
}

export function convertRecipeQuantityToStock(
  displayQty: number,
  recipeUnit: string,
  stockUnit: string,
  pcsPerStockUnit: number,
): number {
  if (!Number.isFinite(displayQty) || displayQty <= 0) return NaN;
  const cleanStock = stockUnit.toLowerCase();
  const cleanRecipe = recipeUnit.toLowerCase() || cleanStock;
  if (!cleanStock || cleanRecipe === cleanStock) {
    return roundStockQuantity(displayQty);
  }
  if (cleanStock === "kg" && cleanRecipe === "g") {
    return roundStockQuantity(displayQty / 1000);
  }
  if (cleanStock === "g" && cleanRecipe === "kg") {
    return roundStockQuantity(displayQty * 1000);
  }
  if (cleanStock === "l" && cleanRecipe === "ml") {
    return roundStockQuantity(displayQty / 1000);
  }
  if (cleanStock === "ml" && cleanRecipe === "l") {
    return roundStockQuantity(displayQty * 1000);
  }
  if (cleanRecipe === "pcs") {
    if (!Number.isFinite(pcsPerStockUnit) || pcsPerStockUnit <= 0) return NaN;
    return roundStockQuantity(displayQty / pcsPerStockUnit);
  }
  return roundStockQuantity(displayQty);
}

export function convertStockQuantityToRecipe(
  stockQty: number,
  recipeUnit: string,
  stockUnit: string,
  pcsPerStockUnit: number,
): number {
  if (!Number.isFinite(stockQty) || stockQty <= 0) return NaN;
  const cleanStock = stockUnit.toLowerCase();
  const cleanRecipe = recipeUnit.toLowerCase() || cleanStock;
  if (!cleanStock || cleanRecipe === cleanStock) {
    return roundStockQuantity(stockQty);
  }
  if (cleanStock === "kg" && cleanRecipe === "g") {
    return roundStockQuantity(stockQty * 1000);
  }
  if (cleanStock === "g" && cleanRecipe === "kg") {
    return roundStockQuantity(stockQty / 1000);
  }
  if (cleanStock === "l" && cleanRecipe === "ml") {
    return roundStockQuantity(stockQty * 1000);
  }
  if (cleanStock === "ml" && cleanRecipe === "l") {
    return roundStockQuantity(stockQty / 1000);
  }
  if (cleanRecipe === "pcs") {
    if (!Number.isFinite(pcsPerStockUnit) || pcsPerStockUnit <= 0) return NaN;
    return Number((stockQty * pcsPerStockUnit).toFixed(2));
  }
  return roundStockQuantity(stockQty);
}

const INGREDIENT_PCS_KEY_PREFIX = "ks-ingredient-pcs-rate:";
const MENU_RECIPE_UNITS_PREFIX = "ks-menu-recipe-units:";

export function loadIngredientPcsRate(ingredientId: string): string {
  if (!ingredientId) return "";
  try {
    return (
      localStorage.getItem(`${INGREDIENT_PCS_KEY_PREFIX}${ingredientId}`) ?? ""
    );
  } catch {
    return "";
  }
}

export function saveIngredientPcsRate(
  ingredientId: string,
  pcsPerStockUnit: string,
) {
  if (!ingredientId || !(Number(pcsPerStockUnit) > 0)) return;
  try {
    localStorage.setItem(
      `${INGREDIENT_PCS_KEY_PREFIX}${ingredientId}`,
      pcsPerStockUnit.trim(),
    );
  } catch {}
}

export function loadMenuRecipeUnits(
  menuId: string | undefined,
): Record<string, RecipeUnitPreference> {
  if (!menuId) return {};
  try {
    const raw = localStorage.getItem(`${MENU_RECIPE_UNITS_PREFIX}${menuId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, RecipeUnitPreference>)
      : {};
  } catch {
    return {};
  }
}

export function saveMenuRecipeUnits(
  menuId: string,
  rows: Array<{
    ingredientId: string;
    recipeUnit: string;
    pcsPerStockUnit: string;
  }>,
) {
  if (!menuId) return;
  const record: Record<string, RecipeUnitPreference> = {};
  for (const row of rows) {
    if (!row.ingredientId) continue;
    record[row.ingredientId] = {
      recipeUnit: row.recipeUnit,
      pcsPerStockUnit: row.pcsPerStockUnit,
    };
    saveIngredientPcsRate(row.ingredientId, row.pcsPerStockUnit);
  }
  try {
    localStorage.setItem(
      `${MENU_RECIPE_UNITS_PREFIX}${menuId}`,
      JSON.stringify(record),
    );
  } catch {}
}
