import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

type Details = {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  profilePicture?: string;
};

// Keep the owner's cookie-backed client separate from the new employee's session.
export async function createEmployee(
  owner: SupabaseClient,
  employee: SupabaseClient,
  details: Details,
  callback: string,
) {
  const token = randomBytes(32).toString("hex");
  const invitation = await owner.rpc("ks_invite_employee", {
    p_email: details.email,
    p_name: details.fullName,
    p_phone: details.phone,
    p_token: token,
    ...(details.profilePicture ? { p_picture: details.profilePicture } : {}),
  });
  if (invitation.error) throw invitation.error;

  const signup = await employee.auth.signUp({
    email: details.email,
    password: details.password,
    options: {
      emailRedirectTo: callback,
      data: { signup_kind: "employee", invite_token: token },
    },
  });
  if (signup.error) throw signup.error;

  // With email confirmation enabled, Supabase does not return a session and may
  // mask whether an address is already registered. Do not claim creation.
  if (!signup.data.session) return { status: "pending_confirmation" as const };

  try {
    const membership = await employee.rpc("ks_bootstrap");
    if (membership.error || !membership.data)
      return { status: "pending_membership" as const };
  } catch {
    return { status: "pending_membership" as const };
  }

  return { status: "created" as const };
}
