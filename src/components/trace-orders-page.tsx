"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  Clock3,
  ListChecks,
  Search,
  SlidersHorizontal,
  User,
  Utensils,
  X,
} from "lucide-react";
import WorkspaceSidebar from "@/components/workspace-sidebar";
import { LoadingIndicator } from "@/components/loading-indicator";
import { api, BackendRequestError } from "@/lib/backend/client";
import type { TraceOrder, TraceOrderAction } from "@/lib/backend/types";
import { formatMoney } from "@/components/customer/catalog";
import { groupOrdersByTable, tableLabel } from "@/lib/group-orders-by-table";
import "@/app/employees/new/employee.css";
import "./workspace-dashboard.css";
import "./workspace-modern.css";
import "./trace-orders.css";

type Stage = TraceOrder["stage"];
type Filter = Stage;
type TraceIntent =
  | TraceOrderAction
  | { action: "served"; orderId: string }
  // From In progress: finish the kitchen order and mark it ready in one press.
  // Fixed request IDs keep a retry idempotent if only the first step saved.
  | {
      action: "progress_ready";
      orderId: string;
      completeRequestId: string;
      readyRequestId: string;
    };

const filters: { value: Filter; label: string; description: string }[] = [
  {
    value: "pending",
    label: "Needs review",
    description: "New orders waiting to be accepted in Orders.",
  },
  {
    value: "progress",
    label: "In progress",
    description:
      "Accepted orders being prepared. Mark them ready to serve once every portion is done.",
  },
  {
    value: "ready",
    label: "Ready to serve",
    description:
      "Orders waiting to be served. Complete them after all food has reached the table.",
  },
  {
    value: "completed",
    label: "Completed",
    description:
      "Ready-to-serve orders and completed servings, shown separately. Newest served orders first.",
  },
];
const stageLabels: Record<Stage, string> = {
  pending: "Awaiting acceptance",
  progress: "In progress",
  completed: "All dishes done",
  ready: "Ready to serve",
};

function matchesFilter(order: TraceOrder, filter: Filter) {
  return filter === "completed"
    ? order.stage === "completed" ||
        order.stage === "ready" ||
        order.status === "COMPLETED"
    : order.stage === filter;
}

function groupTraceOrdersByTable(orders: TraceOrder[]) {
  return groupOrdersByTable(orders).sort((a, b) => {
    const aHasTable =
      a.orders[0].fulfilment === "dine-in" &&
      Boolean(a.orders[0].tableNumber.trim());
    const bHasTable =
      b.orders[0].fulfilment === "dine-in" &&
      Boolean(b.orders[0].tableNumber.trim());
    if (aHasTable !== bHasTable) return aHasTable ? -1 : 1;
    return aHasTable
      ? a.label.localeCompare(b.label, "en", {
          numeric: true,
          sensitivity: "base",
        })
      : 0;
  });
}

function progress(order: TraceOrder) {
  const total = order.lines.reduce((sum, dish) => sum + dish.quantity, 0);
  const done = order.lines.reduce(
    (sum, dish) => sum + dish.completedQuantity,
    0,
  );
  return { total, done, stage: order.stage };
}

function traceStaffEntries(
  order: TraceOrder,
): { label: string; name: string }[] {
  const entries: { label: string; name: string }[] = [];
  if (order.handledByName) {
    entries.push({ label: "Started by", name: order.handledByName });
  }
  if (order.readyByName) {
    entries.push({ label: "Ready by", name: order.readyByName });
  }
  if (order.orderCompletedByName) {
    entries.push({
      label: "Completed by",
      name: order.orderCompletedByName,
    });
  }
  return entries;
}

const completedPageSize = 9;

function formatElapsed(minutes: number) {
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const mins = minutes % 60;
    return mins ? `${hours}h ${mins}m` : `${hours}h`;
  }
  return `${Math.floor(hours / 24)}d`;
}

