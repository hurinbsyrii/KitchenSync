"use client";

import { useEffect, useState, type FormEvent } from "react";
import { BadgeCheck, Plus, ReceiptText, Sparkles, Trash2 } from "lucide-react";
import { api } from "@/lib/backend/client";
import { formatMoney } from "@/components/customer/catalog";
import {
  calculateOrderCharges,
  formatChargeLabel,
  type ExtraChargeType,
  type RestaurantChargeSettings,
} from "@/lib/restaurant-charges";
import "./restaurant-charge-settings.css";

type DraftExtra = {
  id: string;
  name: string;
  type: ExtraChargeType;
  value: string;
};

let draftCounter = 0;
function makeDraftId() {
  draftCounter += 1;
  return `charge-${draftCounter}`;
}

export function RestaurantChargeSettingsCard() {
  const [loaded, setLoaded] = useState(false);
  const [serviceRate, setServiceRate] = useState("5");
  const [extras, setExtras] = useState<DraftExtra[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api<RestaurantChargeSettings>("charge-settings").then(
      (value) => {
        if (!active) return;
        setServiceRate(String(value.serviceRate));
        setExtras(
          value.extras.map((item) => ({
            id: makeDraftId(),
            name: item.name,
            type: item.type,
            value: String(item.value),
          })),
        );
        setLoaded(true);
      },
      (cause: Error) => {
        if (active) setError(cause.message);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  function addExtra() {
    setExtras((current) => [
      ...current,
      { id: makeDraftId(), name: "", type: "percent", value: "" },
    ]);
    setMessage("");
    setError("");
  }

  function updateExtra(id: string, patch: Partial<DraftExtra>) {
    setExtras((current) =>
      current.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
    setMessage("");
  }

  function removeExtra(id: string) {
    setExtras((current) => current.filter((row) => row.id !== id));
    setMessage("");
    setError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!loaded || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const parsedRate = Number(serviceRate);
      if (!Number.isFinite(parsedRate) || parsedRate < 0 || parsedRate > 100) {
        throw new Error("Service charge must be between 0% and 100%.");
      }
      const cleanedExtras = extras.map((row) => {
        const name = row.name.trim();
        const value = Number(row.value);
        if (!name) {
          throw new Error("Enter a name for every additional charge.");
        }
        if (!Number.isFinite(value) || value <= 0) {
          throw new Error(`Enter a valid amount for "${name}".`);
        }
        if (row.type === "percent" && value > 100) {
          throw new Error(`Percentage for "${name}" must be 100% or less.`);
        }
        if (row.type === "fixed" && value > 1000) {
          throw new Error(
            `Fixed amount for "${name}" must be RM1,000 or less.`,
          );
        }
        return { name, type: row.type, value };
      });

      const saved = await api<RestaurantChargeSettings>("charge-settings", {
        serviceRate: parsedRate,
        extras: cleanedExtras,
      });
      setServiceRate(String(saved.serviceRate));
      setExtras(
        saved.extras.map((item) => ({
          id: makeDraftId(),
          name: item.name,
          type: item.type,
          value: String(item.value),
        })),
      );
      setMessage("Charge settings saved. New orders will use these rates.");
      try {
        window.localStorage.setItem("ks-catalog-sync", String(Date.now()));
      } catch {
        // Ignore storage errors in private browsing.
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save charge settings.",
      );
    } finally {
      setBusy(false);
    }
  }

  const previewSubtotal = 5000;
  const previewSettings: RestaurantChargeSettings = {
    serviceRate: Number.isFinite(Number(serviceRate))
      ? Math.min(100, Math.max(0, Number(serviceRate)))
      : 0,
    extras: extras
      .filter((row) => row.name.trim() && Number(row.value) > 0)
      .map((row) => ({
        name: row.name.trim(),
        type: row.type,
        value: Number(row.value),
      })),
  };
  const preview = calculateOrderCharges(previewSubtotal, previewSettings);

  return (
    <form className="backend-card ks-charge-settings" onSubmit={save}>
      <header className="ks-charge-hero">
        <span className="ks-charge-hero-icon">
          <ReceiptText size={21} aria-hidden="true" />
        </span>
        <div>
          <span className="ks-charge-kicker">CHECKOUT CONTROL</span>
          <h2>Service &amp; additional charges</h2>
          <p>
            Set clear, predictable fees. Customers see every charge before they
            place an order.
          </p>
        </div>
        <span className="ks-charge-live">
          <i /> Live preview
        </span>
      </header>
      {loaded ? (
        <fieldset disabled={busy}>
          <p>
            Set your restaurant’s service charge rate and optional extra charges
            (such as SST or packaging). Applied automatically at checkout and on
            customer receipts.
          </p>

          <section className="ks-charge-service">
            <div className="ks-charge-section-title">
              <span className="ks-charge-section-icon">
                <Sparkles size={16} aria-hidden="true" />
              </span>
              <div>
                <h3>Service charge</h3>
                <p>Applied to the order subtotal</p>
              </div>
            </div>
            <label className="ks-charge-rate-field">
              <span>Rate</span>
              <span className="ks-charge-input-wrap">
                <input
                  name="serviceRate"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={100}
                  step="0.01"
                  required
                  value={serviceRate}
                  onChange={(event) => {
                    setServiceRate(event.target.value);
                    setMessage("");
                  }}
                />
                <span>%</span>
              </span>
            </label>
          </section>
          <p className="ks-charge-hint">
            Enter <code>0</code> if you do not charge a service fee.
          </p>

          <div className="ks-charge-extras-head">
            <div>
              <span className="ks-charge-kicker">OPTIONAL FEES</span>
              <h3>
                Additional charges <span>{extras.length}</span>
              </h3>
            </div>
            <button type="button" className="ks-charge-add" onClick={addExtra}>
              <Plus size={15} aria-hidden="true" />
              Add a charge
            </button>
          </div>

          {extras.length === 0 ? (
            <p className="ks-charge-empty">
              <span className="ks-charge-empty-icon">
                <Plus size={18} aria-hidden="true" />
              </span>
              <span>
                <strong>No extra charges yet</strong>
                <small>
                  Add SST, packaging, or another fee. Add as many as you need.
                </small>
              </span>
            </p>
          ) : (
            <div className="ks-charge-list">
              {extras.map((row, index) => (
                <div className="ks-charge-row" key={row.id}>
                  <span className="ks-charge-row-number">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <label className="ks-charge-name-field">
                    <span>Charge name</span>
                    <input
                      type="text"
                      maxLength={40}
                      placeholder="e.g. SST, Packaging"
                      value={row.name}
                      required
                      onChange={(event) =>
                        updateExtra(row.id, { name: event.target.value })
                      }
                    />
                  </label>
                  <label>
                    <span>Calculation</span>
                    <select
                      value={row.type}
                      onChange={(event) =>
                        updateExtra(row.id, {
                          type: event.target.value as ExtraChargeType,
                        })
                      }
                    >
                      <option value="percent">Percentage (%)</option>
                      <option value="fixed">Fixed (RM)</option>
                    </select>
                  </label>
                  <label>
                    <span>
                      {row.type === "percent" ? "Rate (%)" : "Amount (RM)"}
                    </span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0.01}
                      max={row.type === "percent" ? 100 : 1000}
                      step="0.01"
                      placeholder={
                        row.type === "percent" ? "e.g. 6" : "e.g. 1.00"
                      }
                      value={row.value}
                      required
                      onChange={(event) =>
                        updateExtra(row.id, { value: event.target.value })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="ks-charge-remove"
                    aria-label={`Remove charge ${index + 1}`}
                    onClick={() => removeExtra(row.id)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                    <span className="ks-charge-remove-label">Remove</span>
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="ks-charge-preview" aria-label="Example order preview">
            <div className="ks-charge-preview-heading">
              <span className="ks-charge-preview-icon">
                <ReceiptText size={16} aria-hidden="true" />
              </span>
              <span>
                <strong>Customer preview</strong>
                <small>Example order · RM50.00 subtotal</small>
              </span>
              <span className="ks-charge-preview-tag">ESTIMATE</span>
            </div>
            <div className="ks-charge-preview-row">
              <span>Subtotal</span>
              <span>{formatMoney(previewSubtotal)}</span>
            </div>
            {preview.lines.map((line, index) => (
              <div
                className="ks-charge-preview-row"
                key={`${line.name}-${index}`}
              >
                <span>{formatChargeLabel(line)}</span>
                <span>{formatMoney(line.cents)}</span>
              </div>
            ))}
            <div className="ks-charge-preview-row is-total">
              <span>Total</span>
              <strong>
                {formatMoney(previewSubtotal + preview.totalChargesCents)}
              </strong>
            </div>
          </div>

          <button type="submit">
            {busy ? "Please wait…" : "Save charge settings"}
          </button>
        </fieldset>
      ) : (
        !error && <p role="status">Loading charge settings…</p>
      )}
      {message && (
        <p className="ks-charge-feedback is-success" role="status">
          <BadgeCheck size={17} aria-hidden="true" />
          {message}
        </p>
      )}
      {error && (
        <p className="ks-charge-feedback is-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
