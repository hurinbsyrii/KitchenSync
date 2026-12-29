import type { SupabaseClient } from "@supabase/supabase-js";
import {
  expiryEmailLines,
  expiryMessage,
  type ExpirySnapshot,
} from "@/lib/expiry-email";

export type ExpiryMail = {
  to: string;
  subject: string;
  text: string;
  html: string;
};
// Returns the provider's message ID once the message is accepted.
export type SendExpiryMail = (mail: ExpiryMail) => Promise<string>;

export async function deliverExpiryEmails({
  db,
  send,
  daily,
  origin,
  now = Date.now(),
}: {
  db: Pick<SupabaseClient, "rpc">;
  // Omit to count pending emails without sending or recording them.
  send?: SendExpiryMail;
  daily: boolean;
  origin: string;
  now?: number;
}) {
  const { data, error } = await db.rpc("ks_expiry_companies", {
    p_daily: daily,
  });
  if (error) throw error;
  const result = { restaurants: 0, pending: 0, sent: 0, failed: 0 };
  for (const company of data as string[]) {
    result.restaurants++;
    // One failed restaurant or address must not block the others. Anything
    // unrecorded is picked up again by the next scheduled run.
    try {
      const snapshot = await db.rpc("ks_expiry_snapshot", {
        p_company: company,
        p_daily: daily,
      });
      if (snapshot.error) throw snapshot.error;
      if (!snapshot.data) continue;
      const { name, batches, recipients } = snapshot.data as ExpirySnapshot;
      const lines = expiryEmailLines(batches, daily, now);
      for (const recipient of recipients) {
        const message = expiryMessage(name, lines, recipient, daily, origin);
        if (!message) continue;
        result.pending++;
        if (!send) continue;
        try {
          const id = await send({
            to: recipient.email,
            subject: message.subject,
            text: message.text,
            html: message.html,
          });
          const recorded = await db.rpc("ks_record_expiry_delivery", {
            p_company: company,
            p_user: recipient.id,
            p_keys: message.keys,
            p_provider: id,
          });
          if (recorded.error) throw recorded.error;
          result.sent++;
        } catch (cause) {
          result.failed++;
          console.error("Expiry email failed", company, reason(cause));
        }
      }
    } catch (cause) {
      result.failed++;
      console.error("Expiry reminders failed", company, reason(cause));
    }
  }
  return result;
}

// Mail errors can contain the recipient's address, so log only their code.
function reason(cause: unknown) {
  return (cause as { code?: string } | null)?.code ?? "unknown";
}
