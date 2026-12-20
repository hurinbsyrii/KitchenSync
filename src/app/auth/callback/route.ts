import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSystemAdmin } from "@/lib/backend/server";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const origin = new URL(process.env.NEXT_PUBLIC_APP_URL || request.url).origin;
  if (code) {
    const db = await createClient();
    const { data: auth, error } = await db.auth.exchangeCodeForSession(code);
    if (!error) {
      if (auth.user && isSystemAdmin(auth.user))
        return NextResponse.redirect(new URL("/admin", origin));
      const { data, error: onboardingError } = await db.rpc("ks_bootstrap");
      if (onboardingError)
        return NextResponse.redirect(new URL("/onboarding", origin));
      const next = request.nextUrl.searchParams.get("next");
      return NextResponse.redirect(
        new URL(
          next === "/customer"
            ? "/customer"
            : data
              ? "/dashboard"
              : "/customer",
          origin,
        ),
      );
    }
  }
  return NextResponse.redirect(new URL("/login?error=confirmation", origin));
}
