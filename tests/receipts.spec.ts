import { expect, test } from "@playwright/test";
import {
  MAX_RECEIPT_BYTES,
  matchesReceiptSignature,
  normalizeReceipt,
  receiptFileError,
} from "../src/lib/receipt";
import {
  blankItem,
  emptyDetails,
  inventoryTotal,
  receiptToDraft,
  summarizeStock,
  validateInventory,
} from "../src/lib/inventory";
import { parseReceiptText } from "../src/lib/receipt-text";
import { guessCurrencyCode, rankCurrencies } from "../src/lib/currencies";
import {
  buildMeasurementUnit,
  formatUnitDisplay,
  isValidMeasurementUnit,
  parseMeasurementUnit,
} from "../src/lib/units";
import { createWorker, PSM } from "tesseract.js";
import path from "node:path";
import { readFileSync } from "node:fs";
import { POST } from "../src/app/api/receipts/scan/route";

// Synthetic fixtures are used only by tests. Recognition runs locally, without APIs.
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+yQAAAAASUVORK5CYII=",
  "base64",
);
test("normalization preserves missing values, prices, and separate receipt lines", () => {
  const receipt = normalizeReceipt({
    currency: "myr",
    purchase_date: "2026-02-30",
    items: [
      {
        ingredient_name: "  Apples  ",
        quantity: 2,
        unit: "Kilograms",
        unit_price: null,
        total_price: 20,
      },
      {
        ingredient_name: "Apples",
        quantity: 1,
        unit: "KG",
        unit_price: 9,
        total_price: 9,
      },
    ],
  });
  expect(receipt.supplier).toBeNull();
  expect(receipt.purchase_date).toBeNull();
  expect(receipt.currency).toBe("MYR");
  expect(receipt.items).toHaveLength(2);
  expect(receipt.items[0]).toEqual({
    ingredient_name: "Apples",
    quantity: 2,
    unit: "kg",
    unit_price: null,
    total_price: 20,
  });
  const draft = receiptToDraft(receipt);
  expect(draft.items[0].unit_price).toBe("");
  expect(draft.items[0].supplier).toBe("");
  expect(draft.items[0].expiry_date).toBe("");
  expect(draft.items[0].id).not.toBe(draft.items[1].id);
});

test("rejects malformed and oversized provider responses without inventing data", () => {
  for (const invalid of [
    null,
    [],
    {},
    { items: "bad" },
    { items: [null] },
    { items: [{ quantity: "ten" }] },
    { items: [{ unit_price: -1 }] },
    { items: Array.from({ length: 151 }, () => ({})) },
  ])
    expect(() => normalizeReceipt(invalid)).toThrow();
  expect(normalizeReceipt({ items: [] }).items).toEqual([]);
});

test("validates actual file format, extension, size, and empty uploads", () => {
  expect(
    receiptFileError({ name: "scan.JPG", type: "image/jpeg", size: 100 }),
  ).toBeNull();
  expect(
    receiptFileError({ name: "scan.png", type: "image/png", size: 0 }),
  ).toContain("empty");
  expect(
    receiptFileError({
      name: "scan.png",
      type: "image/png",
      size: MAX_RECEIPT_BYTES + 1,
    }),
  ).toContain("8 MB");
  expect(
    receiptFileError({ name: "scan.gif", type: "image/gif", size: 100 }),
  ).not.toBeNull();
  expect(
    receiptFileError({ name: "scan.pdf", type: "image/jpeg", size: 100 }),
  ).not.toBeNull();
  expect(matchesReceiptSignature(png, "image/png")).toBe(true);
  expect(
    matchesReceiptSignature(Buffer.from("%PDF-1.7"), "application/pdf"),
  ).toBe(true);
  expect(
    matchesReceiptSignature(new Uint8Array([255, 216, 255]), "image/jpeg"),
  ).toBe(true);
  expect(matchesReceiptSignature(Buffer.from("fake PNG"), "image/png")).toBe(
    false,
  );
});

test("the former cloud endpoint is retired and cannot incur API charges", async () => {
  const response = POST();
  expect(response.status).toBe(410);
  expect((await response.json()).error).toContain("free in your browser");
});

