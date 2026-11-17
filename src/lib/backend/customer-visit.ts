import { createClient } from "@supabase/supabase-js";

export function createCustomerVisitClient(
  url: string,
  key: string,
  fetcher?: typeof fetch,
) {
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    ...(fetcher ? { global: { fetch: fetcher } } : {}),
  });
}
