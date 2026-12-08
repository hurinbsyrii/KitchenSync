import { InvoiceDownload } from "./invoice-download";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Close,
  DeliveryTruck,
  Filter,
  Receipt,
  Restaurant,
  Search,
  ShoppingBag,
  User,
} from "@carbon/icons-react";
import {
  pendingOrderStatus,
  type DiningTable,
  type Workspace,
} from "@/lib/backend/types";
import { tableLabel } from "@/lib/group-orders-by-table";
import WorkspaceDiningTables from "./workspace-dining-tables";
import { formatMoney } from "./customer/catalog";
import TraceOrdersPage from "./trace-orders-page";
import styles from "./workspace-orders.module.css";

type Order = Workspace["orders"][number];
type Status = Order["status"];

const views = ["active", "kitchen", "history"] as const;
export type OrderView = (typeof views)[number];
const viewLabels: Record<OrderView, string> = {
  active: "Active orders",
  history: "Order history",
  kitchen: "Kitchen",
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
  return tableLabel(table);
}

function orderStaffEntries(order: Order): {
  kind: "started" | "ready" | "completed" | "rejected";
  label: string;
  name: string;
}[] {
  const entries: {
    kind: "started" | "ready" | "completed" | "rejected";
    label: string;
    name: string;
  }[] = [];
  if (order.handledByName) {
    entries.push({
      kind: order.status === "REJECTED" ? "rejected" : "started",
      label: order.status === "REJECTED" ? "Rejected by" : "Started by",
      name: order.handledByName,
    });
  }
  if (order.readyByName) {
    entries.push({ kind: "ready", label: "Ready by", name: order.readyByName });
  }
  if (order.completedByName) {
    entries.push({
      kind: "completed",
      label: "Completed by",
      name: order.completedByName,
    });
  }
  return entries;
}

const orderPageSize = 10;

type TableBillAction = { amountCents: number; confirm: () => void };
type OrderActions = {
  role: Workspace["role"];
  busy: boolean;
  onStatusChange: (id: string, status: Status) => void;
  onConfirmPayment: (id: string) => void;
};

