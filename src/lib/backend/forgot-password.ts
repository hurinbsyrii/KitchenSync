import type { SupabaseClient } from "@supabase/supabase-js";

export const FORGOT_PASSWORD_MESSAGE =
  "If an account exists for that email, you will receive a link to reset your password. Check your inbox and spam folder.";

export type RecoveryCredential = { tokenHash: string } | { code: string };

export async function requestPasswordReset(
  db: SupabaseClient,
  email: string,
  redirectTo: string,
) {
  const { error } = await db.auth.resetPasswordForEmail(
    email.trim().toLowerCase(),
    { redirectTo },
  );
  if (error) throw error;
  return { ok: true as const, message: FORGOT_PASSWORD_MESSAGE };
}

export async function verifyPasswordRecovery(
  db: SupabaseClient,
  credential: RecoveryCredential,
) {
  const { data, error } =
    "tokenHash" in credential
      ? await db.auth.verifyOtp({
          token_hash: credential.tokenHash,
          type: "recovery",
        })
      : await db.auth.exchangeCodeForSession(credential.code);
  if (error) throw error;
  if (!data.user || !data.session)
    throw new Error("Password recovery session is missing.");
  return data.user;
}
