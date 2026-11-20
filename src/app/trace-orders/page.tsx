import type { Metadata } from "next";
import TraceOrdersPage from "@/components/trace-orders-page";
import { protectPage } from "@/lib/backend/server";
import { redirect } from "next/navigation";

export const metadata: Metadata = {
  title: "Trace Orders | KitchenSync",
};

export default async function TraceOrders() {
  const { membership } = await protectPage();
  if (membership.role !== "employee") redirect("/dashboard");
  return <TraceOrdersPage />;
}
