import "server-only";

// Delivery needs the switch, the scheduler's secret, Gmail and database access.
export function expiryEmailEnabled() {
  return (
    process.env.EXPIRY_EMAIL_ENABLED === "true" &&
    Boolean(
      process.env.CRON_SECRET &&
      process.env.GMAIL_USER &&
      process.env.GMAIL_APP_PASSWORD &&
      process.env.SUPABASE_SERVICE_ROLE_KEY &&
      process.env.NEXT_PUBLIC_APP_URL,
    )
  );
}
