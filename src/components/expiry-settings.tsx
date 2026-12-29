"use client";

import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { api } from "@/lib/backend/client";
import type { ExpiryPreferences } from "@/lib/expiry-email";

type Settings = ExpiryPreferences & { enabled: boolean };
const choices = [
  [
    "daily",
    "Daily expiry digest",
    "At 8:00 AM Malaysia time, include each batch once per 7-, 3- and 1-day reminder period.",
  ],
  [
    "prepared",
    "Prepared stock alerts",
    "Check every 15 minutes and email once when a batch has two hours or less left.",
  ],
  [
    "employees",
    "Include active employees",
    "Send a separate copy to each active employee with a verified email address.",
  ],
] as const;

export function ExpirySettings() {
  const [settings, setSettings] = useState<Settings>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    api<Settings>("expiry-settings")
      .then((data) => {
        if (active) setSettings(data);
      })
      .catch((cause) => {
        if (active)
          setError(
            cause.status === 503
              ? "Apply the expiry email migration in Supabase to manage these settings."
              : cause.message,
          );
      });
    return () => {
      active = false;
    };
  }, []);
  async function save() {
    if (!settings) return;
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const { daily, prepared, employees } = settings;
      setSettings(
        await api<Settings>("expiry-settings", { daily, prepared, employees }),
      );
      setMessage("Email preferences saved.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to save preferences.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="backend-card restaurant-expiry-settings">
      <div className="restaurant-settings-card-heading">
        <Bell size={21} />
        <div>
          <h2>Expiry emails</h2>
          <p>
            Send stock reminders to the restaurant owner’s verified email
            address.
          </p>
        </div>
      </div>
      {settings && (
        <>
          {choices.map(([key, title, description]) => (
            <label key={key} className="expiry-email-choice">
              <input
                type="checkbox"
                checked={settings[key]}
                disabled={busy}
                onChange={(event) => {
                  setMessage("");
                  setSettings({ ...settings, [key]: event.target.checked });
                }}
              />
              <span>
                <strong>{title}</strong>
                <small>{description}</small>
              </span>
            </label>
          ))}
          {!settings.enabled && (
            <p>
              Delivery is paused until the email service and scheduler are
              configured.
            </p>
          )}
          <button
            type="button"
            className="workspace-pill"
            data-tone="filled"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? "Saving…" : "Save email settings"}
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
