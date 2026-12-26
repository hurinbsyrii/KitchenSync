import { test, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { generateInvoicePdf } from "../src/lib/backend/invoice-pdf";
import { invoiceFilename, type OrderInvoice } from "../src/lib/invoice";

const invoice: OrderInvoice = {
  number: "INV-20261121-11111111-1111-4111-8111-111111111111",
  issuedAt: "2026-11-20T17:30:00Z",
  orderId: "11111111-1111-4111-8111-111111111111",
  orderedAt: "2026-11-20T17:00:00Z",
  currency: "MYR",
  seller: {
    name: "Dapur Selera",
    registrationNumber: "202601234567",
    address: "12, Jalan Melati\n08000 Sungai Petani, Kedah",
  },
  buyer: { name: "Nur Aisyah", email: "aisyah@example.test", address: "" },
  fulfilment: "dine-in",
  tableNumber: "5",
  lines: [
    { name: "Nasi Ayam", quantity: 2, priceCents: 1250 },
    { name: "Teh Ais", quantity: 2, priceCents: 350 },
  ],
  subtotalCents: 3200,
  serviceCents: 160,
  deliveryCents: 0,
  totalCents: 3360,
};

async function readPdf(bytes: Uint8Array) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  return pdfjs.getDocument({
    data: bytes,
    useSystemFonts: false,
  }).promise;
}

test("invoice PDF preserves totals, customer and Malaysia dates", async ({}, testInfo) => {
  const bytes = await generateInvoicePdf(invoice);
  expect(new TextDecoder().decode(bytes.slice(0, 8))).toBe("%PDF-1.7");
  expect(invoiceFilename(invoice)).toBe(`KitchenSync-${invoice.number}.pdf`);
  await writeFile(testInfo.outputPath("invoice.pdf"), bytes);
  const pdf = await readPdf(bytes);
  expect(pdf.numPages).toBe(1);
  const page = await pdf.getPage(1);
  const content = await page.getTextContent();
  const text = content.items
    .map((item) => ("str" in item ? item.str : ""))
    .join(" ");
  for (const value of [
    invoice.number,
    invoice.orderId,
    "Nur Aisyah",
    "Dapur Selera",
    "202601234567",
    "Nasi Ayam",
    "25.00",
    "7.00",
    "32.00",
    "1.60",
    "33.60",
    "21 Nov 2026",
    "MYT",
  ])
    expect(text).toContain(value);
  expect(text).not.toContain("Paid");
  expect(text).not.toContain("Promo discount");
  expect(text).not.toContain("Original RM");
  await render(page, testInfo.outputPath("invoice.png"));
  await pdf.cleanup();
});

test("discounted invoice PDF shows original price, promo discount and savings", async ({}, testInfo) => {
  const bytes = await generateInvoicePdf({
    ...invoice,
    lines: [
      {
        name: "Nasi Ayam",
        quantity: 2,
        priceCents: 800,
        originalPriceCents: 1000,
        discountPercent: 20,
        discountCents: 400,
      },
    ],
    subtotalCents: 1600,
    serviceCents: 80,
    totalCents: 1680,
    discountCents: 400,
  });
  await writeFile(testInfo.outputPath("discounted-invoice.pdf"), bytes);
  const pdf = await readPdf(bytes);
  const page = await pdf.getPage(1);
  const content = await page.getTextContent();
  const text = content.items
    .map((item) => ("str" in item ? item.str : ""))
    .join(" ");
  for (const value of [
    "Nasi Ayam",
    "Original RM10.00 each | 20% off | Save RM4.00",
    "Subtotal before discount",
    "20.00",
    "Promo discount",
    "-4.00",
    "Subtotal after discount",
    "16.00",
    "0.80",
    "16.80",
  ])
    expect(text).toContain(value);
  await render(page, testInfo.outputPath("discounted-invoice.png"));
  await pdf.cleanup();
});

async function render(
  page: Awaited<ReturnType<Awaited<ReturnType<typeof readPdf>>["getPage"]>>,
  filename: string,
) {
  const { createCanvas } = await import("@napi-rs/canvas");
  const viewport = page.getViewport({ scale: 1.5 });
  const canvas = createCanvas(
    Math.ceil(viewport.width),
    Math.ceil(viewport.height),
  );
  await page.render({
    canvas: canvas as never,
    canvasContext: canvas.getContext("2d") as never,
    viewport,
  }).promise;
  await writeFile(filename, canvas.toBuffer("image/png"));
}

test("long invoices wrap text and repeat table headings across pages", async ({}, testInfo) => {
  const lines = Array.from({ length: 50 }, (_, index) => ({
    name: `${index + 1}. Hidangan istimewa café - ${"a very long menu description ".repeat(8)}${index === 49 ? "FINAL ITEM" : ""}`,
    quantity: 99,
    priceCents: 123456,
  }));
  const subtotal = lines.reduce(
    (sum, line) => sum + line.quantity * line.priceCents,
    0,
  );
  const bytes = await generateInvoicePdf({
    ...invoice,
    seller: { ...invoice.seller, address: "Long address ".repeat(70) },
    lines,
    subtotalCents: subtotal,
    serviceCents: 0,
    totalCents: subtotal,
  });
  await writeFile(testInfo.outputPath("long-invoice.pdf"), bytes);
  const pdf = await readPdf(bytes);
  expect(pdf.numPages).toBeGreaterThan(2);
  const texts: string[] = [];
  for (let index = 1; index <= pdf.numPages; index++) {
    const page = await pdf.getPage(index);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ");
    texts.push(text);
    if (text.includes("Hidangan") || text.includes("FINAL ITEM"))
      expect(text).toContain("UNIT (RM)");
    for (const item of content.items) {
      if ("str" in item && item.str.trim()) {
        expect(item.transform[4]).toBeGreaterThanOrEqual(41);
        expect(item.transform[4] + item.width).toBeLessThanOrEqual(555);
        expect(item.transform[5]).toBeGreaterThanOrEqual(34);
      }
    }
    if (index === 1 || index === pdf.numPages)
      await render(page, testInfo.outputPath(`long-invoice-${index}.png`));
  }
  expect(texts.join(" ")).toContain("FINAL ITEM");
  expect(texts.at(-1)).toContain("TOTAL (RM)");
  await pdf.cleanup();
});
