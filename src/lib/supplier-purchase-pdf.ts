import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import type { Company, Supplier } from "@/lib/backend/types";
import {
  formatQuantity,
  type SupplierPurchaseItem,
} from "@/lib/purchase-recommendations";

const ink = rgb(0.12, 0.17, 0.22);
const muted = rgb(0.39, 0.44, 0.48);
const green = rgb(0.1, 0.38, 0.3);
const pale = rgb(0.94, 0.97, 0.95);

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;

export type SupplierPurchasePdfInput = {
  company: Pick<Company, "name" | "registration_number" | "address">;
  supplier: Pick<
    Supplier,
    "name" | "contactPerson" | "phone" | "email" | "address"
  > | null;
  items: SupplierPurchaseItem[];
  planningDays: number;
  currency: string;
  generatedAt: Date;
};

function clean(value: string | null | undefined) {
  return (value ?? "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ")
    .replace(/[^\t\n\r\x20-\x7E\xA0-\xFF]/g, "");
}

function formatAmount(value: number) {
  return value.toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatMoney(value: number, currency: string) {
  return `${currency} ${formatAmount(value)}`;
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(value);
}

function referenceNumber(value: Date, planningDays: number) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(value);
  const part = (type: string) =>
    parts.find((entry) => entry.type === type)?.value ?? "00";
  return `SUP-${part("year")}${part("month")}${part("day")}-${part("hour")}${part("minute")}-${planningDays}D`;
}

