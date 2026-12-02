"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowRight, BellRing, Boxes, Clock3, X } from "lucide-react";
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
  const rootRef = useRef<HTMLDivElement>(null);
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

  // Close on Escape or clicking outside the widget when open.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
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
  const stockReminders = stockLevelReminders(data.ingredients);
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

  function toggleOpen() {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        setNow(Date.now());
        setUserTab(null);
        refresh();
      }
      return next;
    });
  }

  return (
    <div className="stock-reminder-widget" ref={rootRef}>
      {open && (
        <div
          id="stock-reminder-popover"
          role="dialog"
          aria-modal="false"
          aria-labelledby="stock-reminder-title"
          aria-describedby="stock-reminder-description"
          className="stock-reminder-dialog"
        >
          <header className="stock-reminder-heading">
            <span className="stock-reminder-icon" aria-hidden="true">
              <BellRing size={23} />
            </span>
            <div>
              <span className="stock-reminder-eyebrow">Kitchen check-in</span>
              <h2 id="stock-reminder-title">Stock &amp; expiry reminder</h2>
              <p id="stock-reminder-description">
                Review what needs restocking and what to use next.
              </p>
            </div>
            <button
              type="button"
              aria-label="Close stock reminder"
              className="stock-reminder-close"
              onClick={() => setOpen(false)}
            >
              <X size={19} />
            </button>
          </header>
          <div
            className="stock-reminder-tabs"
            role="tablist"
            aria-label="Reminder categories"
            onKeyDown={(event) => {
              if (
                !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
              )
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
                .querySelector<HTMLButtonElement>(
                  `[data-reminder-tab="${next}"]`,
                )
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
              <h3>
                <span>Stock to replenish</span>
                <small>
                  {stockReminders.length}{" "}
                  {stockReminders.length === 1 ? "ingredient" : "ingredients"}
                </small>
              </h3>
              {stockReminders.length > 0 ? (
                <>
                  <p className="stock-reminder-section-note">
                    Restock these ingredients. Out-of-stock items come first.
                  </p>
                  {(["out", "low"] as const).map((severity) => {
                    const entries = stockReminders.filter(
                      (entry) => entry.severity === severity,
                    );
                    if (!entries.length) return null;
                    const label =
                      severity === "out" ? "Out of stock" : "Low stock";
                    return (
                      <div
                        key={severity}
                        className="stock-reminder-phase"
                        data-stock={severity}
                      >
                        <ul>
                          {entries.map(({ ingredient, stock, limit }) => {
                            const unit =
                              ingredient.kind === "prepared"
                                ? "portions"
                                : formatUnitDisplay(ingredient.unit);
                            return (
                              <li key={ingredient.id}>
                                <span
                                  className="stock-reminder-item-icon"
                                  aria-hidden="true"
                                >
                                  <Boxes size={18} />
                                </span>
                                <div>
                                  <strong>{ingredient.name}</strong>
                                  <span className="stock-reminder-detail">
                                    {ingredient.kind === "prepared"
                                      ? "Prepared stock"
                                      : "Raw stock"}
                                  </span>
                                </div>
                                <div className="stock-reminder-deadline">
                                  <span className="stock-reminder-row-status">
                                    {label}
                                  </span>
                                  <strong>
                                    {quantityFormat.format(stock)} {unit} in
                                    stock
                                  </strong>
                                  <span className="stock-reminder-detail">
                                    Low-stock limit:{" "}
                                    {quantityFormat.format(limit)} {unit}
                                  </span>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    );
                  })}
                </>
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
              <h3>
                <span>Batches to use first</span>
                <small>
                  {reminders.length}{" "}
                  {reminders.length === 1 ? "batch" : "batches"}
                </small>
              </h3>
              {([1, 3, 7] as const).map((phase) => {
                const entries = reminders.filter(
                  (entry) => entry.phase === phase,
                );
                if (!entries.length) return null;
                return (
                  <div
                    key={phase}
                    className="stock-reminder-phase"
                    data-phase={phase}
                  >
                    <ul>
                      {entries.map(
                        ({ batch, ingredient, expiry, daysLeft }) => (
                          <li key={batch.id}>
                            <span
                              className="stock-reminder-item-icon"
                              aria-hidden="true"
                            >
                              <Clock3 size={18} />
                            </span>
                            <div>
                              <strong>{ingredient?.name ?? "Ingredient"}</strong>
                              <span className="stock-reminder-detail">
                                {quantityFormat.format(batch.quantity)}{" "}
                                {ingredient?.kind === "prepared" || batch.use_by
                                  ? "portions"
                                  : formatUnitDisplay(ingredient?.unit)}{" "}
                                · Batch {batch.id.slice(-8)}
                              </span>
                            </div>
                            <div className="stock-reminder-deadline">
                              <strong className="stock-reminder-expiry-badge">
                                {daysLeft === 0
                                  ? "Expires today"
                                  : daysLeft === 1
                                    ? "Expires tomorrow"
                                    : `Expires in ${daysLeft} days`}
                              </strong>
                              <time dateTime={expiry.value!}>
                                {expiry.timed
                                  ? `${stockDateTime.format(Date.parse(expiry.value!))} MYT`
                                  : stockDate.format(Date.parse(expiry.value!))}
                              </time>
                            </div>
                          </li>
                        ),
                      )}
                    </ul>
                  </div>
                );
              })}
              {!reminders.length && (
                <p className="stock-reminder-empty">
                  No batches are due to expire within 7 days.
                </p>
              )}
            </section>
          </div>
          <footer className="stock-reminder-footer">
            <span>Dates shown in Malaysia time (MYT).</span>
            <button type="button" onClick={() => setOpen(false)}>
              Got it <ArrowRight size={16} aria-hidden="true" />
            </button>
          </footer>
        </div>
      )}

      <button
        ref={triggerRef}
        type="button"
        className="stock-reminder-fab"
        aria-label={
          open
            ? "Close stock & expiry reminder"
            : totalCount > 0
              ? `Open stock & expiry reminder (${totalCount} ${totalCount === 1 ? "item" : "items"})`
              : "Open stock & expiry reminder"
        }
        aria-expanded={open}
        aria-controls={open ? "stock-reminder-popover" : undefined}
        data-open={open ? "true" : undefined}
        onClick={toggleOpen}
      >
        {open ? (
          <X size={21} aria-hidden="true" />
        ) : (
          <BellRing size={21} aria-hidden="true" />
        )}
        {!open && totalCount > 0 && (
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
