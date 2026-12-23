import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSystemAdmin } from "@/lib/backend/server";

export const dynamic = "force-dynamic";

const schema = z.object({
  companyId: z.uuid(),
  published: z.boolean(),
});

export async function POST(request: NextRequest) {
  try {
    const db = await createClient();
    const {
      data: { user },
    } = await db.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Please sign in." }, { status: 401 });
    }
    if (!isSystemAdmin(user)) {
      return NextResponse.json(
        { error: "System admin access required." },
        { status: 403 },
      );
    }

    const origin = request.headers.get("origin");
    const expectedOrigin = new URL(
      process.env.NEXT_PUBLIC_APP_URL || request.url,
    ).origin;
    if (origin && origin !== expectedOrigin) {
      return NextResponse.json(
        { error: "Request origin is not allowed." },
        { status: 403 },
      );
    }

    const body = schema.parse(await request.json());
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("companies")
      .update({ published: body.published })
      .eq("id", body.companyId)
      .select("id,name,published")
      .single();
    if (error) throw error;

    return NextResponse.json(
      { ok: true, company: data },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    const message =
      error instanceof z.ZodError
        ? error.issues[0]?.message || "Invalid request."
        : error instanceof Error
          ? error.message
          : "Could not update company status.";
    return NextResponse.json(
      { error: message },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
