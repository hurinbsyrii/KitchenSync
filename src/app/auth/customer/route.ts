import { NextRequest, NextResponse } from "next/server";
import { telegramIdentity } from "@/lib/telegram-identity";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const destination = new URL(
    "/customer/account",
    process.env.NEXT_PUBLIC_APP_URL || request.url,
  );
  let outcome = "failed";
  if (code) {
    const db = await createClient("customer");
    const { data, error } = await db.auth.exchangeCodeForSession(code);
    if (!error && data.session) {
      if (telegramIdentity(data.user)) outcome = "connected";
      else {
        await db.auth.signOut({ scope: "local" });
        outcome = "phone";
      }
    }
  }
  destination.searchParams.set("telegram", outcome);
  const response = NextResponse.redirect(destination);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
