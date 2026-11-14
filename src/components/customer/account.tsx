"use client";

import { LoadingIndicator } from "@/components/loading-indicator";
import Link from "next/link";
import { ArrowLeft, Mail, Save, UserRound } from "lucide-react";
import { useState, type FormEvent } from "react";
import { tableHref, useCustomer } from "./store-runtime";
import type { CustomerProfile } from "./store";

function GuestLogin() {
  const { continueWithEmail } = useCustomer();
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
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

  return (
    <section className="ks-profile-card" aria-label="Email sign-in">
      <span className="ks-profile-card-label">CONTINUE WITH EMAIL</span>
      <h2>Sign in to your profile</h2>
      <p>Enter your email to view or update your profile on this device.</p>
      <form className="ks-profile-form" onSubmit={submit} noValidate>
        <label htmlFor="ks-profile-login-email">Email address</label>
        <input
          id="ks-profile-login-email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setError("");
          }}
          maxLength={254}
          aria-invalid={!!error}
        />
        {message && <p role="status">{message}</p>}
        {error && (
          <p className="ks-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="ks-customer-button ks-button-primary">
          <Mail size={17} /> Continue with Email
        </button>
      </form>
    </section>
  );
}

function ProfileForm({
  email,
  savedProfile,
}: {
  email: string;
  savedProfile: CustomerProfile | null;
}) {
  const { saveProfile, continueAsGuest } = useCustomer();
  const matchingProfile = savedProfile?.email === email ? savedProfile : null;
  const [name, setName] = useState(matchingProfile?.name ?? "");
  const [currentEmail, setCurrentEmail] = useState(email);
  const [phone, setPhone] = useState(matchingProfile?.phone ?? "");
  const address = matchingProfile?.address ?? "";
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await saveProfile({ name, email: currentEmail, phone, address });
      setError("");
      setSaved(true);
    } catch (cause) {
      setSaved(false);
      setError(
        cause instanceof Error ? cause.message : "Could not save your profile.",
      );
    }
  }

  return (
    <section className="ks-profile-card" aria-label="Edit profile">
      <span className="ks-profile-card-label">PROFILE DETAILS</span>
      <h2>Update your profile</h2>
      <form className="ks-profile-form" onSubmit={submit} noValidate>
        <label htmlFor="ks-profile-name">Full name</label>
        <input
          id="ks-profile-name"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setSaved(false);
          }}
          autoComplete="name"
          maxLength={100}
          placeholder="Your name"
          required
        />
        <label htmlFor="ks-profile-email">Email address</label>
        <input
          id="ks-profile-email"
          type="email"
          value={currentEmail}
          onChange={(event) => {
            setCurrentEmail(event.target.value);
            setSaved(false);
          }}
          autoComplete="email"
          maxLength={254}
          required
        />
        <label htmlFor="ks-profile-phone">
          Phone number <span>(optional)</span>
        </label>
        <input
          id="ks-profile-phone"
          type="tel"
          value={phone}
          onChange={(event) => {
            setPhone(event.target.value);
            setSaved(false);
          }}
          autoComplete="tel"
          maxLength={20}
          placeholder="+60 12 345 6789"
        />
        {error && (
          <p className="ks-error" role="alert">
            {error}
          </p>
        )}
        {saved && (
          <p className="ks-profile-success" role="status">
            Profile updated successfully.
          </p>
        )}
        <div className="ks-profile-actions">
          <button
            type="submit"
            className="ks-customer-button ks-button-primary"
          >
            <Save size={17} /> Save profile
          </button>
          <button
            type="button"
            className="ks-customer-button ks-button-outline"
            onClick={continueAsGuest}
          >
            Sign out
          </button>
        </div>
      </form>
    </section>
  );
}

export function AccountView() {
  const { ready, identity, profile, table, tableCode } = useCustomer();
  const menuHref = table
    ? tableHref(`/customer/restaurants/${table.restaurantId}`, tableCode)
    : "/customer";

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
        {identity?.mode === "email" ? (
          <Mail size={30} />
        ) : (
          <UserRound size={30} />
        )}
      </span>
      <span className="ks-customer-eyebrow">CUSTOMER PROFILE</span>
      <h1>{identity?.mode === "email" ? "Your profile" : "Sign in"}</h1>
      <p className="ks-account-intro">
        {identity?.mode === "email"
          ? `Signed in as ${identity.email}`
          : "Continue with your email to manage your profile, or order as a guest."}
      </p>
      {identity?.mode === "email" ? (
        <ProfileForm
          key={identity.email}
          email={identity.email}
          savedProfile={profile}
        />
      ) : (
        <GuestLogin />
      )}
    </div>
  );
}
