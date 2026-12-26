import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont } from "pdf-lib";
import type { OrderInvoice } from "@/lib/invoice";
import {
  formatChargeLabel,
  orderChargeBreakdown,
} from "@/lib/restaurant-charges";

const ink = rgb(0.12, 0.17, 0.22);
const muted = rgb(0.39, 0.44, 0.48);
const green = rgb(0.1, 0.38, 0.3);
const pale = rgb(0.94, 0.97, 0.95);
const money = (cents: number) =>
  (cents / 100).toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const date = (value: string) =>
  new Intl.DateTimeFormat("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));

// Keep licensed fonts in the server deployment; no remote font requests.
const fontBytes = Promise.all(
  ["latin", "latin-ext", "vietnamese", "greek", "cyrillic"].map((subset) =>
    readFile(
      path.join(
        process.cwd(),
        "node_modules/@fontsource/noto-sans/files",
        `noto-sans-${subset}-400-normal.woff`,
      ),
    ),
  ),
);

export async function generateInvoicePdf(invoice: OrderInvoice) {
  const lineDiscountCents = (line: OrderInvoice["lines"][number]) => {
    if (line.discountCents !== undefined)
      return Math.max(0, line.discountCents);
    const originalPrice = line.originalPriceCents ?? line.priceCents;
    return Math.max(originalPrice - line.priceCents, 0) * line.quantity;
  };
  const totalDiscountCents =
    invoice.discountCents ??
    invoice.lines.reduce((sum, line) => sum + lineDiscountCents(line), 0);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`e-Invoice ${invoice.number}`);
  pdf.setAuthor(invoice.seller.name);
  pdf.setCreator("KitchenSync");
  pdf.setCreationDate(new Date(invoice.issuedAt));
  const fonts = await Promise.all(
    (await fontBytes).map((bytes) => pdf.embedFont(bytes, { subset: true })),
  );
  const charsets = fonts.map((font) => new Set(font.getCharacterSet()));
  const runs = (value: string) => {
    const result: { text: string; font: PDFFont }[] = [];
    for (const character of value.replace(/[\x00-\x1f\x7f]/g, " ")) {
      const index = charsets.findIndex((set) =>
        set.has(character.codePointAt(0)!),
      );
      const font = fonts[Math.max(0, index)];
      const text = index < 0 ? "?" : character;
      const previous = result[result.length - 1];
      if (previous?.font === font) previous.text += text;
      else result.push({ text, font });
    }
    return result;
  };
  const width = (value: string, size: number) =>
    runs(value).reduce(
      (sum, run) => sum + run.font.widthOfTextAtSize(run.text, size),
      0,
    );
  const wrap = (value: string, maxWidth: number, size = 10) => {
    const lines: string[] = [];
    for (const paragraph of value.split(/\r?\n/)) {
      let line = "";
      for (const word of paragraph.split(/\s+/)) {
        if (!word) continue;
        if (line && width(`${line} ${word}`, size) <= maxWidth)
          line += ` ${word}`;
        else {
          if (line) lines.push(line);
          line = "";
          for (const character of word) {
            if (line && width(line + character, size) > maxWidth) {
              lines.push(line);
              line = "";
            }
            line += character;
          }
        }
      }
      lines.push(line);
    }
    return lines;
  };
  let page = pdf.addPage([595.28, 841.89]);
  let y = 790;
  function text(value: string, x: number, top: number, size = 10, color = ink) {
    for (const run of runs(value)) {
      page.drawText(run.text, { x, y: top, size, font: run.font, color });
      x += run.font.widthOfTextAtSize(run.text, size);
    }
  }
  function right(value: string, x: number, top: number, size = 10) {
    text(value, x - width(value, size), top, size);
  }
  function paragraph(value: string, x: number, maxWidth: number, size = 10) {
    for (const line of wrap(value, maxWidth, size)) {
      ensure(16);
      text(line, x, y, size);
      y -= 16;
    }
  }
  function newPage() {
    page = pdf.addPage([595.28, 841.89]);
    y = 790;
    text("KitchenSync / e-Invoice", 42, y, 12, green);
    y -= 20;
    text(invoice.number, 42, y, 8, muted);
    y -= 30;
  }
  function ensure(height: number, table = false) {
    if (y - height >= 70) return;
    newPage();
    if (table) tableHeader();
  }
  function tableHeader() {
    page.drawRectangle({
      x: 42,
      y: y - 11,
      width: 511,
      height: 30,
      color: pale,
    });
    text("ITEM", 52, y, 9, green);
    right("QTY", 360, y, 9);
    right("UNIT (RM)", 448, y, 9);
    right("AMOUNT (RM)", 543, y, 9);
    y -= 36;
  }

  text("KitchenSync", 42, y, 14, green);
  right("e-INVOICE", 553, y, 24);
  y -= 38;
  paragraph(invoice.number, 42, 511, 10);
  paragraph(`Issued: ${date(invoice.issuedAt)} (MYT)`, 42, 511);
  paragraph(`Order: ${invoice.orderId}`, 42, 511, 9);
  paragraph(`Ordered: ${date(invoice.orderedAt)} (MYT)`, 42, 511, 9);
  y -= 16;
  text("FROM", 42, y, 9, green);
  y -= 20;
  paragraph(invoice.seller.name, 42, 511, 13);
  paragraph(`Registration no.: ${invoice.seller.registrationNumber}`, 42, 511);
  if (invoice.seller.address) paragraph(invoice.seller.address, 42, 511);
  y -= 16;
  ensure(100);
  text("BILL TO", 42, y, 9, green);
  y -= 20;
  paragraph(invoice.buyer.name || "Guest", 42, 511, 12);
  if (invoice.buyer.email) paragraph(invoice.buyer.email, 42, 511);
  if (invoice.buyer.address) paragraph(invoice.buyer.address, 42, 511);
  paragraph(
    `Order completed | ${invoice.fulfilment === "dine-in" ? "Dine-in" : invoice.fulfilment === "pickup" ? "Pickup" : "Delivery"}${invoice.tableNumber ? ` | Table: ${invoice.tableNumber}` : ""}`,
    42,
    511,
  );
  y -= 24;
  ensure(70);
  tableHeader();
  for (const line of invoice.lines) {
    const name = wrap(line.name, 266);
    // Names can span multiple pages without losing any text or table headings.
    for (let index = 0; index < name.length; index++) {
      ensure(24, true);
      text(name[index], 52, y);
      if (index === 0) {
        right(String(line.quantity), 360, y);
        right(money(line.priceCents), 448, y);
        right(money(line.quantity * line.priceCents), 543, y);
      }
      y -= 16;
    }
    const originalPrice = line.originalPriceCents ?? line.priceCents;
    const discountPercent = line.discountPercent ?? 0;
    const saved = lineDiscountCents(line);
    if (discountPercent > 0 && saved > 0) {
      const detail = wrap(
        `Original RM${money(originalPrice)} each | ${discountPercent}% off | Save RM${money(saved)}`,
        266,
        8,
      );
      for (const row of detail) {
        ensure(24, true);
        text(row, 52, y, 8, muted);
        y -= 14;
      }
    }
    y -= 12;
  }
  const chargeRows: [string, number][] = orderChargeBreakdown(invoice).map(
    (line) => [formatChargeLabel(line), line.cents],
  );
  const subRows: [string, number][] =
    totalDiscountCents > 0
      ? [
          [
            "Subtotal before discount",
            invoice.subtotalCents + totalDiscountCents,
          ],
          ["Promo discount", -totalDiscountCents],
          ["Subtotal after discount", invoice.subtotalCents],
        ]
      : [["Subtotal", invoice.subtotalCents]];
  const summaryRows: [string, number][] = [
    ...subRows,
    ...chargeRows,
    ["Delivery fee", invoice.deliveryCents],
  ];
  ensure(144 + summaryRows.length * 23);
  y -= 10;
  for (const [label, amount] of summaryRows) {
    text(label, 330, y);
    right(money(amount), 543, y);
    y -= 23;
  }
  y -= 12;
  page.drawRectangle({
    x: 320,
    y: y - 14,
    width: 233,
    height: 38,
    color: pale,
  });
  text("TOTAL (RM)", 330, y, 12, green);
  right(money(invoice.totalCents), 543, y, 15);
  y -= 50;
  paragraph("Thank you for dining with us.", 42, 511, 10);
  const pages = pdf.getPages();
  pages.forEach((item, index) => {
    page = item;
    text("Computer-generated invoice | Currency: MYR", 42, 35, 8, muted);
    right(`${index + 1} / ${pages.length}`, 553, 35, 8);
  });
  return pdf.save();
}
