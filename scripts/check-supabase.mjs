import nextEnv from "@next/env";
nextEnv.loadEnvConfig(process.cwd());
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key)
  throw new Error("Supabase URL or publishable key is missing.");
const response = await fetch(`${url}/rest/v1/rpc/ks_catalog`, {
  method: "POST",
  headers: { apikey: key, "Content-Type": "application/json" },
  body: "{}",
  signal: AbortSignal.timeout(20000),
});
if (response.ok) {
  const data = await response.json();
  console.log(
    `Supabase connected. Schema available; ${data.length} published restaurants.`,
  );
} else {
  const data = await response.json();
  console.log(
    `Supabase HTTP ${response.status}; code ${data.code || "unknown"}.`,
  );
  if (data.code === "PGRST202")
    console.log("KitchenSync migrations have not been applied.");
  process.exitCode = 1;
}
