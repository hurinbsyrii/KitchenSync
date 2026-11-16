"use client";

import { ArrowRight, ChefHat, Phone, QrCode, UserRound } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  customerPhoneKey,
  displayMalaysianMobile,
  limitMalaysianMobileInput,
  localMalaysianMobile,
} from "./phone";
import { useCustomer } from "./store-runtime";

export function IdentityGate({
  tableLabel,
  onContinue,
}: {
  tableLabel?: string;
  onContinue: () => void;
}) {
  const { continueAsGuest } = useCustomer();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [showPhone, setShowPhone] = useState(false);
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      if (dialog.open) dialog.close();
    };
  }, []);

  async function proceed(phoneNumber?: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (phoneNumber) sessionStorage.setItem(customerPhoneKey, phoneNumber);
      else sessionStorage.removeItem(customerPhoneKey);
      await continueAsGuest();
      onContinue();
    } catch {
      setError("Could not continue right now. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function submitPhone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const local = localMalaysianMobile(phone);
    if (!local) {
      setError("Enter a MY mobile number: 10 digits, or 11 digits for 011.");
      return;
    }
    void proceed(local);
  }

  return (
    <dialog
      ref={dialogRef}
      className="ks-welcome-dialog"
      aria-labelledby="ks-welcome-title"
      aria-describedby="ks-welcome-description"
      onCancel={(event) => event.preventDefault()}
    >
      <span className="ks-welcome-mark" aria-hidden="true">
        <ChefHat size={26} strokeWidth={1.7} />
      </span>
      {tableLabel && (
        <span className="ks-welcome-table">TABLE {tableLabel}</span>
      )}
      <h2 id="ks-welcome-title">Let’s get you started</h2>
      <p id="ks-welcome-description">
        Order your favourite food quickly and easily.
      </p>

      {showPhone ? (
        <form className="ks-welcome-form" onSubmit={submitPhone} noValidate>
          <label htmlFor="ks-welcome-phone">Phone number</label>
          <input
            id="ks-welcome-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="012-345 6789"
            value={phone}
            onChange={(event) => {
              setPhone(limitMalaysianMobileInput(event.target.value));
              setError("");
            }}
            onBlur={() =>
              setPhone((current) => displayMalaysianMobile(current))
            }
            aria-invalid={!!error}
            aria-describedby={error ? "ks-welcome-error" : "ks-welcome-note"}
            maxLength={16}
            autoFocus
          />
          <small id="ks-welcome-note">
            MY mobile: 012-345 6789 or 011-1234 5678. +60 is accepted. This is a
            preview; no code is sent. Your number stays in this browser tab.
          </small>
          {error && (
            <p id="ks-welcome-error" className="ks-welcome-error" role="alert">
              {error}
            </p>
          )}
          <button
            type="submit"
            className="ks-welcome-button ks-welcome-primary"
            disabled={busy}
          >
            {busy
              ? "Continuing…"
              : tableLabel
                ? "Continue to Menu"
                : "Continue"}
            {!busy && <ArrowRight size={18} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="ks-welcome-back"
            onClick={() => {
              setShowPhone(false);
              setError("");
            }}
          >
            Back to options
          </button>
        </form>
      ) : (
        <div className="ks-welcome-options">
          <button
            type="button"
            className="ks-welcome-button ks-welcome-primary"
            onClick={() => void proceed()}
            disabled={busy}
          >
            <UserRound size={19} aria-hidden="true" />
            {busy ? "Continuing…" : "Continue as Guest"}
            {!busy && <ArrowRight size={18} aria-hidden="true" />}
          </button>
          <span className="ks-welcome-divider">or</span>
          <button
            type="button"
            className="ks-welcome-button ks-welcome-secondary"
            onClick={() => setShowPhone(true)}
            disabled={busy}
          >
            <Phone size={19} aria-hidden="true" /> Continue with Phone Number
          </button>
          {error && (
            <p className="ks-welcome-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}

      {!tableLabel && (
        <p className="ks-welcome-qr-note">
          <QrCode size={17} aria-hidden="true" />
          Scan the QR code at your table to start an order.
        </p>
      )}
    </dialog>
  );
}
