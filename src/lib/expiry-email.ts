import type { Batch } from "./backend/types";
import { expiryEmailHtml } from "./expiry-email-html";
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
const malaysiaDate = new Intl.DateTimeFormat("en-MY", {
  timeZone: "Asia/Kuala_Lumpur",
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});
const quantity = new Intl.NumberFormat("en-MY", { maximumFractionDigits: 4 });

export type ExpiryLine = {
  key: string;
  deadline: number;
  daysLeft: number;
  name: string;
  amount: string;
  due: string;
  batch: string;
  text: string;
};

export function expiryEmailLines(
  batches: EmailBatch[],
  daily: boolean,
  now: number,
): ExpiryLine[] {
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
        : "Expires " +
          malaysiaDate.format(Date.parse(expiry.value + "T00:00:00+08:00"));
      const amount = quantity.format(batch.quantity) + " " + batch.unit;
      const shortId = batch.id.slice(0, 8);
      return [
        {
          key: batch.id + ":" + expiry.deadline + ":" + phase,
          deadline: expiry.deadline,
          daysLeft: reminder.daysLeft,
          name: batch.name,
          amount,
          due,
          batch: shortId,
          text: [batch.name, amount, due, "Batch " + shortId].join(" · "),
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
  const count = pending.length === 1 ? "1 batch" : pending.length + " batches";
  const verb = pending.length === 1 ? " expires " : " expire ";
  const title = daily
    ? count + verb + "within 7 days"
    : "Use " + count + " within 2 hours";
  const urgent = pending.filter((line) => line.daysLeft <= 1).length;
  const intro = !daily
    ? "This prepared stock is close to its use-by time. Use it soon to avoid waste."
    : urgent
      ? "Start with what expires by tomorrow, then plan the rest into this week’s menu."
      : "Nothing expires by tomorrow. Plan these into this week’s menu to avoid waste.";
  return {
    keys: pending.map((line) => line.key),
    subject: title + " · " + name.replace(/[\r\n]+/g, " "),
    html: expiryEmailHtml({
      restaurant: name,
      heading: title,
      intro,
      lines: pending,
      daily,
      origin,
    }),
    text: [
      name,
      title,
      intro,
      "",
      ...pending.map((line) => line.text),
      "",
      "Review inventory: " + new URL("/inventory", origin).href,
      "Times are in Malaysia time. Manage emails in Restaurant settings.",
    ].join("\n"),
  };
}

// Made-up stock for checking the design in a real inbox.
export function sampleExpiryMessage(origin: string, now = Date.now()) {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
  });
  const batches = [
    { name: "Chicken thigh", quantity: 5, unit: "kg", days: 0 },
    { name: "Coconut milk", quantity: 2.5, unit: "L", days: 1 },
    { name: "Kangkung", quantity: 1200, unit: "g", days: 3 },
    { name: "Eggs", quantity: 90, unit: "pcs", days: 6 },
  ].map(({ days, ...item }, index) => ({
    ...item,
    id: "sample-" + (index + 1),
    ingredient_id: "sample",
    received_date: day.format(now),
    expiry_date: day.format(now + days * 86_400_000),
  }));
  const message = expiryMessage(
    "Sample restaurant",
    expiryEmailLines(batches, true, now),
    { id: "sample", email: "", sent: [] },
    true,
    origin,
  )!;
  return {
    subject: "[Test] " + message.subject,
    text: message.text,
    html: message.html,
  };
}
