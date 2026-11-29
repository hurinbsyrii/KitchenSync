"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  CheckCheck,
  ChevronRight,
  CircleCheck,
  Clock3,
  ListChecks,
  Utensils,
} from "lucide-react";
import WorkspaceSidebar from "@/components/workspace-sidebar";
import { LoadingIndicator } from "@/components/loading-indicator";
import { api, BackendRequestError } from "@/lib/backend/client";
import type { TraceOrder, TraceOrderAction } from "@/lib/backend/types";
import { formatMoney } from "@/components/customer/catalog";
import { groupOrdersByTable } from "@/lib/group-orders-by-table";
import { TableOrderFrame } from "./table-order-frame";
import "@/app/employees/new/employee.css";
import "./workspace-dashboard.css";
import "./workspace-modern.css";
import "./trace-orders.css";

type Stage = TraceOrder["stage"];
type Filter = "all" | Stage;
type TraceIntent = TraceOrderAction | { action: "served"; orderId: string };

const filters: { value: Filter; label: string; description: string }[] = [
  {
    value: "all",
    label: "All",
    description:
      "Incoming and active orders oldest first; served orders newest first.",
  },
  {
    value: "pending",
    label: "Needs review",
    description: "New orders waiting to be accepted in Orders.",
  },
  {
    value: "progress",
    label: "In progress",
    description: "Accepted orders awaiting preparation or completion.",
  },
  {
    value: "completed",
    label: "Completed",
    description:
      "Ready-to-serve orders and completed servings, shown separately. Newest served orders first.",
  },
  {
    value: "ready",
    label: "Ready to serve",
    description: "Checked orders waiting for serving staff to collect.",
  },
];
const stageLabels: Record<Stage, string> = {
  pending: "Awaiting acceptance",
  progress: "In progress",
  completed: "All dishes done",
  ready: "Ready to serve",
};

