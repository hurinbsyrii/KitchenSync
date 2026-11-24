"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/backend/client";
import type { EmployeeDetails, Workspace } from "@/lib/backend/types";
import { useDialogBackdrop } from "@/lib/use-dialog-backdrop";
import EmployeePhotoPicker from "./employee-photo-picker";
import styles from "./team-directory.module.css";

export default function EditEmployeeDialog({
  employee,
  onClose,
  onSaved,
}: {
  employee: Workspace["employees"][number];
  onClose: () => void;
  onSaved: (details: EmployeeDetails) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const saving = useRef(false);
  const [details, setDetails] = useState<EmployeeDetails | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const title =
    employee.role === "owner" ? "Edit your profile" : "Edit employee";
  const backdrop = useDialogBackdrop(close);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!element.open) element.showModal();
    let active = true;
    void api<EmployeeDetails>(
      `employees/details?id=${encodeURIComponent(employee.id)}`,
    )
      .then((result) => {
        if (active) setDetails(result);
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [employee.id]);

  function close() {
    if (!saving.current) dialog.current?.close();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!details || saving.current || preparingPhoto) return;
    if (!details.fullName.trim()) {
      setError("Enter a full name.");
      return;
    }
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const updated = await api<EmployeeDetails>("employees/details", {
        ...details,
        id: employee.id,
      });
      onSaved(updated);
      dialog.current?.close();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save employee details.",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <dialog
      className={styles.editDialog}
      ref={dialog}
      aria-labelledby="edit-employee-title"
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      {...backdrop}
    >
      <div className={styles.editHeading}>
        <div>
          <h2 id="edit-employee-title">{title}</h2>
          <p>{employee.email}</p>
        </div>
        <button
          className={styles.closeEdit}
          type="button"
          aria-label="Close editor"
          disabled={busy}
          onClick={close}
        >
          <X size={19} aria-hidden="true" />
        </button>
      </div>
      {details ? (
        <form onSubmit={save} className={styles.editForm}>
          <EmployeePhotoPicker
            profilePicture={details.profilePicture ?? ""}
            onPictureChange={(picture) =>
              setDetails(
                (current) =>
                  current && { ...current, profilePicture: picture || null },
              )
            }
            preparingPhoto={preparingPhoto}
            onPreparingChange={setPreparingPhoto}
            disabled={busy}
          />
          <label>
            Full name
            <input
              value={details.fullName}
              onChange={(event) =>
                setDetails({ ...details, fullName: event.target.value })
              }
              maxLength={120}
              required
              disabled={busy}
              autoComplete="name"
            />
          </label>
          <label>
            Phone number
            <input
              type="tel"
              value={details.phone}
              onChange={(event) =>
                setDetails({ ...details, phone: event.target.value })
              }
              maxLength={30}
              disabled={busy}
              autoComplete="tel"
            />
          </label>
          {error && (
            <p className={styles.editError} role="alert">
              {error}
            </p>
          )}
          <div className={styles.editActions}>
            <button type="button" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button type="submit" disabled={busy || preparingPhoto}>
              {busy ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>
      ) : error ? (
        <p className={styles.editError} role="alert">
          {error}
        </p>
      ) : (
        <p role="status">Loading employee details…</p>
      )}
    </dialog>
  );
}
