import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export async function createClient(
  scope: "workspace" | "customer" = "workspace",
) {
  const jar = await cookies();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key)
    throw new Error("Supabase settings are missing from .env.local.");
  return createServerClient(url, key, {
    cookieOptions:
      scope === "customer"
        ? {
            name: "ks-customer-auth",
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.NODE_ENV === "production",
          }
        : undefined,
    cookies: {
      getAll: () => jar.getAll(),
      setAll(values) {
        try {
          values.forEach(({ name, value, options }) =>
            jar.set(name, value, options),
          );
        } catch {
          // Server Components cannot set cookies. The proxy refreshes sessions.
        }
      },
    },
  });
}
