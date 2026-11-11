import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { CustomerProvider } from "@/components/customer/store-runtime";
import { CustomerShell } from "@/components/customer/shell";
import "./customer.css";
import "./foodie.css";

export const metadata: Metadata = {
  title: "Order food | KitchenSync",
  description: "Scan your table QR code to view the restaurant menu and order.",
};

export default function CustomerLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<p role="status">Loading KitchenSync…</p>}>
      <CustomerProvider>
        <CustomerShell>{children}</CustomerShell>
      </CustomerProvider>
    </Suspense>
  );
}
