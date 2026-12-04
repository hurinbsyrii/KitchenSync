"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BellRing, Boxes, Clock3, X } from "lucide-react";
import { api, BackendRequestError } from "@/lib/backend/client";
import type { Workspace } from "@/lib/backend/types";
import {
  stockExpiry,
  stockExpiryReminder,
  stockLevelReminders,
} from "@/lib/stock-expiry";
import { formatUnitDisplay } from "@/lib/units";
import "./stock-reminder.css";

const stockDate = new Intl.DateTimeFormat("en-MY", {
  timeZone: "Asia/Kuala_Lumpur",
  dateStyle: "medium",
});
const stockDateTime = new Intl.DateTimeFormat("en-MY", {
  timeZone: "Asia/Kuala_Lumpur",
  dateStyle: "medium",
  timeStyle: "short",
});
const quantityFormat = new Intl.NumberFormat("en-MY", {
  maximumFractionDigits: 4,
});

function isWorkspacePath(pathname: string): boolean {
  const at = (path: string) =>
    pathname === path || pathname.startsWith(`${path}/`);
  return (
    at("/dashboard") ||
    at("/workspace") ||
    at("/inventory") ||
    at("/ingredient") ||
    at("/menu") ||
    at("/preparation") ||
    at("/trace-orders") ||
    at("/employees")
  );
}

export default function StockReminderWidget() {
  const pathname = usePathname();
  if (!isWorkspacePath(pathname)) return null;
  return <StockReminderPanel pathname={pathname} />;
}