const dateFormat = new Intl.DateTimeFormat("en-MY", {
  timeZone: "Asia/Kuala_Lumpur",
  day: "numeric",
  month: "short",
  year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat("en-MY", {
  timeZone: "Asia/Kuala_Lumpur",
  hour: "numeric",
  minute: "2-digit",
});

export default function TraceOrdersPage({
  embedded = false,
  focusedOrderId,
  onBackToOrders,
  onClearFocusedOrder,
}: {
  embedded?: boolean;
  focusedOrderId?: string;
  onBackToOrders?: () => void;
  onClearFocusedOrder?: () => void;
}) {
  const [orders, setOrders] = useState<TraceOrder[] | null>(null);
  const [filter, setFilter] = useState<Filter>("progress");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTable, setSelectedTable] = useState("");
  const [completedLimit, setCompletedLimit] = useState(completedPageSize);
  const [dismissedOrderId, setDismissedOrderId] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const [message, setMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [failedAction, setFailedAction] = useState<TraceIntent | null>(null);
  const mounted = useRef(false);
  const mutationLock = useRef(false);
  const reading = useRef(false);
  const readVersion = useRef(0);
  const focusedCard = useRef<HTMLElement>(null);
  const scrolledToOrder = useRef<string | null>(null);
  const openedOrder = useRef<string | null>(null);

  const reload = useCallback(async () => {
    if (mutationLock.current || reading.current) return;
    reading.current = true;
    const version = ++readVersion.current;
    try {
      const next = await api<TraceOrder[]>("trace-orders");
      if (!mounted.current || version !== readVersion.current) return;
      if (focusedOrderId && openedOrder.current !== focusedOrderId) {
        const selected = next.find((order) => order.id === focusedOrderId);
        if (selected) {
          setFilter(
            selected.status === "COMPLETED" ? "completed" : selected.stage,
          );
          openedOrder.current = focusedOrderId;
        }
      }
      setOrders(next);
      setNow(Date.now());
      setLoadError("");
    } catch (cause) {
      if (mounted.current && version === readVersion.current)
        setLoadError(
          cause instanceof Error
            ? cause.message
            : "Could not load kitchen orders.",
        );
    } finally {
      reading.current = false;
    }
  }, [focusedOrderId]);

  useEffect(() => {
    mounted.current = true;
    void Promise.resolve().then(reload);
    const refresh = () => {
      void reload();
    };
    const timer = window.setInterval(refresh, 5000);
    window.addEventListener("focus", refresh);
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [reload]);

  useEffect(() => {
    if (!focusedOrderId || scrolledToOrder.current === focusedOrderId) return;
    if (!orders?.some((order) => order.id === focusedOrderId)) return;
    const card = focusedCard.current;
    if (!card) return;
    scrolledToOrder.current = focusedOrderId;
    card.focus({ preventScroll: true });
    card.scrollIntoView({ block: "center" });
  }, [focusedOrderId, orders, filter]);

  async function sendAction(intent: TraceIntent) {
    if (mutationLock.current) return;
    mutationLock.current = true;
    readVersion.current++; // Ignore a poll started before this write.
    setBusy(true);
    setMessage("");
    setActionError("");
    try {
      if (intent.action === "served") {
        await api("orders/status", { id: intent.orderId, status: "COMPLETED" });
        if (!mounted.current) return;
        setOrders((current) =>
          (current ?? []).map((order) =>
            order.id === intent.orderId
              ? { ...order, status: "COMPLETED", stage: "completed" }
              : order,
          ),
        );
        setFilter("completed");
      } else {
        let saved: TraceOrder;
        if (intent.action === "progress_ready") {
          await api<TraceOrder>("trace-orders/actions", {
            requestId: intent.completeRequestId,
            orderId: intent.orderId,
            action: "complete_order",
          });
          saved = await api<TraceOrder>("trace-orders/actions", {
            requestId: intent.readyRequestId,
            orderId: intent.orderId,
            action: "ready",
          });
        } else {
          saved = await api<TraceOrder>("trace-orders/actions", intent);
        }
        if (!mounted.current) return;
        setOrders((current) =>
          (current ?? [])
            .map((order) => (order.id === saved.id ? saved : order))
            .filter((order) =>
              [
                "PENDING_CONFIRMATION",
                "CONFIRMED",
                "PREPARING",
                "READY",
                "COMPLETED",
              ].includes(order.status),
            ),
        );
      }
      setFailedAction(null);
      if (intent.action === "complete_order") setFilter("completed");
      if (intent.action === "ready" || intent.action === "progress_ready")
        setFilter("ready");
      setMessage(
        intent.action === "complete_portion"
          ? "Item marked as served."
          : intent.action === "complete_order"
            ? "Order moved to Completed. Check it before marking it ready to serve."
            : intent.action === "served"
              ? "Order completed. Shown in Completed and order history."
              : "Order is ready to serve. Customer order tracking has been updated.",
      );
    } catch (cause) {
      if (!mounted.current) return;
      const rejected =
        cause instanceof BackendRequestError &&
        cause.status >= 400 &&
        cause.status < 500;
      // An interrupted response may already have committed. Retry that exact
      // request before permitting another action, even if polling shows a change.
      setFailedAction(rejected ? null : intent);
      setActionError(
        cause instanceof Error
          ? cause.message
          : "Could not confirm the saved action.",
      );
    } finally {
      mutationLock.current = false;
      if (mounted.current) {
        setBusy(false);
        void reload();
      }
    }
  }

  function completePortion(
    orderId: string,
    itemId: string,
    expectedCompleted: number,
  ) {
    void sendAction({
      requestId: crypto.randomUUID(),
      orderId,
      action: "complete_portion",
      itemId,
      expectedCompleted,
    });
  }
  function markReady(orderId: string) {
    void sendAction({
      requestId: crypto.randomUUID(),
      orderId,
      action: "ready",
    });
  }
  function markReadyFromProgress(orderId: string) {
    void sendAction({
      action: "progress_ready",
      orderId,
      completeRequestId: crypto.randomUUID(),
      readyRequestId: crypto.randomUUID(),
    });
  }
  function markServed(orderId: string) {
    void sendAction({ action: "served", orderId });
  }

  function showAllOrders() {
    setDismissedOrderId(focusedOrderId ?? null);
    setFilter("progress");
    onClearFocusedOrder?.();
  }

  const isSingleOrderView = Boolean(
    focusedOrderId && dismissedOrderId !== focusedOrderId,
  );
  const showListControls = !isSingleOrderView && filter === "completed";
  const tableOptions = new Map<string, string>();
  for (const order of orders ?? []) {
    if (!matchesFilter(order, filter)) continue;
    const label = order.tableNumber?.trim();
    if (order.fulfilment === "dine-in" && label) {
      const key = label.toLowerCase();
      if (!tableOptions.has(key)) tableOptions.set(key, label);
    }
  }
  const activeTableKey = tableOptions.has(selectedTable) ? selectedTable : "";
  const normalizedQuery = searchQuery.trim().replace(/^#\s*/, "").toLowerCase();
  const hasListFilter =
    showListControls && (normalizedQuery !== "" || activeTableKey !== "");
  const orderTimestamp = (order: TraceOrder) =>
    Math.max(
      Date.parse(order.createdAt),
      order.completedAt ? Date.parse(order.completedAt) : 0,
    );
  const actionsDisabled = busy || failedAction !== null || loadError !== "";
  const visible = isSingleOrderView
    ? (orders ?? []).filter((order) => order.id === focusedOrderId)
    : (orders ?? [])
        .filter((order) => {
          if (!matchesFilter(order, filter)) return false;
          if (!showListControls) return true;
          if (activeTableKey) {
            const label = order.tableNumber?.trim().toLowerCase() ?? "";
            if (order.fulfilment !== "dine-in" || label !== activeTableKey)
              return false;
          }
          if (normalizedQuery) {
            const matchesId = order.id.toLowerCase().includes(normalizedQuery);
            const matchesStaff = traceStaffEntries(order).some((entry) =>
              entry.name.toLowerCase().includes(normalizedQuery),
            );
            if (!matchesId && !matchesStaff) return false;
          }
          return true;
        })
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const readySection = {
    id: "awaiting-ready",
    label: "Ready to serve",
    orders: visible.filter(
      (order) =>
        order.status !== "COMPLETED" && matchesFilter(order, "completed"),
    ),
  };
  const servedSection = {
    id: "served",
    label: "Complete served",
    orders: visible
      .filter((order) => order.status === "COMPLETED")
      .sort((a, b) => orderTimestamp(b) - orderTimestamp(a)),
  };
  const orderSections = isSingleOrderView
    ? [{ id: "single", label: null, orders: visible }]
    : filter === "completed"
      ? [servedSection, readySection]
      : [{ id: "stage", label: null, orders: visible }];

  const ContentTag = embedded ? "section" : "main";
  return (
    <div
      className={
        embedded
          ? "trace-main"
          : "employee-workspace backend-workspace trace-workspace"
      }
    >
      {!embedded && (
        <>
          <a className="employee-skip" href="#trace-main">
            Skip to main content
          </a>
          <WorkspaceSidebar active="dashboard" section="orders" />
        </>
      )}
      <div className={embedded ? undefined : "employee-body"}>
        {!embedded && (
          <header className="employee-topbar">
            <nav aria-label="Breadcrumb">
              <Link href="/dashboard">Workspace</Link>
              <ChevronRight size={13} aria-hidden="true" />
              <strong>Trace Orders</strong>
            </nav>
          </header>
        )}
        <ContentTag
          className={
            embedded ? undefined : "employee-main backend-main trace-main"
          }
          id={embedded ? undefined : "trace-main"}
          aria-label={embedded ? "Kitchen orders" : undefined}
        >
          {!embedded && (
            <div className="employee-heading backend-heading">
              <div>
                <h1>Trace Orders</h1>
                <p>
                  See what’s cooking, what’s done, and what’s ready for the
                  table.
                </p>
              </div>
              <span className="employee-heading-icon">
                <ListChecks size={28} strokeWidth={1.4} />
              </span>
            </div>
          )}

          {loadError && (
            <div className="backend-message" role="alert">
              {loadError} {orders !== null && "Showing the last loaded orders."}
              <button type="button" onClick={() => void reload()}>
                Refresh orders
              </button>
            </div>
          )}
          {actionError && (
            <div className="backend-message" role="alert">
              {actionError}
              {failedAction && (
                <>
                  <p>
                    The save could not be confirmed. Retry the same action to
                    confirm the saved result safely.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void sendAction(failedAction)}
                  >
                    Retry saving
                  </button>
                </>
              )}
            </div>
          )}
          {orders === null && !loadError && (
            <LoadingIndicator>Loading kitchen orders...</LoadingIndicator>
          )}
          <div className="trace-nav-bar">
            {onBackToOrders ? (
              <button
                type="button"
                className="trace-back-button"
                onClick={onBackToOrders}
              >
                <ArrowLeft size={15} aria-hidden="true" />
                Back to Active orders
              </button>
            ) : (
              <Link
                className="trace-back-button"
                href="/dashboard?tab=orders&view=active"
              >
                <ArrowLeft size={15} aria-hidden="true" />
                Back to Active orders
              </Link>
            )}
            {isSingleOrderView && focusedOrderId && (
              <div className="trace-single-banner">
                <span>
                  Showing Order <strong>#{focusedOrderId.slice(0, 8)}</strong>
                </span>
                <button
                  type="button"
                  className="trace-show-all-button"
                  onClick={showAllOrders}
                >
                  Show all orders
                </button>
              </div>
            )}
          </div>
          {!isSingleOrderView && (
            <>
              <div className="trace-toolbar">
                <div
                  className="trace-filters"
                  role="group"
                  aria-label="Filter kitchen orders"
                >
                  {filters.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      aria-pressed={filter === item.value}
                      onClick={() => {
                        setFilter(item.value);
                        setCompletedLimit(completedPageSize);
                      }}
                    >
                      {item.label}
                      <span>
                        {
                          (orders ?? []).filter((order) =>
                            matchesFilter(order, item.value),
                          ).length
                        }
                      </span>
                    </button>
                  ))}
                </div>
                <span className="trace-sort">
                  <Clock3 size={14} aria-hidden="true" />
                  {filter === "completed"
                    ? "Newest first"
                    : "Table number order"}
                </span>
              </div>
              <p className="trace-filter-description">
                {filters.find((item) => item.value === filter)?.description}
              </p>
              {showListControls && (orders ?? []).length > 0 && (
                <div className="trace-list-controls">
                  <div className="trace-finder">
                    <Search size={16} aria-hidden="true" />
                    <input
                      type="search"
                      aria-label="Find order"
                      placeholder="Find order · Order code or staff name"
                      value={searchQuery}
                      onChange={(event) => {
                        setSearchQuery(event.target.value);
                        setCompletedLimit(completedPageSize);
                      }}
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        className="trace-clear-search"
                        aria-label="Clear search"
                        onClick={() => {
                          setSearchQuery("");
                          setCompletedLimit(completedPageSize);
                        }}
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {tableOptions.size > 0 && (
                    <label className="trace-table-filter">
                      <span className="trace-sr-only">Filter by table</span>
                      <SlidersHorizontal
                        size={15}
                        className="trace-table-filter-icon"
                        aria-hidden="true"
                      />
                      <select
                        value={activeTableKey}
                        onChange={(event) => {
                          setSelectedTable(event.target.value);
                          setCompletedLimit(completedPageSize);
                        }}
                      >
                        <option value="">All orders</option>
                        {[...tableOptions]
                          .sort(([, a], [, b]) =>
                            a.localeCompare(b, undefined, { numeric: true }),
                          )
                          .map(([key, label]) => (
                            <option key={key} value={key}>
                              {tableLabel(label)}
                            </option>
                          ))}
                      </select>
                      <ChevronDown
                        size={14}
                        className="trace-table-filter-chevron"
                        aria-hidden="true"
                      />
                    </label>
                  )}
                </div>
              )}
            </>
          )}
          <p className="trace-announcement" role="status" aria-live="polite">
            {message}
          </p>

          <div className="trace-order-sections" aria-label="Kitchen orders">
            {orderSections
              .filter((section) => section.orders.length > 0)
              .map((section) => (
                <section
                  key={section.id}
                  aria-label={section.label ?? "Kitchen orders"}
                >
                  {section.label && (
                    <h2 className="trace-section-heading">{section.label}</h2>
                  )}
                  <div className="trace-grid">
                    {(section.id === "served"
                      ? section.orders.slice(0, completedLimit)
                      : groupTraceOrdersByTable(section.orders).flatMap(
                          (group) => group.orders,
                        )
                    ).map((order) => {
                      const { total, done, stage } = progress(order);
                      const staffEntries = traceStaffEntries(order);
                      const waiting = Math.max(
                        0,
                        Math.floor((now - Date.parse(order.createdAt)) / 60000),
                      );
                      return (
                        <article
                          ref={
                            focusedOrderId === order.id
                              ? focusedCard
                              : undefined
                          }
                          className="backend-card trace-card"
                          data-stage={stage}
                          data-focused={focusedOrderId === order.id}
                          key={order.id}
                          aria-label={`Order #${order.id}`}
                          tabIndex={
                            focusedOrderId === order.id ? -1 : undefined
                          }
                        >
                          <header className="trace-card-header">
                            <div className="trace-card-heading">
                              <h3 title={order.id}>#{order.id.slice(0, 8)}</h3>
                              <span className="trace-stage">
                                <span
                                  className="trace-dot"
                                  aria-hidden="true"
                                />
                                {order.status === "COMPLETED"
                                  ? "Served"
                                  : stageLabels[stage]}
                              </span>
                            </div>
                            <div className="trace-card-meta">
                              <span className="trace-table">
                                <Utensils size={13} aria-hidden="true" />
                                {order.fulfilment === "dine-in"
                                  ? `Table ${order.tableNumber || "Unassigned"}`
                                  : order.fulfilment === "pickup"
                                    ? "Pickup"
                                    : "Delivery"}
                              </span>
                              <span
                                className="trace-wait"
                                title={`${waiting} min ${
                                  stage === "ready" ||
                                  order.status === "COMPLETED"
                                    ? "since ordered"
                                    : "waiting"
                                }`}
                              >
                                {formatElapsed(waiting)}{" "}
                                {stage === "ready" ||
                                order.status === "COMPLETED"
                                  ? "ago"
                                  : "wait"}
                              </span>
                            </div>
                          </header>
                          <div className="trace-card-body">
                            {staffEntries.length > 0 && (
                              <div className="trace-handlers">
                                <User size={12} aria-hidden="true" />
                                <div className="trace-handler-list">
                                  {staffEntries.map((entry) => (
                                    <span
                                      key={entry.label}
                                      className="trace-handler-item"
                                    >
                                      <span>{entry.label}</span>
                                      <strong>{entry.name}</strong>
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            <ul
                              className="trace-dish-list"
                              aria-label="Order dishes"
                            >
                              {order.lines.flatMap((dish) =>
                                Array.from(
                                  { length: dish.quantity },
                                  (_, unitIndex) => {
                                    const itemServed =
                                      order.status === "COMPLETED" ||
                                      unitIndex < dish.completedQuantity;
                                    const itemLabel =
                                      dish.quantity > 1
                                        ? `Item ${unitIndex + 1} of ${dish.quantity}`
                                        : "1 item";
                                    return (
                                      <li
                                        className="trace-dish-row"
                                        key={`${dish.id}:${unitIndex}`}
                                      >
                                        <strong>{dish.name}</strong>
                                        <span className="trace-dish-count">
                                          {itemLabel}
                                        </span>
                                        {itemServed ? (
                                          <span className="trace-done trace-served-badge">
                                            <CheckCheck
                                              size={17}
                                              aria-hidden="true"
                                            />{" "}
                                            Served
                                          </span>
                                        ) : (
                                          <button
                                            className="trace-portion-button trace-serve-item-button"
                                            type="button"
                                            disabled={
                                              actionsDisabled ||
                                              stage === "pending" ||
                                              order.preparationAvailable ===
                                                false ||
                                              order.status === "COMPLETED"
                                            }
                                            onClick={() =>
                                              completePortion(
                                                order.id,
                                                dish.id,
                                                dish.completedQuantity,
                                              )
                                            }
                                            aria-label={`Serve ${dish.name} (${itemLabel}) for order ${order.id}`}
                                          >
                                            Serve
                                          </button>
                                        )}
                                      </li>
                                    );
                                  },
                                ),
                              )}
                              {!order.lines.length && (
                                <li className="trace-no-dishes">
                                  No dishes in this order.
                                </li>
                              )}
                            </ul>

                            <div className="trace-card-footer">
                              <div className="trace-progress-label">
                                <span>
                                  {done} of {total} served
                                </span>
                                <strong>
                                  {total ? Math.round((done / total) * 100) : 0}
                                  %
                                </strong>
                              </div>
                              <div
                                className="trace-progress"
                                role="progressbar"
                                aria-label={`Order ${order.id} preparation`}
                                aria-valuenow={done}
                                aria-valuemin={0}
                                aria-valuemax={total}
                              >
                                <span
                                  style={{
                                    width: `${total ? (done / total) * 100 : 0}%`,
                                  }}
                                />
                              </div>
                              {order.status === "COMPLETED" ? null : stage ===
                                  "pending" ||
                                (stage === "progress" &&
                                  order.preparationAvailable === false) ? (
                                <>
                                  <Link
                                    className="trace-review-order"
                                    href="/dashboard?tab=orders&view=active"
                                  >
                                    {stage === "pending"
                                      ? "Review in Orders"
                                      : "Manage in Orders"}{" "}
                                    <ChevronRight
                                      size={15}
                                      aria-hidden="true"
                                    />
                                  </Link>
                                  <p className="trace-ready-hint">
                                    {stage === "pending"
                                      ? "Accept this order in Orders to start preparation."
                                      : "Update this order in Orders."}
                                  </p>
                                </>
                              ) : stage === "ready" ? (
                                <>
                                  {filter === "completed" ? (
                                    <p className="trace-waiting-note">
                                      <Clock3 size={15} aria-hidden="true" />
                                      Waiting to serve
                                    </p>
                                  ) : (
                                    <button
                                      type="button"
                                      className="trace-ready-button"
                                      disabled={actionsDisabled}
                                      onClick={() => markServed(order.id)}
                                    >
                                      <CheckCheck
                                        size={15}
                                        aria-hidden="true"
                                      />
                                      Complete order
                                    </button>
                                  )}
                                  <p className="trace-ready-hint">
                                    {filter === "completed"
                                      ? "Open Ready to serve to complete this order."
                                      : "Press after all food has been served to the table."}
                                  </p>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="trace-ready-button"
                                    hidden={
                                      stage === "progress" &&
                                      (total === 0 || done !== total)
                                    }
                                    disabled={
                                      actionsDisabled ||
                                      (stage === "progress" &&
                                        (total === 0 || done !== total))
                                    }
                                    onClick={() =>
                                      stage === "progress"
                                        ? markReadyFromProgress(order.id)
                                        : markReady(order.id)
                                    }
                                  >
                                    <Utensils size={15} aria-hidden="true" />
                                    Ready to serve
                                  </button>
                                  <p className="trace-ready-hint">
                                    {stage === "completed"
                                      ? "Check the whole order, then mark it ready."
                                      : done === total
                                        ? "All items served. Mark this order ready to serve."
                                        : "Serve each item as it is ready."}
                                  </p>
                                </>
                              )}
                            </div>
                            <details className="trace-order-details">
                              <summary>Order details</summary>
                              <p className="trace-created">
                                <time
                                  dateTime={new Date(
                                    order.createdAt,
                                  ).toISOString()}
                                >
                                  {dateFormat.format(new Date(order.createdAt))}{" "}
                                  ·{" "}
                                  {timeFormat.format(new Date(order.createdAt))}
                                </time>
                              </p>
                              {order.serviceCents > 0 && (
                                <div className="trace-total">
                                  <span>Service charge</span>
                                  <span>{formatMoney(order.serviceCents)}</span>
                                </div>
                              )}
                              <div className="trace-total">
                                <span>Order total</span>
                                <strong>{formatMoney(order.totalCents)}</strong>
                              </div>
                            </details>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                  {section.id === "served" &&
                    section.orders.length > completedPageSize &&
                    (() => {
                      const totalCompleted = section.orders.length;
                      const shownCount = Math.min(
                        completedLimit,
                        totalCompleted,
                      );
                      const remainingCount = totalCompleted - shownCount;
                      const nextBatch = Math.min(
                        completedPageSize,
                        remainingCount,
                      );
                      return (
                        <div className="trace-pagination">
                          <div className="trace-pagination-meta">
                            <p role="status">
                              Showing <strong>{shownCount}</strong> of{" "}
                              <strong>{totalCompleted}</strong> completed orders
                            </p>
                            <div
                              className="trace-pagination-bar"
                              aria-hidden="true"
                            >
                              <span
                                style={{
                                  width: `${(shownCount / totalCompleted) * 100}%`,
                                }}
                              />
                            </div>
                          </div>
                          <div className="trace-pagination-actions">
                            {remainingCount > 0 && (
                              <button
                                type="button"
                                className="trace-see-more-button"
                                onClick={() =>
                                  setCompletedLimit(
                                    (current) => current + completedPageSize,
                                  )
                                }
                              >
                                <span>See more</span>
                                <span className="trace-see-more-count">
                                  +{nextBatch}
                                </span>
                                <ChevronDown
                                  size={15}
                                  className="trace-see-more-chevron"
                                  aria-hidden="true"
                                />
                              </button>
                            )}
                            {completedLimit > completedPageSize && (
                              <button
                                type="button"
                                className="trace-see-less-button"
                                onClick={() =>
                                  setCompletedLimit(completedPageSize)
                                }
                              >
                                <span>Show less</span>
                                <ChevronUp
                                  size={15}
                                  className="trace-see-less-chevron"
                                  aria-hidden="true"
                                />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                </section>
              ))}
          </div>
          {orders !== null && !visible.length && (
            <div className="trace-empty">
              <CircleCheck size={28} aria-hidden="true" />
              <h2>
                {isSingleOrderView
                  ? "Order not found in Kitchen"
                  : hasListFilter
                    ? "No orders found"
                    : orders.length
                      ? "No orders in this view"
                      : "No orders yet"}
              </h2>
              <p>
                {isSingleOrderView
                  ? "This order may have been rejected or cancelled."
                  : hasListFilter
                    ? "Try another order code, staff name, or table."
                    : orders.length
                      ? "Choose another filter to see the other kitchen orders."
                      : "New orders from Orders will appear here automatically."}
              </p>
              {isSingleOrderView ? (
                <button
                  type="button"
                  className="trace-show-all-button"
                  onClick={showAllOrders}
                >
                  Show all orders
                </button>
              ) : hasListFilter ? (
                <button
                  type="button"
                  className="trace-show-all-button"
                  onClick={() => {
                    setSearchQuery("");
                    setSelectedTable("");
                  }}
                >
                  Clear filters
                </button>
              ) : null}
            </div>
          )}
          <p className="trace-history-note">
            Rejected and cancelled orders belong in{" "}
            <Link href="/dashboard?tab=orders&view=history">
              Orders &amp; history
            </Link>
            .
          </p>
        </ContentTag>
      </div>
    </div>
  );
}
