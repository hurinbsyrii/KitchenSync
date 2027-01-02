import type { Batch, Ingredient } from "./backend/types";
import { lowStockLimit } from "./stock-limits";
import { parseMeasurementUnit } from "./units";

export function isConvertedRawIngredient(ingredient: Ingredient | undefined) {
  return (
    ingredient?.kind === "raw" &&
    !ingredient.supplierId &&
    Boolean(parseMeasurementUnit(ingredient.unit).partName)
  );
}

const dayMs = 86_400_000;
const malaysiaDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kuala_Lumpur",
});

export function stockExpiry(
  batch: Pick<Batch, "expiry_date" | "use_by">,
  now: number,
): {
  status: "Available" | "Expiring soon" | "Date unknown" | "Expired";
  deadline: number;
  value: string | null;
  timed: boolean;
} {
  // Raw stock is usable through the whole expiry date in Malaysia.
  const dateEnd = batch.expiry_date
    ? Date.parse(`${batch.expiry_date}T00:00:00+08:00`) + dayMs
    : Infinity;
  const useBy = batch.use_by ? Date.parse(batch.use_by) : Infinity;
  const deadline = Math.min(dateEnd, useBy);
  const timed = useBy <= dateEnd;
  const value = (timed ? batch.use_by : batch.expiry_date) ?? null;
  if (!Number.isFinite(deadline))
    return {
      status: "Date unknown",
      deadline: Infinity,
      value: null,
      timed: false,
    };
  if (deadline <= now) return { status: "Expired", deadline, value, timed };

  // Prepared stock uses the same two-hour warning as Kitchen preparation.
  const soon = timed
    ? deadline - now <= 2 * 60 * 60 * 1000
    : Date.parse(batch.expiry_date!) - Date.parse(malaysiaDay.format(now)) <=
      3 * dayMs;
  return {
    status: soon ? "Expiring soon" : "Available",
    deadline,
    value,
    timed,
  };
}

export function stockExpiryReminder(batch: Batch, now: number) {
  if (batch.quantity <= 0) return null;
  const expiry = stockExpiry(batch, now);
  if (!expiry.value || expiry.status === "Expired") return null;
  const expiryDay = expiry.timed
    ? malaysiaDay.format(Date.parse(expiry.value))
    : expiry.value;
  const daysLeft = Math.round(
    (Date.parse(expiryDay) - Date.parse(malaysiaDay.format(now))) / dayMs,
  );
  if (daysLeft < 0 || daysLeft > 7) return null;
  const phase: 1 | 3 | 7 = daysLeft <= 1 ? 1 : daysLeft <= 3 ? 3 : 7;
  return { phase, daysLeft };
}

export function stockLevelReminders(ingredients: Ingredient[]) {
  return ingredients.flatMap((ingredient) => {
    const stock = ingredient.currentStock;
    const limit = lowStockLimit(ingredient.unit, ingredient.minimumStock);
    const severity = stock <= 0 ? "out" : stock <= limit ? "low" : null;
    return severity ? [{ ingredient, stock, limit, severity }] : [];
  });
}
