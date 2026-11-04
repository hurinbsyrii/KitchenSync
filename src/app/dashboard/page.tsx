import type { Metadata } from "next";
import WorkspaceDashboard from "@/components/workspace-dashboard";
import { protectPage } from "@/lib/backend/server";

export const metadata: Metadata = { title: "Dashboard | KitchenSync" };

export default async function DashboardPage() {
  await protectPage();
  return <WorkspaceDashboard />;
}
