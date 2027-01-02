import type { PromoBatch } from "./backend/types";
import {
  formatMalaysiaCalendarDate,
  malaysiaDateOf,
} from "./malaysia-calendar";

export function batchLabel(id: string) {
  return `Batch ${id.slice(-8)}`;
}

export function batchSummary(batch: PromoBatch) {
  const by = batch.useBy ? malaysiaDateOf(batch.useBy) : null;
  const timed = by && (!batch.expires || by <= batch.expires);
  const date = timed ? by : batch.expires;
  const time =
    timed && batch.useBy
      ? new Date(batch.useBy).toLocaleTimeString("en-MY", {
          timeZone: "Asia/Kuala_Lumpur",
          hour: "numeric",
          minute: "2-digit",
        })
      : "";
  const deadline = date
    ? `Expires ${formatMalaysiaCalendarDate(date)}${time ? " " + time : ""}`
    : `Received ${formatMalaysiaCalendarDate(batch.received)}`;
  return `${batch.ingredient} · ${batchLabel(batch.batchId)} · ${deadline}`;
}
