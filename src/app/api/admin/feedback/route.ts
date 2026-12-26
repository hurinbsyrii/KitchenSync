import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSystemAdmin } from "@/lib/backend/server";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  id: z.uuid(),
  status: z.enum(["open", "progress", "resolved"]),
  adminReply: z.string().trim().max(2000).optional(),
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

    const body = updateSchema.parse(await request.json());
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("support_feedback")
      .update({
        status: body.status,
        admin_reply: body.adminReply ?? "",
        updated_at: new Date().toISOString(),
      })
      .eq("id", body.id)
      .select("id,status,admin_reply,updated_at")
      .single();
    if (error) {
      const code = "code" in error ? String(error.code) : "";
      if (code === "PGRST205" || code === "42P01") {
        return NextResponse.json(
          {
            error:
              "Apply migration 202612260001_support_feedback.sql in Supabase first.",
          },
          { status: 503 },
        );
      }
      throw error;
    }

    return NextResponse.json(
      { ok: true, ticket: data },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    const message =
      error instanceof z.ZodError
        ? error.issues[0]?.message || "Invalid request."
        : error instanceof Error
          ? error.message
          : "Could not update feedback ticket.";
    return NextResponse.json(
      { error: message },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
