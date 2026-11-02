import type { Metadata } from "next";
import type { ReactNode } from "react";
import { CustomerProvider } from "@/components/customer/store";
import { CustomerShell } from "@/components/customer/shell";
import "./customer.css";

export const metadata: Metadata = {
  title: "Order food | KitchenSync",
  description:
    "Browse local restaurants and preview ordering with KitchenSync.",
};

export default function CustomerLayout({ children }: { children: ReactNode }) {
  return (
    <CustomerProvider>
      <CustomerShell>{children}</CustomerShell>
    </CustomerProvider>
  );
}
