// Finish the Supabase Telegram provider after it is created in the dashboard,
// which has no field for the claims allowlist. Safe to run again.
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key)
  throw new Error(
    "Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local.",
  );
const { customProviders } = createClient(url, key, {
  auth: { persistSession: false },
}).auth.admin;
const { data, error } = await customProviders.updateProvider(
  "custom:telegram",
  {
    scopes: ["openid", "profile", "phone"],
    custom_claims_allowlist: ["phone_number", "phone_number_verified"],
    email_optional: true,
  },
);
if (error) {
  console.error(
    `Could not update the Telegram provider: ${error.message}. Create it in Supabase first.`,
  );
  process.exitCode = 1;
} else {
  console.log(
    `Telegram provider ${data.enabled ? "enabled" : "saved but disabled"}. Claims: ${data.custom_claims_allowlist?.join(", ") || "none returned"}.`,
  );
}
