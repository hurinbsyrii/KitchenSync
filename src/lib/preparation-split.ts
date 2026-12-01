import type { Ingredient, Workspace } from "@/lib/backend/types";
import { resolveRawIngredientUnitCost } from "@/lib/menu-pricing";

export type SplitPartDraft = {
  id: string;
  partName: string;
  quantity: string;
  unitPrice: string;
  customPrice: boolean;
};

const CHICKEN_CUT_DEFAULTS = ["drumstick", "thigh", "breast", "wing"];

export function defaultSplitPartNames(ingredientName: string): string[] {
  if (/chicken|duck|poultry|fowl|ayam/i.test(ingredientName)) {
    return CHICKEN_CUT_DEFAULTS;
  }
  return ["cut 1", "cut 2"];
}

export function allocateEqualPartPrices(
  rows: SplitPartDraft[],
  totalSourceCostCents: number,
): SplitPartDraft[] {
  const totalParts = rows.reduce((sum, row) => {
    const qty = Number(row.quantity);
    return Number.isFinite(qty) && qty > 0 ? sum + qty : sum;
  }, 0);
  const equalPrice =
    totalParts > 0 && totalSourceCostCents > 0
      ? (totalSourceCostCents / 100 / totalParts).toFixed(2)
      : "0.00";
  return rows.map((row) =>
    row.customPrice ? row : { ...row, unitPrice: equalPrice },
  );
}

export function buildSplitPartDrafts(
  workspace: Workspace,
  ingredient: Ingredient,
  sourceQuantity: number,
): {
  unitCostCents: number;
  unitCostSource: "receipt" | "estimated";
  totalCostCents: number;
  rows: SplitPartDraft[];
} {
  const { unitCostCents, source: unitCostSource } =
    resolveRawIngredientUnitCost(workspace, ingredient);
  const safeQty =
    Number.isFinite(sourceQuantity) && sourceQuantity > 0 ? sourceQuantity : 0;
  const totalCostCents = Math.round(unitCostCents * safeQty);

  const savedPreset = workspace.splitPresets?.find(
    (entry) => entry.sourceIngredientId === ingredient.id,
  );

  const seedParts = savedPreset?.parts.length
    ? savedPreset.parts
    : defaultSplitPartNames(ingredient.name).map((partName, _, list) => ({
        partName,
        ratio: 1 / list.length,
      }));

  // Estimate default total pieces (roughly ~5 cuts/kg for whole birds, or 10 per entry).
  const estimatedTotalPieces =
    safeQty > 0
      ? Math.max(
          seedParts.length,
          Math.round(
            safeQty *
              (/chicken|duck|poultry|ayam/i.test(ingredient.name) ? 4 : 2),
          ),
        )
      : seedParts.length * 10;

  const initialRows: SplitPartDraft[] = seedParts.map((part, index) => ({
    id: `${ingredient.id}-${index}`,
    partName: part.partName,
    quantity: String(
      Math.max(1, Math.round(estimatedTotalPieces * part.ratio)),
    ),
    unitPrice: "0.00",
    customPrice: false,
  }));

  return {
    unitCostCents,
    unitCostSource,
    totalCostCents,
    rows: allocateEqualPartPrices(initialRows, totalCostCents),
  };
}
