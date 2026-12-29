import type { Batch } from "./backend/types";
import { stockExpiry, stockExpiryReminder } from "./stock-expiry";

export type ExpiryPreferences = {
  daily: boolean;
  prepared: boolean;
  employees: boolean;
};
export type EmailBatch = Batch & { name: string; unit: string };
export type ExpiryRecipient = { id: string; email: string; sent: string[] };
export type ExpirySnapshot = {
  name: string;
  batches: EmailBatch[];
  recipients: ExpiryRecipient[];
};

const malaysiaTime = new Intl.DateTimeFormat("en-MY", {
  timeZone: "Asia/Kuala_Lumpur",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const quantity = new Intl.NumberFormat("en-MY", { maximumFractionDigits: 4 });

export function expiryEmailLines(
  batches: EmailBatch[],
  daily: boolean,
  now: number,
) {
  return batches
    .flatMap((batch) => {
      const reminder = stockExpiryReminder(batch, now);
      if (!reminder) return [];
      const expiry = stockExpiry(batch, now);
      if (!daily && (!expiry.timed || expiry.status !== "Expiring soon"))
        return [];
      const phase = daily ? reminder.phase : "two-hours";
      const due = expiry.timed
        ? "Use by " + malaysiaTime.format(expiry.deadline) + " MYT"
        : "Expires " + expiry.value;
      return [
        {
          key: batch.id + ":" + expiry.deadline + ":" + phase,
          deadline: expiry.deadline,
          text:
            batch.name +
            " · " +
            quantity.format(batch.quantity) +
            " " +
            batch.unit +
            " · " +
            due +
            " · Batch " +
            batch.id.slice(0, 8),
        },
      ];
    })
    .sort((a, b) => a.deadline - b.deadline || a.key.localeCompare(b.key));
}

export function expiryMessage(
  name: string,
  lines: ReturnType<typeof expiryEmailLines>,
  recipient: ExpiryRecipient,
  daily: boolean,
  origin: string,
) {
  const sent = new Set(recipient.sent);
  const pending = lines.filter((line) => !sent.has(line.key));
  if (!pending.length) return null;
  const title = daily
    ? "Stock expiring within 7 days"
    : "Prepared stock due within 2 hours";
  return {
    keys: pending.map((line) => line.key),
    subject: title + " · " + name.replace(/[\r\n]+/g, " "),
    text: [
      name,
      title,
      "",
      ...pending.map((line) => line.text),
      "",
      "Review inventory: " + new URL("/inventory", origin).href,
      "Times are in Malaysia time. Manage emails in Restaurant settings.",
    ].join("\n"),
  };
}
