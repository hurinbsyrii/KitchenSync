"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api } from "@/lib/backend/client";
import { formatMoney } from "@/components/customer/catalog";
import {
  calculateOrderCharges,
  formatChargeLabel,
  maxExtraCharges,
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
    if (extras.length >= maxExtraCharges) return;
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
      <h2>Service &amp; additional charges</h2>
      {loaded ? (
        <fieldset disabled={busy}>
          <p>
            Set your restaurant’s service charge rate and optional extra charges
            (such as SST or packaging). Applied automatically at checkout and on
            customer receipts.
          </p>

          <label>
            Service charge (%)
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
          </label>
          <p className="ks-charge-hint">
            Set to <code>0</code> if your restaurant does not charge a service
            fee.
          </p>

          <div className="ks-charge-extras-head">
            <h3>
              Additional charges ({extras.length}/{maxExtraCharges})
            </h3>
            <button
              type="button"
              className="ks-charge-add"
              onClick={addExtra}
              disabled={extras.length >= maxExtraCharges}
            >
              <Plus size={15} aria-hidden="true" />
              Add charge
            </button>
          </div>

          {extras.length === 0 ? (
            <p className="ks-charge-empty">
              No additional charges configured. Click{" "}
              <strong>Add charge</strong> to add SST, packaging, or other fees.
            </p>
          ) : (
            <div className="ks-charge-list">
              {extras.map((row, index) => (
                <div className="ks-charge-row" key={row.id}>
                  <label>
                    Charge name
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
                    Type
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
                    {row.type === "percent" ? "Rate (%)" : "Amount (RM)"}
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0.01}
                      max={row.type === "percent" ? 100 : 1000}
                      step="0.01"
                      placeholder={row.type === "percent" ? "6" : "1.00"}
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
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="ks-charge-preview" aria-label="Example order preview">
            <span className="ks-charge-preview-title">
              Preview on RM50.00 order
            </span>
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
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
