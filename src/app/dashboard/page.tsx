import { redirect } from "next/navigation";
import type { Metadata } from "next";
import WorkspaceDashboard from "@/components/workspace-dashboard";
import { protectPage } from "@/lib/backend/server";

export const metadata: Metadata = { title: "Dashboard | KitchenSync" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    table?: string;
    view?: string;
    order?: string;
    batch?: string;
  }>;
}) {
  const { tab, table, view, order, batch } = await searchParams;
  if (tab === "expiry") {
    redirect(
      typeof batch === "string" && batch.length <= 128
        ? `/inventory?batch=${encodeURIComponent(batch)}`
        : "/inventory",
    );
  }
  const { user } = await protectPage(tab === "team" || tab === "tables");
  if (tab === "menu") redirect("/menu");
  if (tab === "dining") redirect("/dashboard?tab=orders");
  const initialTable =
    tab === "orders" && typeof table === "string"
      ? table.trim().slice(0, 30)
      : undefined;
  const initialOrderId =
    tab === "orders" &&
    view !== "history" &&
    typeof order === "string" &&
    order.length <= 128
      ? order
      : undefined;
  return (
    <WorkspaceDashboard
      key={JSON.stringify([tab, initialTable, view, initialOrderId])}
      currentUserId={user.id}
      initialTable={initialTable}
      initialOrderId={initialOrderId}
      initialOrderView={
        view === "kitchen"
          ? "kitchen"
          : view === "history"
            ? "history"
            : "active"
      }
      initialTab={
        tab === "settings" ||
        tab === "orders" ||
        tab === "tables" ||
        tab === "team"
          ? tab
          : "overview"
      }
    />
  );
}