test("parses receipt table rows, explicit metadata and separate repeated ingredients", () => {
  const result = parseReceiptText(`Fresh Test Supplies
Receipt No: TEST-101
Date: 2026-10-28
Currency: MYR
Item Qty Unit Price Amount
Chicken 10 kg 12.00 120.00
Rice 20 kg 2.80 56.00
Oil 5 litre 9.00 45.00
Rice 1 kg 2.80 2.80
Subtotal 223.80
SST 6.00
Discount 3.00
Grand Total MYR 226.80
Cash 250.00
Change 23.20`);
  expect(result.receipt).toMatchObject({
    supplier: "Fresh Test Supplies",
    receipt_number: "TEST-101",
    purchase_date: "2026-10-28",
    currency: "MYR",
    total_amount: 226.8,
  });
  expect(result.receipt.items).toHaveLength(4);
  expect(result.receipt.items[0]).toEqual({
    ingredient_name: "Chicken",
    quantity: 10,
    unit: "kg",
    unit_price: 12,
    total_price: 120,
  });
  expect(result.receipt.items[3].ingredient_name).toBe("Rice");
});

test("keeps unknown quantity and unit price blank rather than deriving them from totals", () => {
  const { receipt } = parseReceiptText(
    "TEST STORE\nDate: 03/04/2026\nFlour 6.00\nRice 2 kg 12.00\nMilk 2 x 4.50 9.00\nTotal 27.00",
  );
  expect(receipt.purchase_date).toBeNull();
  expect(receipt.currency).toBeNull();
  expect(receipt.items[0]).toMatchObject({
    ingredient_name: "Flour",
    quantity: null,
    unit: null,
    unit_price: null,
    total_price: 6,
  });
  expect(receipt.items[1]).toMatchObject({
    ingredient_name: "Rice",
    quantity: 2,
    unit: "kg",
    unit_price: null,
    total_price: 12,
  });
  expect(receipt.items[2]).toMatchObject({
    ingredient_name: "Milk",
    quantity: 2,
    unit: null,
    unit_price: 4.5,
    total_price: 9,
  });
});

test("supports labeled receipts, multiline rows, safe dates and empty recognition", () => {
  const { receipt } = parseReceiptText(`Supplier: Local Test Supplier
Receipt: LOCAL-100
Date: 28/10/2026
Currency: RM
Ingredient: Flour
Quantity: 2 kg
Unit price: RM 3.00
Line total: RM 6.00
Ingredient: Rice
Quantity: 3 kg
Unit price: RM 4.00
Line total: RM 12.00
TOTAL: RM 18.00`);
  expect(receipt.items).toHaveLength(2);
  expect(receipt.items[0]).toEqual({
    ingredient_name: "Flour",
    quantity: 2,
    unit: "kg",
    unit_price: 3,
    total_price: 6,
  });
  expect(receipt.purchase_date).toBe("2026-10-28");
  expect(receipt.total_amount).toBe(18);
  expect(
    parseReceiptText("Store\nMilk\n2 x 4.50 9.00").receipt.items[0]
      .ingredient_name,
  ).toBe("Milk");
  expect(
    parseReceiptText("Store\nThank you for visiting").receipt.items,
  ).toEqual([]);
  expect(() => parseReceiptText("  ")).toThrow("No readable text");
});

test("real local OCR reads a printed receipt image without calling an AI service", async () => {
  test.setTimeout(60000);
  const worker = await createWorker("eng", 1, {
    langPath: path.resolve("public/receipt-ocr/lang"),
    cacheMethod: "none",
    gzip: true,
  });
  try {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
      preserve_interword_spaces: "1",
      user_defined_dpi: "200",
    });
    const result = await worker.recognize(
      path.resolve("tests/fixtures/receipt.png"),
      { rotateAuto: true },
    );
    expect(result.data.text).toMatch(/Flour/i);
    const parsed = parseReceiptText(result.data.text);
    expect(parsed.receipt.items).toHaveLength(2);
    expect(parsed.receipt.items[0]).toMatchObject({
      ingredient_name: "Flour",
      quantity: 2,
      unit: "kg",
      unit_price: 3,
      total_price: 6,
    });
    expect(parsed.receipt.total_amount).toBe(18);
  } finally {
    await worker.terminate();
  }
});

