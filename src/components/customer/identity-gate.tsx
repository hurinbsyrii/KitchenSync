"use client";

import { ChefHat, Mail, UserRound } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useCustomer } from "./store-runtime";

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" width="21" height="21">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.27 5.48-4.8 7.18l7.73 6C44.38 38.03 46.98 31.88 46.98 24.55Z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.77-4.59l-7.98-6.2A23.9 23.9 0 0 0 0 24c0 3.87.93 7.51 2.56 10.78l7.97-6.19Z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.97 6.19C6.51 42.62 14.62 48 24 48Z"
      />
    </svg>
  );
}

export function IdentityGate() {
  const { ready, identity, continueAsGuest, continueWithEmail } = useCustomer();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [enteringEmail, setEnteringEmail] = useState(false);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const open = ready && !identity;

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      if (dialog.open) dialog.close();
    };
  }, [open]);

  async function submitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    try {
      const result = await continueWithEmail(email);
      setMessage(result.message);
      setError("");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Enter a valid email address.",
      );
    }
  }

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      className="ks-entry-dialog"
      aria-labelledby="ks-entry-title"
      aria-describedby="ks-entry-description"
      onCancel={(event) => event.preventDefault()}
    >
      <div className="ks-entry-brand">
        <ChefHat size={25} strokeWidth={1.7} /> KitchenSync
      </div>
      <h2 id="ks-entry-title">Welcome to KitchenSync</h2>
      <p id="ks-entry-description">
        Sign in with your email or continue as a guest to browse and order.
      </p>
      {enteringEmail ? (
        <form onSubmit={submitEmail} noValidate>
          <label htmlFor="ks-entry-email">Email address</label>
          <input
            id="ks-entry-email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setError("");
            }}
            aria-invalid={!!error}
            aria-describedby={error ? "ks-entry-error" : undefined}
            autoFocus
          />
          {message && <p role="status">{message}</p>}
          {error && (
            <p id="ks-entry-error" className="ks-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="ks-entry-option ks-entry-primary">
            <Mail size={20} /> Continue with Email
          </button>
          <button
            type="button"
            className="ks-entry-back"
            onClick={() => setEnteringEmail(false)}
          >
            Back to options
          </button>
        </form>
      ) : (
        <div className="ks-entry-options">
          <button
            type="button"
            className="ks-entry-option"
            onClick={() => setEnteringEmail(true)}
          >
            <GoogleMark /> Continue with Email
          </button>
          <button
            type="button"
            className="ks-entry-option ks-entry-primary"
            onClick={continueAsGuest}
          >
            <UserRound size={20} /> Continue as Guest
          </button>
        </div>
      )}
    </dialog>
  );
}
