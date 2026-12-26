import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return response;
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values) {
        values.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        values.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });
  await supabase.auth.getUser();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: [
    "/",
    "/login",
    "/register",
    "/reset-password",
    "/admin/:path*",
    "/dashboard/:path*",
    "/api/backend/:path*",
    "/auth/:path*",
    "/workspace/:path*",
    "/inventory/:path*",
    "/preparation/:path*",
    "/trace-orders/:path*",
    "/menu/:path*",
    "/ingredient/:path*",
    "/suppliers/:path*",
    "/employees/:path*",
    "/support/:path*",
    "/customer/:path*",
  ],
};
