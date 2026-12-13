import { isValidDate, type Receipt } from "./receipt";

export type StockConversion = {
  sourceQuantity: number;
  parts: { partName: string; quantity: number; unitPrice: number }[];
};

export type InventoryItem = {
  id: string;
  ingredient_name: string;
  ingredient_id?: string;
  receipt_item_name?: string;
  quantity: string;
  unit: string;
  unit_price: string;
  total_price: number | null;
  supplier: string;
  received_date: string;
  expiry_date: string;
  conversion?: StockConversion;
};
export type ReceiptDetails = {
  receipt_number: string;
  supplier_id?: string;
  supplier: string;
  purchase_date: string;
  currency: string;
  total_amount: string;
};
export type InventoryErrors = Record<string, string>;
export type InventoryTransaction = {
  id: string;
  confirmed_at: string;
  receipt: ReceiptDetails;
  items: InventoryItem[];
  notes: string;
};

export const emptyDetails: ReceiptDetails = {
  receipt_number: "",
  supplier: "",
  purchase_date: "",
  currency: "MYR",
  total_amount: "",
};

export function localDate() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
  }).format(new Date());
}

export function blankItem(): InventoryItem {
  return {
    id: crypto.randomUUID(),
    ingredient_name: "",
    quantity: "",
    unit: "",
    unit_price: "",
    total_price: null,
    supplier: "",
    received_date: localDate(),
    expiry_date: "",
  };
}

export function receiptToDraft(receipt: Receipt) {
  return {
    details: {
      receipt_number: receipt.receipt_number ?? "",
      supplier: receipt.supplier ?? "",
      purchase_date: receipt.purchase_date ?? "",
      currency: receipt.currency || "MYR",
      total_amount: receipt.total_amount?.toString() ?? "",
    },
    items: receipt.items.map((item) => ({
      ...blankItem(),
      ingredient_name: item.ingredient_name ?? "",
      receipt_item_name: item.ingredient_name ?? undefined,
      quantity: item.quantity?.toString() ?? "",
      unit: item.unit ?? "",
      unit_price: item.unit_price?.toString() ?? "",
      total_price: item.total_price,
      supplier: receipt.supplier ?? "",
    })),
  };
}

export function validNumber(value: string, positive = false) {
  return (
    value.trim() !== "" &&
    Number.isFinite(Number(value)) &&
    Number(value) <= 1_000_000_000 &&
    (positive ? Number(value) > 0 : Number(value) >= 0)
  );
}

export function validateInventory(
  details: ReceiptDetails,
  items: InventoryItem[],
): InventoryErrors {
  const errors: InventoryErrors = {};
  if (!/^[A-Z]{3}$/.test(details.currency))
    errors.currency = "Enter a 3-letter currency code, such as MYR.";
  if (
    details.purchase_date &&
    (!isValidDate(details.purchase_date) || details.purchase_date > localDate())
  )
    errors.purchase_date =
      "Enter a valid purchase date that is not in the future.";
  if (details.total_amount && !validNumber(details.total_amount))
    errors.total_amount = "Enter a valid total of zero or more.";
  if (!items.length) errors.items = "Add at least one ingredient.";
  for (const item of items) {
    for (const field of ["ingredient_name", "unit", "supplier"] as const) {
      if (!item[field].trim())
        errors[`${item.id}.${field}`] = "This field is required.";
    }
    if (item.unit.trim().toLowerCase() === "part")
      errors[`${item.id}.unit`] =
        "Enter the part name (e.g. drumstick, leg, thigh, breast, whole).";
    if (!validNumber(item.quantity, true))
      errors[`${item.id}.quantity`] = "Enter a quantity greater than zero.";
    if (!validNumber(item.unit_price))
      errors[`${item.id}.unit_price`] = "Enter a unit price of zero or more.";
    if (
      !isValidDate(item.received_date) ||
      item.received_date > localDate() ||
      (details.purchase_date && item.received_date < details.purchase_date)
    )
      errors[`${item.id}.received_date`] =
        "Use a received date from purchase through today.";
    if (!isValidDate(item.expiry_date) || item.expiry_date < item.received_date)
      errors[`${item.id}.expiry_date`] =
        "Use an expiry date on or after receipt.";
    if (item.conversion) {
      if (item.conversion.sourceQuantity > Number(item.quantity))
        errors[`${item.id}.conversion`] =
          "The conversion exceeds this line’s received quantity.";
      else if (item.expiry_date < localDate())
        errors[`${item.id}.conversion`] = "Choose stock that has not expired.";
    }
  }
  return errors;
}

export function inventoryTotal(items: InventoryItem[]) {
  return items.reduce(
    (sum, item) =>
      sum +
      (validNumber(item.quantity, true) && validNumber(item.unit_price)
        ? Number(item.quantity) * Number(item.unit_price)
        : 0),
    0,
  );
}

export function summarizeStock(transactions: InventoryTransaction[]) {
  const stock = new Map<
    string,
    { name: string; unit: string; quantity: number; supplier: string }
  >();
  for (const transaction of transactions)
    for (const item of transaction.items) {
      const key = JSON.stringify([
        item.ingredient_name.trim().toLowerCase(),
        item.unit.trim().toLowerCase(),
        item.supplier.trim().toLowerCase(),
      ]);
      const current = stock.get(key);
      stock.set(key, {
        name: item.ingredient_name.trim(),
        unit: item.unit.trim(),
        quantity: (current?.quantity ?? 0) + Number(item.quantity),
        supplier: item.supplier.trim(),
      });
    }
  return [...stock.values()];
}
