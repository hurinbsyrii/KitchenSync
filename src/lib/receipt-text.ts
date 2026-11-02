import {
  MAX_RECEIPT_ITEMS,
  isValidDate,
  normalizeReceipt,
  normalizeUnit,
  type Receipt,
} from "./receipt";

export type ParsedReceiptText = { receipt: Receipt; warnings: string[] };
const unitPattern =
  "(?:kilograms?|kgs?|grams?|gms?|g|litres?|liters?|ltr?s?|l|millilitres?|milliliters?|ml|pieces?|pcs?|packs?|pkt|each|ea|bottles?|bags?|boxes?)";
const numeric = "\\d+(?:[.,]\\d+)*";
const price =
  "(?:MYR|RM|USD|EUR|GBP|SGD|\\$|€|£)?\\s*(\\d[\\d,]*[.,]\\d{2}|\\d+)";
const excluded =
  /^(?:sub[ -]?total|grand\s+total|total(?:\s|:|$)|amount\s+(?:due|paid|payable)|line\s+total|tax\b|sst\b|gst\b|vat\b|discount\b|round(?:ing|\s*off)\b|service\s+charge|cash\b|change\b|payment\b|paid\b|tender\b|balance\b|visa\b|mastercard\b|card\b|receipt\b|invoice\b|bill\b|resit\b|date\b|time\b|tel\b|phone\b|fax\b|address\b|member\b|cashier\b|thank\b|please\b|visit\b|page\b|currency\b|supplier\b|merchant\b|company\b|jumlah\b)/i;
const headings =
  /(?:description|ingredient|item|product|barang).*(?:qty|quantity|unit|price|amount|total|kuantiti|harga)/i;

function number(value: string | undefined) {
  if (!value) return null;
  let cleaned = value.replace(/\s/g, "");
  // Treat a final comma followed by two digits as a decimal separator.
  if (/^\d+,\d{2}$/.test(cleaned)) cleaned = cleaned.replace(",", ".");
  else cleaned = cleaned.replace(/,/g, "");
  const result = Number(cleaned);
  return Number.isFinite(result) && result >= 0 && result <= 1_000_000_000
    ? result
    : null;
}

