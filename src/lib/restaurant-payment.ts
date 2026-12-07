export const checkoutPaymentMethods = ["counter", "fpx", "qr"] as const;
export type CheckoutPaymentMethod = (typeof checkoutPaymentMethods)[number];

export type RestaurantPayment = {
  bankName: string;
  accountName: string;
  accountNumber: string;
  qrImage: string;
};

export type DiningBill = {
  status: "ordering" | "ready" | "paying" | "paid";
  amountDueCents: number;
  unpaidCount: number;
  paymentMethod: CheckoutPaymentMethod | null;
  paymentDetails: RestaurantPayment | null;
};
