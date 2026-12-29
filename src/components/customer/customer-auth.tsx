"use client";

import { useState, type FormEvent } from "react";
import { Send } from "lucide-react";
import { api } from "@/lib/backend/client";
import { useCustomer } from "./store-runtime";
import { displayMalaysianMobile } from "./phone";
import type { CustomerProfile } from "./store";

export function CustomerAuth() {
  const { loginError } = useCustomer();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function start() {
    setBusy(true);
    setError("");
    try {
      const { url } = await api<{ url: string }>("customer/telegram", {});
      sessionStorage.setItem(
        "ks-telegram-return",
        window.location.pathname + window.location.search,
      );
      window.location.assign(url);
    } catch (cause) {
      setBusy(false);
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to open Telegram. Please try again.",
      );
    }
  }
  return (
    <>
      <button
        type="button"
        className="ks-welcome-button ks-welcome-primary"
        disabled={busy}
        onClick={() => void start()}
      >
        <Send size={19} aria-hidden="true" />
        {busy ? "Opening Telegram…" : "Continue with Telegram"}
      </button>
      {(error || loginError) && (
        <p role="alert" className="ks-welcome-error">
          {error || loginError}
        </p>
      )}
    </>
  );
}

export function CustomerSettings({
  profile,
  logout,
}: {
  profile: CustomerProfile;
  logout: () => void;
}) {
  const { saveProfile, claimHistory } = useCustomer();

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(task: () => Promise<string>) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      setMessage(await task());
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save changes.",
      );
    } finally {
      setBusy(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void run(async () => {
      await saveProfile({
        ...profile,
        name: String(data.get("name")).trim(),
        address: String(data.get("address")).trim(),
      });
      return "Profile saved.";
    });
  }
  return (
    <>
      <section className="ks-profile-card">
        <span className="ks-profile-card-label">TELEGRAM ACCOUNT</span>
        <h2>{displayMalaysianMobile(profile.phone)}</h2>
        <p>Verified through Telegram. Manage your phone number in Telegram.</p>
        <form className="ks-profile-form" onSubmit={save}>
          <label htmlFor="customer-name">Full name</label>
          <input
            id="customer-name"
            name="name"
            required
            maxLength={120}
            defaultValue={profile.name}
            autoComplete="name"
          />
          <label htmlFor="customer-address">Delivery address</label>
          <textarea
            id="customer-address"
            name="address"
            autoComplete="street-address"
            maxLength={500}
            defaultValue={profile.address}
          />
          <button
            className="ks-customer-button ks-button-primary"
            disabled={busy}
          >
            Save profile
          </button>
        </form>
        {claimHistory && (
          <>
            <p>
              Move earlier orders from this browser to your account. They will
              leave the original guest or phone history.
            </p>
            <button
              type="button"
              className="ks-customer-button ks-button-outline"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const count = await claimHistory();
                  return count === 1
                    ? "One order linked."
                    : count + " orders linked.";
                })
              }
            >
              Link earlier orders
            </button>
          </>
        )}
        {error && (
          <p className="ks-error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="ks-profile-success" role="status">
            {message}
          </p>
        )}
      </section>
      <button
        type="button"
        className="ks-customer-button ks-button-outline"
        disabled={busy}
        onClick={logout}
      >
        Sign out
      </button>
    </>
  );
}
