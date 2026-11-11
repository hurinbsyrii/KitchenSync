import { redirect } from "next/navigation";
import type { Metadata } from "next";
import WorkspaceDashboard from "@/components/workspace-dashboard";
import { protectPage } from "@/lib/backend/server";

export const metadata: Metadata = { title: "Dashboard | KitchenSync" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  await protectPage();
  const { tab } = await searchParams;
  if (tab === "menu") redirect("/menu");
  return (
    <WorkspaceDashboard
      key={tab ?? "overview"}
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
