"use client";

import { ChefHat, QrCode, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CustomerAuth } from "./customer-auth";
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

  async function proceed() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await continueAsGuest();
      onContinue();
    } catch {
      setError("Could not continue. Please try again.");
    } finally {
      setBusy(false);
    }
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
        Sign in with Telegram to see your orders and invoices on any device.
      </p>
      <div className="ks-welcome-options">
        <CustomerAuth />
        <small>Allow Telegram to share your Malaysian mobile number.</small>
        <span className="ks-welcome-divider">or</span>
        <button
          type="button"
          className="ks-welcome-button ks-welcome-secondary"
          onClick={() => void proceed()}
          disabled={busy}
        >
          <UserRound size={19} aria-hidden="true" />
          {busy ? "Continuing…" : "Continue as Guest"}
        </button>
        {error && (
          <p className="ks-welcome-error" role="alert">
            {error}
          </p>
        )}
      </div>

      {!tableLabel && (
        <p className="ks-welcome-qr-note">
          <QrCode size={17} aria-hidden="true" />
          Scan the QR code at your table to start an order.
        </p>
      )}
    </dialog>
  );
}
