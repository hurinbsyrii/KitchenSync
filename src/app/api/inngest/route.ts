import { createHash } from "node:crypto";
import { Inngest } from "inngest";
import { serve } from "inngest/next";
import { Resend } from "resend";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  expiryEmailLines,
  expiryMessage,
  type ExpirySnapshot,
} from "@/lib/expiry-email";

// Allow inspection with the local Inngest dev server while sending is disabled.
const localPreview =
  process.env.NODE_ENV === "development" &&
  process.env.EXPIRY_EMAIL_ENABLED !== "true";
const client = new Inngest({
  id: "kitchensync",
  isDev: localPreview || undefined,
});

async function deliver(company: string, daily: boolean) {
  const from = process.env.RESEND_FROM_EMAIL;
  const origin = process.env.NEXT_PUBLIC_APP_URL;
  if (!process.env.RESEND_API_KEY || !from || !origin)
    throw new Error(
      "Configure Resend and the KitchenSync URL before sending reminders.",
    );
  const db = createAdminClient();
  const { data, error } = await db.rpc("ks_expiry_snapshot", {
    p_company: company,
    p_daily: daily,
  });
  if (error) throw error;
  if (!data) return 0;
  const { name, batches, recipients } = data as ExpirySnapshot;
  const lines = expiryEmailLines(batches, daily, Date.now());
  const resend = new Resend(process.env.RESEND_API_KEY);
  let delivered = 0;
  let failures = 0;
  for (const recipient of recipients) {
    const message = expiryMessage(name, lines, recipient, daily, origin);
    if (!message) continue;
    const { keys, subject, text } = message;
    const payload = { from, to: recipient.email, subject, text };
    const idempotencyKey = createHash("sha256")
      .update(JSON.stringify([company, recipient.id, keys]))
      .digest("hex");
    const response = await resend.emails.send(payload, { idempotencyKey });
    if (response.error) {
      failures++;
      continue;
    }
    const recorded = await db.rpc("ks_record_expiry_delivery", {
      p_company: company,
      p_user: recipient.id,
      p_keys: keys,
      p_provider: response.data.id,
    });
    if (recorded.error) throw recorded.error;
    delivered++;
  }
  if (failures)
    throw new Error("Resend rejected " + failures + " expiry emails.");
  return delivered;
}

function scheduledExpiry(daily: boolean) {
  return client.createFunction(
    {
      id: daily ? "daily-expiry-digest" : "prepared-stock-warning",
      triggers: [
        { cron: daily ? "TZ=Asia/Kuala_Lumpur 0 8 * * *" : "*/15 * * * *" },
      ],
      concurrency: 1,
      retries: 3,
    },
    async ({ step }) => {
      if (process.env.EXPIRY_EMAIL_ENABLED !== "true")
        return { enabled: false };
      if (!process.env.INNGEST_SIGNING_KEY)
        throw new Error(
          "Set the Inngest signing key before enabling email delivery.",
        );
      const companies = await step.run("restaurants", async () => {
        const { data, error } = await createAdminClient().rpc(
          "ks_expiry_companies",
          { p_daily: daily },
        );
        if (error) throw error;
        return data as string[];
      });
      // One failed tenant must not block delivery to another restaurant.
      const results = await Promise.allSettled(
        companies.map((company) =>
          step.run("restaurant-" + company, () => deliver(company, daily)),
        ),
      );
      const failed = results.find((result) => result.status === "rejected");
      if (failed) throw failed.reason;
      return { restaurants: companies.length };
    },
  );
}

export const { GET, POST, PUT } = serve({
  client,
  functions: [scheduledExpiry(true), scheduledExpiry(false)],
});
