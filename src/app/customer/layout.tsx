import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { CustomerProvider } from "@/components/customer/store-runtime";
import { CustomerShell } from "@/components/customer/shell";
import "./customer.css";

export const metadata: Metadata = {
  title: "Order food | KitchenSync",
  description: "Browse restaurant menus and order with KitchenSync.",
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
