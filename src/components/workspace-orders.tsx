import { InvoiceDownload } from "./invoice-download";
import Link from "next/link";
import { useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  Close,
  DeliveryTruck,
  Receipt,
  Restaurant,
  Search,
  ShoppingBag,
} from "@carbon/icons-react";
import type { Workspace } from "@/lib/backend/types";
import { groupOrdersByTable } from "@/lib/group-orders-by-table";
import { TableOrderFrame } from "./table-order-frame";
import { formatMoney } from "./customer/catalog";
import styles from "./workspace-orders.module.css";

type Order = Workspace["orders"][number];
type Status = Order["status"];
export const pendingOrderStatus = "PENDING_CONFIRMATION";

const filters = ["active", "history"] as const;
export type OrderFilter = (typeof filters)[number];
export const defaultOrderFilter: OrderFilter = "active";
const filterLabels: Record<OrderFilter, string> = {
  active: "Active orders",
  history: "Order history",
};

type OrderGroup = "pending" | "active" | "closed";
const statuses: Record<Status, { label: string; group: OrderGroup }> = {
  PENDING_CONFIRMATION: { label: "Needs review", group: "pending" },
  CONFIRMED: { label: "Confirmed", group: "active" },
  PREPARING: { label: "Preparing", group: "active" },
  READY: { label: "Ready", group: "active" },
  COMPLETED: { label: "Completed", group: "closed" },
  REJECTED: { label: "Rejected", group: "closed" },
  CANCELLED: { label: "Cancelled", group: "closed" },
};

const nextStep: Partial<Record<Status, { label: string; status: Status }>> = {
  CONFIRMED: { label: "Start preparing", status: "PREPARING" },
  PREPARING: { label: "Mark ready", status: "READY" },
  READY: { label: "Complete order", status: "COMPLETED" },
};

const fulfilments = {
  "dine-in": { label: "Dine-in", icon: Restaurant },
  pickup: { label: "Pickup", icon: ShoppingBag },
  delivery: { label: "Delivery", icon: DeliveryTruck },
} as const;

// Board columns for active orders, in the order an order moves through them.
type Stage = "review" | "kitchen" | "ready" | "payment";
const stages: { id: Stage; label: string; empty: string }[] = [
  { id: "review", label: "Needs review", empty: "No new orders" },
  { id: "kitchen", label: "Preparing", empty: "Nothing cooking" },
  { id: "ready", label: "Ready", empty: "Nothing waiting" },
  { id: "payment", label: "Awaiting payment", empty: "All settled" },
];

function stageOf(order: Order): Stage | null {
  switch (order.status) {
    case "PENDING_CONFIRMATION":
      return "review";
    case "CONFIRMED":
    case "PREPARING":
      return "kitchen";
    case "READY":
      return "ready";
    case "COMPLETED":
      return order.paymentStatus === "UNPAID" ? "payment" : null;
    default:
      return null;
  }
}

function locationLabel(order: Order) {
  const table = order.tableNumber?.trim();
  if (order.fulfilment !== "dine-in")
    return fulfilments[order.fulfilment].label;
  if (!table) return "No table";
  return /^table\b/i.test(table) ? table : `Table ${table}`;
}

const orderPageSize = 20;

type OrderActions = {
  role: Workspace["role"];
  busy: boolean;
  onStatusChange: (id: string, status: Status) => void;
  onConfirmPayment: (id: string) => void;
};

export default function WorkspaceOrders({
  orders,
  published,
  filter,
  onFilterChange,
  ...actions
}: {
  orders: Order[];
  published: boolean;
  filter: OrderFilter;
  onFilterChange: (filter: OrderFilter) => void;
} & OrderActions) {
  const byStatus: Record<OrderGroup, Order[]> = {
    pending: [],
    active: [],
    closed: [],
  };
  for (const order of orders) {
    const group =
      order.status === "COMPLETED" && order.paymentStatus === "UNPAID"
        ? "active"
        : statuses[order.status].group;
    byStatus[group].push(order);
  }
  const grouped = {
    active: [...byStatus.pending, ...byStatus.active],
    history: byStatus.closed,
  };
  const visibleOrders = grouped[filter];

  return (
    <section className={styles.orders} aria-label="Customer orders">
      <div
        className={styles.filters}
        role="group"
        aria-label="Filter customer orders"
      >
        {filters.map((id) => (
          <button
            key={id}
            type="button"
            className={styles.filter}
            aria-pressed={filter === id}
            onClick={() => onFilterChange(id)}
          >
            <span>{filterLabels[id]}</span>
            <span className={styles.filterCount}>{grouped[id].length}</span>
          </button>
        ))}
      </div>
      {/* The board keeps its empty columns once a restaurant has any orders,
          so staff always see the stages new orders will move through. */}
      {visibleOrders.length === 0 &&
      (orders.length === 0 || filter === "history") ? (
        <div className={styles.empty} role="status">
          <Receipt size={24} aria-hidden="true" />
          <h2>{orders.length === 0 ? "No orders yet" : "No past orders"}</h2>
          {orders.length === 0 && (
            <p>
              {published
                ? "New customer orders will appear here."
                : "Publish your restaurant and menu to start receiving orders."}
            </p>
          )}
        </div>
      ) : (
        <section aria-labelledby="orders-view-heading">
          <h2 id="orders-view-heading" className={styles.visuallyHidden}>
            {filterLabels[filter]}
          </h2>
          {filter === "active" ? (
            <OrderBoard orders={visibleOrders} {...actions} />
          ) : (
            <TableOrderList orders={visibleOrders} {...actions} />
          )}
        </section>
      )}
    </section>
  );
}

