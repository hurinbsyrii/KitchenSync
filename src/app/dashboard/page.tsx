import { redirect } from "next/navigation";
import type { Metadata } from "next";
import WorkspaceDashboard from "@/components/workspace-dashboard";
import { protectPage } from "@/lib/backend/server";

export const metadata: Metadata = { title: "Dashboard | KitchenSync" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; table?: string; view?: string }>;
}) {
  const { tab, table, view } = await searchParams;
  const { user, membership } = await protectPage(
    tab === "team" || tab === "tables",
  );
  if (tab === "menu") redirect("/menu");
  if (tab === "dining") redirect("/dashboard?tab=orders");
  const initialTable =
    tab === "orders" && typeof table === "string"
      ? table.trim().slice(0, 30)
      : undefined;
  return (
    <WorkspaceDashboard
      key={JSON.stringify([tab, initialTable, view])}
      currentUserId={user.id}
      initialTable={initialTable}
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
