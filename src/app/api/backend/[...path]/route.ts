import { randomBytes, createHash } from "node:crypto";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient as createStandaloneClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createEmployee } from "@/lib/backend/create-employee";
import {
  requestPasswordReset,
  verifyPasswordRecovery,
} from "@/lib/backend/forgot-password";
import { createCustomerVisitClient } from "@/lib/backend/customer-visit";
import {
  account,
  ApiError,
  isSystemAdmin,
  requireWorkspace,
  rpc,
} from "@/lib/backend/server";
import type {
  CustomerTable,
  RestaurantTable,
  StockSplitSource,
  TraceOrder,
  Workspace,
} from "@/lib/backend/types";
import { mergeOrdersIntoTrace } from "@/lib/backend/trace-orders-source";
import { expiryEmailEnabled } from "@/lib/backend/expiry-config";
import * as v from "@/lib/backend/validation";
import { menuSalesLimitError } from "@/lib/menu-quantity";
import { validateInventory } from "@/lib/inventory";
import {
  customerAccount,
  authenticatedCustomer,
} from "@/lib/backend/customer-account";
import {
  accountVisitId,
  customerVisitHeader,
  isVisitToken,
} from "@/lib/customer-visit";
import { generateInvoicePdf } from "@/lib/backend/invoice-pdf";
import { invoiceFilename, type OrderInvoice } from "@/lib/invoice";
import { checkoutPaymentMethods } from "@/lib/restaurant-payment";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ path: string[] }> };
const LEGACY_PART_SUFFIX = /^(.*?)\s+\[(part(?:\s*\([^()]+\))?)\]$/i;
const snapshotTag = /^W\/"ks-([a-f0-9]{64})"$/;
let retrySnapshotRpcAt = 0;
const passwordRecoveryCookie = "ks_password_recovery";

async function snapshotResponse<T>(
  request: Request,
  kind: "workspace" | "catalog" | "trace-orders",
  render: (data: T) => unknown,
) {
  if (Date.now() < retrySnapshotRpcAt) return null;
  const revision = request.headers
    .get("if-none-match")
    ?.match(snapshotTag)?.[1];
  let snapshot: { revision: string; data?: T };
  try {
    snapshot = await rpc("ks_read_snapshot", {
      p_kind: kind,
      p_revision: revision ?? null,
    });
  } catch (error) {
    // Keep older Supabase deployments usable while the migration rolls out.
    if (!(
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "PGRST202"
    ))
      throw error;
    retrySnapshotRpcAt = Date.now() + 60_000;
    return null;
  }
  const headers = {
    "Cache-Control": "private, no-store",
    ETag: `W/"ks-${snapshot.revision}"`,
  };
  if (snapshot.data === undefined)
    return new NextResponse(null, { status: 304, headers });
  return NextResponse.json(render(snapshot.data), { headers });
}

function encodeLegacyUnit(name: string, unit: string) {
  if (unit === "l") return { name, unit: "litre" as const };
  if (/^part(?:\s*\([^()]+\))?$/i.test(unit)) {
    const cleanName = name.replace(LEGACY_PART_SUFFIX, "$1").trim();
    return {
      name: `${cleanName} [${unit}]`.slice(0, 120),
      unit: "pcs" as const,
    };
  }
  return { name, unit: unit as Workspace["ingredients"][number]["unit"] };
}

