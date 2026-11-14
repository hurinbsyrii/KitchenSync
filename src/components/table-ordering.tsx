"use client";

import { LoadingIndicator } from "@/components/loading-indicator";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/lib/backend/client";

type RestaurantTable = {
  id: string;
  label: string;
  active: boolean;
  url: string;
};

export function TableOrdering({ published }: { published: boolean }) {
  const [tables, setTables] = useState<RestaurantTable[] | null>(null);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void api<RestaurantTable[]>("tables")
      .then((result) => {
        if (active) setTables(result);
      })
      .catch((error: Error) => {
        if (active) setError(error.message);
      });
    return () => {
      active = false;
    };
  }, []);

  async function update(path: string, body: unknown) {
    setBusy(true);
    setError("");
    try {
      await api(path, body);
      setTables(await api<RestaurantTable[]>("tables"));
      return true;
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not update the table.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addTable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && label.trim() && (await update("tables", { label })))
      setLabel("");
  }

  async function download(table: RestaurantTable) {
    if (downloading) return;
    setDownloading(table.id);
    setError("");
    try {
      const { toDataURL } = await import("qrcode");
      const link = document.createElement("a");
      link.href = await toDataURL(table.url, {
        width: 768,
        errorCorrectionLevel: "M",
      });
      const filename = table.label.replace(/[^a-z0-9_-]+/gi, "-");
      link.download = `kitchensync-table-${filename}.png`;
      link.click();
    } catch {
      setError("Could not generate the QR code. Try downloading it again.");
    } finally {
      setDownloading(null);
    }
  }

  return (
    <section className="backend-card">
      <h2>Table ordering</h2>
      <p>
        Add a label for each table, then download and print its QR code. Guests
        can scan it to open your menu and order from that table.
      </p>
      {!published && (
        <p>Publish your restaurant in Settings to activate table links.</p>
      )}
      <form className="backend-form" onSubmit={addTable}>
        <label>
          Table label
          <input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="e.g. 5 or Patio 2"
            maxLength={20}
            required
          />
        </label>
        <button type="submit" disabled={busy || !tables || !label.trim()}>
          {busy ? "Loading…" : "Add table"}
        </button>
      </form>
      {busy && <LoadingIndicator />}
      {error && (
        <p className="backend-message" role="alert">
          {error}
        </p>
      )}
      {!tables && !error && (
        <LoadingIndicator />
      )}
      {tables?.length === 0 && <p>No tables yet.</p>}
      {!!tables?.length && (
        <div className="table-ordering-scroll">
          <table className="table-ordering-grid">
            <thead>
              <tr>
                <th>Table</th>
                <th>Status</th>
                <th>QR code</th>
                <th>Ordering</th>
              </tr>
            </thead>
            <tbody>
              {tables.map((table) => (
                <tr key={table.id}>
                  <th scope="row">{table.label}</th>
                  <td>
                    <span
                      className={`table-ordering-status ${table.active ? "is-active" : ""}`}
                    >
                      {table.active ? "Active" : "Disabled"}
                    </span>
                  </td>
                  <td>
                    <div className="table-ordering-actions">
                      <button
                        type="button"
                        disabled={downloading !== null}
                        onClick={() => void download(table)}
                      >
                        {downloading === table.id
                          ? "Loading…"
                          : "Download QR"}
                      </button>
                      {table.active && published && (
                        <>
                          {" "}
                          <a href={table.url} target="_blank" rel="noreferrer">
                            Open menu
                          </a>
                        </>
                      )}
                    </div>
                  </td>
                  <td>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void update("tables/status", {
                          id: table.id,
                          active: !table.active,
                        })
                      }
                    >
                      {table.active ? "Disable" : "Enable"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
