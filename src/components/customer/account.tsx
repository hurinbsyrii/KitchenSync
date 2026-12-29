"use client";

import { LoadingIndicator } from "@/components/loading-indicator";
import Link from "next/link";
import { CustomerAuth, CustomerSettings } from "./customer-auth";
import { ArrowLeft, UserRound } from "lucide-react";
import { useState } from "react";
import { tableHref, useCustomer } from "./store-runtime";

export function AccountView() {
  const {
    ready,
    table,
    tableCode,
    clearIdentity,
    profile,
    accountToken,
    error: loadError,
    identity,
  } = useCustomer();
  const menuHref = table
    ? tableHref(`/customer/restaurants/${table.restaurantId}`, tableCode)
    : "/customer";
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);
  async function signOut() {
    if (leaving) return;
    setLeaving(true);
    setError("");
    try {
      await clearIdentity();
      window.location.assign(menuHref);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not leave your visit.",
      );
      setLeaving(false);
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
        <UserRound size={30} />
      </span>
      <span className="ks-customer-eyebrow">CUSTOMER ACCOUNT</span>
      <h1>Your account</h1>
      {accountToken ? (
        <>
          {profile ? (
            <CustomerSettings profile={profile} logout={() => void signOut()} />
          ) : (
            <>
              {loadError ? (
                <p role="alert">{loadError}</p>
              ) : (
                <LoadingIndicator />
              )}
              <button
                type="button"
                className="ks-customer-button ks-button-outline"
                onClick={() => void signOut()}
              >
                Sign out
              </button>
            </>
          )}
          <Link
            className="ks-customer-button ks-button-primary"
            href={tableHref("/customer/orders", tableCode)}
          >
            View my orders
          </Link>
        </>
      ) : (
        <>
          <section className="ks-profile-card">
            <h2>Sign in or create an account</h2>
            <p>
              Approve sharing your mobile number in Telegram to see orders and
              invoices across devices. Your cart stays with you.
            </p>
            <CustomerAuth />
          </section>
          {identity && (
            <button
              className="ks-customer-button ks-button-outline"
              onClick={() => void signOut()}
              disabled={leaving}
            >
              {leaving ? "Leaving…" : "Leave this visit"}
            </button>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="ks-error">
          {error}
        </p>
      )}
    </div>
  );
}
