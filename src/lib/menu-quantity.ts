import type { SavedMenu, Workspace } from "@/lib/backend/types";

function todayInMalaysia() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) =>
    parts.find((value) => value.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function menuIngredientCapacity(
  workspace: Workspace,
  recipes: SavedMenu["recipes"],
  _editingItemId?: string,
) {
  void _editingItemId;
  const today = todayInMalaysia();
  const stock = new Map<string, number>();
  for (const batch of workspace.batches) {
    if (
      batch.quantity <= 0 ||
      (batch.expiry_date && batch.expiry_date < today) ||
      (batch.use_by && Date.parse(batch.use_by) <= Date.now())
    )
      continue;
    stock.set(
      batch.ingredient_id,
      (stock.get(batch.ingredient_id) ?? 0) + batch.quantity,
    );
  }
  const committed = new Map<string, number>();
  const addCommitment = (menu: SavedMenu, servings: number) => {
    for (const recipe of menu.recipes)
      committed.set(
        recipe.ingredientId,
        (committed.get(recipe.ingredientId) ?? 0) + recipe.quantity * servings,
      );
  };
  const menuById = new Map(workspace.menu.map((item) => [item.id, item]));
  // The server uses immutable order snapshots; use its ingredient availability
  // when supplied. Legacy fixtures can still derive pending usage locally.
  for (const order of workspace.orders) {
    if (order.status !== "PENDING_CONFIRMATION") continue;
    for (const line of order.lines) {
      const item = menuById.get(line.itemId);
      if (item) addCommitment(item, line.quantity);
    }
  }
  const needed = new Map<string, number>();
  for (const recipe of recipes) {
    if (
      !recipe.ingredientId ||
      !Number.isFinite(recipe.quantity) ||
      recipe.quantity <= 0
    )
      return { max: 0, ingredient: "Choose a valid recipe ingredient" };
    needed.set(
      recipe.ingredientId,
      (needed.get(recipe.ingredientId) ?? 0) + recipe.quantity,
    );
  }
  if (!needed.size) return { max: 0, ingredient: "Add a recipe ingredient" };
  let max = 1_000_000;
  let ingredient = "";
  let limitingStock;
  for (const [ingredientId, perServing] of needed) {
    const item = workspace.ingredients.find((i) => i.id === ingredientId);
    const remaining =
      item?.availableStock ??
      (stock.get(ingredientId) ?? 0) - (committed.get(ingredientId) ?? 0);
    const possible = Math.max(
      0,
      Math.floor((remaining + 0.0000001) / perServing),
    );
    if (possible < max) {
      max = possible;
      ingredient = item?.name ?? "an ingredient";
      limitingStock = { remaining, perServing, unit: item?.unit ?? "" };
    }
  }
  return { max, ingredient, limitingStock };
}

export function menuSalesLimitError(
  workspace: Workspace,
  recipes: SavedMenu["recipes"],
  limit: number | null,
) {
  if (limit === null) return "";
  const { max } = menuIngredientCapacity(workspace, recipes);
  return limit > max
    ? `Sales limit cannot exceed ${max} portions supported by available stock.`
    : "";
}
