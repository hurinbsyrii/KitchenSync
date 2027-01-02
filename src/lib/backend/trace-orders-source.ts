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
  const byId = new Map(workspaceOrders.map((order) => [order.id, order]));
  const enrichedTraced = traced.map((order) => {
    const source = byId.get(order.id);
    if (!source) return order;
    return {
      ...order,
      promoBatches: source.promoBatches,
      handledBy: order.handledBy ?? source.handledBy ?? null,
      handledByName: order.handledByName ?? source.handledByName ?? null,
      readyBy: order.readyBy ?? source.readyBy ?? null,
      readyByName: order.readyByName ?? source.readyByName ?? null,
      orderCompletedBy: order.orderCompletedBy ?? source.completedBy ?? null,
      orderCompletedByName:
        order.orderCompletedByName ?? source.completedByName ?? null,
      charges: order.charges ?? source.charges,
    };
  });
  const known = new Set(enrichedTraced.map((order) => order.id));
  const additional: TraceOrder[] = workspaceOrders
    .filter(
      (order) => visibleStatuses.has(order.status) && !known.has(order.id),
    )
    .map((order) => ({
      id: order.id,
      promoBatches: order.promoBatches,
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
      handledBy: order.handledBy ?? null,
      handledByName: order.handledByName ?? null,
      readyBy: order.readyBy ?? null,
      readyByName: order.readyByName ?? null,
      orderCompletedBy: order.completedBy ?? null,
      orderCompletedByName: order.completedByName ?? null,
      subtotalCents: order.subtotalCents,
      serviceCents: order.serviceCents,
      totalCents: order.totalCents,
      charges: order.charges,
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

  return [...enrichedTraced, ...additional].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );
}
