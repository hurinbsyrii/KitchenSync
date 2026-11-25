import { useState, type FormEvent } from "react";
import { useCustomer } from "./store-runtime";

export function TablePinGate() {
  const { verifyTablePin } = useCustomer();
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || pin.length !== 4) return;
    setBusy(true);
    setError("");
    try {
      await verifyTablePin(pin);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not check your table PIN.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ks-page ks-narrow">
      <section className="ks-empty" aria-labelledby="ks-table-pin-title">
        <h1 id="ks-table-pin-title">Enter table PIN</h1>
        <p id="ks-table-pin-help">
          Ask staff for the four-digit PIN for your table.
        </p>
        <form className="ks-welcome-form" onSubmit={submit}>
          <label htmlFor="ks-table-pin">Table PIN</label>
          <input
            id="ks-table-pin"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            aria-describedby={
              error ? "ks-table-pin-error" : "ks-table-pin-help"
            }
            aria-invalid={!!error}
            maxLength={4}
            value={pin}
            onChange={(event) => {
              setPin(event.target.value.replace(/[^0-9]/g, ""));
              setError("");
            }}
          />
          {error && (
            <span
              className="ks-welcome-error"
              id="ks-table-pin-error"
              role="alert"
            >
              {error}
            </span>
          )}
          <button
            type="submit"
            className="ks-welcome-button ks-welcome-primary"
            disabled={busy || pin.length !== 4}
          >
            {busy ? "Checking PIN…" : "Unlock table"}
          </button>
        </form>
      </section>
    </div>
  );
}
