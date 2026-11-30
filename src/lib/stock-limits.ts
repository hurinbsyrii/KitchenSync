import { parseMeasurementUnit, type PredefinedUnit } from "./units";

export const UNIT_LOW_STOCK_LIMITS: Record<PredefinedUnit, number> = {
  kg: 2,
  g: 2_000,
  ml: 2_000,
  l: 2,
  pcs: 10,
  pack: 5,
  part: 10,
};

export function defaultLowStockLimit(unit: string) {
  const { baseUnit } = parseMeasurementUnit(unit);
  return baseUnit ? UNIT_LOW_STOCK_LIMITS[baseUnit] : 0;
}

export function lowStockLimit(unit: string, minimumStock = 0) {
  return Math.max(defaultLowStockLimit(unit), minimumStock);
}
