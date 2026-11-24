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
      {visibleOrders.length === 0 ? (
        <div className={styles.empty} role="status">
          <Receipt size={24} aria-hidden="true" />
          <h2>
            {orders.length === 0
              ? "No orders yet"
              : filter === "active"
                ? "No active orders"
                : "No past orders"}
          </h2>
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
          <TableOrderList
            key={filter}
            orders={visibleOrders}
            sortBy={filter === "history" ? "table" : "latest"}
            {...actions}
          />
        </section>
      )}
    </section>
  );
}

function TableOrderList({
  orders,
  sortBy,
  ...actions
}: { orders: Order[]; sortBy: "table" | "latest" } & OrderActions) {
  const [limit, setLimit] = useState(orderPageSize);
  const [orderSearch, setOrderSearch] = useState("");
  const query = orderSearch.trim().replace(/^#\s*/, "").toLowerCase();
  const matchingOrders = orders.filter((order) =>
    order.id.toLowerCase().includes(query),
  );
  // Grouping keeps the first occurrence of each table, so sorting orders first
  // also brings the table with the newest order to the top.
  const tableGroups = groupOrdersByTable(
    [...matchingOrders].sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    ),
  );
  if (sortBy === "table") {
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
  }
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
      <div className={styles.orderFinder}>
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          aria-label="Find order"
          placeholder="Find order · Enter order code"
          value={orderSearch}
          onChange={(event) => {
            setOrderSearch(event.target.value);
            setLimit(orderPageSize);
          }}
        />
        {orderSearch && (
          <button
            type="button"
            className={styles.clearSearch}
            aria-label="Clear search"
            onClick={() => {
              setOrderSearch("");
              setLimit(orderPageSize);
            }}
          >
            <Close size={16} aria-hidden="true" />
          </button>
        )}
        <span className={styles.visuallyHidden} role="status">
          {matchingOrderCount} {matchingOrderCount === 1 ? "order" : "orders"}{" "}
          found
        </span>
      </div>
      {matchingOrders.some((order) => order.status === pendingOrderStatus) && (
        <p className={styles.reviewHint}>
          Accepting an order updates your stock.
        </p>
      )}
      {matchingOrderCount === 0 && (
        <div className={styles.empty}>
          <Search size={24} aria-hidden="true" />
          <h3>No orders found</h3>
          <p>Try another order code.</p>
        </div>
      )}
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
                <OrderCard key={order.id} order={order} {...actions} />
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
  role,
  busy,
  onStatusChange,
  onConfirmPayment,
}: {
  order: Order;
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
          <span className={styles.status} data-status={order.status}>
            {served && order.paymentStatus ? "Served" : status.label}
          </span>
          {served && order.paymentStatus && (
            <span className={styles.status} data-status={order.paymentStatus}>
              {awaitingPayment ? "Unpaid" : "Paid"}
            </span>
          )}
          <time dateTime={order.createdAt}>
            {date.toLocaleString(undefined, {
              day: "numeric",
              month: "short",
              year: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })}
          </time>
        </div>
        <div className={styles.fulfilment}>
          <FulfilmentIcon size={16} aria-hidden="true" />
          <span>{fulfilmentLabel}</span>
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
