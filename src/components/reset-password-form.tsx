"use client";

import Link from "next/link";
import { ArrowRight, KeyRound } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/backend/client";
import type { RecoveryCredential } from "@/lib/backend/forgot-password";
import styles from "./sign-in-dialog.module.css";

export function ResetPasswordForm({
  credential,
}: {
  credential: RecoveryCredential | null;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  return (
    <div className={styles.content}>
      <header className={styles.intro}>
        <h1 id="reset-password-heading">
          {success ? "Password updated" : "Reset your password"}
        </h1>
        <p>
          {success
            ? "Sign in with your new password."
            : credential
              ? "Choose a new password of at least 8 characters."
              : "Your reset link is missing or invalid. Request a new link from the sign-in page."}
        </p>
      </header>
      {credential && !success ? (
        <form
          className={styles.form}
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            const fields = new FormData(event.currentTarget);
            const newPassword = String(fields.get("password"));
            if (newPassword !== fields.get("confirmPassword")) {
              setError("Passwords do not match.");
              return;
            }
            setError("");
            setBusy(true);
            try {
              await api("auth/reset-password", { credential, newPassword });
              setSuccess(true);
              window.history.replaceState(null, "", "/reset-password");
            } catch (error) {
              setError(
                error instanceof Error
                  ? error.message
                  : "Could not update your password.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className={styles.field}>
            <KeyRound className={styles.fieldIcon} aria-hidden="true" />
            <span className={styles.fieldText}>
              <span>New password</span>
              <input
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
              />
            </span>
          </label>
          <label className={styles.field}>
            <KeyRound className={styles.fieldIcon} aria-hidden="true" />
            <span className={styles.fieldText}>
              <span>Confirm password</span>
              <input
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
              />
            </span>
          </label>
          {error && (
            <p className="registration-notice is-error" role="alert">
              {error}
            </p>
          )}
          <div className={styles.actions}>
            <Link className={styles.secondary} href="/login">
              Back to sign in
            </Link>
            <button type="submit" className={styles.submit} disabled={busy}>
              {busy ? "Updating…" : "Update password"}
              <span className={styles.submitIcon}>
                <ArrowRight size={17} aria-hidden="true" />
              </span>
            </button>
          </div>
        </form>
      ) : (
        <div className={styles.form}>
          <Link className={styles.submit} href="/login">
            Back to sign in
            <span className={styles.submitIcon}>
              <ArrowRight size={17} aria-hidden="true" />
            </span>
          </Link>
        </div>
      )}
    </div>
  );
}
