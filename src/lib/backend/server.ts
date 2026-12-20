import "server-only";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";

export class ApiError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export async function account() {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return { db, user: null, membership: null, profile: null };
  const [membership, profile] = await Promise.all([
    db
      .from("company_memberships")
      .select("company_id,role,active")
      .eq("user_id", user.id)
      .maybeSingle(),
    db
      .from("profiles")
      .select("full_name,phone,address")
      .eq("id", user.id)
      .maybeSingle(),
  ]);
  if (membership.error) throw membership.error;
  if (profile.error) throw profile.error;
  return {
    db,
    user,
    membership: membership.data?.active ? membership.data : null,
    profile: profile.data,
  };
}
export function isSystemAdmin(user: User) {
  return user.app_metadata.system_admin === true;
}
export async function requireWorkspace(ownerOnly = false) {
  const result = await account();
  if (!result.user)
    throw new ApiError("Please sign in to your workspace.", 401);
  if (!result.membership || (ownerOnly && result.membership.role !== "owner"))
    throw new ApiError(
      "You do not have permission for this workspace action.",
      403,
    );
  return { ...result, user: result.user, membership: result.membership };
}
export async function protectPage(ownerOnly = false) {
  const { user, membership } = await account();
  if (!user) redirect("/login");
  if (isSystemAdmin(user)) redirect("/admin");
  if (!membership) redirect("/onboarding");
  if (ownerOnly && membership.role !== "owner") redirect("/dashboard");
  return { user, membership };
}
export async function redirectSignedIn() {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  )
    return;
  const { user, membership } = await account();
  if (!user) return;
  if (isSystemAdmin(user)) redirect("/admin");
  if (membership) redirect("/dashboard");
  const kind = user.user_metadata.signup_kind;
  redirect(
    kind === "business" || kind === "employee" ? "/onboarding" : "/customer",
  );
}
export async function rpc(name: string, args: Record<string, unknown> = {}) {
  const db = await createClient();
  const { data, error } = await db.rpc(name, args);
  if (error) throw error;
  return data;
}
