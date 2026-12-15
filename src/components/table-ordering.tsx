"use client";

import { LoadingIndicator } from "@/components/loading-indicator";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Download, QrCode, X } from "lucide-react";
import { useDialogBackdrop } from "@/lib/use-dialog-backdrop";
import { api } from "@/lib/backend/client";
import type { RestaurantTable } from "@/lib/backend/types";

type TableWithQr = RestaurantTable & { url: string };

function SeatingCapacityField({ capacity }: { capacity?: number | null }) {
  return (
    <label>
      Seating capacity
      <input
        name="capacity"
        type="number"
        inputMode="numeric"
        min={1}
        max={2_147_483_647}
        step={1}
        defaultValue={capacity ?? ""}
        placeholder="e.g. 4"
        required
      />
    </label>
  );
}

function readCapacity(form: HTMLFormElement) {
  return Number(new FormData(form).get("capacity"));
}

function TableQrPreview({ table }: { table: TableWithQr }) {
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
  const [tables, setTables] = useState<TableWithQr[] | null>(null);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [previewTable, setPreviewTable] = useState<TableWithQr | null>(null);
  const [editingTable, setEditingTable] = useState<TableWithQr | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const detailsDialog = useRef<HTMLDialogElement>(null);
  const backdrop = useDialogBackdrop(() => dialog.current?.close());
  const detailsBackdrop = useDialogBackdrop(() => {
    if (!busy) detailsDialog.current?.close();
  });
  const updating = useRef(false);

  useEffect(() => {
    if (editingTable && !detailsDialog.current?.open)
      detailsDialog.current?.showModal();
  }, [editingTable]);

  useEffect(() => {
    let active = true;
    void api<TableWithQr[]>("tables")
      .then((result) => {
        if (active) setTables(result);
      })
      .catch((error: Error) => {
        if (active) setLoadError(error.message);
      });
    return () => {
      active = false;
    };
  }, []);

  async function refreshTables() {
    setLoadError("");
    try {
      setTables(await api<TableWithQr[]>("tables"));
    } catch {
      setLoadError("Could not load the table list.");
    }
  }

  async function update(path: string, body: unknown) {
    if (updating.current) return false;
    updating.current = true;
    setBusy(true);
    setError("");
    try {
      await api(path, body);
      await refreshTables();
      return true;
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not update the table.",
      );
      return false;
    } finally {
      updating.current = false;
      setBusy(false);
    }
  }

  async function addTable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (
      label.trim() &&
      (await update("tables", { label, capacity: readCapacity(form) }))
    ) {
      form.reset();
      setLabel("");
    }
  }

  async function editDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      editingTable &&
      (await update("tables/details", {
        id: editingTable.id,
        capacity: readCapacity(event.currentTarget),
        // The update endpoint replaces all seating details.
        area: editingTable.area ?? undefined,
      }))
    )
      detailsDialog.current?.close();
  }

  async function download(table: TableWithQr) {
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
        Set a label and seating capacity for each table. Guests can scan its QR
        code to open your menu and order.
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
            placeholder="e.g. 5 or A2"
            maxLength={20}
            required
          />
        </label>
        <SeatingCapacityField />
        <button
          type="submit"
          className="workspace-pill"
          data-tone="filled"
          disabled={busy || !tables || !label.trim()}
        >
          {busy ? "Loading…" : "Add table"}
        </button>
      </form>
      {busy && <LoadingIndicator />}
      {error && !editingTable && (
        <p className="backend-message" role="alert">
          {error}
        </p>
      )}
      {loadError && (
        <p className="backend-message" role="alert">
          {loadError}{" "}
          <button
            type="button"
            disabled={busy}
            onClick={() => void refreshTables()}
          >
            Retry loading tables
          </button>
        </p>
      )}
      {!tables && !loadError && <LoadingIndicator />}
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
                  <th scope="row">
                    {table.label}
                    <small className="table-ordering-meta">
                      {table.capacity == null
                        ? "Capacity not set"
                        : `${table.capacity} ${table.capacity === 1 ? "seat" : "seats"}`}
                    </small>
                  </th>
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
                        className="workspace-pill"
                        data-tone="outlined"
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
                    <div className="table-ordering-actions table-ordering-row-actions">
                      <button
                        type="button"
                        className="workspace-pill"
                        data-tone="outlined"
                        disabled={busy}
                        aria-label={`Edit details for table ${table.label}`}
                        aria-haspopup="dialog"
                        onClick={() => {
                          setError("");
                          setEditingTable(table);
                        }}
                      >
                        Edit details
                      </button>
                      <button
                        type="button"
                        className="workspace-pill"
                        data-tone="outlined"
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
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <dialog
        ref={detailsDialog}
        className="table-ordering-dialog table-ordering-details-dialog"
        aria-labelledby="table-details-heading"
        onClose={() => {
          setEditingTable(null);
          setError("");
        }}
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        {...detailsBackdrop}
      >
        {editingTable && (
          <>
            <h2 id="table-details-heading">Edit table {editingTable.label}</h2>
            <form className="backend-form" onSubmit={editDetails}>
              <fieldset disabled={busy}>
                <SeatingCapacityField capacity={editingTable.capacity} />
                <div className="table-ordering-actions">
                  <button type="submit">
                    {busy ? "Saving…" : "Save details"}
                  </button>
                  <button
                    type="button"
                    onClick={() => detailsDialog.current?.close()}
                  >
                    Cancel
                  </button>
                </div>
              </fieldset>
            </form>
            {error && (
              <p className="backend-message" role="alert">
                {error}
              </p>
            )}
          </>
        )}
      </dialog>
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
