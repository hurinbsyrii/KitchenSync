"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BellRing, Boxes, ClipboardList, Clock3, X } from "lucide-react";
import type { Workspace } from "@/lib/backend/types";
import {
  isConvertedRawIngredient,
  stockExpiry,
  stockExpiryReminder,
  stockLevelReminders,
} from "@/lib/stock-expiry";
import { formatUnitDisplay } from "@/lib/units";
import { useReadNotifications } from "@/lib/use-read-notifications";
import { formatMoney } from "./customer/catalog";
import { workspaceOrdersHref } from "./workspace-nav";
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

const reminderTabs = ["orders", "stock", "expiry"] as const;
type ReminderTab = (typeof reminderTabs)[number];

export default function StockReminderWidget({
  data,
  pendingOrders,
  refresh,
}: {
  data: Workspace;
  pendingOrders: Workspace["orders"];
  refresh: () => Promise<Workspace>;
}) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [userTab, setUserTab] = useState<ReminderTab>("stock");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) {
      dialog.close();
      triggerRef.current?.focus();
    }
  }, [open]);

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
    return reminder
      ? [
          {
            ...entry,
            ...reminder,
            key: `expiry:${entry.batch.id}:${entry.expiry.deadline}:${reminder.phase}`,
          },
        ]
      : [];
  });
  const stockReminders = stockLevelReminders(data.ingredients)
    .sort((a, b) => Number(b.severity === "out") - Number(a.severity === "out"))
    .map((entry) => ({
      ...entry,
      key: `stock:${entry.ingredient.id}:${entry.severity}`,
    }));
  const orders = pendingOrders.map((order) => ({
    order,
    key: `order:${order.id}`,
  }));
  const { readKeys, markRead } = useReadNotifications(data.company.id, [
    ...orders.map(({ key }) => key),
    ...stockReminders.map(({ key }) => key),
    ...reminders.map(({ key }) => key),
  ]);
  const unreadOrders = orders.filter(({ key }) => !readKeys.has(key));
  const unreadStock = stockReminders.filter(({ key }) => !readKeys.has(key));
  const unreadExpiry = reminders.filter(({ key }) => !readKeys.has(key));
  const totalCount =
    unreadOrders.length + unreadStock.length + unreadExpiry.length;
  const hasUrgent =
    unreadOrders.length > 0 ||
    unreadStock.some((entry) => entry.severity === "out") ||
    unreadExpiry.some((entry) => entry.phase === 1);

  const activeTab = userTab;
  const tabs = {
    orders: {
      label: "Orders",
      icon: ClipboardList,
      count: unreadOrders.length,
    },
    stock: { label: "Low stock", icon: Boxes, count: unreadStock.length },
    expiry: { label: "Expiry", icon: Clock3, count: unreadExpiry.length },
  };

  function openNotifications() {
    setNow(Date.now());
    setUserTab(reminderTabs.find((tab) => tabs[tab].count > 0) ?? activeTab);
    setOpen(true);
    void refresh().catch(() => {});
  }

  function openItem(key: string) {
    markRead(key);
    setOpen(false);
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
          <Link
            href={
              activeTab === "orders"
                ? workspaceOrdersHref
                : "/dashboard?tab=expiry"
            }
            onClick={() => setOpen(false)}
          >
            {activeTab === "orders" ? "View orders" : "View stock"}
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
            const index = reminderTabs.indexOf(activeTab);
            const offset = event.key === "ArrowRight" ? 1 : -1;
            const nextIndex =
              (index + offset + reminderTabs.length) % reminderTabs.length;
            const next =
              event.key === "Home"
                ? "orders"
                : event.key === "End"
                  ? "expiry"
                  : reminderTabs[nextIndex];
            setUserTab(next);
            event.currentTarget
              .querySelector<HTMLButtonElement>(`[data-reminder-tab="${next}"]`)
              ?.focus();
          }}
        >
          {reminderTabs.map((tab) => {
            const { label, icon: Icon, count } = tabs[tab];
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                id={`stock-reminder-${tab}-tab`}
                aria-controls={`stock-reminder-${tab}-panel`}
                aria-selected={activeTab === tab}
                aria-describedby={`stock-reminder-${tab}-count`}
                tabIndex={activeTab === tab ? 0 : -1}
                data-reminder-tab={tab}
                onClick={() => setUserTab(tab)}
              >
                <Icon size={16} aria-hidden="true" />
                {label}
                <span aria-hidden="true">{count > 99 ? "99+" : count}</span>
                <span id={`stock-reminder-${tab}-count`} hidden>
                  {count} unread
                </span>
              </button>
            );
          })}
        </div>
        <div className="stock-reminder-content">
          <section
            className="stock-reminder-group"
            role="tabpanel"
            id="stock-reminder-orders-panel"
            aria-labelledby="stock-reminder-orders-tab"
            hidden={activeTab !== "orders"}
            tabIndex={0}
          >
            {orders.length > 0 ? (
              <ul className="stock-reminder-list">
                {orders
                  .sort(
                    (a, b) =>
                      Date.parse(a.order.createdAt) -
                      Date.parse(b.order.createdAt),
                  )
                  .map(({ order, key }) => (
                    <li key={order.id} data-unread={!readKeys.has(key)}>
                      <Link
                        className="stock-reminder-link"
                        href={`${workspaceOrdersHref}&order=${encodeURIComponent(order.id)}`}
                        prefetch={false}
                        onClick={() => openItem(key)}
                      >
                        <span
                          className="stock-reminder-item-icon"
                          aria-hidden="true"
                        >
                          <ClipboardList size={17} />
                        </span>
                        <span className="stock-reminder-item-text">
                          <strong>Order #{order.id.slice(0, 8)}</strong>
                          <span>
                            Needs review · {formatMoney(order.totalCents)}
                          </span>
                          <time dateTime={order.createdAt}>
                            {stockDateTime.format(Date.parse(order.createdAt))}{" "}
                            MYT
                          </time>
                        </span>
                      </Link>
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="stock-reminder-empty">
                No orders waiting for review.
              </p>
            )}
          </section>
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
                  ({ ingredient, stock, limit, severity, key }) => {
                    const prepared = ingredient.kind === "prepared";
                    const countedRaw = isConvertedRawIngredient(ingredient);
                    const unit = countedRaw
                      ? "pcs"
                      : prepared
                        ? "portions"
                        : formatUnitDisplay(ingredient.unit);
                    return (
                      <li
                        key={ingredient.id}
                        data-stock={severity}
                        data-unread={!readKeys.has(key)}
                      >
                        <Link
                          className="stock-reminder-link"
                          href={
                            countedRaw
                              ? "/dashboard?tab=expiry"
                              : `${prepared ? "/preparation" : "/ingredient/setup"}?ingredient=${encodeURIComponent(ingredient.id)}`
                          }
                          prefetch={false}
                          onClick={() => openItem(key)}
                        >
                          <span
                            className="stock-reminder-item-icon"
                            aria-hidden="true"
                          >
                            <Boxes size={17} />
                          </span>
                          <span className="stock-reminder-item-text">
                            <strong>{ingredient.name}</strong>
                            <span>
                              {severity === "out"
                                ? "Out of stock"
                                : "Low stock"}
                              {" · "}
                              {quantityFormat.format(stock)} {unit} in stock
                            </span>
                            <small>
                              Low-stock limit: {quantityFormat.format(limit)}{" "}
                              {unit}
                              {" · "}
                              {prepared ? "Prepared stock" : "Raw stock"}
                            </small>
                          </span>
                        </Link>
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
                  ({ batch, ingredient, expiry, daysLeft, phase, key }) => (
                    <li
                      key={batch.id}
                      data-phase={phase}
                      data-unread={!readKeys.has(key)}
                    >
                      <Link
                        className="stock-reminder-link"
                        href={`/dashboard?tab=expiry&batch=${encodeURIComponent(batch.id)}`}
                        prefetch={false}
                        onClick={() => openItem(key)}
                      >
                        <span
                          className="stock-reminder-item-icon"
                          aria-hidden="true"
                        >
                          <Clock3 size={17} />
                        </span>
                        <span className="stock-reminder-item-text">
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
                            {isConvertedRawIngredient(ingredient)
                              ? "pcs"
                              : ingredient?.kind === "prepared" ||
                                  (!ingredient?.kind && batch.use_by)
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
                        </span>
                      </Link>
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
            ? `Open notifications (${totalCount} ${totalCount === 1 ? "item" : "items"})`
            : "Open notifications"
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
