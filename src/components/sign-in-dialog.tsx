"use client";

import Link from "next/link";
import { api } from "@/lib/backend/client";
import { useDialogBackdrop } from "@/lib/use-dialog-backdrop";
import { ArrowRight, Coffee, Eye, EyeOff, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

export function SignInContent({
  headingId,
  onRegister,
}: {
  headingId: string;
  onRegister?: () => void;
}) {
  const fieldId = useId();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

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
          try {
            const result = await api<{ redirect: string }>("auth/login", {
              email: String(form.get("email")),
              password: String(form.get("password")),
            });
            window.location.assign(result.redirect);
          } catch (error) {
            setNotice(
              error instanceof Error ? error.message : "Sign-in failed.",
            );
          } finally {
            setBusy(false);
          }
        }}
        onChange={() => setNotice("")}
      >
        <label htmlFor={`${fieldId}-email`}>
          Email address
          <input
            id={`${fieldId}-email`}
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@yourbusiness.com"
            maxLength={254}
            required
          />
        </label>
        <label htmlFor={`${fieldId}-password`}>Password</label>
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
          <p role="status" className="registration-notice">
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