function matchesFilter(order: TraceOrder, filter: Filter) {
  return (
    filter === "all" ||
    (filter === "completed"
      ? order.stage === "completed" ||
        order.stage === "ready" ||
        order.status === "COMPLETED"
      : order.stage === filter)
  );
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
}: {
  embedded?: boolean;
}) {
  const [orders, setOrders] = useState<TraceOrder[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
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

  const reload = useCallback(async () => {
    if (mutationLock.current || reading.current) return;
    reading.current = true;
    const version = ++readVersion.current;
    try {
      const next = await api<TraceOrder[]>("trace-orders");
      if (!mounted.current || version !== readVersion.current) return;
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
  }, []);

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
        const saved = await api<TraceOrder>("trace-orders/actions", intent);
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
      if (intent.action === "ready") setFilter("ready");
      setMessage(
        intent.action === "complete_portion"
          ? "Portion completion saved."
          : intent.action === "complete_order"
            ? "Order moved to Completed. Check it before marking it ready to serve."
            : intent.action === "served"
              ? "Order served. Shown in Completed and order history."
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
  function markCompleted(orderId: string) {
    void sendAction({
      requestId: crypto.randomUUID(),
      orderId,
      action: "complete_order",
    });
  }
  function markReady(orderId: string) {
    void sendAction({
      requestId: crypto.randomUUID(),
      orderId,
      action: "ready",
    });
  }
  function markServed(orderId: string) {
    void sendAction({ action: "served", orderId });
  }

  const actionsDisabled = busy || failedAction !== null || loadError !== "";
  const visible = (orders ?? [])
    .filter((order) => matchesFilter(order, filter))
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const orderSections =
    filter === "all" || filter === "completed"
      ? [
          {
            id: "ongoing",
            label: "Ongoing orders",
            orders: visible.filter(
              (order) => !matchesFilter(order, "completed"),
            ),
          },
          {
            id: "awaiting-ready",
            label: "Ready to serve",
            orders: visible.filter(
              (order) =>
                order.status !== "COMPLETED" &&
                matchesFilter(order, "completed"),
            ),
          },
          {
            id: "served",
            label: "Complete served",
            orders: visible
              .filter((order) => order.status === "COMPLETED")
              .sort(
                (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
              ),
          },
        ]
      : [{ id: "all", label: null, orders: visible }];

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
                  onClick={() => setFilter(item.value)}
                >
                  {item.label}
                  <span>
                    {item.value === "all"
                      ? (orders ?? []).length
                      : (orders ?? []).filter((order) =>
                          matchesFilter(order, item.value),
                        ).length}
                  </span>
                </button>
              ))}
            </div>
            <span className="trace-sort">
              <Clock3 size={14} aria-hidden="true" />
              Table number order
            </span>
          </div>
          <p className="trace-filter-description">
            {filters.find((item) => item.value === filter)?.description}
          </p>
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
                  <div className="trace-table-groups">
                    {groupTraceOrdersByTable(section.orders).map((group) => (
                      <TableOrderFrame
                        key={group.key}
                        label={group.label}
                        count={group.orders.length}
                        headingLevel={section.label ? 3 : 2}
                      >
                        <div className="trace-grid">
                          {group.orders.map((order) => {
                            const { total, done, stage } = progress(order);
                            const waiting = Math.max(
                              0,
                              Math.floor(
                                (now - Date.parse(order.createdAt)) / 60000,
                              ),
                            );
                            const unfinished = order.lines.filter(
                              (dish) => dish.completedQuantity < dish.quantity,
                            );
                            const finished = order.lines.filter(
                              (dish) => dish.completedQuantity > 0,
                            );
                            const totalCents = order.totalCents;
                            return (
                              <article
                                className="backend-card trace-card"
                                data-stage={stage}
                                key={order.id}
                                aria-label={`Order #${order.id}`}
                              >
                                <div className="trace-card-heading">
                                  <h3 title={order.id}>
                                    #{order.id.slice(0, 8)}
                                  </h3>
                                  <span className="trace-table">
                                    <Utensils size={12} aria-hidden="true" />
                                    {order.fulfilment === "dine-in"
                                      ? `Table ${order.tableNumber || "Unassigned"}`
                                      : order.fulfilment === "pickup"
                                        ? "Pickup"
                                        : "Delivery"}
                                  </span>
                                </div>
                                <p className="trace-created">
                                  <time
                                    dateTime={new Date(
                                      order.createdAt,
                                    ).toISOString()}
                                  >
                                    {dateFormat.format(
                                      new Date(order.createdAt),
                                    )}{" "}
                                    ·{" "}
                                    {timeFormat.format(
                                      new Date(order.createdAt),
                                    )}
                                  </time>
                                </p>
                                <div className="trace-status-row">
                                  <span className="trace-stage">
                                    {stage === "pending" ? (
                                      <Clock3 size={13} aria-hidden="true" />
                                    ) : stage === "progress" ? (
                                      <span className="trace-dot" />
                                    ) : stage === "completed" ? (
                                      <CircleCheck
                                        size={13}
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <Utensils size={13} aria-hidden="true" />
                                    )}
                                    {order.status === "COMPLETED"
                                      ? "Served"
                                      : stageLabels[stage]}
                                  </span>
                                  <span className="trace-wait">
                                    <Clock3 size={12} aria-hidden="true" />
                                    {waiting} min{" "}
                                    {stage === "ready" ||
                                    order.status === "COMPLETED"
                                      ? "since ordered"
                                      : "waiting"}
                                  </span>
                                </div>

                                <section
                                  className="trace-dish-group"
                                  aria-label="Dishes to prepare"
                                >
                                  <h3>
                                    To prepare <span>{total - done}</span>
                                  </h3>
                                  {unfinished.length ? (
                                    <ul>
                                      {unfinished.map((dish) => (
                                        <li
                                          className="trace-dish"
                                          key={dish.id}
                                        >
                                          <div className="trace-dish-heading">
                                            <strong>
                                              {dish.quantity -
                                                dish.completedQuantity}{" "}
                                              × {dish.name}
                                            </strong>
                                            <span>
                                              {formatMoney(
                                                dish.priceCents *
                                                  (dish.quantity -
                                                    dish.completedQuantity),
                                              )}
                                            </span>
                                          </div>
                                          <div className="trace-dish-action">
                                            <span>
                                              {dish.completedQuantity}/
                                              {dish.quantity} complete
                                            </span>
                                            <button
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
                                              aria-label={`${dish.quantity === 1 ? "Mark complete" : "Complete one portion of"} ${dish.name} for order ${order.id}`}
                                            >
                                              <Check
                                                size={13}
                                                aria-hidden="true"
                                              />
                                              {dish.quantity === 1
                                                ? "Mark complete"
                                                : "Complete 1"}
                                            </button>
                                          </div>
                                        </li>
                                      ))}
                                    </ul>
                                  ) : (
                                    <p className="trace-no-dishes">
                                      All dishes finished.
                                    </p>
                                  )}
                                </section>

                                <section
                                  className="trace-dish-group"
                                  aria-label="Completed dishes"
                                >
                                  <h3>
                                    Completed <span>{done}</span>
                                  </h3>
                                  {finished.length ? (
                                    <ul>
                                      {finished.map((dish) => (
                                        <li
                                          className="trace-finished"
                                          key={dish.id}
                                        >
                                          <div>
                                            <span>
                                              {dish.completedQuantity} ×{" "}
                                              {dish.name}
                                            </span>
                                            <small>
                                              {formatMoney(
                                                dish.priceCents *
                                                  dish.completedQuantity,
                                              )}
                                            </small>
                                          </div>
                                          <span className="trace-done">
                                            <Check
                                              size={12}
                                              aria-hidden="true"
                                            />
                                            {dish.completedQuantity ===
                                            dish.quantity
                                              ? "Done"
                                              : `${dish.completedQuantity}/${dish.quantity}`}
                                          </span>
                                        </li>
                                      ))}
                                    </ul>
                                  ) : (
                                    <p className="trace-no-dishes">
                                      Nothing completed yet.
                                    </p>
                                  )}
                                </section>

                                <div className="trace-card-footer">
                                  <div className="trace-progress-label">
                                    <span>
                                      {done} of {total} portions complete
                                    </span>
                                    <strong>
                                      {total
                                        ? Math.round((done / total) * 100)
                                        : 0}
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
                                  {order.serviceCents > 0 && (
                                    <div className="trace-total">
                                      <span>Service charge</span>
                                      <span>
                                        {formatMoney(order.serviceCents)}
                                      </span>
                                    </div>
                                  )}
                                  <div className="trace-total">
                                    <span>Order total</span>
                                    <strong>{formatMoney(totalCents)}</strong>
                                  </div>
                                  {order.status === "COMPLETED" ? (
                                    <p className="trace-served-note">
                                      <CheckCheck
                                        size={15}
                                        aria-hidden="true"
                                      />
                                      Order served
                                    </p>
                                  ) : stage === "pending" ||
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
                                      <button
                                        type="button"
                                        className="trace-ready-button"
                                        disabled={
                                          filter === "completed" ||
                                          actionsDisabled
                                        }
                                        onClick={
                                          filter === "completed"
                                            ? undefined
                                            : () => markServed(order.id)
                                        }
                                      >
                                        {filter === "completed" ? (
                                          <Clock3
                                            size={15}
                                            aria-hidden="true"
                                          />
                                        ) : (
                                          <CheckCheck
                                            size={15}
                                            aria-hidden="true"
                                          />
                                        )}
                                        {filter === "completed"
                                          ? "Waiting to serve"
                                          : "Order served"}
                                      </button>
                                      <p className="trace-ready-hint">
                                        {filter === "completed"
                                          ? "Open Ready to serve to complete this order."
                                          : "Press after all food has reached the table."}
                                      </p>
                                    </>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        className="trace-ready-button"
                                        disabled={
                                          actionsDisabled ||
                                          (stage === "progress" &&
                                            (total === 0 || done !== total))
                                        }
                                        onClick={() =>
                                          stage === "progress"
                                            ? markCompleted(order.id)
                                            : markReady(order.id)
                                        }
                                      >
                                        {stage === "progress" ? (
                                          <CircleCheck
                                            size={15}
                                            aria-hidden="true"
                                          />
                                        ) : (
                                          <Utensils
                                            size={15}
                                            aria-hidden="true"
                                          />
                                        )}
                                        {stage === "progress"
                                          ? "Completed"
                                          : "Ready to serve"}
                                      </button>
                                      <p className="trace-ready-hint">
                                        {stage === "completed"
                                          ? "Check the whole order, then mark it ready."
                                          : done === total
                                            ? "All dishes are done. Move this order to Completed."
                                            : "Complete every portion to mark this order completed."}
                                      </p>
                                    </>
                                  )}
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      </TableOrderFrame>
                    ))}
                  </div>
                </section>
              ))}
          </div>
          {orders !== null && !visible.length && (
            <div className="trace-empty">
              <CircleCheck size={28} aria-hidden="true" />
              <h2>
                {orders.length ? "No orders in this view" : "No orders yet"}
              </h2>
              <p>
                {orders.length
                  ? "Choose another filter to see the other kitchen orders."
                  : "New orders from Orders will appear here automatically."}
              </p>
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
