import type { TraceOrder, Workspace } from "./types";

const visibleStatuses = new Set([
  "PENDING_CONFIRMATION",
  "CONFIRMED",
  "PREPARING",
  "READY",
  "COMPLETED",
]);

// Orders supplies every status, including history. Prefer kitchen records for
// saved portion progress and actionable order-item IDs when they are available.
export function mergeOrdersIntoTrace(
  traced: TraceOrder[],
  workspaceOrders: Workspace["orders"],
): TraceOrder[] {
  const known = new Set(traced.map((order) => order.id));
  const additional: TraceOrder[] = workspaceOrders
    .filter(
      (order) => visibleStatuses.has(order.status) && !known.has(order.id),
    )
    .map((order) => ({
      id: order.id,
      createdAt: order.createdAt,
      tableNumber: order.tableNumber ?? "",
      fulfilment: order.fulfilment,
      status: order.status,
      stage:
        order.status === "PENDING_CONFIRMATION"
          ? "pending"
          : order.status === "READY"
            ? "ready"
            : order.status === "COMPLETED"
              ? "completed"
              : "progress",
      preparationAvailable: false,
      startedAt: null,
      completedAt: null,
      completedBy: null,
      subtotalCents: order.subtotalCents,
      serviceCents: order.serviceCents,
      totalCents: order.totalCents,
      lines: order.lines.map((line) => ({
        // Display-only fallback; kitchen actions require the RPC's real IDs.
        id: `workspace:${order.id}:${line.itemId}`,
        itemId: line.itemId,
        name: line.name,
        quantity: line.quantity,
        priceCents: line.priceCents,
        completedQuantity:
          order.status === "READY" || order.status === "COMPLETED"
            ? line.quantity
            : 0,
      })),
    }));

  return [...traced, ...additional].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );
}
