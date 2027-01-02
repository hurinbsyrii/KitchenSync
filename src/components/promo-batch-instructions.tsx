import type { WorkspaceOrder } from "@/lib/backend/types";
import { batchSummary } from "@/lib/promo-batch";
import { formatUnitDisplay } from "@/lib/units";
import "./promo-batch-instructions.css";

export default function PromoBatchInstructions({
  order,
}: {
  order: Pick<WorkspaceOrder, "promoBatches"> & {
    status: string;
    lines?: { name: string; quantity: number }[];
  };
}) {
  if (
    !order.promoBatches?.length ||
    ["CANCELLED", "REJECTED"].includes(order.status)
  )
    return null;
  const pending = order.status === "PENDING_CONFIRMATION";
  const done = order.status === "COMPLETED" || order.status === "READY";
  return (
    <div
      className="ks-batch-picks"
      aria-label="Promo batch instructions"
      role="group"
    >
      {order.promoBatches.map((pick) => {
        const expired = pick.expired && !done;
        const total =
          order.lines
            ?.filter((line) => line.name === pick.dish)
            .reduce((sum, line) => sum + line.quantity, 0) ?? 0;
        return (
          <div key={pick.batchId + pick.dish} data-expired={Boolean(expired)}>
            <strong>
              {expired
                ? "Expired · Do not use"
                : done
                  ? "Batch used"
                  : pending
                    ? "Reserved for promo"
                    : "Use this batch"}
            </strong>
            <span>
              {pick.dish} · {pick.servings} promo{" "}
              {pick.servings === 1 ? "serving" : "servings"}
            </span>
            <b>
              {Number(pick.quantity)} {formatUnitDisplay(pick.unit)} ·{" "}
              {batchSummary(pick)}
            </b>
            {total > pick.servings && !done && !expired && (
              <span>
                Other {total - pick.servings} at regular price · use earliest
                expiry first.
              </span>
            )}
            {expired && (
              <span>
                {pending
                  ? "Reject this order and check the promo in Menu."
                  : "Stop preparation and notify the owner."}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
