"use client";

import { useEffect, useRef, useState } from "react";
import { BadgeCheck, Sparkles } from "lucide-react";
import { api } from "@/lib/backend/client";
import type { Workspace } from "@/lib/backend/types";
import { stockExpiry } from "@/lib/stock-expiry";
import "./waste-reduction-recommendations.css";

type Recommendation = {
  batchId: string;
  menuItemId: string;
  risk: "low" | "medium" | "high";
  promotionCopy: string;
};
type BatchInput = {
  id: string;
  ingredientId: string;
  ingredientName: string;
  quantity: number;
  unit: string;
  daysLeft: number;
  dishes: { id: string; name: string; recentOrders: number }[];
};

const dayMs = 86_400_000;

function getExpiringBatches(data: Workspace): BatchInput[] {
  const now = Date.now();
  const ingredients = new Map(data.ingredients.map((item) => [item.id, item]));
  const accepted = new Set(["CONFIRMED", "PREPARING", "READY", "COMPLETED"]);

  return data.batches
    .flatMap((batch) => {
      const ingredient = ingredients.get(batch.ingredient_id);
      if (!ingredient || batch.quantity <= 0) return [];
      const expiry = stockExpiry(batch, now);
      if (!expiry.value || expiry.deadline <= now) return [];
      const daysLeft = Math.ceil((expiry.deadline - now) / dayMs);
      if (daysLeft > 7) return [];

      const dishes = data.menu
        .filter(
          (menu) =>
            menu.available &&
            !menu.sold_out &&
            (menu.remaining_quantity === null || menu.remaining_quantity > 0) &&
            menu.recipes.some(
              (recipe) => recipe.ingredientId === ingredient.id,
            ),
        )
        .slice(0, 12)
        .map((menu) => ({
          id: menu.id,
          name: menu.name,
          recentOrders: data.orders
            .filter(
              (order) =>
                accepted.has(order.status) &&
                now - new Date(order.createdAt).getTime() <= 14 * dayMs,
            )
            .flatMap((order) => order.lines)
            .filter((line) => line.itemId === menu.id)
            .reduce((total, line) => total + line.quantity, 0),
        }));

      return dishes.length
        ? [
            {
              id: batch.id,
              ingredientId: ingredient.id,
              ingredientName: ingredient.name,
              quantity: batch.quantity,
              unit: ingredient.unit,
              daysLeft,
              dishes,
            },
          ]
        : [];
    })
    .sort((a, b) => a.daysLeft - b.daysLeft || a.id.localeCompare(b.id))
    .slice(0, 30);
}

export default function WasteReductionRecommendations() {
  const [data, setData] = useState<Workspace | null>(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let active = true;
    void api<Workspace>("workspace").then(
      (workspace) => {
        if (active) setData(workspace);
      },
      () => {
        if (active) setLoadError("Could not load stock for AI suggestions.");
      },
    );
    return () => {
      active = false;
    };
  }, []);

  if (!data)
    return (
      <section
        className="waste-recommendations"
        aria-label="AI waste reduction"
      >
        {loadError ? (
          <p className="waste-recommendations-error" role="alert">
            {loadError}
          </p>
        ) : (
          <p className="waste-recommendations-note" role="status">
            Loading stock for AI suggestions…
          </p>
        )}
      </section>
    );

  return <WasteReductionPanel data={data} />;
}