function decodeWorkspaceUnits(ws: Workspace): Workspace {
  return {
    ...ws,
    ingredients: (ws.ingredients ?? []).map((ing) => {
      if (ing.unit === "pcs") {
        const match = ing.name.match(LEGACY_PART_SUFFIX);
        if (match) {
          return {
            ...ing,
            name: match[1].trim(),
            unit: match[2].trim() as Workspace["ingredients"][number]["unit"],
          };
        }
      }
      return ing;
    }),
    receipts: (ws.receipts ?? []).map((tx) => ({
      ...tx,
      items: (tx.items ?? []).map((item) => {
        const match = item.ingredient_name.match(LEGACY_PART_SUFFIX);
        if (match) {
          return {
            ...item,
            ingredient_name: match[1].trim(),
            unit: match[2].trim(),
          };
        }
        return item;
      }),
    })),
  };
}
function deterministicUuid(seed: string, suffix: string) {
  const hex = createHash("sha256").update(`${seed}:${suffix}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
function appOrigin(request: Request) {
  return new URL(process.env.NEXT_PUBLIC_APP_URL || request.url).origin;
}
async function guestKey(request: Request) {
  const visit = request.headers.get(customerVisitHeader);
  if (visit !== null) {
    if (!accountVisitId(visit) && !isVisitToken(visit))
      throw new ApiError("Invalid customer visit.");
    return createHash("sha256").update(visit).digest("hex");
  }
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
async function customerRpc(
  request: Request,
  name: string,
  args: Record<string, unknown>,
) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key)
    throw new ApiError("Customer ordering is unavailable.", 503);
  // Customer visits use their own capability, even while staff are signed in.
  // Forwarding the staff JWT would return orders from previous guest visits.
  const id = accountVisitId(request.headers.get(customerVisitHeader) ?? "");
  const db = id
    ? (await authenticatedCustomer(id)).db
    : createCustomerVisitClient(url, key);
  const { data, error } = await db.rpc(name, args);
  if (error) throw error;
  return data;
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
    if (
      path.startsWith("customer/") &&
      (method === "POST" || method === "GET")
    ) {
      result = await customerAccount(
        path.slice(9),
        method,
        input,
        request.headers.get(customerVisitHeader),
        appOrigin(request),
      );
    } else if (method === "GET" && path === "account") {
      const { db, user, membership, profile } = await account();
      const picture =
        user && membership
          ? await db
              .from("company_memberships")
              .select("profile_picture")
              .eq("user_id", user.id)
              .eq("company_id", membership.company_id)
              .eq("active", true)
              .maybeSingle()
          : null;
      result = {
        user: user
          ? {
              id: user.id,
              email: user.email,
              mustChangePassword: Boolean(
                user.user_metadata?.must_change_password,
              ),
            }
          : null,
        membership,
        profile,
        profilePicture: picture?.data?.profile_picture ?? null,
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
      const { data: auth, error } = await db.auth.signInWithPassword(data);
      if (error) throw error;
      if (auth.user && isSystemAdmin(auth.user)) {
        result = { redirect: "/admin" };
      } else {
        const cid = await rpc("ks_bootstrap");
        result = { redirect: cid ? "/dashboard" : "/customer" };
      }
    } else if (method === "POST" && path === "auth/forgot-password") {
      const { email } = v.forgotPasswordSchema.parse(input);
      const db = await createClient();
      try {
        result = await requestPasswordReset(
          db,
          email,
          `${appOrigin(request)}/reset-password`,
        );
      } catch (error) {
        const status =
          typeof error === "object" && error && "status" in error
            ? error.status
            : undefined;
        throw new ApiError(
          status === 429
            ? "Please wait before requesting another password reset email."
            : "Could not send the reset email. Please try again later.",
          status === 429 ? 429 : 502,
        );
      }
    } else if (method === "POST" && path === "auth/reset-password") {
      const { credential, newPassword } = v.resetPasswordSchema.parse(input);
      const db = await createClient();
      const jar = await cookies();
      const proof = createHash("sha256")
        .update(JSON.stringify(credential))
        .digest("hex");
      const recovery = jar.get(passwordRecoveryCookie)?.value;
      let userId: string | undefined;
      if (recovery?.endsWith(`:${proof}`)) {
        const {
          data: { user },
        } = await db.auth.getUser();
        if (user && recovery === `${user.id}:${proof}`) userId = user.id;
      }
      if (!userId) {
        try {
          const user = await verifyPasswordRecovery(db, credential);
          userId = user.id;
        } catch {
          throw new ApiError(
            "This reset link is invalid or expired. Request a new one from the sign-in page.",
            400,
          );
        }
      }
      // Keep the verified recovery session for a retry if the new password is rejected.
      jar.set(passwordRecoveryCookie, `${userId}:${proof}`, {
        httpOnly: true,
        secure: new URL(appOrigin(request)).protocol === "https:",
        sameSite: "lax",
        maxAge: 15 * 60,
        path: "/api/backend/auth/reset-password",
      });
      const { error } = await db.auth.updateUser({
        password: newPassword,
        data: { must_change_password: false },
      });
      if (error) throw new ApiError(error.message, 400);
      jar.set(passwordRecoveryCookie, "", {
        httpOnly: true,
        secure: new URL(appOrigin(request)).protocol === "https:",
        sameSite: "lax",
        maxAge: 0,
        path: "/api/backend/auth/reset-password",
      });
      await db.auth.signOut({ scope: "local" });
      result = {
        ok: true,
        message:
          "Your password has been updated. Sign in with your new password.",
      };
    } else if (method === "POST" && path === "auth/change-password") {
      const { db, user } = await account();
      if (!user) throw new ApiError("Please sign in first.", 401);
      const data = v.changePasswordSchema.parse(input);
      const { error } = await db.auth.updateUser({
        password: data.newPassword,
        data: { must_change_password: false },
      });
      if (error) throw error;
      result = { ok: true, message: "Your password has been updated." };
    } else if (method === "POST" && path === "auth/logout") {
      const db = await createClient();
      const { error } = await db.auth.signOut({ scope: "local" });
      if (error) throw error;
      (await cookies()).delete("ks_guest");
      result = { ok: true };
    } else if (method === "POST" && path === "auth/onboard") {
      const db = await createClient();
      const {
        data: { user },
      } = await db.auth.getUser();
      if (user && isSystemAdmin(user)) {
        result = { redirect: "/admin" };
      } else {
        const cid = await rpc("ks_bootstrap");
        result = { redirect: cid ? "/dashboard" : "/customer" };
      }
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
      const response = await snapshotResponse(
        request,
        "workspace",
        decodeWorkspaceUnits,
      );
      if (response) return response;
      result = decodeWorkspaceUnits((await rpc("ks_workspace")) as Workspace);
    } else if (method === "GET" && path === "stock/split-sources") {
      const { db, membership } = await requireWorkspace();
      const ids = z
        .array(z.uuid())
        .min(1)
        .max(100)
        .parse(request.nextUrl.searchParams.getAll("run"));
      const { data, error } = await db
        .from("preparation_runs")
        .select(
          "id,sourceIngredientId:payload->>sourceIngredientId,partName:payload->>partName",
        )
        .eq("company_id", membership.company_id)
        .in("id", ids)
        .not("payload->>splitRunId", "is", null)
        .returns<StockSplitSource[]>();
      if (error) throw error;
      result = data;
    } else if (method === "GET" && path === "stock/ingredient-parts") {
      const { db, membership } = await requireWorkspace();
      const ids = z
        .array(z.uuid())
        .min(1)
        .max(100)
        .parse(request.nextUrl.searchParams.getAll("ingredient"));
      const parents = new Map<string, string | null>();
      const pageSize = 500;
      for (let start = 0; ; start += pageSize) {
        const { data, error } = await db
          .from("preparation_runs")
          .select(
            "component_id,sourceIngredientId:payload->>sourceIngredientId",
          )
          .eq("company_id", membership.company_id)
          .in("component_id", ids)
          .not("payload->>splitRunId", "is", null)
          .order("id")
          .range(start, start + pageSize - 1)
          .returns<
            { component_id: string; sourceIngredientId: string | null }[]
          >();
        if (error) throw error;
        for (const { component_id, sourceIngredientId } of data) {
          if (!sourceIngredientId || sourceIngredientId === component_id)
            continue;
          if (!parents.has(component_id))
            parents.set(component_id, sourceIngredientId);
          else if (parents.get(component_id) !== sourceIngredientId)
            parents.set(component_id, null);
        }
        if (data.length < pageSize) break;
      }
      result = Object.fromEntries(
        [...parents].filter(([, parent]) => parent !== null),
      );
    } else if (method === "POST" && path === "kitchen/status") {
      await requireWorkspace();
      const { open } = v.kitchenStatusSchema.parse(input);
      result = { open: await rpc("ks_set_kitchen_open", { p_open: open }) };
    } else if (method === "GET" && path === "receipt-aliases") {
      await requireWorkspace();
      result = await rpc("ks_receipt_aliases");
    } else if (method === "GET" && path === "forecast") {
      await requireWorkspace();
      result = await rpc("ks_forecast");
    } else if (method === "GET" && path === "order-demand-history") {
      await requireWorkspace();
      const requestedDays = Number(
        request.nextUrl.searchParams.get("days") ?? "365",
      );
      const days = Number.isFinite(requestedDays)
        ? Math.min(730, Math.max(1, Math.trunc(requestedDays)))
        : 365;
      result = await rpc("ks_order_demand_history", { p_days: days });
    } else if (method === "GET" && path === "dashboard-insights") {
      const { db, membership } = await requireWorkspace();
      const { createAdminClient } = await import("@/lib/supabase/admin");
      const admin = createAdminClient();
      const [wasteRes, reviewsRes, tablesRes] = await Promise.all([
        db.rpc("ks_waste_history", { p_page: 1 }),
        admin
          .from("order_reviews")
          .select("id,order_id,menu_item_id,rating,comment,created_at")
          .eq("company_id", membership.company_id)
          .order("rating", { ascending: true })
          .order("created_at", { ascending: false })
          .limit(50),
        db.rpc("ks_dining_floor"),
      ]);
      const waste = (wasteRes.error ? [] : (wasteRes.data ?? [])) as {
        id: string;
        ingredient_name: string;
        batch_id: string;
        quantity: number;
        unit: string;
        reason: string | null;
        recorded_at: string;
        recorded_by: string | null;
      }[];
      const normalizedWaste = waste.map((entry) => {
        if (entry.unit === "pcs") {
          const match = entry.ingredient_name.match(LEGACY_PART_SUFFIX);
          if (match) {
            return {
              ...entry,
              ingredient_name: match[1].trim(),
              unit: match[2].trim(),
            };
          }
        }
        return entry;
      });
      result = {
        waste: normalizedWaste,
        reviews: reviewsRes.error ? [] : (reviewsRes.data ?? []),
        diningTables: tablesRes.error ? [] : (tablesRes.data ?? []),
      };
    } else if (method === "GET" && path === "employees/photos") {
      const { db, membership } = await requireWorkspace(true);
      const { data, error } = await db
        .from("company_memberships")
        .select("user_id,profile_picture")
        .eq("company_id", membership.company_id)
        .not("profile_picture", "is", null);
      if (error) throw error;
      result = Object.fromEntries(
        data.map(({ user_id, profile_picture }) => [user_id, profile_picture]),
      );
    } else if (method === "GET" && path === "employees/details") {
      await requireWorkspace(true);
      const id = z.uuid().parse(request.nextUrl.searchParams.get("id"));
      result = await rpc("ks_employee_details", { p_id: id });
    } else if (method === "POST" && path === "employees/details") {
      await requireWorkspace(true);
      const details = v.employeeDetailsSchema.parse(input);
      result = await rpc("ks_update_employee_details", {
        p_id: details.id,
        p_name: details.fullName,
        p_phone: details.phone,
        p_picture: details.profilePicture,
      });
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
    } else if (method === "GET" && path === "employees/deactivation-reasons") {
      const { db, membership } = await requireWorkspace(true);
      const { data, error } = await db
        .from("company_memberships")
        .select("user_id,deactivation_reason,deactivated_at")
        .eq("company_id", membership.company_id)
        .eq("active", false);
      if (error) {
        const errCode = "code" in error ? String(error.code) : "";
        if (errCode === "42703" || errCode === "PGRST204") {
          result = {};
        } else {
          throw error;
        }
      } else {
        result = Object.fromEntries(
          (data ?? [])
            .filter((row) => row.deactivation_reason)
            .map((row) => [
              row.user_id,
              {
                reason: row.deactivation_reason as string,
                deactivatedAt: (row.deactivated_at as string | null) ?? null,
              },
            ]),
        );
      }
    } else if (method === "POST" && path === "employees/status") {
      const { membership } = await requireWorkspace(true);
      const data = z
        .object({
          id: z.uuid(),
          active: z.boolean(),
          reason: z.string().trim().max(500).optional(),
        })
        .parse(input);
      await rpc("ks_employee_status", { p_id: data.id, p_active: data.active });
      const { createAdminClient } = await import("@/lib/supabase/admin");
      const admin = createAdminClient();
      const { error: reasonError } = await admin
        .from("company_memberships")
        .update({
          deactivation_reason: data.active ? "" : (data.reason ?? ""),
          deactivated_at: data.active ? null : new Date().toISOString(),
        })
        .eq("company_id", membership.company_id)
        .eq("user_id", data.id);
      if (reasonError) {
        const errCode = "code" in reasonError ? String(reasonError.code) : "";
        if (errCode !== "42703" && errCode !== "PGRST204") {
          throw reasonError;
        }
      }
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
      // Supplier deliveries must go through receipts, where every batch has dates.
      if (key === "ingredients" && "currentStock" in data) {
        const ws = (await rpc("ks_workspace")) as Workspace;
        const existing = ws.ingredients.find((item) => item.id === data.id);
        if (existing && existing.supplierId !== data.supplierId)
          throw new ApiError(
            "The supplier is fixed after the ingredient is created.",
          );
        if (data.currentStock !== (existing?.currentStock ?? 0))
          throw new ApiError(
            "Use Receive stock to add a delivery with received and expiry dates, or Inventory to record waste. Reload if the stock balance has changed.",
          );
      }
      if ("recipes" in data && data.remainingQuantity !== null) {
        const ws = (await rpc("ks_workspace")) as Workspace;
        const error = menuSalesLimitError(
          ws,
          data.recipes,
          data.remainingQuantity,
        );
        if (error) throw new ApiError(error);
      }
      const payload =
        key === "company" ? { deliveryFeeCents: 0, ...data } : data;
      try {
        result = { id: await rpc(names[key], { p_data: payload }) };
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : typeof err === "object" && err && "message" in err
              ? String((err as { message: string }).message)
              : "";
        if (
          key === "ingredients" &&
          "unit" in data &&
          msg.includes("ingredients_unit_check")
        ) {
          const encoded = encodeLegacyUnit(data.name, data.unit);
          result = {
            id: await rpc(names[key], {
              p_data: { ...data, name: encoded.name, unit: encoded.unit },
            }),
          };
        } else {
          throw err;
        }
      }
    } else if (method === "POST" && path === "preparation/components") {
      await requireWorkspace(true);
      result = {
        id: await rpc("ks_save_component", {
          p_data: v.componentSchema.parse(input),
        }),
      };
    } else if (method === "POST" && path === "preparation/batches") {
      await requireWorkspace();
      const { requestId, ...data } = v.preparationSchema.parse(input);
      result = {
        id: await rpc("ks_prepare_batch", { p_id: requestId, p_data: data }),
      };
    } else if (method === "POST" && path === "preparation/split") {
      await requireWorkspace();
      const { requestId, ...data } = v.splitPreparationSchema.parse(input);
      result = {
        id: await rpc(
          data.sourceBatchId ? "ks_prepare_delivery_split" : "ks_prepare_split",
          {
            p_id: requestId,
            p_data: data,
          },
        ),
      };
    } else if (method === "POST" && path === "preparation/adjustments") {
      await requireWorkspace();
      const { requestId, ...data } = v.preparedAdjustmentSchema.parse(input);
      await rpc("ks_adjust_prepared_batch", { p_id: requestId, p_data: data });
      result = { ok: true };
    } else if (method === "POST" && path === "menu/promo-suggestion") {
      await requireWorkspace();
      const data = z
        .object({
          itemId: z.uuid(),
          discountPercent: z.number().int().min(0).max(90),
          servings: z.number().int().min(1).max(10000),
          batchId: z.uuid(),
          expectedAt: z.iso.datetime({ offset: true }).nullable(),
        })
        .strict()
        .parse(input);
      const saved = await rpc("ks_suggest_menu_discount", {
        p_item: data.itemId,
        p_discount: data.discountPercent,
        p_servings: data.servings,
        p_batch: data.batchId,
        p_expected_at: data.expectedAt,
      });
      result = saved;
    } else if (method === "POST" && path === "menu/sold-out") {
      await requireWorkspace();
      const data = z
        .object({ itemId: z.uuid(), soldOut: z.boolean() })
        .strict()
        .parse(input);
      await rpc("ks_set_menu_sold_out", {
        p_item: data.itemId,
        p_sold_out: data.soldOut,
      });
      result = { ok: true };
    } else if (method === "POST" && path === "menu/quantity") {
      await requireWorkspace();
      const data = z
        .object({
          itemId: z.uuid(),
          quantity: z.number().int().min(0).max(1000000).nullable(),
        })
        .parse(input);
      if (data.quantity !== null) {
        const ws = (await rpc("ks_workspace")) as Workspace;
        const menu = ws.menu.find((item) => item.id === data.itemId);
        if (!menu) throw new ApiError("Menu item not found.");
        const error = menuSalesLimitError(ws, menu.recipes, data.quantity);
        if (error) throw new ApiError(error);
      }
      await rpc("ks_set_menu_quantity", {
        p_item: data.itemId,
        p_quantity: data.quantity,
      });
      result = { ok: true };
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
      const confirmReceipt = data.items.some((item) => item.conversion)
        ? "ks_confirm_receipt_with_conversions"
        : "ks_confirm_receipt";
      try {
        result = {
          id: await rpc(confirmReceipt, { p_id: id, p_data: data }),
        };
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : typeof err === "object" && err && "message" in err
              ? String((err as { message: string }).message)
              : "";
        if (
          msg.includes("ingredients_unit_check") ||
          msg.includes("name or unit has changed")
        ) {
          const fallbackItems = data.items.map((item) => {
            const encoded = encodeLegacyUnit(item.ingredient_name, item.unit);
            return {
              ...item,
              ingredient_name: encoded.name,
              unit: encoded.unit,
            };
          });
          result = {
            id: await rpc(confirmReceipt, {
              p_id: id,
              p_data: { ...data, items: fallbackItems },
            }),
          };
        } else {
          throw err;
        }
      }
    } else if (
      path === "expiry-settings" &&
      (method === "GET" || method === "POST")
    ) {
      await requireWorkspace(true);
      if (method === "POST") {
        const settings = z
          .object({
            daily: z.boolean(),
            prepared: z.boolean(),
            employees: z.boolean(),
          })
          .parse(input);
        await rpc("ks_set_expiry_preferences", {
          p_daily: settings.daily,
          p_prepared: settings.prepared,
          p_employees: settings.employees,
        });
      }
      result = {
        ...(await rpc("ks_expiry_preferences")),
        enabled: expiryEmailEnabled(),
      };
    } else if (path === "payment-settings" && method === "GET") {
      await requireWorkspace(true);
      result = await rpc("ks_owner_payment_settings");
    } else if (path === "payment-settings" && method === "POST") {
      await requireWorkspace(true);
      const data = v.restaurantPaymentSchema.parse(input);
      result = await rpc("ks_save_payment_settings", { p_data: data });
    } else if (path === "charge-settings" && method === "GET") {
      await requireWorkspace(true);
      result = await rpc("ks_owner_charge_settings");
    } else if (path === "charge-settings" && method === "POST") {
      await requireWorkspace(true);
      const data = v.restaurantChargesSchema.parse(input);
      result = await rpc("ks_save_charge_settings", { p_data: data });
    } else if (path === "menu-pricing-settings" && method === "POST") {
      await requireWorkspace(true);
      const data = v.menuPricingSettingsSchema.parse(input);
      await rpc("ks_save_menu_pricing_settings", {
        p_overhead_percent: data.overheadPercent,
        p_profit_margin_percent: data.profitMarginPercent,
      });
      result = data;
    } else if (method === "GET" && path === "catalog") {
      const response = await snapshotResponse(
        request,
        "catalog",
        (data) => data,
      );
      if (response) return response;
      result = await rpc("ks_catalog");
    } else if (method === "GET" && path === "dining-tables") {
      await requireWorkspace();
      result = await rpc("ks_dining_floor");
    } else if (method === "POST" && path === "dining-tables/visit") {
      await requireWorkspace();
      const { tableId, visitId, action } = z
        .object({
          tableId: z.uuid(),
          visitId: z.uuid(),
          action: z.enum(["seat", "clear"]),
        })
        .parse(input);
      await rpc("ks_update_table_visit", {
        p_table: tableId,
        p_visit: visitId,
        p_action: action,
      });
      result = { ok: true };
    } else if (method === "GET" && path === "tables") {
      const { membership } = await requireWorkspace(true);
      const tables: RestaurantTable[] = await rpc("ks_tables");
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
      const { label, capacity, area } = v.tableCreateSchema.parse(input);
      const args =
        capacity === undefined && !area
          ? { p_label: label }
          : {
              p_label: label,
              p_capacity: capacity ?? null,
              p_area: area || null,
            };
      result = { id: await rpc("ks_create_table", args) };
    } else if (method === "POST" && path === "tables/details") {
      await requireWorkspace(true);
      const { id, capacity, area } = v.tableUpdateSchema.parse(input);
      await rpc("ks_update_table_details", {
        p_id: id,
        p_capacity: capacity,
        p_area: area || null,
      });
      result = { ok: true };
    } else if (method === "POST" && path === "tables/status") {
      await requireWorkspace(true);
      const { id, active } = z
        .object({ id: z.uuid(), active: z.boolean() })
        .parse(input);
      await rpc("ks_table_status", { p_id: id, p_active: active });
      result = { ok: true };
    } else if (method === "GET" && path === "table") {
      const id = z.uuid().safeParse(request.nextUrl.searchParams.get("code"));
      const table = id.success
        ? ((await rpc("ks_public_table", {
            p_id: id.data,
          })) as CustomerTable | null)
        : null;
      if (!table)
        throw new ApiError(
          "This table is unavailable. Scan the QR code at your table again.",
          404,
        );
      if (
        table.pinRequired &&
        table.visitId &&
        request.headers.has(customerVisitHeader)
      ) {
        const guest = await guestKey(request);
        table.accessGranted = await customerRpc(
          request,
          "ks_table_has_access",
          {
            p_visit: table.visitId,
            p_guest_key: guest,
          },
        );
        if (table.accessGranted) {
          try {
            table.bill = await customerRpc(request, "ks_customer_dining_bill", {
              p_visit: table.visitId,
              p_guest_key: guest,
            });
          } catch (error) {
            // Keep orders and the table PIN usable until the billing migration is applied.
            if (!(
              error &&
              typeof error === "object" &&
              "code" in error &&
              error.code === "PGRST202"
            ))
              throw error;
          }
        }
      }
      result = table;
    } else if (method === "POST" && path === "table/access") {
      const { tableId, visitId, pin } = z
        .object({
          tableId: z.uuid(),
          visitId: z.uuid(),
          pin: z.string().regex(/^[0-9]{4}$/),
        })
        .parse(input);
      if (!request.headers.has(customerVisitHeader))
        throw new ApiError(
          "Start a customer visit before entering the PIN.",
          400,
        );
      const outcome = await customerRpc(request, "ks_verify_table_pin", {
        p_table: tableId,
        p_visit: visitId,
        p_pin: pin,
        p_guest_key: await guestKey(request),
      });
      if (outcome === "incorrect")
        throw new ApiError("Incorrect table PIN. Try again.", 403);
      if (outcome === "limited")
        throw new ApiError(
          "Too many PIN attempts. Wait a few minutes before trying again.",
          429,
        );
      if (outcome !== "granted")
        throw new ApiError(
          "This table visit has ended. Ask staff for the current PIN.",
          409,
        );
      result = { ok: true };
    } else if (
      method === "GET" &&
      /^(orders|workspace\/orders)\/[^/]+\/invoice$/.test(path)
    ) {
      const workspace = path.startsWith("workspace/");
      const id = z.uuid().parse(path.split("/").at(-2));
      let invoice: OrderInvoice;
      if (workspace) {
        await requireWorkspace();
        invoice = await rpc("ks_order_invoice", {
          p_order_id: id,
          p_workspace: true,
        });
      } else {
        invoice = await customerRpc(request, "ks_order_invoice", {
          p_order_id: id,
          p_guest_key: await guestKey(request),
        });
      }
      const bytes = await generateInvoicePdf(invoice);
      return new Response(new Uint8Array(bytes), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${invoiceFilename(invoice)}"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } else if (method === "POST" && path === "table/bill") {
      const { visitId, method: paymentMethod } = z
        .object({
          visitId: z.uuid(),
          method: z.enum(checkoutPaymentMethods),
        })
        .parse(input);
      result = await customerRpc(request, "ks_start_dining_bill", {
        p_visit: visitId,
        p_guest_key: await guestKey(request),
        p_method: paymentMethod,
      });
    } else if (method === "GET" && path === "orders") {
      result = await customerRpc(request, "ks_customer_orders", {
        p_guest_key: await guestKey(request),
      });
    } else if (method === "POST" && path === "orders") {
      const { id, tableCode, ...data } = v.orderSchema.parse(input);
      await customerRpc(
        request,
        tableCode ? "ks_place_table_order" : "ks_place_order",
        {
          p_id: id,
          p_guest_key: await guestKey(request),
          p_data: data,
          ...(tableCode ? { p_table: tableCode } : {}),
        },
      );
      result = { id };
    } else if (method === "POST" && path === "reviews") {
      const { orderId, itemId, rating, comment } = z
        .object({
          orderId: z.uuid(),
          itemId: z.uuid().nullish(),
          rating: z.number().int().min(1).max(5),
          comment: z.string().trim().min(1).max(1000),
        })
        .parse(input);
      result = await customerRpc(request, "ks_submit_review", {
        p_order_id: orderId,
        p_guest_key: await guestKey(request),
        p_menu_item_id: itemId ?? null,
        p_rating: rating,
        p_comment: comment,
      });
    } else if (
      (method === "GET" && path === "trace-orders") ||
      (method === "POST" && path === "trace-orders/actions")
    ) {
      const { membership } = await requireWorkspace();
      if (membership.role !== "employee" && membership.role !== "owner")
        throw new ApiError(
          "Trace Orders is not available to this account.",
          403,
        );
      if (method === "GET") {
        const response = await snapshotResponse(
          request,
          "trace-orders",
          ({
            traced,
            orders,
          }: {
            traced: TraceOrder[];
            orders: Workspace["orders"];
          }) => mergeOrdersIntoTrace(traced, orders),
        );
        if (response) return response;
        const [traced, workspace]: [TraceOrder[], Workspace] =
          await Promise.all([rpc("ks_trace_orders"), rpc("ks_workspace")]);
        result = mergeOrdersIntoTrace(traced, workspace.orders);
      } else {
        const data = v.traceOrderActionSchema.parse(input);
        result = await rpc("ks_trace_order_action", {
          p_request_id: data.requestId,
          p_order_id: data.orderId,
          p_action: data.action,
          p_item_id: data.action === "complete_portion" ? data.itemId : null,
          p_expected_completed:
            data.action === "complete_portion" ? data.expectedCompleted : null,
        });
      }
    } else if (method === "POST" && path === "dining-tables/payment") {
      await requireWorkspace();
      const { visitId, amountCents } = z
        .object({
          visitId: z.uuid(),
          amountCents: z.number().int().nonnegative(),
        })
        .parse(input);
      result = {
        paidAt: await rpc("ks_confirm_dining_bill", {
          p_visit: visitId,
          p_amount_cents: amountCents,
        }),
      };
    } else if (method === "POST" && path === "orders/payment") {
      await requireWorkspace();
      const { id } = z.object({ id: z.uuid() }).parse(input);
      result = {
        paidAt: await rpc("ks_confirm_counter_payment", { p_id: id }),
      };
    } else if (method === "POST" && path === "orders/status") {
      await requireWorkspace();
      const data = z
        .object({
          id: z.uuid(),
          status: z.enum([
            "CONFIRMED",
            "REJECTED",
            "CANCELLED",
            "PREPARING",
            "READY",
            "COMPLETED",
          ]),
        })
        .parse(input);
      await rpc("ks_order_status", { p_id: data.id, p_status: data.status });
      result = { ok: true };
    } else if (method === "POST" && path === "waste/expired") {
      const { db } = await requireWorkspace();
      const { batchIds, requestId } = z
        .object({ batchIds: z.array(z.uuid()).nonempty(), requestId: z.uuid() })
        .parse(input);
      let disposed = 0;
      let failed = 0;
      for (const batchId of new Set(batchIds)) {
        const adjustment = await db.rpc("ks_dispose_expired_batch", {
          p_batch_id: batchId,
          p_request_id: deterministicUuid(requestId, batchId),
        });
        if (adjustment.error?.code === "PGRST202")
          throw new ApiError(
            "Apply the Waste History database migration to record expired stock.",
            503,
          );
        if (adjustment.error) failed++;
        else if (adjustment.data === true) disposed++;
      }
      result = { disposed, failed };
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
    } else if (method === "POST" && path === "deductions") {
      await requireWorkspace();
      const data = v.recipeDeductionSchema.parse(input);
      try {
        const id = await rpc("ks_deduct_recipes", {
          p_id: data.requestId,
          p_data: { lines: data.lines },
        });
        result = { id };
      } catch (err) {
        const errCode =
          typeof err === "object" && err && "code" in err
            ? String(err.code)
            : "";
        if (errCode !== "PGRST202") throw err;
        const ws = (await rpc("ks_workspace")) as Workspace;
        const requiredByIng = new Map<string, number>();
        for (const line of data.lines) {
          const menuItem = ws.menu.find((m) => m.id === line.itemId);
          if (!menuItem || !menuItem.recipes.length) {
            throw new ApiError(
              "A selected menu item or recipe is unavailable.",
            );
          }
          for (const r of menuItem.recipes) {
            requiredByIng.set(
              r.ingredientId,
              (requiredByIng.get(r.ingredientId) ?? 0) +
                r.quantity * line.quantity,
            );
          }
        }
        const today = new Date().toLocaleDateString("en-CA", {
          timeZone: "Asia/Kuala_Lumpur",
        });
        const allocations: { batchId: string; taken: number }[] = [];
        for (const [ingredientId, needed] of requiredByIng.entries()) {
          let remaining = needed;
          const eligibleBatches = ws.batches
            .filter(
              (b) =>
                b.ingredient_id === ingredientId &&
                b.quantity > 0 &&
                (!b.expiry_date || b.expiry_date >= today),
            )
            .sort((a, b) => {
              if (a.expiry_date && b.expiry_date)
                return a.expiry_date.localeCompare(b.expiry_date);
              if (a.expiry_date) return -1;
              if (b.expiry_date) return 1;
              return a.received_date.localeCompare(b.received_date);
            });
          for (const batch of eligibleBatches) {
            const taken = Math.min(remaining, batch.quantity);
            if (taken > 0) {
              allocations.push({ batchId: batch.id, taken });
              remaining = Number((remaining - taken).toFixed(4));
            }
            if (remaining <= 0) break;
          }
          if (remaining > 0) {
            const ingName =
              ws.ingredients.find((i) => i.id === ingredientId)?.name ??
              "ingredient";
            throw new ApiError(
              `Insufficient unexpired stock for ${ingName}. Receive more stock before confirming.`,
            );
          }
        }
        for (const alloc of allocations) {
          await rpc("ks_record_waste", {
            p_id: alloc.batchId,
            p_quantity: alloc.taken,
            p_request_id: deterministicUuid(data.requestId, alloc.batchId),
          });
        }
        result = { id: data.requestId };
      }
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
      message = request.nextUrl.pathname.endsWith("/reviews")
        ? "Reviews are not ready yet. Please try again later."
        : "Database setup is pending. Apply the KitchenSync SQL migrations in Supabase.";
      status = 503;
    } else if (code === "23505") {
      message = "A record with these details already exists.";
      status = 409;
    } else if (code === "23503") {
      message =
        request.method === "DELETE" &&
        request.nextUrl.pathname.endsWith("/ingredients")
          ? "This ingredient is used by a recipe or stock history and cannot be deleted. Create a replacement ingredient if needed."
          : request.method === "DELETE" &&
              request.nextUrl.pathname.endsWith("/suppliers")
            ? "This supplier is used by ingredients. Reassign them before deleting it."
            : "This record is linked to other records or does not belong to your company.";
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
