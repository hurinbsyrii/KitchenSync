"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import type { StockConversion } from "@/lib/inventory";
import { formatUnitDisplay } from "@/lib/units";
import "./stock-conversion-dialog.css";

type DraftPart = { id: number; name: string; quantity: string; price: string };
type Props = {
  name: string;
  unit: string;
  available: number;
  unitPrice: number;
  expiryLabel: string;
  initial?: StockConversion;
  busy?: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: (conversion: StockConversion) => void;
  onRemove?: () => void;
};

export default function StockConversionDialog({
  name,
  unit,
  available,
  unitPrice,
  expiryLabel,
  initial,
  busy,
  error,
  onClose,
  onConfirm,
  onRemove,
}: Props) {
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const nextId = useRef(initial?.parts.length ?? 1);
  const [amount, setAmount] = useState(
    String(initial?.sourceQuantity ?? Math.min(1, available)),
  );
  const [parts, setParts] = useState<DraftPart[]>(
    () =>
      initial?.parts.map((part, id) => ({
        id,
        name: part.partName,
        quantity: String(part.quantity),
        price: String(part.unitPrice),
      })) ?? [{ id: 0, name: "pcs", quantity: "", price: "" }],
  );
  const [invalid, setInvalid] = useState("");
  const inputUnit = formatUnitDisplay(unit);
  const sourceQty = Number(amount);
  const totalPieces = parts.reduce(
    (total, part) => total + (Number(part.quantity) || 0),
    0,
  );
  const estimatedPrice =
    totalPieces > 0 ? ((sourceQty * unitPrice) / totalPieces).toFixed(4) : "0";

  useEffect(() => {
    dialog.current?.showModal();
    heading.current?.focus();
  }, []);

  function editPart(
    id: number,
    field: "name" | "quantity" | "price",
    value: string,
  ) {
    setInvalid("");
    setParts((rows) =>
      rows.map((part) => (part.id === id ? { ...part, [field]: value } : part)),
    );
  }

  return (
    <dialog
      ref={dialog}
      className="inventory-convert-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
    >
      <header className="inventory-convert-head">
        <h2 id={titleId} ref={heading} tabIndex={-1}>
          Convert {name}
        </h2>
        <button
          type="button"
          className="inventory-convert-close"
          aria-label="Close"
          disabled={busy}
          onClick={() => dialog.current?.close()}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <p className="inventory-convert-intro">
        {available} {inputUnit} available · {expiryLabel}. Pieces inherit this
        batch’s dates.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          const outputs = parts.map((part) => ({
            partName: part.name.trim().replace(/\s+/g, " "),
            quantity: Number(part.quantity),
            unitPrice: Number(part.price || estimatedPrice),
          }));
          if (
            !Number.isFinite(sourceQty) ||
            sourceQty < 0.0001 * outputs.length ||
            sourceQty > available
          ) {
            setInvalid(
              "Enter a quantity within the available stock for this batch.",
            );
            return;
          }
          if (
            outputs.some((part) => !part.partName || /[()]/.test(part.partName))
          ) {
            setInvalid("Enter an output label without parentheses.");
            return;
          }
          if (
            new Set(outputs.map((part) => part.partName.toLowerCase())).size !==
            outputs.length
          ) {
            setInvalid("Combine duplicate output labels.");
            return;
          }
          onConfirm({ sourceQuantity: sourceQty, parts: outputs });
        }}
      >
        <fieldset disabled={busy} className="inventory-convert-fields">
          <label>
            Quantity to convert ({inputUnit})
            <input
              type="number"
              min="0.0001"
              max={available}
              step="0.0001"
              required
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
                setInvalid("");
              }}
            />
          </label>
          {parts.map((part, index) => (
            <div className="inventory-convert-output" key={part.id}>
              <label>
                Output label
                <input
                  required
                  maxLength={60}
                  value={part.name}
                  onChange={(event) =>
                    editPart(part.id, "name", event.target.value)
                  }
                />
              </label>
              <label>
                Pieces produced
                <input
                  type="number"
                  required
                  min={1}
                  max={1000000}
                  step={1}
                  value={part.quantity}
                  onChange={(event) =>
                    editPart(part.id, "quantity", event.target.value)
                  }
                />
              </label>
              <label>
                Cost per piece
                <input
                  type="number"
                  min={0}
                  max={1000000000}
                  step="0.0001"
                  placeholder={estimatedPrice}
                  value={part.price}
                  onChange={(event) =>
                    editPart(part.id, "price", event.target.value)
                  }
                />
              </label>
              {parts.length > 1 && (
                <button
                  type="button"
                  className="inventory-convert-close"
                  aria-label={`Remove output ${index + 1}`}
                  onClick={() =>
                    setParts((rows) => rows.filter((row) => row.id !== part.id))
                  }
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
          {parts.length < 24 && (
            <button
              type="button"
              className="inventory-convert-action"
              onClick={() => {
                const id = nextId.current++;
                setParts((rows) => [
                  ...rows,
                  { id, name: "", quantity: "", price: "" },
                ]);
              }}
            >
              <Plus size={14} aria-hidden="true" /> Add output
            </button>
          )}
        </fieldset>
        {(invalid || error) && (
          <p className="inventory-convert-error" role="alert">
            {invalid || error}
          </p>
        )}
        <div className="inventory-convert-actions">
          {onRemove && (
            <button
              type="button"
              className="inventory-convert-action"
              onClick={onRemove}
            >
              Remove conversion
            </button>
          )}
          <button
            type="button"
            className="inventory-convert-action"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="inventory-convert-action"
            disabled={busy || available <= 0}
            data-primary
          >
            {busy
              ? "Converting…"
              : initial || onRemove
                ? "Save conversion"
                : "Confirm conversion"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
