"use client";

import Link from "next/link";
import { api } from "@/lib/backend/client";
import { useDialogBackdrop } from "@/lib/use-dialog-backdrop";
import { ArrowRight, Coffee, Eye, EyeOff, KeyRound, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

export function SignInContent({
  headingId,
  onRegister,
}: {
  headingId: string;
  onRegister?: () => void;
}) {
  const fieldId = useId();
  const [mode, setMode] = useState<"signin" | "forgot">("signin");
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeError, setNoticeError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  if (mode === "forgot") {
    return (
      <>
        <KeyRound className="dialog-coffee" size={28} />
        <p className="eyebrow">PASSWORD RESET</p>
        <h2 id={headingId}>Reset your password.</h2>
        <p className="dialog-description">
          Enter your account email. We will reset your password directly and
          email you a randomized temporary password.
        </p>
        <form
          className="signin-form"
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
          <label htmlFor={`${fieldId}-forgot-email`}>
            Email address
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
          </label>
          <button type="submit" className="create-button" disabled={busy}>
            {busy ? "Sending temporary password…" : "Send temporary password"}{" "}
            <ArrowRight size={17} />
          </button>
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
        <button
          className="dialog-back"
          type="button"
          onClick={() => {
            setMode("signin");
            setNotice("");
            setNoticeError(false);
          }}
        >
          Back to sign in
        </button>
      </>
    );
  }

  return (
    <>
      <Coffee className="dialog-coffee" size={28} />
      <p className="eyebrow">WELCOME BACK</p>
      <h2 id={headingId}>Back to your kitchen.</h2>
      <p className="dialog-description">
        Sign in to your KitchenSync workspace.
      </p>
      <form
        className="signin-form"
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
        <label htmlFor={`${fieldId}-email`}>
          Email address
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
        </label>
        <div className="signin-password-header">
          <label htmlFor={`${fieldId}-password`}>Password</label>
          <button
            type="button"
            className="signin-forgot-link"
            onClick={() => {
              setMode("forgot");
              setNotice("");
              setNoticeError(false);
            }}
          >
            Forgot password?
          </button>
        </div>
        <div className="signin-password-wrap">
          <input
            id={`${fieldId}-password`}
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="Your password"
            maxLength={128}
            required
          />
          <button
            className="password-toggle"
            type="button"
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            onClick={() => setShowPassword(!showPassword)}
          >
            {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </div>
        <button type="submit" className="create-button" disabled={busy}>
          Sign in <ArrowRight size={17} />
        </button>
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
      ) : (
        <Link className="dialog-back" href="/register">
          New here? Register your business
        </Link>
      )}
    </>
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