function StockReminderPanel({ pathname }: { pathname: string }) {
  const [data, setData] = useState<Workspace | null>(null);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [userTab, setUserTab] = useState<"stock" | "expiry" | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const requestId = useRef(0);

  const refresh = useCallback(() => {
    const current = ++requestId.current;
    void api<Workspace>("workspace")
      .then((workspace) => {
        if (current === requestId.current) setData(workspace);
      })
      .catch((error) => {
        if (current !== requestId.current) return;
        if (
          error instanceof BackendRequestError &&
          (error.status === 401 || error.status === 403)
        ) {
          setData(null);
          setOpen(false);
        }
      });
  }, []);

  // Refresh when entering workspace or navigating between workspace pages.
  useEffect(() => {
    refresh();
  }, [pathname, refresh]);

  // Refresh when window regains focus and keep expiry clock ticking.
  useEffect(() => {
    window.addEventListener("focus", refresh);
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => {
      window.removeEventListener("focus", refresh);
      window.clearInterval(timer);
    };
  }, [refresh]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) {
      dialog.close();
      triggerRef.current?.focus();
    }
  }, [open]);

  if (!data) return null;

  const ingredients = new Map(data.ingredients.map((item) => [item.id, item]));
  const batches = data.batches
    .filter((batch) => batch.quantity > 0)
    .map((batch) => ({
      batch,
      ingredient: ingredients.get(batch.ingredient_id),
      expiry: stockExpiry(batch, now),
    }))
    .sort(
      (a, b) =>
        a.expiry.deadline - b.expiry.deadline ||
        a.batch.received_date.localeCompare(b.batch.received_date) ||
        a.batch.id.localeCompare(b.batch.id),
    );

  const reminders = batches.flatMap((entry) => {
    const reminder = stockExpiryReminder(entry.batch, now);
    return reminder ? [{ ...entry, ...reminder }] : [];
  });
  const stockReminders = stockLevelReminders(data.ingredients).sort(
    (a, b) => Number(b.severity === "out") - Number(a.severity === "out"),
  );
  const totalCount = stockReminders.length + reminders.length;
  const hasUrgent =
    stockReminders.some((entry) => entry.severity === "out") ||
    reminders.some((entry) => entry.phase === 1);

  const defaultTab: "stock" | "expiry" = stockReminders.length
    ? "stock"
    : reminders.length
      ? "expiry"
      : "stock";
  const activeTab = userTab ?? defaultTab;

  function openNotifications() {
    setNow(Date.now());
    setUserTab(null);
    setOpen(true);
    refresh();
  }

  return (
    <div className="stock-reminder-widget">
      <dialog
        ref={dialogRef}
        id="stock-reminder-popover"
        aria-labelledby="stock-reminder-title"
        className="stock-reminder-dialog"
        onCancel={(event) => {
          event.preventDefault();
          setOpen(false);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}
      >
        <header className="stock-reminder-heading">
          <h2 id="stock-reminder-title">Notifications</h2>
          <Link href="/dashboard?tab=expiry" onClick={() => setOpen(false)}>
            View stock
          </Link>
          <button
            type="button"
            aria-label="Close notifications"
            className="stock-reminder-close"
            onClick={() => setOpen(false)}
          >
            <X size={17} aria-hidden="true" />
          </button>
        </header>
        <div
          className="stock-reminder-tabs"
          role="tablist"
          aria-label="Reminder categories"
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
              return;
            event.preventDefault();
            const next =
              event.key === "Home"
                ? "stock"
                : event.key === "End"
                  ? "expiry"
                  : activeTab === "stock"
                    ? "expiry"
                    : "stock";
            setUserTab(next);
            event.currentTarget
              .querySelector<HTMLButtonElement>(`[data-reminder-tab="${next}"]`)
              ?.focus();
          }}
        >
          <button
            type="button"
            role="tab"
            id="stock-reminder-stock-tab"
            aria-controls="stock-reminder-stock-panel"
            aria-selected={activeTab === "stock"}
            tabIndex={activeTab === "stock" ? 0 : -1}
            data-reminder-tab="stock"
            onClick={() => setUserTab("stock")}
          >
            <Boxes size={16} aria-hidden="true" />
            Low stock<span aria-hidden="true">{stockReminders.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            id="stock-reminder-expiry-tab"
            aria-controls="stock-reminder-expiry-panel"
            aria-selected={activeTab === "expiry"}
            tabIndex={activeTab === "expiry" ? 0 : -1}
            data-reminder-tab="expiry"
            onClick={() => setUserTab("expiry")}
          >
            <Clock3 size={16} aria-hidden="true" />
            Expiry<span aria-hidden="true">{reminders.length}</span>
          </button>
        </div>
        <div className="stock-reminder-content">
          <section
            className="stock-reminder-group"
            role="tabpanel"
            id="stock-reminder-stock-panel"
            aria-labelledby="stock-reminder-stock-tab"
            hidden={activeTab !== "stock"}
            tabIndex={0}
          >
            {stockReminders.length > 0 ? (
              <ul className="stock-reminder-list">
                {stockReminders.map(
                  ({ ingredient, stock, limit, severity }) => {
                    const prepared = ingredient.kind === "prepared";
                    const unit = prepared
                      ? "portions"
                      : formatUnitDisplay(ingredient.unit);
                    return (
                      <li key={ingredient.id} data-stock={severity}>
                        <span
                          className="stock-reminder-item-icon"
                          aria-hidden="true"
                        >
                          <Boxes size={17} />
                        </span>
                        <div className="stock-reminder-item-text">
                          <strong>{ingredient.name}</strong>
                          <span>
                            {severity === "out" ? "Out of stock" : "Low stock"}
                            {" · "}
                            {quantityFormat.format(stock)} {unit} in stock
                          </span>
                          <small>
                            Low-stock limit: {quantityFormat.format(limit)}{" "}
                            {unit}
                            {" · "}
                            {prepared ? "Prepared stock" : "Raw stock"}
                          </small>
                        </div>
                      </li>
                    );
                  },
                )}
              </ul>
            ) : (
              <p className="stock-reminder-empty">
                Stock levels look good. Nothing to replenish.
              </p>
            )}
          </section>
          <section
            className="stock-reminder-group"
            role="tabpanel"
            id="stock-reminder-expiry-panel"
            aria-labelledby="stock-reminder-expiry-tab"
            hidden={activeTab !== "expiry"}
            tabIndex={0}
          >
            {reminders.length > 0 ? (
              <ul className="stock-reminder-list">
                {reminders.map(
                  ({ batch, ingredient, expiry, daysLeft, phase }) => (
                    <li key={batch.id} data-phase={phase}>
                      <span
                        className="stock-reminder-item-icon"
                        aria-hidden="true"
                      >
                        <Clock3 size={17} />
                      </span>
                      <div className="stock-reminder-item-text">
                        <strong>{ingredient?.name ?? "Ingredient"}</strong>
                        <span>
                          {daysLeft === 0
                            ? "Expires today"
                            : daysLeft === 1
                              ? "Expires tomorrow"
                              : `Expires in ${daysLeft} days`}
                        </span>
                        <span>
                          {quantityFormat.format(batch.quantity)}{" "}
                          {ingredient?.kind === "prepared" || batch.use_by
                            ? "portions"
                            : formatUnitDisplay(ingredient?.unit)}
                          {" · Batch "}
                          {batch.id.slice(-8)}
                        </span>
                        <time dateTime={expiry.value!}>
                          {expiry.timed
                            ? stockDateTime.format(Date.parse(expiry.value!))
                            : stockDate.format(Date.parse(expiry.value!))}
                          {" MYT"}
                        </time>
                      </div>
                    </li>
                  ),
                )}
              </ul>
            ) : (
              <p className="stock-reminder-empty">
                No batches are due to expire within 7 days.
              </p>
            )}
          </section>
        </div>
      </dialog>

      <button
        ref={triggerRef}
        type="button"
        className="stock-reminder-fab"
        aria-label={
          totalCount > 0
            ? `Open stock & expiry reminder (${totalCount} ${totalCount === 1 ? "item" : "items"})`
            : "Open stock & expiry reminder"
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="stock-reminder-popover"
        onClick={openNotifications}
      >
        <BellRing size={21} aria-hidden="true" />
        {totalCount > 0 && (
          <span
            className="stock-reminder-fab-badge"
            data-urgent={hasUrgent ? "true" : undefined}
            aria-hidden="true"
          >
            {totalCount > 99 ? "99+" : totalCount}
          </span>
        )}
      </button>
    </div>
  );
}
