"use client";

import { LoadingIndicator } from "@/components/loading-indicator";
import Link from "next/link";
import { ArrowLeft, LogOut, Phone, Save } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import {
  customerPhoneKey,
  displayMalaysianMobile,
  limitMalaysianMobileInput,
  localMalaysianMobile,
} from "./phone";
import { tableHref, useCustomer } from "./store-runtime";

export function AccountView() {
  const { ready, table, tableCode, clearIdentity, continueWithPhone } =
    useCustomer();
  const [phone, setPhone] = useState("");
  const [savedPhone, setSavedPhone] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [saving, setSaving] = useState(false);
  const menuHref = table
    ? tableHref(`/customer/restaurants/${table.restaurantId}`, tableCode)
    : "/customer";

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const stored = sessionStorage.getItem(customerPhoneKey) ?? "";
        setSavedPhone(stored);
        setPhone(displayMalaysianMobile(stored));
      } catch {
        setSavedPhone("");
      }
    });
    return () => {
      active = false;
    };
  }, []);

  async function savePhone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || signingOut) return;
    const local = localMalaysianMobile(phone);
    if (!local) {
      setError("Enter a MY mobile number: 10 digits, or 11 digits for 011.");
      setSaved(false);
      return;
    }
    setSaving(true);
    try {
      await continueWithPhone(local);
      setSavedPhone(local);
      setPhone(displayMalaysianMobile(local));
      setError("");
      setSaved(true);
    } catch {
      setError("This browser could not save your number for this visit.");
      setSaved(false);
    } finally {
      setSaving(false);
    }
  }

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    setError("");
    try {
      await clearIdentity();
      try {
        sessionStorage.removeItem(customerPhoneKey);
        sessionStorage.removeItem("ks-customer-entry-v2");
      } catch {}
      window.location.assign(menuHref);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign out.");
      setSigningOut(false);
    }
  }

  if (!ready)
    return (
      <div className="ks-page">
        <LoadingIndicator />
      </div>
    );

  return (
    <div className="ks-page ks-account-page">
      <Link href={menuHref} className="ks-back">
        <ArrowLeft size={17} /> Back to menu
      </Link>
      <span className="ks-account-icon">
        <Phone size={30} />
      </span>
      <span className="ks-customer-eyebrow">CUSTOMER ACCOUNT</span>
      <h1>Your account</h1>
      <p className="ks-account-intro">
        Choose a saved phone profile or leave this customer visit.
      </p>

      <section className="ks-profile-card" aria-label="Phone number settings">
        <span className="ks-profile-card-label">PHONE NUMBER</span>
        <h2>
          {savedPhone ? "Switch phone number" : "Continue with a phone number"}
        </h2>
        <p>
          Use the same number in this browser to restore its cart and order
          history. Switching numbers loads a separate profile. No SMS is sent.
        </p>
        <form className="ks-profile-form" onSubmit={savePhone} noValidate>
          <label htmlFor="ks-account-phone">MY mobile number</label>
          <input
            id="ks-account-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="012-345 6789"
            value={phone}
            onChange={(event) => {
              setPhone(limitMalaysianMobileInput(event.target.value));
              setError("");
              setSaved(false);
            }}
            onBlur={() =>
              setPhone((current) => displayMalaysianMobile(current))
            }
            maxLength={16}
            aria-invalid={!!error}
            aria-describedby={error ? "ks-account-phone-error" : undefined}
          />
          {error && (
            <p id="ks-account-phone-error" className="ks-error" role="alert">
              {error}
            </p>
          )}
          {saved && (
            <p className="ks-profile-success" role="status">
              Phone profile loaded for this visit.
            </p>
          )}
          <div className="ks-profile-actions">
            <button
              type="submit"
              className="ks-customer-button ks-button-primary"
              disabled={saving || signingOut}
            >
              <Save size={17} /> {saving ? "Loading..." : "Load phone profile"}
            </button>
            <button
              type="button"
              className="ks-customer-button ks-button-outline"
              onClick={() => void signOut()}
              disabled={signingOut || saving}
            >
              <LogOut size={17} />{" "}
              {signingOut ? "Leaving..." : "Leave this visit"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
