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
  const { user, membership } = await protectPage(
    tab === "team" || tab === "tables",
  );
  if (tab === "menu") redirect("/menu");
  if (tab === "dining") redirect("/dashboard?tab=orders");
  const initialTable =
    tab === "orders" && typeof table === "string"
      ? table.trim().slice(0, 30)
      : undefined;
  const initialOrderId =
    tab === "orders" &&
    view !== "history" &&
    (view !== "kitchen" || membership.role === "employee") &&
    typeof order === "string" &&
    order.length <= 128
      ? order
      : undefined;
  const focusedBatchId =
    tab === "expiry" && typeof batch === "string" && batch.length <= 128
      ? batch
      : undefined;
  return (
    <WorkspaceDashboard
      key={JSON.stringify([
        tab,
        initialTable,
        view,
        initialOrderId,
        focusedBatchId,
      ])}
      currentUserId={user.id}
      initialTable={initialTable}
      initialOrderId={initialOrderId}
      focusedBatchId={focusedBatchId}
      initialOrderView={
        view === "kitchen" && membership.role === "employee"
          ? "kitchen"
          : view === "history"
            ? "history"
            : "active"
      }
      initialTab={
        tab === "settings" ||
        tab === "orders" ||
        tab === "expiry" ||
        tab === "tables" ||
        tab === "team"
          ? tab
          : "overview"
      }
    />
  );
}