export default function WorkspaceOrders({
  orders,
  tables,
  selectedTable,
  initialOrderId,
  published,
  view,
  onViewChange,
  onTableChange,
  onConfirmTableBill,
  ...actions
}: {
  orders: Order[];
  tables?: Workspace["tables"];
  selectedTable?: string;
  initialOrderId?: string;
  published: boolean;
  view: OrderView;
  onViewChange: (view: OrderView) => void;
  onTableChange: (label?: string) => void;
  onConfirmTableBill: (visitId: string, amountCents: number) => void;
} & OrderActions) {
  const boardHeading = useRef<HTMLHeadingElement>(null);
  const [focusedOrderId, setFocusedOrderId] = useState(initialOrderId);
  const [diningTables, setDiningTables] = useState<DiningTable[]>([]);
  const tableBills = new Map<string, TableBillAction>();
  for (const table of diningTables) {
    const { visitId, billAmountCents } = table;
    if (visitId && billAmountCents != null)
      tableBills.set(visitId, {
        amountCents: billAmountCents,
        confirm: () =>
          confirmTableBill(visitId, billAmountCents, tableLabel(table.label)),
      });
  }
  function confirmTableBill(
    visitId: string,
    amountCents: number,
    name: string,
  ) {
    if (
      window.confirm(
        `Confirm receipt of ${formatMoney(amountCents)} for ${name}'s table bill?`,
      )
    )
      onConfirmTableBill(visitId, amountCents);
  }
  function clearFocusedOrder() {
    setFocusedOrderId(undefined);
    const url = new URL(window.location.href);
    if (url.searchParams.has("order")) {
      url.searchParams.delete("order");
      window.history.replaceState(null, "", url);
    }
  }
  function openTraceOrders(orderId?: string) {
    setFocusedOrderId(orderId);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", "orders");
    url.searchParams.set("view", "kitchen");
    if (orderId) url.searchParams.set("order", orderId);
    else url.searchParams.delete("order");
    window.history.replaceState(null, "", url);
    onViewChange("kitchen");
  }
  function backToActiveOrders() {
    clearFocusedOrder();
    const url = new URL(window.location.href);
    url.searchParams.set("tab", "orders");
    url.searchParams.delete("view");
    window.history.replaceState(null, "", url);
    onViewChange("active");
  }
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
  const showEmpty =
    view === "kitchen"
      ? false
      : view === "history"
        ? grouped.history.length === 0
        : orders.length === 0 &&
          !selectedTable &&
          !tables?.some((table) => table.active);

  return (
    <section className={styles.orders} aria-label="Customer orders">
      <div className={styles.filters} role="group" aria-label="Order views">
        {views.map((id) => (
          <button
            key={id}
            type="button"
            className={styles.filter}
            aria-pressed={view === id}
            onClick={() => {
              clearFocusedOrder();
              onViewChange(id);
            }}
          >
            <span>{viewLabels[id]}</span>
            {id !== "kitchen" && (
              <span className={styles.filterCount}>{grouped[id].length}</span>
            )}
          </button>
        ))}
      </div>
      {view === "active" && (
        <WorkspaceDiningTables
          role={actions.role}
          selectedTable={selectedTable}
          orderActionBusy={actions.busy}
          onTablesLoaded={setDiningTables}
          onViewOrders={(label) => {
            onTableChange(label);
            boardHeading.current?.focus();
          }}
        />
      )}
      <section
        aria-label={viewLabels[view]}
        className={view === "active" ? styles.boardSection : undefined}
      >
        {view === "active" && (
          <h2
            ref={boardHeading}
            tabIndex={-1}
            className={styles.sectionHeading}
          >
            Order board
          </h2>
        )}
        {view === "kitchen" ? (
          <TraceOrdersPage
            embedded
            focusedOrderId={focusedOrderId}
            onBackToOrders={backToActiveOrders}
          />
        ) : showEmpty ? (
          <>
            {view === "active" && (
              <div className={styles.boardActions}>
                <button
                  type="button"
                  className={styles.traceAllButton}
                  onClick={() => openTraceOrders()}
                >
                  Trace orders <ArrowUpRight size={15} aria-hidden="true" />
                </button>
              </div>
            )}
            <div className={styles.empty} role="status">
              <Receipt size={24} aria-hidden="true" />
              <h3>
                {orders.length === 0 ? "No orders yet" : "No past orders"}
              </h3>
              {orders.length === 0 && (
                <p>
                  {published
                    ? "New customer orders will appear here."
                    : "Publish your restaurant and menu to start receiving orders."}
                </p>
              )}
            </div>
          </>
        ) : view === "active" ? (
          <ActiveOrders
            orders={grouped.active}
            tables={tables}
            tableBills={tableBills}
            selectedTable={selectedTable}
            focusedOrderId={focusedOrderId}
            onTableChange={onTableChange}
            onTraceOrder={openTraceOrders}
            {...actions}
          />
        ) : (
          <OrderHistoryTable orders={grouped.history} />
        )}
      </section>
    </section>
  );
}

