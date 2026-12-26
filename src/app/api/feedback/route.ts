import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  category: z.enum(["Support", "Bug", "Performance", "Feature"]),
  message: z.string().trim().min(3, "Write a short message.").max(2000),
});

function isMissingTable(error: unknown) {
  const code =
    typeof error === "object" && error && "code" in error
      ? String(error.code)
      : "";
  return code === "PGRST205" || code === "42P01";
}

export async function GET() {
  try {
    const db = await createClient();
    const {
      data: { user },
    } = await db.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Please sign in." }, { status: 401 });
    }

    const admin = createAdminClient();
    const { data, error } = await admin
      .from("support_feedback")
      .select("id,category,message,status,admin_reply,created_at,updated_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      if (isMissingTable(error)) {
        return NextResponse.json(
          { ready: false, tickets: [] },
          { headers: { "Cache-Control": "private, no-store" } },
        );
      }
      throw error;
    }

    return NextResponse.json(
      { ready: true, tickets: data ?? [] },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Could not load feedback.",
      },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const db = await createClient();
    const {
      data: { user },
    } = await db.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Please sign in." }, { status: 401 });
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

    const input = createSchema.parse(await request.json());
    const admin = createAdminClient();

    const [profileRes, membershipRes] = await Promise.all([
      admin
        .from("profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle(),
      admin
        .from("company_memberships")
        .select("company_id,role,active")
        .eq("user_id", user.id)
        .eq("active", true)
        .maybeSingle(),
    ]);

    const senderName =
      profileRes.data?.full_name?.trim() ||
      user.email?.split("@")[0] ||
      "User";
    const senderRole = membershipRes.data?.role || "customer";
    const companyId = membershipRes.data?.company_id ?? null;

    const { data, error } = await admin
      .from("support_feedback")
      .insert({
        user_id: user.id,
        company_id: companyId,
        sender_name: senderName,
        sender_role: senderRole,
        category: input.category,
        message: input.message,
        status: "open",
      })
      .select("id,category,message,status,admin_reply,created_at,updated_at")
      .single();

    if (error) {
      if (isMissingTable(error)) {
        return NextResponse.json(
          {
            error:
              "Apply supabase/migrations/202612260001_support_feedback.sql in Supabase first.",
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
        ? error.issues[0]?.message || "Check your feedback message."
        : error instanceof Error
          ? error.message
          : "Could not submit feedback.";
    return NextResponse.json(
      { error: message },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
