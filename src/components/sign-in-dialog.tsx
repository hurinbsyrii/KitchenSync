"use client";

import Link from "next/link";
import { api } from "@/lib/backend/client";
import { useDialogBackdrop } from "@/lib/use-dialog-backdrop";
import { ArrowRight, AtSign, Eye, EyeOff, KeyRound, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import styles from "./sign-in-dialog.module.css";

export function SignInContent({
  headingId,
  onRegister,
  standalone = false,
}: {
  headingId: string;
  onRegister?: () => void;
  standalone?: boolean;
}) {
  const fieldId = useId();
  const Heading = standalone ? "h1" : "h2";
  const [mode, setMode] = useState<"signin" | "forgot">("signin");
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeError, setNoticeError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  if (mode === "forgot") {
    return (
      <div className={styles.content}>
        <header className={styles.intro}>
          <Heading id={headingId}>Reset your password</Heading>
          <p>Enter your account email to receive a temporary password.</p>
        </header>
        <form
          className={styles.form}
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            setNotice("");
            setNoticeError(false);
            try {
              const result = await api<{ ok: boolean; message: string }>(
                "auth/forgot-password",
                { email: email.trim() },
              );
              setNotice(result.message);
              setNoticeError(false);
            } catch (error) {
              setNotice(
                error instanceof Error
                  ? error.message
                  : "Could not reset your password.",
              );
              setNoticeError(true);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className={styles.field} htmlFor={`${fieldId}-forgot-email`}>
            <AtSign className={styles.fieldIcon} aria-hidden="true" />
            <span className={styles.fieldText}>
              <span>Email address</span>
              <input
                id={`${fieldId}-forgot-email`}
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@yourbusiness.com"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setNotice("");
                  setNoticeError(false);
                }}
                maxLength={254}
                required
              />
            </span>
          </label>
          <div className={styles.actions}>
            <button
              className={styles.secondary}
              type="button"
              disabled={busy}
              onClick={() => {
                setMode("signin");
                setNotice("");
                setNoticeError(false);
              }}
            >
              Back to sign in
            </button>
            <button type="submit" className={styles.submit} disabled={busy}>
              {busy ? "Sending…" : "Send temporary password"}
              <span className={styles.submitIcon}>
                <ArrowRight size={17} aria-hidden="true" />
              </span>
            </button>
          </div>
          {notice && (
            <p
              role={noticeError ? "alert" : "status"}
              className={
                noticeError
                  ? "registration-notice is-error"
                  : "registration-notice"
              }
            >
              {notice}
            </p>
          )}
        </form>
      </div>
    );
  }

  return (
    <div className={styles.content}>
      <header className={styles.intro}>
        <Heading id={headingId}>Sign in</Heading>
        <p>Welcome back to your KitchenSync workspace.</p>
      </header>
      <form
        className={styles.form}
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          const form = new FormData(event.currentTarget);
          setBusy(true);
          setNotice("");
          setNoticeError(false);
          try {
            const result = await api<{ redirect: string }>("auth/login", {
              email: email.trim(),
              password: String(form.get("password")),
            });
            window.location.assign(result.redirect);
          } catch (error) {
            setNotice(
              error instanceof Error ? error.message : "Sign-in failed.",
            );
            setNoticeError(true);
          } finally {
            setBusy(false);
          }
        }}
        onChange={() => {
          setNotice("");
          setNoticeError(false);
        }}
      >
        <label className={styles.field} htmlFor={`${fieldId}-email`}>
          <AtSign className={styles.fieldIcon} aria-hidden="true" />
          <span className={styles.fieldText}>
            <span>Email address</span>
            <input
              id={`${fieldId}-email`}
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@yourbusiness.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              maxLength={254}
              required
            />
          </span>
        </label>
        <div className={styles.field}>
          <KeyRound className={styles.fieldIcon} aria-hidden="true" />
          <div className={styles.fieldText}>
            <label htmlFor={`${fieldId}-password`}>Password</label>
            <input
              id={`${fieldId}-password`}
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Enter your password"
              maxLength={128}
              required
            />
          </div>
          <button
            className={styles.passwordToggle}
            type="button"
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            onClick={() => setShowPassword(!showPassword)}
          >
            {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondary}
            disabled={busy}
            onClick={() => {
              setMode("forgot");
              setNotice("");
              setNoticeError(false);
            }}
          >
            Forgot password?
          </button>
          <button type="submit" className={styles.submit} disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
            <span className={styles.submitIcon}>
              <ArrowRight size={17} aria-hidden="true" />
            </span>
          </button>
        </div>
        {notice && (
          <p
            role={noticeError ? "alert" : "status"}
            className={
              noticeError
                ? "registration-notice is-error"
                : "registration-notice"
            }
          >
            {notice}
          </p>
        )}
      </form>
      {onRegister ? (
        <button className="dialog-back" type="button" onClick={onRegister}>
          New here? Register your business
        </button>
      ) : !standalone ? (
        <Link className="dialog-back" href="/register">
          New here? Register your business
        </Link>
      ) : null}
    </div>
  );
}

export default function SignInDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const backdrop = useDialogBackdrop(onClose);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="account-dialog signin-glass"
      aria-labelledby={headingId}
      onCancel={onClose}
      onClose={onClose}
      {...backdrop}
    >
      <button
        className="dialog-close"
        type="button"
        onClick={onClose}
        aria-label="Close sign-in dialog"
      >
        <X size={20} />
      </button>
      {open && <SignInContent headingId={headingId} />}
    </dialog>
  );
}
