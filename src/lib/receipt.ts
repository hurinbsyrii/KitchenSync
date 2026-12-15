import { z } from "zod";

export const MAX_RECEIPT_BYTES = 8 * 1024 * 1024;
// Leave room for multipart headers under Vercel's request body limit.
export const MAX_CLOUD_RECEIPT_BYTES = 4 * 1024 * 1024;
export const MAX_RECEIPT_ITEMS = 150;
export const RECEIPT_ACCEPT =
  ".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf";
export const RECEIPT_TYPES = ["image/jpeg", "image/png", "application/pdf"];

const text = z.string().max(300).nullable();
const amount = z.number().nonnegative().max(1_000_000_000).nullable();

// Shared contract for receipt extraction and inventory drafts.
export const receiptSchema = z.object({
  receipt_number: text,
  supplier: text,
  purchase_date: z
    .string()
    .nullable()
    .describe("YYYY-MM-DD, or null if ambiguous or unreadable"),
  currency: z
    .string()
    .nullable()
    .describe("ISO 4217 currency code, or null if not identifiable"),
  total_amount: amount,
  items: z
    .array(
      z.object({
        ingredient_name: text,
        quantity: amount,
        unit: text,
        unit_price: amount,
        total_price: amount,
      }),
    )
    .max(MAX_RECEIPT_ITEMS),
});

export type Receipt = z.infer<typeof receiptSchema>;

export function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

export function normalizeUnit(value: string | null) {
  if (!value?.trim()) return null;
  const trimmed = value.trim().replace(/\.$/, "");
  const partMatch = trimmed.match(/^part\s*\(([^()]*)\)$/i);
  if (partMatch) {
    const cleanPart = partMatch[1].replace(/\s+/g, " ").trim();
    return cleanPart ? `part (${cleanPart})` : "part";
  }
  const unit = trimmed.toLowerCase();
  const aliases: Record<string, string> = {
    kilogram: "kg",
    kilograms: "kg",
    kgs: "kg",
    gram: "g",
    grams: "g",
    gm: "g",
    gms: "g",
    l: "l",
    liter: "l",
    liters: "l",
    litre: "l",
    litres: "l",
    ltr: "l",
    ltrs: "l",
    milliliter: "ml",
    milliliters: "ml",
    millilitre: "ml",
    millilitres: "ml",
    pc: "pcs",
    piece: "pcs",
    pieces: "pcs",
    ea: "pcs",
    each: "pcs",
    packs: "pack",
    pkt: "pack",
    parts: "part",
  };
  return aliases[unit] ?? unit;
}

export function normalizeReceipt(input: unknown): Receipt {
  // Fill omitted scalar fields without guessing their values. Wrong types still fail.
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Invalid receipt");
  const source = input as Record<string, unknown>;
  const result = receiptSchema.parse({
    receipt_number: source.receipt_number ?? null,
    supplier: source.supplier ?? null,
    purchase_date: source.purchase_date ?? null,
    currency: source.currency ?? null,
    total_amount: source.total_amount ?? null,
    items: Array.isArray(source.items)
      ? source.items.map((item: unknown) => {
          if (!item || typeof item !== "object" || Array.isArray(item))
            return item;
          const line = item as Record<string, unknown>;
          return Object.fromEntries(
            [
              "ingredient_name",
              "quantity",
              "unit",
              "unit_price",
              "total_price",
            ].map((key) => [key, line[key] ?? null]),
          );
        })
      : source.items,
  });
  const clean = (value: string | null) => value?.trim() || null;
  return {
    ...result,
    receipt_number: clean(result.receipt_number),
    supplier: clean(result.supplier),
    purchase_date:
      result.purchase_date && isValidDate(result.purchase_date)
        ? result.purchase_date
        : null,
    currency:
      result.currency && /^[a-z]{3}$/i.test(result.currency.trim())
        ? result.currency.trim().toUpperCase()
        : null,
    items: result.items.map((item) => ({
      ...item,
      ingredient_name: clean(item.ingredient_name),
      unit: normalizeUnit(item.unit),
    })),
  };
}

export function receiptFileError(
  file: Pick<File, "name" | "type" | "size">,
): string | null {
  if (!file.size) return "This file is empty. Choose a readable receipt.";
  if (file.size > MAX_RECEIPT_BYTES)
    return "Choose a receipt smaller than 8 MB.";
  const extension = file.name.split(".").pop()?.toLowerCase();
  const expected =
    extension === "jpg" || extension === "jpeg"
      ? "image/jpeg"
      : extension === "png"
        ? "image/png"
        : extension === "pdf"
          ? "application/pdf"
          : null;
  if (!expected || expected !== file.type || !RECEIPT_TYPES.includes(file.type))
    return "Use a JPG, JPEG, PNG, or PDF receipt.";
  return null;
}

export function matchesReceiptSignature(bytes: Uint8Array, type: string) {
  const startsWith = (signature: number[]) =>
    signature.every((value, index) => bytes[index] === value);
  if (type === "image/jpeg") return startsWith([0xff, 0xd8, 0xff]);
  if (type === "image/png")
    return startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (type === "application/pdf")
    return startsWith([0x25, 0x50, 0x44, 0x46, 0x2d]);
  return false;
}
