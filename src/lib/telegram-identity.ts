import type { User } from "@supabase/supabase-js";
import { localMalaysianMobile } from "@/components/customer/phone";

export const telegramProvider = "custom:telegram";

// Only use the identity verified by Supabase's OIDC exchange. User-editable
// metadata and the staff session are never evidence of a phone number.
// Supabase copies Telegram's phone claims into custom_claims when they are in
// the provider's allowlist. Its own top-level phone_verified is always false
// for this provider, so it must not be read as a rejection.
export function telegramIdentity(user: Pick<User, "identities"> | null) {
  const data = user?.identities?.find(
    (entry) => entry.provider === telegramProvider,
  )?.identity_data;
  const claims = data?.custom_claims;
  const number = claims?.phone_number;
  if (typeof number !== "string" && typeof number !== "number") return null;
  const phone = localMalaysianMobile(String(number));
  if (!phone || String(claims.phone_number_verified ?? true) !== "true")
    return null;
  return { phone, name: typeof data?.name === "string" ? data.name : "" };
}
