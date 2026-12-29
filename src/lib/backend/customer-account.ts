import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { telegramIdentity, telegramProvider } from "@/lib/telegram-identity";
import { accountVisitId, isVisitToken } from "@/lib/customer-visit";
import { ApiError } from "./server";

export async function authenticatedCustomer(
  expectedId: string,
  db?: Awaited<ReturnType<typeof createClient>>,
) {
  db ??= await createClient("customer");
  const {
    data: { user },
  } = await db.auth.getUser();
  const telegram = telegramIdentity(user);
  if (!user || user.id !== expectedId || !telegram)
    throw new ApiError("Please sign in again with Telegram.", 401);
  return { db, user, telegram };
}

export async function customerAccount(
  action: string,
  method: string,
  input: unknown,
  visit: string | null,
  appOrigin: string,
) {
  const db = await createClient("customer");
  if (method === "GET" && action === "session") {
    const {
      data: { user },
    } = await db.auth.getUser();
    const telegram = telegramIdentity(user);
    if (!user || !telegram)
      throw new ApiError(
        "Please approve sharing your verified Malaysian number in Telegram.",
        401,
      );
    return { id: user.id, phone: telegram.phone };
  }
  if (method === "POST") {
    if (action === "telegram") {
      const { data, error } = await db.auth.signInWithOAuth({
        provider: telegramProvider,
        options: {
          redirectTo: appOrigin + "/auth/customer",
          scopes: "openid profile phone",
          skipBrowserRedirect: true,
        },
      });
      if (error || !data.url)
        throw new ApiError(
          "Telegram sign-in is unavailable. Please try again or continue as a guest.",
          503,
        );
      return { url: data.url };
    }
    if (action === "logout") {
      const expected = visit && accountVisitId(visit);
      const {
        data: { user },
      } = await db.auth.getUser();
      if (!user || user.id !== expected) return { ok: true };
      const { error } = await db.auth.signOut({ scope: "local" });
      if (error) throw error;
      return { ok: true };
    }
  }
  const id = visit && accountVisitId(visit);
  if (!id) throw new ApiError("Sign in to your customer account.", 401);
  const { telegram, db: customer } = await authenticatedCustomer(id, db);
  if (method === "GET" && action === "profile") {
    const { data, error } = await customer
      .from("profiles")
      .select("full_name,address")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    return {
      name: data?.full_name || telegram.name,
      phone: telegram.phone,
      address: data?.address ?? "",
    };
  }
  if (method === "POST") {
    if (action === "profile") {
      const data = z
        .strictObject({
          name: z.string().trim().min(1).max(120),
          address: z.string().trim().max(500),
        })
        .parse(input);
      const { error } = await customer.rpc("ks_save_profile", {
        p_name: data.name,
        p_phone: telegram.phone,
        p_address: data.address,
      });
      if (error) throw error;
      return { ok: true };
    }
    if (action === "claim") {
      const { token } = z
        .object({ token: z.string().refine(isVisitToken) })
        .parse(input);
      const { data, error } = await customer.rpc("ks_claim_customer_orders", {
        p_guest_key: createHash("sha256").update(token).digest("hex"),
      });
      if (error?.code === "PGRST202")
        throw new ApiError(
          "Order linking is awaiting the customer history database update. Keep this visit open and retry after setup.",
          503,
        );
      if (error) throw error;
      return { count: data };
    }
  }
  throw new ApiError("Customer action not found.", 404);
}