function WasteReductionPanel({ data }: { data: Workspace }) {
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [stockSnapshot, setStockSnapshot] = useState<BatchInput[]>([]);
  const [approved, setApproved] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hasGenerated, setHasGenerated] = useState(false);
  const [notice, setNotice] = useState("");
  const noticeTimer = useRef<number | null>(null);
  const storageKey = `kitchensync:waste-approvals:${data.company.id}`;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(storageKey);
        setApproved(
          saved ? (JSON.parse(saved) as Record<string, boolean>) : {},
        );
      } catch {
        setApproved({});
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [storageKey]);

  useEffect(
    () => () => {
      if (noticeTimer.current !== null)
        window.clearTimeout(noticeTimer.current);
    },
    [],
  );

  async function generate() {
    if (busy) return;
    const batches = getExpiringBatches(data);
    if (!batches.length) {
      setError(
        "No stock expiring in the next 7 days matches an available dish.",
      );
      return;
    }
    setBusy(true);
    setError("");
    setHasGenerated(false);
    setStockSnapshot(batches);
    try {
      const response = await fetch("/api/ai/waste-recommendations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batches }),
      });
      const payload = await response.json();
      if (!response.ok)
        throw new Error(payload.error || "Could not generate suggestions.");
      setRecommendations(payload.recommendations ?? []);
      setHasGenerated(true);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not generate AI waste suggestions.",
      );
    } finally {
      setBusy(false);
    }
  }

  function approveRecommendation(recommendation: Recommendation) {
    const key = `${recommendation.batchId}:${recommendation.menuItemId}`;
    if (approved[key]) return;
    const next = { ...approved, [key]: !approved[key] };
    setApproved(next);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      setError("Approval could not be saved in this browser.");
    }
    setNotice("Suggestion approved.");
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(""), 3200);
  }

  const batches = new Map(stockSnapshot.map((batch) => [batch.id, batch]));
  const menu = new Map(data.menu.map((item) => [item.id, item]));

  return (
    <section className="waste-recommendations" aria-label="AI waste reduction">
      <div className="waste-recommendations-action">
        <span>AI suggestions for expiring stock</span>
        <button
          className="waste-recommendations-generate"
          type="button"
          disabled={busy}
          onClick={() => void generate()}
        >
          <Sparkles size={15} aria-hidden="true" />
          {busy
            ? "Generating…"
            : hasGenerated
              ? "Refresh AI suggestions"
              : "Generate AI suggestions"}
        </button>
      </div>
      {error && (
        <p className="waste-recommendations-error" role="alert">
          {error}
        </p>
      )}
      {hasGenerated && recommendations.length === 0 && (
        <p className="waste-recommendations-note" role="status">
          No matching dish suggestions were found for this stock.
        </p>
      )}
      {recommendations.length > 0 && (
        <div className="waste-recommendations-list">
          {recommendations.map((recommendation) => {
            const batch = batches.get(recommendation.batchId);
            const dish = menu.get(recommendation.menuItemId);
            const key = `${recommendation.batchId}:${recommendation.menuItemId}`;
            return (
              <article
                className="waste-recommendation"
                data-risk={recommendation.risk}
                key={key}
              >
                <div>
                  <strong>
                    {batch && dish
                      ? `${batch.ingredientName} with ${dish.name}`
                      : "Waste reduction suggestion"}
                  </strong>
                  <span className="waste-recommendation-risk">
                    {recommendation.risk} risk
                  </span>
                </div>
                <p className="waste-recommendation-meta">
                  {batch ? `${batch.quantity} ${batch.unit}` : "Expiring stock"}
                  {batch
                    ? ` · ${batch.daysLeft === 0 ? "expires today" : `${batch.daysLeft}d left`}`
                    : ""}
                </p>
                <p className="waste-recommendation-copy">
                  <span>Promo:</span> {recommendation.promotionCopy}
                </p>
                <button
                  className="waste-recommendation-approve"
                  type="button"
                  aria-pressed={Boolean(approved[key])}
                  disabled={Boolean(approved[key])}
                  onClick={() => approveRecommendation(recommendation)}
                >
                  <BadgeCheck size={13} aria-hidden="true" />
                  {approved[key] ? "Approved" : "Approve"}
                </button>
              </article>
            );
          })}
        </div>
      )}
      {notice && (
        <div className="waste-approval-toast" role="status" aria-live="polite">
          <BadgeCheck size={17} aria-hidden="true" />
          {notice}
        </div>
      )}
    </section>
  );
}
