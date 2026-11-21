export const PREDEFINED_UNITS = [
  "kg",
  "g",
  "ml",
  "l",
  "pcs",
  "pack",
  "part",
] as const;

export type PredefinedUnit = (typeof PREDEFINED_UNITS)[number];

const PART_PATTERN = /^part\s*\(([^()]*)\)$/i;

export function parseMeasurementUnit(raw: string | null | undefined): {
  baseUnit: PredefinedUnit | "";
  partName: string;
} {
  if (!raw?.trim()) return { baseUnit: "", partName: "" };
  const trimmed = raw.trim();
  const partMatch = trimmed.match(PART_PATTERN);
  if (partMatch) {
    return { baseUnit: "part", partName: partMatch[1].trim() };
  }
  const lower = trimmed.toLowerCase();
  if (lower === "part" || lower === "parts") {
    return { baseUnit: "part", partName: "" };
  }
  if (
    lower === "l" ||
    lower === "litre" ||
    lower === "litres" ||
    lower === "liter" ||
    lower === "liters" ||
    lower === "ltr" ||
    lower === "ltrs"
  ) {
    return { baseUnit: "l", partName: "" };
  }
  if ((PREDEFINED_UNITS as readonly string[]).includes(lower)) {
    return { baseUnit: lower as PredefinedUnit, partName: "" };
  }
  return { baseUnit: "", partName: "" };
}

export function buildMeasurementUnit(baseUnit: string, partName = ""): string {
  const cleanBase = baseUnit.trim().toLowerCase();
  if (cleanBase === "part") {
    const cleanPart = partName.replace(/[()]/g, "").replace(/\s+/g, " ").trim();
    return cleanPart ? `part (${cleanPart})` : "part";
  }
  return cleanBase;
}

export function formatUnitDisplay(unit: string | null | undefined): string {
  if (!unit?.trim()) return "";
  const trimmed = unit.trim();
  const partMatch = trimmed.match(PART_PATTERN);
  if (partMatch) {
    const cleanPart = partMatch[1].replace(/\s+/g, " ").trim();
    return cleanPart ? `part (${cleanPart})` : "part";
  }
  const lower = trimmed.toLowerCase();
  if (lower === "litre" || lower === "litres" || lower === "liter") {
    return "l";
  }
  return trimmed;
}

export function isValidMeasurementUnit(
  unit: string | null | undefined,
): boolean {
  if (!unit?.trim()) return false;
  const trimmed = unit.trim();
  if (["kg", "g", "ml", "l", "litre", "pcs", "pack"].includes(trimmed)) {
    return true;
  }
  return /^part \([^()]{1,60}\)$/.test(trimmed);
}

export function unitsMatch(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  return (
    formatUnitDisplay(a).toLowerCase() === formatUnitDisplay(b).toLowerCase()
  );
}
