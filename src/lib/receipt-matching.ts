import type { Ingredient, ReceiptAlias } from "./backend/types";
import type { InventoryItem } from "./inventory";
import { normalizeUnit } from "./receipt";
import { unitsMatch } from "./units";

export function receiptNameKey(name: string) {
  return name
    .replace(/[ \t\n\r\f\v]+/g, " ")
    .trim()
    .toLowerCase();
}

export function suggestReceiptIngredient(
  item: InventoryItem,
  supplierId: string | undefined,
  ingredients: Ingredient[],
  aliases: ReceiptAlias[],
) {
  const name = receiptNameKey(item.receipt_item_name ?? item.ingredient_name);
  if (!name) return;
  const alias = aliases.find(
    (entry) =>
      entry.supplierId === supplierId && entry.receiptItemName === name,
  );
  if (alias) {
    const ingredient = ingredients.find(
      (entry) => entry.id === alias.ingredientId,
    );
    if (ingredient) return ingredient;
  }

  const unit = normalizeUnit(item.unit);
  const matches = ingredients.filter(
    (entry) =>
      receiptNameKey(entry.name) === name && unitsMatch(entry.unit, unit),
  );
  const fromSupplier = matches.filter(
    (entry) => entry.supplierId === supplierId,
  );
  if (fromSupplier.length === 1) return fromSupplier[0];
  if (matches.length === 1) return matches[0];
}