export async function generateSupplierPurchasePdf({
  company,
  supplier,
  items,
  planningDays,
  currency,
  generatedAt,
}: SupplierPurchasePdfInput) {
  const reference = referenceNumber(generatedAt, planningDays);
  const pdf = await PDFDocument.create();
  pdf.setTitle(
    `Supplier purchase list - ${clean(supplier?.name) || "Supplier"}`,
  );
  pdf.setAuthor(clean(company.name) || "KitchenSync");
  pdf.setCreator("KitchenSync");
  pdf.setCreationDate(generatedAt);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  let page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = 790;

  function wrap(value: string, maxWidth: number, size: number, font: PDFFont) {
    const lines: string[] = [];
    for (const paragraph of clean(value).split(/\r?\n/)) {
      let line = "";
      for (const word of paragraph.split(/\s+/)) {
        if (!word) continue;
        const candidate = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
          line = candidate;
          continue;
        }
        if (line) lines.push(line);
        line = "";
        for (const character of word) {
          if (
            line &&
            font.widthOfTextAtSize(line + character, size) > maxWidth
          ) {
            lines.push(line);
            line = "";
          }
          line += character;
        }
      }
      lines.push(line);
    }
    return lines;
  }

  function text(
    value: string,
    x: number,
    top: number,
    {
      size = 10,
      color = ink,
      font = regular,
    }: { size?: number; color?: ReturnType<typeof rgb>; font?: PDFFont } = {},
  ) {
    const cleaned = clean(value);
    if (!cleaned) return;
    page.drawText(cleaned, { x, y: top, size, font, color });
  }

  function right(
    value: string,
    x: number,
    top: number,
    {
      size = 10,
      color = ink,
      font = regular,
    }: { size?: number; color?: ReturnType<typeof rgb>; font?: PDFFont } = {},
  ) {
    const width = font.widthOfTextAtSize(clean(value), size);
    text(value, x - width, top, { size, color, font });
  }

  function paragraph(
    value: string,
    x: number,
    maxWidth: number,
    {
      size = 10,
      color = ink,
      font = regular,
      lineHeight = size + 6,
    }: {
      size?: number;
      color?: ReturnType<typeof rgb>;
      font?: PDFFont;
      lineHeight?: number;
    } = {},
  ) {
    for (const line of wrap(value, maxWidth, size, font)) {
      ensure(lineHeight);
      text(line, x, y, { size, color, font });
      y -= lineHeight;
    }
  }

  function newPage() {
    page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    y = 790;
    text("KitchenSync / Supplier purchase list", 42, y, {
      size: 12,
      color: green,
      font: bold,
    });
    y -= 20;
    text(reference, 42, y, { size: 8, color: muted });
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
    text("ITEM", 52, y, { size: 9, color: green, font: bold });
    right("QTY", 335, y, { size: 9, color: ink, font: bold });
    right(`UNIT (${currency})`, 445, y, {
      size: 9,
      color: ink,
      font: bold,
    });
    right(`AMOUNT (${currency})`, 543, y, {
      size: 9,
      color: ink,
      font: bold,
    });
    y -= 36;
  }

  // Invoice-style header: brand on the left, document title on the right.
  text("KitchenSync", 42, y, { size: 14, color: green, font: bold });
  right("PURCHASE LIST", 553, y, { size: 21, color: ink, font: regular });
  y -= 38;
  paragraph(reference, 42, 511, { size: 10, lineHeight: 16 });
  paragraph(`Generated: ${formatDate(generatedAt)} (MYT)`, 42, 511, {
    size: 10,
    lineHeight: 16,
  });
  paragraph(`Plan: ${planningDays}-day purchase plan`, 42, 511, {
    size: 10,
    lineHeight: 16,
  });
  y -= 16;

  text("FROM", 42, y, { size: 9, color: green, font: bold });
  y -= 20;
  paragraph(company.name || "KitchenSync", 42, 511, {
    size: 13,
    lineHeight: 17,
  });
  if (company.registration_number)
    paragraph(`Registration no.: ${company.registration_number}`, 42, 511, {
      size: 10,
      lineHeight: 16,
    });
  if (company.address)
    paragraph(company.address, 42, 511, { size: 10, lineHeight: 16 });
  y -= 16;

  ensure(120);
  text("SUPPLIER", 42, y, { size: 9, color: green, font: bold });
  y -= 20;
  paragraph(supplier?.name || "No supplier assigned", 42, 511, {
    size: 12,
    lineHeight: 16,
  });
  if (supplier?.contactPerson)
    paragraph(`Contact person: ${supplier.contactPerson}`, 42, 511, {
      size: 10,
      lineHeight: 16,
    });
  if (supplier?.phone)
    paragraph(`Phone: ${supplier.phone}`, 42, 511, {
      size: 10,
      lineHeight: 16,
    });
  if (supplier?.email)
    paragraph(`Email: ${supplier.email}`, 42, 511, {
      size: 10,
      lineHeight: 16,
    });
  if (supplier?.address)
    paragraph(supplier.address, 42, 511, { size: 10, lineHeight: 16 });
  paragraph(
    `${planningDays}-day plan | ${items.length} ${items.length === 1 ? "item" : "items"} to buy`,
    42,
    511,
    { size: 10, lineHeight: 16 },
  );
  y -= 24;

  ensure(70);
  tableHeader();
  for (const item of items) {
    const nameLines = wrap(item.ingredientName, 215, 10, regular);
    for (let index = 0; index < nameLines.length; index += 1) {
      ensure(24, true);
      text(nameLines[index], 52, y);
      if (index === 0) {
        right(`${formatQuantity(item.quantity)} ${item.unit}`.trim(), 335, y);
        right(
          item.unitPrice === null ? "-" : formatAmount(item.unitPrice),
          445,
          y,
          { color: item.unitPrice === null ? muted : ink },
        );
        right(
          item.estimatedCost === null ? "-" : formatAmount(item.estimatedCost),
          543,
          y,
          { color: item.estimatedCost === null ? muted : ink },
        );
      }
      y -= 16;
    }
    y -= 12;
  }

  const pricedItems = items.filter((item) => item.estimatedCost !== null);
  const totalEstimatedCost = pricedItems.reduce(
    (sum, item) => sum + (item.estimatedCost ?? 0),
    0,
  );
  const missingPriceCount = items.length - pricedItems.length;
  ensure(130);
  y -= 6;
  text("Items to buy", 330, y, { size: 10, color: ink });
  right(String(items.length), 543, y, { size: 10, color: ink });
  y -= 23;
  if (pricedItems.length > 0) {
    text("Priced items", 330, y, { size: 10, color: ink });
    right(String(pricedItems.length), 543, y, { size: 10, color: ink });
    y -= 23;
  }
  y -= 8;
  page.drawRectangle({
    x: 320,
    y: y - 14,
    width: 233,
    height: 38,
    color: pale,
  });
  text(`TOTAL (${currency})`, 330, y, {
    size: 11,
    color: green,
    font: bold,
  });
  if (pricedItems.length > 0) {
    right(formatAmount(totalEstimatedCost), 543, y, {
      size: 14,
      color: ink,
      font: bold,
    });
  } else {
    right("-", 543, y, { size: 14, color: muted, font: bold });
  }
  y -= 48;
  if (missingPriceCount > 0) {
    paragraph(
      `${missingPriceCount} ${missingPriceCount === 1 ? "item has" : "items have"} no recent receipt price, so the total covers priced items only.`,
      42,
      511,
      { size: 8, color: muted, lineHeight: 12 },
    );
  }
  paragraph(
    "Please confirm quantities and prices with the supplier before ordering.",
    42,
    511,
    { size: 10, color: ink, lineHeight: 16 },
  );

  const pages = pdf.getPages();
  pages.forEach((pdfPage, index) => {
    page = pdfPage;
    text(
      pricedItems.length > 0
        ? `Supplier purchase list | Currency: ${currency} | Est. ${formatMoney(totalEstimatedCost, currency)}`
        : `Supplier purchase list | Currency: ${currency}`,
      42,
      35,
      { size: 8, color: muted },
    );
    right(`${index + 1} / ${pages.length}`, 553, 35, {
      size: 8,
      color: muted,
    });
  });

  return pdf.save();
}