function useOrderSearch(orders: Order[]) {
  const [value, setValue] = useState("");
  const query = value.trim().replace(/^#\s*/, "").toLowerCase();
  const matches = orders.filter((order) =>
    order.id.toLowerCase().includes(query),
  );
  return { value, setValue, matches };
}

function OrderFinder({
  value,
  count,
  onChange,
}: {
  value: string;
  count: number;
  onChange: (value: string) => void;
}) {
  return (
    <div className={styles.orderFinder}>
      <Search size={16} aria-hidden="true" />
      <input
        type="search"
        aria-label="Find order"
        placeholder="Find order · Enter order code"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && (
        <button
          type="button"
          className={styles.clearSearch}
          aria-label="Clear search"
          onClick={() => onChange("")}
        >
          <Close size={16} aria-hidden="true" />
        </button>
      )}
      <span className={styles.visuallyHidden} role="status">
        {count} {count === 1 ? "order" : "orders"} found
      </span>
    </div>
  );
}

function NoMatches() {
  return (
    <div className={styles.empty}>
      <Search size={24} aria-hidden="true" />
      <h3>No orders found</h3>
      <p>Try another order code.</p>
    </div>
  );
}

function OrderBoard({
  orders,
  ...actions
}: { orders: Order[] } & OrderActions) {
  const search = useOrderSearch(orders);
  const columns: Record<Stage, Order[]> = {
    review: [],
    kitchen: [],
    ready: [],
    payment: [],
  };
  // Oldest first, so the kitchen works through orders in the order they came.
  const sorted = [...search.matches].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );
  for (const order of sorted) {
    const stage = stageOf(order);
    if (stage) columns[stage].push(order);
  }

  return (
    <>
      {orders.length > 0 && (
        <OrderFinder
          value={search.value}
          count={search.matches.length}
          onChange={search.setValue}
        />
      )}
      {columns.review.length > 0 && (
        <p className={styles.reviewHint}>
          Accepting an order updates your stock.
        </p>
      )}
      {orders.length > 0 && search.matches.length === 0 ? (
        <NoMatches />
      ) : (
        <div className={styles.board}>
          <div className={styles.boardColumns}>
            {stages.map((stage) => {
              const headingId = `order-stage-${stage.id}`;
              const stageOrders = columns[stage.id];
              return (
                <section
                  key={stage.id}
                  className={styles.column}
                  data-stage={stage.id}
                  aria-labelledby={headingId}
                >
                  <header className={styles.columnHeader}>
                    <h3 id={headingId}>{stage.label}</h3>
                    <span className={styles.columnCount}>
                      {stageOrders.length}
                    </span>
                  </header>
                  {stageOrders.length === 0 ? (
                    <p className={styles.columnEmpty}>{stage.empty}</p>
                  ) : (
                    <div className={styles.columnCards}>
                      {stageOrders.map((order) => (
                        <OrderCard
                          key={order.id}
                          order={order}
                          // Only the kitchen column mixes statuses
                          // (Confirmed and Preparing), so only it needs them.
                          showStatus={stage.id === "kitchen"}
                          showTable
                          {...actions}
                        />
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

function TableOrderList({
  orders,
  ...actions
}: { orders: Order[] } & OrderActions) {
  const [limit, setLimit] = useState(orderPageSize);
  const search = useOrderSearch(orders);
  const matchingOrders = search.matches;
  // Grouping keeps the first occurrence of each table, so sorting orders first
  // also brings the table with the newest order to the top.
  const tableGroups = groupOrdersByTable(
    [...matchingOrders].sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    ),
  );
  tableGroups.sort((a, b) => {
    const aHasTable =
      a.orders[0].fulfilment === "dine-in" &&
      Boolean(a.orders[0].tableNumber?.trim());
    const bHasTable =
      b.orders[0].fulfilment === "dine-in" &&
      Boolean(b.orders[0].tableNumber?.trim());
    if (aHasTable !== bHasTable) return aHasTable ? -1 : 1;
    if (!aHasTable) return 0;
    return a.label.localeCompare(b.label, "en", {
      numeric: true,
      sensitivity: "base",
    });
  });
  const matchingOrderCount = matchingOrders.length;
  const visible: typeof tableGroups = [];
  let visibleCount = 0;
  // Keep whole tables together, including tables crossing a page boundary.
  for (const group of tableGroups) {
    if (visibleCount >= limit) break;
    visible.push(group);
    visibleCount += group.orders.length;
  }

  return (
    <>
      <OrderFinder
        value={search.value}
        count={matchingOrderCount}
        onChange={(value) => {
          search.setValue(value);
          setLimit(orderPageSize);
        }}
      />
      {matchingOrderCount === 0 && <NoMatches />}
      <div className={styles.tableGroups}>
        {visible.map((group) => (
          <TableOrderFrame
            key={group.key}
            label={group.label}
            count={group.orders.length}
            headingLevel={3}
            compact
          >
            <div className={styles.cards}>
              {group.orders.map((order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  showStatus
                  {...actions}
                />
              ))}
            </div>
          </TableOrderFrame>
        ))}
      </div>
      {matchingOrderCount > orderPageSize && (
        <div className={styles.pagination}>
          <p role="status">
            Showing {visibleCount} of {matchingOrderCount} orders
          </p>
          {visibleCount < matchingOrderCount && (
            <button
              type="button"
              onClick={() => setLimit(visibleCount + orderPageSize)}
            >
              Load more <ChevronDown size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </>
  );
}

function OrderCard({
  order,
  showStatus = false,
  showTable = false,
  role,
  busy,
  onStatusChange,
  onConfirmPayment,
}: {
  order: Order;
  showStatus?: boolean;
  showTable?: boolean;
} & OrderActions) {
  const status = statuses[order.status];
  const step = nextStep[order.status];
  const served = order.status === "COMPLETED";
  const awaitingPayment = served && order.paymentStatus === "UNPAID";
  const total = formatMoney(order.totalCents);
  const { label: fulfilmentLabel, icon: FulfilmentIcon } =
    fulfilments[order.fulfilment];
  const date = new Date(order.createdAt);
  const headingId = `order-${order.id}`;

  return (
    <article
      className={styles.card}
      data-group={awaitingPayment ? "active" : status.group}
      aria-labelledby={headingId}
    >
      <header className={styles.cardHeader}>
        <div className={styles.cardHeading}>
          <h4 id={headingId}>#{order.id.slice(0, 8)}</h4>
          {showStatus && (
            <span className={styles.status} data-status={order.status}>
              {served && order.paymentStatus ? "Served" : status.label}
            </span>
          )}
          {showStatus && served && order.paymentStatus && (
            <span className={styles.status} data-status={order.paymentStatus}>
              {awaitingPayment ? "Unpaid" : "Paid"}
            </span>
          )}
          <time dateTime={order.createdAt}>
            {date.toLocaleString(
              undefined,
              // Board cards are narrow and nearly always from today: show the
              // time alone, adding the day only for older orders.
              showTable
                ? date.toDateString() === new Date().toDateString()
                  ? { hour: "numeric", minute: "2-digit" }
                  : {
                      day: "numeric",
                      month: "short",
                      hour: "numeric",
                      minute: "2-digit",
                    }
                : {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  },
            )}
          </time>
        </div>
        <div className={styles.fulfilment}>
          <FulfilmentIcon size={16} aria-hidden="true" />
          <span>{showTable ? locationLabel(order) : fulfilmentLabel}</span>
        </div>
      </header>
      {order.lines.length > 0 && (
        <ul className={styles.lines}>
          {order.lines.map((line, index) => (
            <li key={`${line.itemId}-${index}`}>
              <span>{line.quantity} ×</span>
              {line.name}
            </li>
          ))}
        </ul>
      )}
      <footer className={styles.cardFooter}>
        <p>
          <span>Total</span>
          <strong>{total}</strong>
        </p>
        {order.status === pendingOrderStatus && (
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.secondary}
              disabled={busy}
              onClick={() => onStatusChange(order.id, "REJECTED")}
            >
              Reject
            </button>
            <button
              type="button"
              className={styles.primary}
              disabled={busy}
              onClick={() => onStatusChange(order.id, "CONFIRMED")}
            >
              Accept <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        )}
        {step &&
          (role === "employee" ? (
            <Link className={styles.secondary} href="/trace-orders">
              Trace order <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          ) : (
            <button
              type="button"
              className={styles.primary}
              disabled={busy}
              onClick={() => onStatusChange(order.id, step.status)}
            >
              {order.status === "READY" && order.paymentStatus === "UNPAID"
                ? "Mark served"
                : step.label}{" "}
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          ))}
        {awaitingPayment ? (
          <button
            type="button"
            className={styles.primary}
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  `Confirm that you received ${total} for this order?`,
                )
              ) {
                onConfirmPayment(order.id);
              }
            }}
          >
            Mark paid
          </button>
        ) : served ? (
          <InvoiceDownload orderId={order.id} workspace />
        ) : null}
      </footer>
    </article>
  );
}
