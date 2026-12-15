"use client";

import Image from "next/image";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/lib/backend/client";
import { menuImageTypes, prepareMenuImage } from "@/lib/menu-image";
import type { RestaurantPayment } from "@/lib/restaurant-payment";

export function RestaurantPaymentSettings() {
  const [settings, setSettings] = useState<RestaurantPayment | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api<RestaurantPayment>("payment-settings").then(
      (value) => {
        if (active) setSettings(value);
      },
      (cause: Error) => {
        if (active) setError(cause.message);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const value = await api<RestaurantPayment>("payment-settings", {
        bankName: form.get("bankName"),
        accountName: form.get("accountName"),
        accountNumber: form.get("accountNumber"),
        qrImage: settings.qrImage,
      });
      setSettings(value);
      setMessage("Payment settings saved.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save payment settings.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function chooseQr(file: File, current: RestaurantPayment) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const qrImage = await prepareMenuImage(file);
      setSettings({ ...current, qrImage });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not open the QR image.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="backend-card restaurant-payment-settings" onSubmit={save}>
      <div className="restaurant-settings-card-heading">
        <h2>Payment details</h2>
        <p>
          Enter the account details and QR code customers can use at checkout.
        </p>
      </div>
      {settings ? (
        <fieldset disabled={busy}>
          <p>
            These details are shown at checkout for your published restaurant.
            Use the restaurant’s receiving account and QR.
          </p>
          <label>
            Bank name{" "}
            <input
              name="bankName"
              maxLength={120}
              defaultValue={settings.bankName}
            />
          </label>
          <label>
            Account holder{" "}
            <input
              name="accountName"
              maxLength={120}
              defaultValue={settings.accountName}
            />
          </label>
          <label>
            Bank account number{" "}
            <input
              name="accountNumber"
              inputMode="numeric"
              maxLength={40}
              defaultValue={settings.accountNumber}
            />
          </label>
          <label>
            Restaurant payment QR
            <input
              type="file"
              accept={menuImageTypes.join(",")}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void chooseQr(file, settings);
              }}
            />
          </label>
          {settings.qrImage && (
            <div className="backend-actions">
              <Image
                src={settings.qrImage}
                alt="Restaurant payment QR preview"
                width={176}
                height={176}
                unoptimized
                style={{ objectFit: "contain" }}
              />
              <button
                type="button"
                className="workspace-pill"
                data-tone="outlined"
                onClick={() => {
                  setSettings({ ...settings, qrImage: "" });
                  setMessage("");
                }}
              >
                Remove QR
              </button>
            </div>
          )}
          <button type="submit" className="workspace-pill" data-tone="filled">
            {busy ? "Please wait…" : "Save payment settings"}
          </button>
        </fieldset>
      ) : (
        !error && <p role="status">Loading payment settings…</p>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