test("PDF.js reads an actual receipt PDF locally and its text populates ingredients", async () => {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: new Uint8Array(readFileSync("tests/fixtures/receipt.pdf")),
    useSystemFonts: true,
  });
  try {
    const pdf = await task.promise;
    expect(pdf.numPages).toBe(1);
    const page = await pdf.getPage(1);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .filter(Boolean)
      .join("\n");
    const { receipt } = parseReceiptText(text);
    expect(receipt.receipt_number).toBe("PDF-101");
    expect(receipt.items).toHaveLength(2);
    expect(receipt.items[0]).toMatchObject({
      ingredient_name: "Flour",
      quantity: 2,
      unit: "kg",
      unit_price: 3,
      total_price: 6,
    });
    expect(receipt.total_amount).toBe(18);
  } finally {
    await task.destroy();
  }
});

test("review requires ingredient details, positive quantities, valid dates and prices", () => {
  const item = {
    ...blankItem(),
    ingredient_name: "Apples",
    quantity: "2",
    unit: "kg",
    unit_price: "0",
    supplier: "Orchard",
    received_date: "2026-01-01",
    expiry_date: "2026-01-04",
  };
  const details = {
    ...emptyDetails,
    currency: "MYR",
    purchase_date: "2026-01-01",
  };
  expect(validateInventory(details, [item])).toEqual({});
  expect(
    validateInventory(details, [
      { ...item, quantity: "0", unit_price: "", expiry_date: "2025-12-31" },
    ]),
  ).toMatchObject({
    [`${item.id}.quantity`]: expect.any(String),
    [`${item.id}.unit_price`]: expect.any(String),
    [`${item.id}.expiry_date`]: expect.any(String),
  });
  expect(
    validateInventory(
      { ...details, purchase_date: "2026-02-30", currency: "" },
      [item],
    ),
  ).toHaveProperty("currency");
  expect(
    validateInventory({ ...details, purchase_date: "2026-01-02" }, [item])[
      `${item.id}.received_date`
    ],
  ).toBeTruthy();
  expect(validateInventory(details, [])).toHaveProperty("items");
});

test("stock aggregates only compatible names, units, and suppliers from confirmed transactions", () => {
  const item = {
    ...blankItem(),
    ingredient_name: "Apples",
    quantity: "2",
    unit: "kg",
    unit_price: "4",
    supplier: "Orchard",
  };
  const transaction = {
    id: "t1",
    confirmed_at: "2026-01-01",
    receipt: emptyDetails,
    notes: "",
    items: [
      item,
      { ...item, id: "b", quantity: "3" },
      { ...item, id: "c", unit: "g", quantity: "500" },
      { ...item, id: "d", supplier: "Other" },
    ],
  };
  expect(inventoryTotal(transaction.items)).toBe(2028);
  const stock = summarizeStock([transaction]);
  expect(stock).toHaveLength(3);
  expect(stock[0].quantity).toBe(5);
  expect(stock[1].quantity).toBe(500);
});

test("currency dropdown guesses 3-letter codes and ranks best match as top pick", () => {
  expect(rankCurrencies("MYR")[0]?.code).toBe("MYR");
  expect(rankCurrencies("mry")[0]?.code).toBe("MYR");
  expect(rankCurrencies("myt")[0]?.code).toBe("MYR");
  expect(rankCurrencies("rm")[0]?.code).toBe("MYR");
  expect(guessCurrencyCode("usf")).toBe("USD");
  expect(guessCurrencyCode("sgf")).toBe("SGD");
  expect(guessCurrencyCode("eur")).toBe("EUR");
});

test("predefined units support part sub-labels like part (drumstick)", () => {
  expect(buildMeasurementUnit("part", "drumstick")).toBe("part (drumstick)");
  expect(parseMeasurementUnit("part (drumstick)")).toEqual({
    baseUnit: "part",
    partName: "drumstick",
  });
  expect(formatUnitDisplay("part (drumstick)")).toBe("part (drumstick)");
  expect(formatUnitDisplay("litre")).toBe("l");
  expect(isValidMeasurementUnit("part (drumstick)")).toBe(true);
  expect(isValidMeasurementUnit("l")).toBe(true);
  expect(isValidMeasurementUnit("part")).toBe(false);
});
