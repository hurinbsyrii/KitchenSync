import type { OrderChargeLine } from "./restaurant-charges";

export type OrderInvoice = {
  number: string;
  issuedAt: string;
  orderId: string;
  orderedAt: string;
  currency: "MYR";
  seller: { name: string; registrationNumber: string; address: string };
  buyer: { name: string; email: string; address: string };
  fulfilment: "dine-in" | "pickup" | "delivery";
  tableNumber: string;
  lines: {
    name: string;
    quantity: number;
    priceCents: number;
    originalPriceCents?: number;
    discountPercent?: number;
    discountCents?: number;
  }[];
  subtotalCents: number;
  serviceCents: number;
  deliveryCents: number;
  totalCents: number;
  discountCents?: number;
  charges?: OrderChargeLine[];
};

export function invoiceFilename(invoice: Pick<OrderInvoice, "number">) {
  return `KitchenSync-${invoice.number}.pdf`;
}
