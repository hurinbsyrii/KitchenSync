import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api } from "@/lib/backend/client";
import type { DiningTable, Workspace } from "@/lib/backend/types";
import { LoadingIndicator } from "./loading-indicator";
import { tableLabel } from "@/lib/group-orders-by-table";
import styles from "./workspace-orders.module.css";

const statuses = {
  available: "Available",
  occupied: "Occupied",
  "ready-to-clear": "Ready to clear",
} as const;

export default function WorkspaceDiningTables({
  role,
  selectedTable,
  orderActionBusy,
  onViewOrders,
}: {
  role: Workspace["role"];
  selectedTable?: string;
  orderActionBusy: boolean;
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
      setTables(
        next.sort((a, b) =>
          a.label.localeCompare(b.label, undefined, { numeric: true }),
        ),
      );
      setLoadError("");
    } catch (error) {
      if (loadRevision.current === revision)
        setLoadError(
          error instanceof Error ? error.message : "Could not load tables.",
        );
    }
  }, [invalidateLoad]);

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
              const selected =
                selectedTable?.toLowerCase() ===
                table.label.trim().toLowerCase();
              const color =
                table.status === "ready-to-clear" || table.awaitingPayment > 0
                  ? "payment"
                  : table.status === "occupied"
                    ? "open"
                    : "empty";
              return (
                <li key={table.id} className={styles.floorTable}>
                  <div
                    className={styles.tableGraphic}
                    data-state={color}
                    data-selected={selected || undefined}
                  >
                    <DiningTableGraphic name={name}>
                      <span className={styles.floorStatus}>
                        {statuses[table.status]}
                      </span>
                      {(table.capacity != null || table.area) && (
                        <span className={styles.tableOrderCount}>
                          {[
                            table.capacity != null
                              ? `${table.capacity} ${table.capacity === 1 ? "seat" : "seats"}`
                              : null,
                            table.area,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      )}
                      {table.active && table.visitId && table.pin && (
                        <span className={styles.tablePin}>
                          PIN <strong>{table.pin}</strong>
                        </span>
                      )}
                      {table.awaitingPayment > 0 && (
                        <span className={styles.tablePayment}>
                          {table.awaitingPayment} awaiting payment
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
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  return (
    <>
      {(["top", "right", "bottom", "left"] as const).map((side) => (
        <span
          key={side}
          className={styles.tableChair}
          data-side={side}
          aria-hidden="true"
        />
      ))}
      <span className={styles.tabletop}>
        <strong className={styles.tableCardHeading}>{name}</strong>
        {children}
      </span>
    </>
  );
}