function purchaseDate(text: string) {
  const iso = text.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso) {
    const value = `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
    return isValidDate(value) ? value : null;
  }
  const named = text.match(
    /\b(\d{1,2})[\s/-]+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[\s,/-]+(20\d{2})\b/i,
  );
  if (named) {
    const months = [
      "jan",
      "feb",
      "mar",
      "apr",
      "may",
      "jun",
      "jul",
      "aug",
      "sep",
      "oct",
      "nov",
      "dec",
    ];
    const value = `${named[3]}-${String(months.indexOf(named[2].slice(0, 3).toLowerCase()) + 1).padStart(2, "0")}-${named[1].padStart(2, "0")}`;
    return isValidDate(value) ? value : null;
  }
  const numericDate = text.match(/\b(\d{1,2})[/.\-](\d{1,2})[/.\-](20\d{2})\b/);
  if (!numericDate) return null;
  const first = Number(numericDate[1]),
    second = Number(numericDate[2]);
  // Avoid guessing between day/month and month/day for ambiguous numeric dates.
  if (first <= 12 && second <= 12 && first !== second) return null;
  const day = first > 12 || first === second ? first : second;
  const month = first > 12 || first === second ? second : first;
  const value = `${numericDate[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isValidDate(value) ? value : null;
}

function lineItem(line: string): Receipt["items"][number] | null {
  if (
    excluded.test(line) ||
    headings.test(line) ||
    /^(?:unit\s+price|quantity|qty|unit)\b/i.test(line) ||
    !/[a-z]{2}/i.test(line)
  )
    return null;
  const suffix = line.match(
    new RegExp(
      `^(.+?)\\s+(${numeric})\\s*(${unitPattern})\\b\\s*(?:[@x×]\\s*)?${price}(?:\\s*(?:=|\\|)?\\s+${price})?\\s*$`,
      "i",
    ),
  );
  if (suffix)
    return {
      ingredient_name: suffix[1].trim(),
      quantity: number(suffix[2]),
      unit: normalizeUnit(suffix[3]),
      unit_price: suffix[5] === undefined ? null : number(suffix[4]),
      total_price: number(suffix[5] ?? suffix[4]),
    };
  const quantityPrice = line.match(
    new RegExp(
      `^(.+?)\\s+(${numeric})\\s*(?:[x×@]\\s*|\\s+)${price}\\s+(?:=\\s*)?${price}\\s*$`,
      "i",
    ),
  );
  if (quantityPrice)
    return {
      ingredient_name: quantityPrice[1].trim(),
      quantity: number(quantityPrice[2]),
      unit: null,
      unit_price: number(quantityPrice[3]),
      total_price: number(quantityPrice[4]),
    };
  const totalOnly = line.match(
    /^(.+?\S)\s+(?:(?:MYR|RM|USD|EUR|GBP|SGD|[$€£])\s*)?(\d[\d,]*[.,]\d{2})\s*$/i,
  );
  if (totalOnly && /[a-z]/i.test(totalOnly[1]))
    return {
      ingredient_name: totalOnly[1].trim(),
      quantity: null,
      unit: null,
      unit_price: null,
      total_price: number(totalOnly[2]),
    };
  return null;
}

export function parseReceiptText(text: string): ParsedReceiptText {
  const lines = text
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.replace(/[|\t]/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (!lines.length)
    throw new Error(
      "No readable text was found. Try a clearer photo or enter ingredients manually.",
    );
  const warnings = [
    "OCR suggestions need checking against the receipt. Blank fields were not readable or could not be identified safely.",
  ];
  const supplierLabel = lines
    .map((line) => line.match(/^(?:supplier|merchant|company)\s*:\s*(.+)$/i))
    .find(Boolean);
  const first = lines[0];
  const supplier =
    supplierLabel?.[1]?.slice(0, 300) ??
    (!excluded.test(first) &&
    !headings.test(first) &&
    /[a-z]{3}/i.test(first) &&
    !/\d[.,]\d{2}\s*$/.test(first) &&
    first.length < 120
      ? first
      : null);
  const receiptNumber =
    text.match(
      /(?:receipt|invoice|bill|resit)\s*(?:no\.?|number|id|#)?\s*[:#-]?\s*([a-z0-9][a-z0-9./-]*\d[a-z0-9./-]*)/i,
    )?.[1] ?? null;
  const currencies = new Set<string>();
  for (const match of text.matchAll(/\b(MYR|RM|USD|EUR|GBP|SGD)\b/gi))
    currencies.add(
      match[1].toUpperCase() === "RM" ? "MYR" : match[1].toUpperCase(),
    );
  const currency = currencies.size === 1 ? [...currencies][0] : null;
  let total: number | null = null;
  const items: Receipt["items"] = [];
  let current: Receipt["items"][number] | null = null;
  let previousName = "";
  const flush = () => {
    if (current) items.push(current);
    current = null;
  };
  for (const line of lines) {
    const grandTotal = line.match(
      new RegExp(
        `^(?:grand\\s+total|total\\s*(?:amount|due|payable)?|amount\\s+due|jumlah\\s*(?:besar|bayaran)?)\\s*:?\\s*${price}\\s*$`,
        "i",
      ),
    );
    if (grandTotal) {
      total = number(grandTotal[1]);
      previousName = "";
      continue;
    }
    const labeledName = line.match(
      /^(?:ingredient|item|product|description)\s*:\s*(.+)$/i,
    );
    if (labeledName) {
      flush();
      current = {
        ingredient_name: labeledName[1].slice(0, 300),
        quantity: null,
        unit: null,
        unit_price: null,
        total_price: null,
      };
      previousName = "";
      continue;
    }
    if (current) {
      const qty = line.match(
        new RegExp(
          `^(?:quantity|qty)\\s*:?\\s*(${numeric})(?:\\s*(${unitPattern}))?\\s*$`,
          "i",
        ),
      );
      if (qty) {
        current.quantity = number(qty[1]);
        current.unit = normalizeUnit(qty[2] ?? null);
        continue;
      }
      const unit = line.match(
        new RegExp(`^unit\\s*:\\s*(${unitPattern})\\s*$`, "i"),
      );
      if (unit) {
        current.unit = normalizeUnit(unit[1]);
        continue;
      }
      const unitPrice = line.match(
        new RegExp(
          `^(?:unit\\s+price|price\\s+per\\s+unit)\\s*:?\\s*${price}\\s*$`,
          "i",
        ),
      );
      if (unitPrice) {
        current.unit_price = number(unitPrice[1]);
        continue;
      }
      const lineTotal = line.match(
        new RegExp(
          `^(?:line\\s+total|item\\s+total|amount)\\s*:?\\s*${price}\\s*$`,
          "i",
        ),
      );
      if (lineTotal) {
        current.total_price = number(lineTotal[1]);
        continue;
      }
    }
    const direct = lineItem(line);
    const continuation =
      !direct && previousName && /^\d/.test(line)
        ? lineItem(`${previousName} ${line}`)
        : null;
    if (direct || continuation) {
      flush();
      items.push((direct ?? continuation)!);
      previousName = "";
    } else
      previousName =
        !excluded.test(line) &&
        !headings.test(line) &&
        /[a-z]{2}/i.test(line) &&
        !/\d{3,}/.test(line)
          ? line
          : "";
  }
  flush();
  if (items.length > MAX_RECEIPT_ITEMS)
    throw new Error(
      `This receipt has more than ${MAX_RECEIPT_ITEMS} detected items. Split it into smaller receipts.`,
    );
  const date = purchaseDate(text);
  if (!date)
    warnings.push(
      "Check the purchase date; missing or ambiguous dates are left blank.",
    );
  if (!items.length)
    warnings.push(
      "No ingredient rows were identified. Use the recognized text below to add them manually.",
    );
  const receipt = normalizeReceipt({
    receipt_number: receiptNumber,
    supplier,
    purchase_date: date,
    currency,
    total_amount: total,
    items,
  });
  return { receipt, warnings };
}
