import { randomInt } from "node:crypto";
import type { SupabaseClient, User } from "@supabase/supabase-js";

export class ForgotPasswordError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
    this.name = "ForgotPasswordError";
  }
}

const UPPERCASE = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWERCASE = "abcdefghijkmnopqrstuvwxyz";
const DIGITS = "23456789";
const SYMBOLS = "!@#$%*-_?";
const ALL_CHARS = UPPERCASE + LOWERCASE + DIGITS + SYMBOLS;

export const FORGOT_PASSWORD_COOLDOWN_MS = 60_000;
export const FORGOT_PASSWORD_MESSAGE =
  "If an active account exists for that email, a randomized temporary password has been sent to your inbox.";

export type TemporaryPasswordMailer = (payload: {
  to: string;
  temporaryPassword: string;
}) => Promise<void>;

export function generateTemporaryPassword(length = 14): string {
  const safeLength = Math.max(12, Math.min(128, Math.floor(length)));
  const chars = [
    UPPERCASE[randomInt(0, UPPERCASE.length)],
    LOWERCASE[randomInt(0, LOWERCASE.length)],
    DIGITS[randomInt(0, DIGITS.length)],
    SYMBOLS[randomInt(0, SYMBOLS.length)],
  ];
  while (chars.length < safeLength) {
    chars.push(ALL_CHARS[randomInt(0, ALL_CHARS.length)]);
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i + 1);
    const swap = chars[i];
    chars[i] = chars[j];
    chars[j] = swap;
  }
  return chars.join("");
}

export async function findAuthUserByEmail(
  admin: SupabaseClient,
  email: string,
): Promise<User | null> {
  const target = email.trim().toLowerCase();
  let page = 1;
  const perPage = 1000;
  while (true) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const match = data.users.find(
      (user) => user.email?.trim().toLowerCase() === target,
    );
    if (match) return match;
    if (!data.nextPage || data.users.length < perPage) return null;
    page = data.nextPage;
  }
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function buildTemporaryPasswordEmail({
  temporaryPassword,
  loginUrl,
}: {
  temporaryPassword: string;
  loginUrl: string;
}) {
  const safePassword = escapeHtml(temporaryPassword);
  const safeLoginUrl = escapeHtml(loginUrl);
  const subject = "Your KitchenSync temporary password";
  const text = [
    "KitchenSync Password Reset",
    "",
    "Your account password has been reset. Use this temporary password to sign in:",
    "",
    temporaryPassword,
    "",
    `Sign in here: ${loginUrl}`,
    "",
    "After signing in, open your account menu in the sidebar and choose Change password to set a new personal password.",
  ].join("\n");

  const html = `
    <div style="font-family: Arial, Helvetica, sans-serif; color: #2a2a2a; max-width: 520px; margin: 0 auto; padding: 24px; background: #f7f6f0; border: 1px solid #d6d7cd; border-radius: 8px;">
      <p style="margin: 0 0 8px; font-size: 11px; letter-spacing: 1.5px; color: #426b47; font-weight: 700;">KITCHENSYNC · PASSWORD RESET</p>
      <h1 style="margin: 0 0 12px; font-size: 22px; color: #243b27;">Your temporary password</h1>
      <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.6; color: #4a4f49;">
        Your KitchenSync password has been reset. Use the randomized temporary password below to sign in:
      </p>
      <div style="margin: 0 0 18px; padding: 14px 16px; background: #ffffff; border: 1px solid #d6d7cd; border-radius: 6px; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 18px; font-weight: 700; letter-spacing: 1px; color: #243b27; text-align: center;">
        ${safePassword}
      </div>
      <p style="margin: 0 0 18px;">
        <a href="${safeLoginUrl}" style="display: inline-block; padding: 11px 18px; background: #426b47; color: #fffaf2; text-decoration: none; border-radius: 5px; font-size: 13px; font-weight: 600;">
          Sign in to KitchenSync
        </a>
      </p>
      <p style="margin: 0; font-size: 12px; line-height: 1.6; color: #6b6f68;">
        Once signed in, please open your account menu and choose <strong>Change password</strong> to replace this temporary password with one of your own.
      </p>
    </div>
  `.trim();

  return { subject, text, html };
}

export async function resetPasswordWithTemporaryEmail({
  admin,
  sendEmail,
  email,
  cooldowns,
  now = () => Date.now(),
}: {
  admin: SupabaseClient;
  sendEmail: TemporaryPasswordMailer;
  email: string;
  cooldowns?: Map<string, number>;
  now?: () => number;
}): Promise<{ ok: true; message: string }> {
  const normalizedEmail = email.trim().toLowerCase();
  const currentTime = now();

  if (cooldowns) {
    for (const [key, expiresAt] of cooldowns.entries()) {
      if (expiresAt <= currentTime) cooldowns.delete(key);
    }
    const existingExpiry = cooldowns.get(normalizedEmail);
    if (existingExpiry && existingExpiry > currentTime) {
      throw new ForgotPasswordError(
        "A temporary password was already requested recently. Please wait a minute and check your inbox.",
        429,
      );
    }
    cooldowns.set(normalizedEmail, currentTime + FORGOT_PASSWORD_COOLDOWN_MS);
  }

  const user = await findAuthUserByEmail(admin, normalizedEmail);
  if (!user || (!user.email_confirmed_at && !user.confirmed_at)) {
    return { ok: true, message: FORGOT_PASSWORD_MESSAGE };
  }

  const temporaryPassword = generateTemporaryPassword();

  // Send the temporary password first so a delivery failure never locks out
  // the user's current working password.
  await sendEmail({
    to: user.email ?? normalizedEmail,
    temporaryPassword,
  });

  const { error: updateError } = await admin.auth.admin.updateUserById(
    user.id,
    {
      password: temporaryPassword,
      user_metadata: {
        ...(user.user_metadata ?? {}),
        must_change_password: true,
      },
    },
  );
  if (updateError) {
    throw new ForgotPasswordError(
      "Could not finish resetting your password. Please try again.",
      500,
    );
  }

  return { ok: true, message: FORGOT_PASSWORD_MESSAGE };
}
