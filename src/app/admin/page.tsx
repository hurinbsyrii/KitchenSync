import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AdminDashboard from "@/components/admin-dashboard";
import { getAdminDashboardData } from "@/lib/backend/admin-dashboard";
import { isSystemAdmin } from "@/lib/backend/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "System Admin | KitchenSync" };

export default async function AdminPage() {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) redirect("/login");
  if (!isSystemAdmin(user)) redirect("/");

  const data = await getAdminDashboardData();
  return (
    <AdminDashboard
      data={data}
      adminEmail={user.email ?? "ksadmin@gmail.com"}
    />
  );
}
