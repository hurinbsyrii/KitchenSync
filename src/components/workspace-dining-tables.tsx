import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { api } from "@/lib/backend/client";
import type { DiningTable, Workspace } from "@/lib/backend/types";
import { LoadingIndicator } from "./loading-indicator";
import { formatMoney } from "./customer/catalog";
import { tableLabel } from "@/lib/group-orders-by-table";
import styles from "./workspace-orders.module.css";

const statuses = {
  available: "Available",
  occupied: "Occupied",
  "ready-to-clear": "Ready to clear",
} as const;
const maxVisibleChairs = 32;
const paymentLabels = { counter: "Counter", fpx: "FPX", qr: "DuitNow QR" };

export default function WorkspaceDiningTables({
  role,
  selectedTable,
  orderActionBusy,
  onConfirmTableBill,
  onTablesLoaded,
  onViewOrders,
}: {
  role: Workspace["role"];
  selectedTable?: string;
  orderActionBusy: boolean;
  onConfirmTableBill: (
    visitId: string,
    amountCents: number,
    name: string,
  ) => void;
  onTablesLoaded: (tables: DiningTable[]) => void;
  onViewOrders: (label: string) => void;
}) {
  const [tables, setTables] = useState<DiningTable[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyTable, setBusyTable] = useState<string | null>(null);
  const changing = useRef(false);
  const loadRevision = useRef(0);
  const seatRequests = useRef(new Map<string, string>());
  const invalidateLoad = useCallback(() => ++loadRevision.current, []);

  const reload = useCallback(async () => {
    const revision = invalidateLoad();
    try {
      const next = await api<DiningTable[]>("dining-tables");
      if (loadRevision.current !== revision) return;
      for (const table of next) {
        if (table.visitId) seatRequests.current.delete(table.id);
      }
      next.sort((a, b) =>
        a.label.localeCompare(b.label, undefined, { numeric: true }),
      );
      setTables(next);
      onTablesLoaded(next);
      setLoadError("");
    } catch (error) {
      if (loadRevision.current === revision)
        setLoadError(
          error instanceof Error ? error.message : "Could not load tables.",
        );
    }
  }, [invalidateLoad, onTablesLoaded]);

  useEffect(() => {
    const refresh = () => {
      if (!changing.current && !orderActionBusy) void reload();
    };
    refresh();
    const timer = setInterval(refresh, 5000);
    window.addEventListener("focus", refresh);
    return () => {
      invalidateLoad();
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [invalidateLoad, orderActionBusy, reload]);

  async function update(table: DiningTable) {
    if (changing.current) return;
    const action = table.visitId ? "clear" : "seat";
    const visitId =
      table.visitId ??
      seatRequests.current.get(table.id) ??
      crypto.randomUUID();
    if (action === "seat") seatRequests.current.set(table.id, visitId);
    changing.current = true;
    invalidateLoad();
    setBusyTable(table.id);
    setActionError("");
    try {
      await api("dining-tables/visit", { tableId: table.id, visitId, action });
      seatRequests.current.delete(table.id);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Could not update the table.",
      );
    } finally {
      await reload();
      changing.current = false;
      setBusyTable(null);
    }
  }

  return (
    <section className={styles.tableFloor} aria-label="Table availability">
      <h2 className={styles.sectionHeading}>Dining tables</h2>
      {actionError && (
        <p className="backend-message" role="alert">
          {actionError}
        </p>
      )}
      {loadError && (
        <p className="backend-message" role="alert">
          {loadError}{" "}
          <button
            type="button"
            disabled={busyTable !== null}
            onClick={() => void reload()}
          >
            Retry loading tables
          </button>
        </p>
      )}
      {!tables && !loadError && <LoadingIndicator />}
      {tables?.length === 0 && (
        <div className={styles.tableSetup}>
          <p>No enabled tables</p>
          {role === "owner" ? (
            <Link href="/dashboard?tab=tables">Set up Table QR codes</Link>
          ) : (
            <p>Ask your workspace owner to enable a table.</p>
          )}
        </div>
      )}
      {!!tables?.length && (
        <div className={styles.tableOverview}>
          <ul className={styles.tableGrid}>
            {tables.map((table) => {
              const name = tableLabel(table.label);
              const { billAmountCents, billPaymentMethod, visitId } = table;
              const billTotal =
                billAmountCents == null ? null : formatMoney(billAmountCents);
              const selected =
                selectedTable?.toLowerCase() ===
                table.label.trim().toLowerCase();
              const state =
                table.status === "ready-to-clear" || table.awaitingPayment > 0
                  ? "payment"
                  : table.status === "occupied"
                    ? "open"
                    : "empty";
              return (
                <li key={table.id} className={styles.floorTable}>
                  <div
                    className={styles.tableGraphic}
                    data-capacity={table.capacity ?? undefined}
                    data-state={state}
                    data-selected={selected || undefined}
                    style={
                      table.capacity == null
                        ? undefined
                        : ({
                            // Space neighboring capacities around the color wheel.
                            "--table-hue": (table.capacity * 137.508) % 360,
                          } as CSSProperties)
                    }
                  >
                    <DiningTableGraphic name={name} capacity={table.capacity}>
                      <span className={styles.floorStatus}>
                        {statuses[table.status]}
                      </span>
                      {table.capacity != null && (
                        <span className={styles.tableOrderCount}>
                          {table.capacity}{" "}
                          {table.capacity === 1 ? "seat" : "seats"}
                        </span>
                      )}
                      {table.active && table.visitId && table.pin && (
                        <span className={styles.tablePin}>
                          PIN <strong>{table.pin}</strong>
                        </span>
                      )}
                      {table.awaitingPayment > 0 && (
                        <span className={styles.tablePayment}>
                          {billTotal
                            ? `${billTotal} due`
                            : `${table.awaitingPayment} awaiting payment`}
                          {billPaymentMethod &&
                            ` · ${paymentLabels[billPaymentMethod]}`}
                        </span>
                      )}
                      {!table.active && (
                        <span className={styles.tableOrderCount}>
                          QR ordering disabled
                        </span>
                      )}
                    </DiningTableGraphic>
                  </div>
                  <div className={styles.floorActions}>
                    {visitId && billAmountCents != null && (
                      <button
                        type="button"
                        disabled={orderActionBusy || busyTable !== null}
                        onClick={() =>
                          onConfirmTableBill(visitId, billAmountCents, name)
                        }
                      >
                        Mark table bill paid
                      </button>
                    )}
                    {table.openOrders > 0 ? (
                      <button
                        type="button"
                        aria-label={`View orders for ${name}`}
                        onClick={() => onViewOrders(table.label)}
                      >
                        View orders ({table.openOrders})
                      </button>
                    ) : (
                      <button
                        type="button"
                        aria-label={`${table.visitId ? "Clear" : "Seat party at"} ${name}`}
                        disabled={busyTable !== null}
                        onClick={() => void update(table)}
                      >
                        {busyTable === table.id
                          ? "Updating…"
                          : table.visitId
                            ? "Clear table"
                            : "Seat party"}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

function DiningTableGraphic({
  name,
  capacity,
  children,
}: {
  name: string;
  capacity: DiningTable["capacity"];
  children: ReactNode;
}) {
  const seats = capacity ?? 0;
  const visibleChairs = Math.min(seats, maxVisibleChairs);
  const endChairs = visibleChairs >= 4 ? 1 : 0;
  const sideChairs = visibleChairs - 2 * endChairs;
  const chairs = {
    top: Math.ceil(sideChairs / 2),
    right: endChairs,
    bottom: Math.floor(sideChairs / 2),
    left: endChairs,
  };
  const extraSeats = seats - visibleChairs;

  return (
    <>
      {Object.entries(chairs).map(([side, count]) =>
        count > 0 ? (
          <span
            key={side}
            className={styles.tableChairs}
            data-side={side}
            aria-hidden="true"
          >
            {Array.from({ length: count }, (_, index) => (
              <span key={index} className={styles.tableChair} />
            ))}
            {side === "bottom" && extraSeats > 0 && (
              <small className={styles.extraSeats}>+{extraSeats}</small>
            )}
          </span>
        ) : null,
      )}
      <span className={styles.tabletop}>
        <strong className={styles.tableCardHeading}>{name}</strong>
        {children}
      </span>
    </>
  );
}
