"use client";

import { LoadingIndicator } from "@/components/loading-indicator";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Download, QrCode, X } from "lucide-react";
import { useDialogBackdrop } from "@/lib/use-dialog-backdrop";
import { api } from "@/lib/backend/client";

type RestaurantTable = {
  id: string;
  label: string;
  active: boolean;
  url: string;
};

function TableQrPreview({ table }: { table: RestaurantTable }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void import("qrcode")
      .then(({ toCanvas }) => {
        if (active && canvas.current) {
          return toCanvas(canvas.current, table.url, {
            width: 336,
            margin: 4,
            errorCorrectionLevel: "M",
          });
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [table.url]);

  return failed ? (
    <span role="status">QR preview unavailable. Try downloading it.</span>
  ) : (
    <canvas
      ref={canvas}
      className="table-ordering-qr"
      role="img"
      aria-label={`Ordering QR code for table ${table.label}`}
    />
  );
}

export function TableOrdering({ published }: { published: boolean }) {
  const [tables, setTables] = useState<RestaurantTable[] | null>(null);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [previewTable, setPreviewTable] = useState<RestaurantTable | null>(
    null,
  );
  const dialog = useRef<HTMLDialogElement>(null);
  const backdrop = useDialogBackdrop(() => dialog.current?.close());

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
        Add a label for each table, then view or download its QR code to print.
        Guests can scan it to open your menu and order from that table.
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
      {!tables && !error && <LoadingIndicator />}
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
                        className="table-ordering-download"
                        aria-label={`View QR code for table ${table.label}`}
                        aria-haspopup="dialog"
                        onClick={() => {
                          setPreviewTable(table);
                          dialog.current?.showModal();
                        }}
                      >
                        <QrCode size={14} aria-hidden="true" /> View QR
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
      <dialog
        ref={dialog}
        className="table-ordering-dialog"
        aria-labelledby="table-qr-heading"
        onClose={() => setPreviewTable(null)}
        {...backdrop}
      >
        <button
          type="button"
          className="table-ordering-dialog-close"
          aria-label="Close QR preview"
          onClick={() => dialog.current?.close()}
        >
          <X size={20} aria-hidden="true" />
        </button>
        {previewTable && (
          <>
            <h2 id="table-qr-heading">Table {previewTable.label}</h2>
            <p>Scan this QR code to view the menu and order.</p>
            <TableQrPreview key={previewTable.url} table={previewTable} />
            {(!published || !previewTable.active) && (
              <p>
                This link is inactive. Publish your restaurant and enable the
                table to accept orders.
              </p>
            )}
            <button
              type="button"
              className="table-ordering-download"
              disabled={downloading !== null}
              onClick={() => void download(previewTable)}
            >
              <Download size={14} aria-hidden="true" />
              {downloading === previewTable.id ? "Loading…" : "Download QR"}
            </button>
            {error && <p role="alert">{error}</p>}
          </>
        )}
      </dialog>
    </section>
  );
}