function ActiveOrders({
  orders,
  tables = [],
  selectedTable,
  focusedOrderId,
  onTableChange,
  onTraceOrder,
  tableBills,
  ...actions
}: {
  orders: Order[];
  tables?: Workspace["tables"];
  selectedTable?: string;
  focusedOrderId?: string;
  onTableChange: (label?: string) => void;
  onTraceOrder: (orderId?: string) => void;
  tableBills: ReadonlyMap<string, TableBillAction>;
} & OrderActions) {
  const labels = new Map<string, string>();
  const selectedKey = selectedTable?.toLowerCase() ?? "";
  if (selectedTable) labels.set(selectedKey, selectedTable);
  for (const table of tables) {
    if (table.active) labels.set(table.label.trim().toLowerCase(), table.label);
  }
  const selectedOrders = orders.filter((order) => {
    const label = order.tableNumber?.trim();
    if (order.fulfilment !== "dine-in" || !label) return false;
    const key = label.toLowerCase();
    if (!labels.has(key)) labels.set(key, label);
    return key === selectedKey;
  });
  const selected = labels.get(selectedKey);

  return (
    <>
      <div className={styles.boardActions}>
        {labels.size > 0 && (
          <label className={styles.tableFilter}>
            <span className={styles.visuallyHidden}>Filter by table</span>
            <Filter
              size={16}
              className={styles.tableFilterIcon}
              aria-hidden="true"
            />
            <select
              value={selectedKey}
              aria-controls="active-order-board"
              onChange={(event) =>
                onTableChange(labels.get(event.target.value))
              }
            >
              <option value="">All orders</option>
              {[...labels]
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
              className={styles.tableFilterChevron}
              aria-hidden="true"
            />
          </label>
        )}
        <button
          type="button"
          className={styles.traceAllButton}
          onClick={() => onTraceOrder()}
        >
          Trace orders <ArrowUpRight size={15} aria-hidden="true" />
        </button>
      </div>
      <div id="active-order-board" className={styles.boardContent}>
        {selected && (
          <p className={styles.visuallyHidden} role="status">
            Showing orders for {tableLabel(selected)}
          </p>
        )}
        {selected && selectedOrders.length === 0 ? (
          <div className={styles.empty}>
            <Receipt size={24} aria-hidden="true" />
            <h3>No open orders for {tableLabel(selected)}</h3>
          </div>
        ) : (
          <OrderBoard
            key={selectedKey}
            orders={selected ? selectedOrders : orders}
            focusedOrderId={selected ? undefined : focusedOrderId}
            tableBills={tableBills}
            onTraceOrder={onTraceOrder}
            {...actions}
          />
        )}
      </div>
    </>
  );
}

function useOrderSearch(orders: Order[], initialValue = "") {
  const [value, setValue] = useState(initialValue);
  const query = value.trim().replace(/^#\s*/, "").toLowerCase();
  const matches = orders.filter(
    (order) =>
      order.id.toLowerCase().includes(query) ||
      orderStaffEntries(order).some((entry) =>
        entry.name.toLowerCase().includes(query),
      ),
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
        placeholder="Find order · Order code or staff name"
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
  focusedOrderId,
  onTraceOrder,
  tableBills,
  ...actions
}: {
  orders: Order[];
  focusedOrderId?: string;
  onTraceOrder: (orderId?: string) => void;
  tableBills: ReadonlyMap<string, TableBillAction>;
} & OrderActions) {
  const search = useOrderSearch(orders, focusedOrderId);
  useEffect(() => {
    if (focusedOrderId)
      document.getElementById(`order-${focusedOrderId}`)?.focus();
  }, [focusedOrderId]);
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
  const firstUnpaidOrder = new Map<string, string>();
  for (const order of columns.payment) {
    if (order.tableVisitId && !firstUnpaidOrder.has(order.tableVisitId))
      firstUnpaidOrder.set(order.tableVisitId, order.id);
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
                          tableBill={
                            order.tableVisitId &&
                            firstUnpaidOrder.get(order.tableVisitId) ===
                              order.id
                              ? tableBills.get(order.tableVisitId)
                              : undefined
                          }
                          onTraceOrder={onTraceOrder}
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

function historyStatus(order: Order) {
  if (order.status === "COMPLETED" && order.paymentStatus === "PAID") {
    return { label: "Paid", key: "PAID" };
  }
  return { label: statuses[order.status].label, key: order.status };
}

function OrderHistoryTable({ orders }: { orders: Order[] }) {
  const [limit, setLimit] = useState(orderPageSize);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const search = useOrderSearch(orders);
  const sorted = [...search.matches].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
  const visible = sorted.slice(0, limit);
  const toggle = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <>
      <OrderFinder
        value={search.value}
        count={sorted.length}
        onChange={(value) => {
          search.setValue(value);
          setLimit(orderPageSize);
        }}
      />
      {sorted.length === 0 ? (
        <NoMatches />
      ) : (
        <div className={styles.historyWrap}>
          <table
            className={styles.history}
            aria-label="Past orders, newest first"
          >
            <thead>
              <tr>
                <th scope="col" className={styles.expandCell}>
                  <span className={styles.visuallyHidden}>Details</span>
                </th>
                <th scope="col">Order</th>
                <th scope="col" className={styles.wideOnly}>
                  Date
                </th>
                <th scope="col" className={styles.wideOnly}>
                  Table
                </th>
                <th scope="col" className={styles.wideOnly}>
                  Handled by
                </th>
                <th scope="col">Status</th>
                <th scope="col" className={styles.numeric}>
                  Total
                </th>
                <th scope="col" className={styles.wideOnly}>
                  <span className={styles.visuallyHidden}>Invoice</span>
                </th>
              </tr>
            </thead>
            {visible.map((order) => (
              <HistoryRow
                key={order.id}
                order={order}
                open={expanded.has(order.id)}
                onToggle={() => toggle(order.id)}
              />
            ))}
          </table>
        </div>
      )}
      {sorted.length > orderPageSize &&
        (() => {
          const totalOrders = sorted.length;
          const shownCount = visible.length;
          const remainingCount = totalOrders - shownCount;
          const nextBatch = Math.min(orderPageSize, remainingCount);
          return (
            <div className={styles.pagination}>
              <div className={styles.paginationMeta}>
                <p role="status">
                  Showing <strong>{shownCount}</strong> of{" "}
                  <strong>{totalOrders}</strong> orders
                </p>
                <div className={styles.paginationBar} aria-hidden="true">
                  <span
                    style={{
                      width: `${(shownCount / totalOrders) * 100}%`,
                    }}
                  />
                </div>
              </div>
              <div className={styles.paginationActions}>
                {remainingCount > 0 && (
                  <button
                    type="button"
                    className={styles.seeMoreButton}
                    onClick={() => setLimit(shownCount + orderPageSize)}
                  >
                    <span>See more</span>
                    <span className={styles.seeMoreCount}>+{nextBatch}</span>
                    <ChevronDown
                      size={15}
                      className={styles.seeMoreChevron}
                      aria-hidden="true"
                    />
                  </button>
                )}
                {limit > orderPageSize && (
                  <button
                    type="button"
                    className={styles.seeLessButton}
                    onClick={() => setLimit(orderPageSize)}
                  >
                    <ChevronUp
                      size={15}
                      className={styles.seeLessChevron}
                      aria-hidden="true"
                    />
                    <span>Show less</span>
                  </button>
                )}
              </div>
            </div>
          );
        })()}
    </>
  );
}

function HistoryRow({
  order,
  open,
  onToggle,
}: {
  order: Order;
  open: boolean;
  onToggle: () => void;
}) {
  const code = `#${order.id.slice(0, 8)}`;
  const status = historyStatus(order);
  const date = new Date(order.createdAt);
  const dateLabel = date.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const detailsId = `order-details-${order.id}`;
  const invoice = order.status === "COMPLETED" && (
    <InvoiceDownload orderId={order.id} workspace />
  );
  const { icon: FulfilmentIcon } = fulfilments[order.fulfilment];
  const staffEntries = orderStaffEntries(order);

  return (
    // One tbody per order keeps the row and its details together.
    <tbody
      className={styles.historyGroup}
      data-status={status.key}
      data-open={open || undefined}
    >
      <tr
        className={styles.historyRow}
        // The whole row toggles for mouse users; the button is the
        // keyboard and screen reader control.
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("a, button")) return;
          onToggle();
        }}
      >
        <td className={styles.expandCell}>
          <button
            type="button"
            className={styles.expandButton}
            aria-expanded={open}
            aria-controls={detailsId}
            aria-label={`${open ? "Hide" : "Show"} items for order ${code}`}
            onClick={onToggle}
          >
            <ChevronDown size={16} aria-hidden="true" />
          </button>
        </td>
        <th scope="row" className={styles.orderCell}>
          <span className={styles.orderCode}>{code}</span>
          <time className={styles.narrowOnly} dateTime={order.createdAt}>
            {dateLabel}
          </time>
        </th>
        <td className={`${styles.wideOnly} ${styles.muted}`}>
          <time dateTime={order.createdAt}>{dateLabel}</time>
        </td>
        <td className={styles.wideOnly}>
          <span className={styles.location}>
            <FulfilmentIcon size={14} aria-hidden="true" />
            {locationLabel(order)}
          </span>
        </td>
        <td className={styles.wideOnly}>
          {staffEntries.length > 0 ? (
            <div className={styles.handlerStack}>
              {staffEntries.map((entry) => (
                <span
                  key={entry.label}
                  className={styles.handlerCell}
                  data-kind={entry.kind}
                >
                  <User size={14} aria-hidden="true" />
                  <span>
                    {entry.label} <strong>{entry.name}</strong>
                  </span>
                </span>
              ))}
            </div>
          ) : (
            <span className={styles.muted}>—</span>
          )}
        </td>
        <td>
          <span className={styles.status} data-status={status.key}>
            {status.label}
          </span>
        </td>
        <td className={`${styles.numeric} ${styles.totalCell}`}>
          {formatMoney(order.totalCents)}
        </td>
        <td className={`${styles.wideOnly} ${styles.invoiceCell}`}>
          {invoice}
        </td>
      </tr>
      {/* The details row stays rendered so it can animate open and closed;
          CSS hides it from assistive tech and the tab order while closed. */}
      <tr id={detailsId} className={styles.detailsRow}>
        <td colSpan={8}>
          <div className={styles.detailsReveal}>
            <div className={styles.details}>
              <p className={`${styles.narrowOnly} ${styles.location}`}>
                <FulfilmentIcon size={14} aria-hidden="true" />
                {locationLabel(order)}
              </p>
              {staffEntries.map((entry) => (
                <p
                  key={entry.label}
                  className={`${styles.narrowOnly} ${styles.handlerCell}`}
                >
                  <User size={14} aria-hidden="true" />
                  <span>
                    {entry.label} <strong>{entry.name}</strong>
                  </span>
                </p>
              ))}
              {order.lines.length > 0 ? (
                <ul className={styles.detailLines}>
                  {order.lines.map((line, index) => (
                    <li key={`${line.itemId}-${index}`}>
                      <span className={styles.detailQty}>
                        {line.quantity} ×
                      </span>
                      <span>{line.name}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.muted}>No items recorded.</p>
              )}
              {invoice && <div className={styles.narrowOnly}>{invoice}</div>}
            </div>
          </div>
        </td>
      </tr>
    </tbody>
  );
}

function OrderCard({
  order,
  showStatus = false,
  showTable = false,
  busy,
  onStatusChange,
  onConfirmPayment,
  onTraceOrder,
  tableBill,
}: {
  order: Order;
  showStatus?: boolean;
  showTable?: boolean;
  onTraceOrder: (orderId?: string) => void;
  tableBill?: TableBillAction;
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
          <h4 id={headingId} tabIndex={-1}>
            #{order.id.slice(0, 8)}
          </h4>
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
        {!order.tableVisitId && order.payment === "fpx" && (
          <p>FPX (bank link)</p>
        )}
        {!order.tableVisitId && order.payment === "qr" && <p>QR payment</p>}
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
              Start preparing <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        )}
        {step && (
          <Link
            className={styles.secondary}
            href={`/dashboard?tab=orders&view=kitchen&order=${encodeURIComponent(order.id)}`}
            onClick={(event) => {
              if (
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              )
                return;
              event.preventDefault();
              onTraceOrder(order.id);
            }}
          >
            Trace order <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        )}
        {step && (
          <button
            type="button"
            className={styles.secondary}
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  `Cancel order #${order.id.slice(0, 8)}? Deducted ingredients will be returned to their original stock batches.`,
                )
              )
                onStatusChange(order.id, "CANCELLED");
            }}
          >
            Cancel order
          </button>
        )}
        {awaitingPayment && tableBill ? (
          <>
            <p>
              <span>Table bill</span>
              <strong>{formatMoney(tableBill.amountCents)}</strong>
            </p>
            <button
              type="button"
              className={styles.primary}
              disabled={busy}
              onClick={tableBill.confirm}
            >
              Mark paid
            </button>
          </>
        ) : awaitingPayment && order.tableVisitId ? (
          <p>
            <span>Payment is confirmed on the table bill.</span>
          </p>
        ) : awaitingPayment ? (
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
