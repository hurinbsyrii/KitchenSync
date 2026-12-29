import { createHash, timingSafeEqual } from "node:crypto";
import nodemailer from "nodemailer";
import { expiryEmailEnabled } from "@/lib/backend/expiry-config";
import { deliverExpiryEmails } from "@/lib/backend/expiry-delivery";
import { sampleExpiryMessage } from "@/lib/expiry-email";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(
    digest(request.headers.get("authorization") ?? ""),
    digest("Bearer " + secret),
  );
}

// Called by Supabase Cron. Add ?preview=1 to count pending emails only.
// kind=test sends made-up stock to the sending Gmail account and nobody else.
export async function POST(request: Request) {
  if (!authorized(request))
    return Response.json({ error: "Not found." }, { status: 404 });
  const query = new URL(request.url).searchParams;
  const kind = query.get("kind");
  if (kind !== "daily" && kind !== "prepared" && kind !== "test")
    return Response.json(
      { error: "Choose daily, prepared or test." },
      { status: 400 },
    );
  const preview = kind !== "test" && query.get("preview") === "1";
  if (!preview && !expiryEmailEnabled())
    return Response.json({ enabled: false });

  const user = process.env.GMAIL_USER;
  const mailer = preview
    ? null
    : nodemailer.createTransport({
        service: "gmail",
        auth: { user, pass: process.env.GMAIL_APP_PASSWORD },
        pool: true,
        maxConnections: 1,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
      });
  const origin = process.env.NEXT_PUBLIC_APP_URL ?? new URL(request.url).origin;
  try {
    if (kind === "test") {
      await mailer!.sendMail({
        ...sampleExpiryMessage(origin),
        to: user!,
        from: { name: "KitchenSync", address: user! },
      });
      return Response.json({ test: "sent" });
    }
    const result = await deliverExpiryEmails({
      db: createAdminClient(),
      daily: kind === "daily",
      origin,
      send: mailer
        ? async (mail) =>
            (
              await mailer.sendMail({
                ...mail,
                from: { name: "KitchenSync", address: user! },
              })
            ).messageId
        : undefined,
    });
    return Response.json(result, { status: result.failed ? 502 : 200 });
  } catch (cause) {
    console.error(
      "Expiry email run failed",
      (cause as { code?: string } | null)?.code ?? "unknown",
    );
    return Response.json(
      { error: "Expiry email run failed." },
      { status: 500 },
    );
  } finally {
    mailer?.close();
  }
}
