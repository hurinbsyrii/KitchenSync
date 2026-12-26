import type { Metadata } from "next";
import { redirect } from "next/navigation";
import SupportFeedbackPage from "@/components/support-feedback-page";
import { isSystemAdmin } from "@/lib/backend/server";
import { createClient } from "@/lib/supabase/server";
import "../employees/new/employee.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Support & Feedback | KitchenSync",
};

export default async function SupportPage() {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) redirect("/login");
  if (isSystemAdmin(user)) redirect("/admin");
  return <SupportFeedbackPage />;
}
