import { randomBytes, createHash } from "node:crypto";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient as createStandaloneClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createEmployee } from "@/lib/backend/create-employee";
import { account, ApiError, requireWorkspace, rpc } from "@/lib/backend/server";
import * as v from "@/lib/backend/validation";
import { validateInventory } from "@/lib/inventory";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ path: string[] }> };
function appOrigin(request: Request) {
  return new URL(process.env.NEXT_PUBLIC_APP_URL || request.url).origin;
}
async function guestKey() {
  const jar = await cookies();
  let token = jar.get("ks_guest")?.value;
  if (!token || !/^[0-9a-f]{64}$/.test(token)) {
    token = randomBytes(32).toString("hex");
    jar.set("ks_guest", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 90,
    });
  }
  return createHash("sha256").update(token).digest("hex");
}
async function handle(request: NextRequest, context: Context) {
  try {
    const path = (await context.params).path.join("/");
    const method = request.method;
    if (method !== "GET") {
      if (request.headers.get("origin") !== appOrigin(request))
        throw new ApiError("Request origin is not allowed.", 403);
      if (!request.headers.get("content-type")?.startsWith("application/json"))
        throw new ApiError("Send JSON data.", 415);
    }
    const text = method === "GET" ? "" : await request.text();
    if (text.length > 250_000) throw new ApiError("Request is too large.", 413);
    const input: unknown = text ? JSON.parse(text) : {};
    let result: unknown;
    if (method === "GET" && path === "account") {
      const { user, membership, profile } = await account();
      result = {
        user: user ? { id: user.id, email: user.email } : null,
        membership,
        profile,
      };
    } else if (method === "POST" && path === "auth/register") {
      const data = v.registerSchema.parse(input);
      const db = await createClient();
      const { data: auth, error } = await db.auth.signUp({
        email: data.email,
        password: data.password,
        options: {
          emailRedirectTo: `${appOrigin(request)}/auth/callback`,
          data: {
            signup_kind: "business",
            company_name: data.companyName,
            registration_number: data.registrationNumber,
            full_name: data.ownerName,
          },
        },
      });
      if (error) throw error;
      if (auth.session) await rpc("ks_bootstrap");
      result = {
        signedIn: !!auth.session,
        message: auth.session
          ? "Your workspace is ready."
          : "Check your email to confirm your account, then sign in.",
      };
    } else if (method === "POST" && path === "auth/login") {
      const data = v.loginSchema.parse(input);
      const db = await createClient();
      const { error } = await db.auth.signInWithPassword(data);
      if (error) throw error;
      const cid = await rpc("ks_bootstrap");
      result = { redirect: cid ? "/dashboard" : "/customer" };
    } else if (method === "POST" && path === "auth/logout") {
      const db = await createClient();
      const { error } = await db.auth.signOut({ scope: "local" });
      if (error) throw error;
      (await cookies()).delete("ks_guest");
      result = { ok: true };
    } else if (method === "POST" && path === "auth/onboard") {
      const cid = await rpc("ks_bootstrap");
      result = { redirect: cid ? "/dashboard" : "/customer" };
    } else if (method === "POST" && path === "auth/email") {
      const { email } = z.object({ email: z.email().max(254) }).parse(input);
      const db = await createClient();
      const { error } = await db.auth.signInWithOtp({
        email,
        options: {
          emailRedirectTo: `${appOrigin(request)}/auth/callback?next=/customer`,
          data: { signup_kind: "customer" },
        },
      });
      if (error) throw error;
      result = { message: "Check your email for a sign-in link." };
    } else if (method === "POST" && path === "auth/invite") {
      const data = v.inviteSignupSchema.parse(input);
      const db = await createClient();
      const { data: auth, error } = await db.auth.signUp({
        email: data.email,
        password: data.password,
        options: {
          emailRedirectTo: `${appOrigin(request)}/auth/callback`,
          data: { signup_kind: "employee", invite_token: data.token },
        },
      });
      if (error) throw error;
      if (auth.session) await rpc("ks_bootstrap");
      result = {
        signedIn: !!auth.session,
        message:
          "Check your email to confirm your employee account, then sign in.",
      };
    } else if (method === "POST" && path === "auth/accept-invite") {
      const data = v.inviteSignupSchema.parse(input);
      const db = await createClient();
      const { error } = await db.auth.signInWithPassword({
        email: data.email,
        password: data.password,
      });
      if (error) throw error;
      await rpc("ks_accept_invite", { p_token: data.token });
      result = { signedIn: true, message: "Invitation accepted." };
    } else if (method === "POST" && path === "profile") {
      if (!(await account()).user)
        throw new ApiError("Please sign in first.", 401);
      const data = v.profileSchema.parse(input);
      await rpc("ks_save_profile", {
        p_name: data.name,
        p_phone: data.phone,
        p_address: data.address,
      });
      result = { ok: true };
    } else if (method === "GET" && path === "workspace") {
      await requireWorkspace();
      result = await rpc("ks_workspace");
    } else if (method === "GET" && path === "forecast") {
      await requireWorkspace();
      result = await rpc("ks_forecast");
    } else if (method === "POST" && path === "employees/create") {
      const { db } = await requireWorkspace(true);
      const data = v.employeeCreationSchema.parse(input);
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
      if (!url || !key)
        throw new ApiError("Supabase settings are missing.", 503);
      const employee = createStandaloneClient(url, key, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      });
      result = await createEmployee(
        db,
        employee,
        data,
        `${appOrigin(request)}/auth/callback`,
      );
    } else if (method === "POST" && path === "employees/status") {
      await requireWorkspace(true);
      const data = z.object({ id: z.uuid(), active: z.boolean() }).parse(input);
      await rpc("ks_employee_status", { p_id: data.id, p_active: data.active });
      result = { ok: true };
    } else if (method === "POST" && path === "employees") {
      await requireWorkspace(true);
      const data = v.employeeSchema.parse(input);
      const token = randomBytes(32).toString("hex");
      await rpc("ks_invite_employee", {
        p_email: data.email,
        p_name: data.fullName,
        p_phone: data.phone,
        p_token: token,
      });
      result = {
        url: `${appOrigin(request)}/invite?token=${token}`,
        message:
          "Share this invitation with the employee. It expires in 7 days.",
      };
    } else if (
      method === "POST" &&
      ["suppliers", "ingredients", "menu", "company"].includes(path)
    ) {
      await requireWorkspace(true);
      const schemas = {
        suppliers: v.supplierSchema,
        ingredients: v.ingredientSchema,
        menu: v.menuSchema,
        company: v.companySchema,
      };
      const names = {
        suppliers: "ks_save_supplier",
        ingredients: "ks_save_ingredient",
        menu: "ks_save_menu",
        company: "ks_save_company",
      };
      const key = path as keyof typeof schemas;
      const data = schemas[key].parse(input);
      result = { id: await rpc(names[key], { p_data: data }) };
    } else if (
      method === "DELETE" &&
      ["suppliers", "ingredients"].includes(path)
    ) {
      await requireWorkspace(true);
      const { id } = z.object({ id: z.uuid() }).parse(input);
      await rpc("ks_delete_setup", { p_kind: path, p_id: id });
      result = { ok: true };
    } else if (method === "POST" && path === "receipts") {
      await requireWorkspace();
      const { id, ...data } = v.receiptInputSchema.parse(input);
      const errors = validateInventory(data.receipt, data.items);
      if (Object.keys(errors).length)
        throw new ApiError(Object.values(errors)[0]);
      result = {
        id: await rpc("ks_confirm_receipt", { p_id: id, p_data: data }),
      };
    } else if (method === "GET" && path === "catalog") {
      result = await rpc("ks_catalog");
    } else if (method === "GET" && path === "tables") {
      const { membership } = await requireWorkspace(true);
      const tables: { id: string; label: string; active: boolean }[] =
        await rpc("ks_tables");
      result = tables.map((table) => {
        const url = new URL(
          `/customer/restaurants/${membership.company_id}`,
          appOrigin(request),
        );
        url.searchParams.set("table", table.id);
        return { ...table, url: url.href };
      });
    } else if (method === "POST" && path === "tables") {
      await requireWorkspace(true);
      const { label } = z
        .object({ label: z.string().trim().min(1).max(20) })
        .parse(input);
      result = { id: await rpc("ks_create_table", { p_label: label }) };
    } else if (method === "POST" && path === "tables/status") {
      await requireWorkspace(true);
      const { id, active } = z
        .object({ id: z.uuid(), active: z.boolean() })
        .parse(input);
      await rpc("ks_table_status", { p_id: id, p_active: active });
      result = { ok: true };
    } else if (method === "GET" && path === "table") {
      const id = z.uuid().safeParse(request.nextUrl.searchParams.get("code"));
      result = id.success
        ? await rpc("ks_public_table", { p_id: id.data })
        : null;
      if (!result)
        throw new ApiError(
          "This table is unavailable. Scan the QR code at your table again.",
          404,
        );
    } else if (method === "GET" && path === "orders") {
      result = await rpc("ks_customer_orders", {
        p_guest_key: await guestKey(),
      });
    } else if (method === "POST" && path === "orders") {
      const { id, tableCode, ...data } = v.orderSchema.parse(input);
      await rpc(tableCode ? "ks_place_table_order" : "ks_place_order", {
        p_id: id,
        p_guest_key: await guestKey(),
        p_data: data,
        ...(tableCode ? { p_table: tableCode } : {}),
      });
      result = { id };
    } else if (method === "POST" && path === "orders/status") {
      await requireWorkspace();
      const data = z
        .object({ id: z.uuid(), status: z.enum(["CONFIRMED", "REJECTED"]) })
        .parse(input);
      await rpc("ks_order_status", { p_id: data.id, p_status: data.status });
      result = { ok: true };
    } else if (method === "POST" && path === "waste") {
      await requireWorkspace();
      const data = z
        .object({
          id: z.uuid(),
          requestId: z.uuid(),
          quantity: z.number().finite().positive().max(1e9),
        })
        .parse(input);
      await rpc("ks_record_waste", {
        p_id: data.id,
        p_quantity: data.quantity,
        p_request_id: data.requestId,
      });
      result = { ok: true };
    } else throw new ApiError("Endpoint not found.", 404);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    const code =
      typeof error === "object" && error && "code" in error
        ? String(error.code)
        : "";
    let message = "The request could not be completed. Please try again.";
    let status = 400;
    if (error instanceof ApiError) {
      message = error.message;
      status = error.status;
    } else if (error instanceof z.ZodError)
      message = error.issues[0]?.message || "Check the submitted details.";
    else if (code === "PGRST202" || code === "42P01" || code === "PGRST205") {
      message =
        "Database setup is pending. Apply the KitchenSync SQL migrations in Supabase.";
      status = 503;
    } else if (code === "23505") {
      message = "A record with these details already exists.";
      status = 409;
    } else if (code === "23503") {
      message =
        "This record is linked to other records or does not belong to your company.";
      status = 409;
    } else if (code === "42501") {
      message = "You do not have permission for this action.";
      status = 403;
    } else if (code === "P0001" || error instanceof Error)
      message =
        error instanceof Error
          ? error.message
          : String((error as { message: string }).message);
    return NextResponse.json(
      { error: message },
      { status, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
export { handle as GET, handle as POST, handle as DELETE };
