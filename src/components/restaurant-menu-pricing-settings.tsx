"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/lib/backend/client";
import type { Company } from "@/lib/backend/types";
import {
  DEFAULT_MENU_OVERHEAD_PERCENT,
  DEFAULT_MENU_PROFIT_MARGIN_PERCENT,
} from "@/lib/menu-pricing";

export function RestaurantMenuPricingSettings({
  company,
}: {
  company: Company;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const available =
    company.menu_overhead_percent !== undefined &&
    company.menu_profit_margin_percent !== undefined;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!available || busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setMessage("");
    setError("");
    try {
      await api("menu-pricing-settings", {
        overheadPercent: Number(form.get("overheadPercent")),
        profitMarginPercent: Number(form.get("profitMarginPercent")),
      });
      setMessage("Menu pricing settings saved.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save menu pricing settings.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="backend-card restaurant-menu-pricing-settings"
      onSubmit={save}
    >
      <div className="restaurant-settings-card-heading">
        <h2>Menu pricing</h2>
        <p>
          Set the cost estimate and profit target used to suggest food prices.
        </p>
      </div>
      <fieldset disabled={busy || !available}>
        <label>
          <span>Kitchen overhead (%)</span>
          <input
            aria-describedby="menu-overhead-help"
            name="overheadPercent"
            type="number"
            min="0"
            max="100"
            step="0.01"
            defaultValue={
              company.menu_overhead_percent ?? DEFAULT_MENU_OVERHEAD_PERCENT
            }
            required
          />
        </label>
        <label>
          <span>Target food profit margin (%)</span>
          <input
            aria-describedby="menu-margin-help"
            name="profitMarginPercent"
            type="number"
            min="0"
            max="99.99"
            step="0.01"
            defaultValue={
              company.menu_profit_margin_percent ??
              DEFAULT_MENU_PROFIT_MARGIN_PERCENT
            }
            required
          />
        </label>
        <p className="menu-pricing-settings-help">
          <span id="menu-overhead-help">
            Overhead is a share of ingredient cost. Positive rates use a
            category minimum. Set 0% to exclude overhead.
          </span>{" "}
          <span id="menu-margin-help">
            Profit margin is the share of the selling price left after estimated
            costs.
          </span>
        </p>
        <div className="backend-actions">
          <button type="submit" className="workspace-pill" data-tone="filled">
            {busy ? "Saving…" : "Save menu pricing"}
          </button>
        </div>
      </fieldset>
      {!available && (
        <p role="status">
          The menu pricing database update is required to save custom rates.
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
