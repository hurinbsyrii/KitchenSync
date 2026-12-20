import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import BrandLogo from "@/components/brand-logo";
import { isSystemAdmin } from "@/lib/backend/server";
import { createClient } from "@/lib/supabase/server";
import AdminSignOut from "./sign-out";

export const metadata: Metadata = { title: "System Admin | KitchenSync" };

export default async function AdminPage() {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) redirect("/login");
  if (!isSystemAdmin(user)) redirect("/");

  return (
    <main className="min-h-screen bg-[#f7f6f0] text-[#243b27]">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#dfe2d8] bg-white px-6 py-5 sm:px-10">
        <BrandLogo tagline="System administration" />
        <AdminSignOut />
      </header>
      <section className="mx-auto max-w-5xl px-6 py-12 sm:py-20">
        <div className="rounded-3xl border border-[#dfe2d8] bg-white p-8 sm:p-12">
          <div className="mb-6 flex size-14 items-center justify-center rounded-2xl bg-[#e1ecdb] text-[#426b47]">
            <ShieldCheck size={29} aria-hidden="true" />
          </div>
          <h1 className="mb-3 text-3xl font-semibold tracking-tight sm:text-4xl">
            System Admin
          </h1>
          <p className="text-base break-all text-[#626c61]">
            You are signed in as {user.email}.
          </p>
        </div>
      </section>
    </main>
  );
}
