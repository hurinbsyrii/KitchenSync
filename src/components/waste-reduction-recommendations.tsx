"use client";

import { useEffect, useRef, useState } from "react";
import { BadgeCheck, LoaderCircle, RotateCw, Sparkles, X } from "lucide-react";
import { api } from "@/lib/backend/client";
import type { Workspace } from "@/lib/backend/types";
import { normalizeMenuDiscountPercent } from "@/lib/menu-pricing";
import { stockExpiry } from "@/lib/stock-expiry";
import "./waste-reduction-recommendations.css";

type Recommendation = {
  batchId: string;
  menuItemId: string;
  risk: "low" | "medium" | "high";
  promotionCopy: string;
  suggestedDiscount?: number;
  suggestedServings?: number;
};
export type WasteRecordForAnalysis = {
  ingredient_name: string;
  quantity: number;
  unit: string;
  reason: string | null;
  recorded_at: string;
};
type HistoryRecommendation = {
  ingredientId: string;
  actionType: "purchase" | "frequency" | "menu" | "storage" | "usage";
  finding: string;
  recommendation: string;
  menuIdea: {
    name: string;
    ingredientIds: string[];
    demandMenuItemIds: string[];
    demandReason: string;
  } | null;
};
type WasteHistorySummary = {
  windowDays: AnalysisPeriod;
  loadedWasteRecords: number;
  wasteEvents: number;
  purchasedIngredients: number;
  demandedDishes: number;
  wasteItems: {
    name: string;
    quantity: number;
    unit: string;
    events: number;
  }[];
  purchases: {
    name: string;
    quantity: number;
    unit: string;
    deliveries: number;
    estimatedUsage: number;
  }[];
  dishes: { name: string; orders: number }[];
};
type BatchInput = {
  id: string;
  ingredientId: string;
  ingredientName: string;
  quantity: number;
  unit: string;
  daysLeft: number;
  dishes: {
    id: string;
    name: string;
    recentOrders: number;
    maxServings: number;
  }[];
};

const dayMs = 86_400_000;
type AnalysisPeriod = 7 | 14 | 30 | 90;
const WASTE_DAYS: AnalysisPeriod = 30;
const HISTORY_DAYS: AnalysisPeriod = 30;

function normalized(value: string) {
  return value.trim().toLocaleLowerCase();
}

function formatQuantity(value: number) {
  if (!Number.isFinite(value)) return "0";
  return String(Number(value.toFixed(4)));
}

function buildWasteAnalysisInput(
  data: Workspace,
  wasteRecords: WasteRecordForAnalysis[],
  windowDays: AnalysisPeriod,
) {
  const now = Date.now();
  const windowMs = windowDays * dayMs;
  const waste = new Map<
    string,
    { quantity: number; events: number; expiredEvents: number }
  >();
  const ingredientByName = new Map(
    data.ingredients.map((item) => [normalized(item.name), item]),
  );
  for (const record of wasteRecords) {
    if (now - new Date(record.recorded_at).getTime() > windowMs) continue;
    const ingredient = ingredientByName.get(normalized(record.ingredient_name));
    if (
      !ingredient ||
      !Number.isFinite(record.quantity) ||
      record.quantity <= 0
    )
      continue;
    const current = waste.get(ingredient.id) ?? {
      quantity: 0,
      events: 0,
      expiredEvents: 0,
    };
    current.quantity += record.quantity;
    current.events += 1;
    if (record.reason?.trim().toLocaleLowerCase() === "expired")
      current.expiredEvents += 1;
    waste.set(ingredient.id, current);
  }

  const purchases = new Map<
    string,
    { quantity: number; deliveries: Set<string> }
  >();
  for (const receipt of data.receipts) {
    for (const line of receipt.items) {
      const ingredient = line.ingredient_id
        ? data.ingredients.find((item) => item.id === line.ingredient_id)
        : ingredientByName.get(normalized(line.ingredient_name));
      const receivedAt = line.received_date || receipt.receipt.purchase_date;
      const receivedTime = receivedAt ? new Date(receivedAt).getTime() : NaN;
      const amount = Number(line.quantity);
      if (
        !ingredient ||
        !Number.isFinite(receivedTime) ||
        now - receivedTime > windowMs ||
        now < receivedTime ||
        !Number.isFinite(amount) ||
        amount <= 0 ||
        normalized(line.unit) !== normalized(ingredient.unit)
      )
        continue;
      const current = purchases.get(ingredient.id) ?? {
        quantity: 0,
        deliveries: new Set<string>(),
      };
      current.quantity += amount;
      current.deliveries.add(receipt.id);
      purchases.set(ingredient.id, current);
    }
  }

  const accepted = new Set(["CONFIRMED", "PREPARING", "READY", "COMPLETED"]);
  const usage = new Map<string, number>();
  const menuDemand = new Map<string, number>();
  for (const order of data.orders) {
    const orderTime = new Date(order.createdAt).getTime();
    if (
      !accepted.has(order.status) ||
      !Number.isFinite(orderTime) ||
      now - orderTime > windowMs ||
      orderTime > now
    )
      continue;
    for (const line of order.lines) {
      const menu = data.menu.find((item) => item.id === line.itemId);
      if (!menu) continue;
      menuDemand.set(menu.id, (menuDemand.get(menu.id) ?? 0) + line.quantity);
      for (const recipe of menu.recipes) {
        usage.set(
          recipe.ingredientId,
          (usage.get(recipe.ingredientId) ?? 0) +
            recipe.quantity * line.quantity,
        );
      }
    }
  }

  return {
    wasteWindowDays: windowDays,
    purchaseWindowDays: windowDays,
    ingredients: data.ingredients.map((item) => ({
      id: item.id,
      name: item.name,
      unit: item.unit,
      currentStock: item.availableStock ?? item.currentStock,
      wasteQuantity: waste.get(item.id)?.quantity ?? 0,
      wasteEvents: waste.get(item.id)?.events ?? 0,
      expiredWasteEvents: waste.get(item.id)?.expiredEvents ?? 0,
      purchasedQuantity: purchases.get(item.id)?.quantity ?? 0,
      purchaseDeliveries: purchases.get(item.id)?.deliveries.size ?? 0,
      estimatedMenuUsage: usage.get(item.id) ?? 0,
    })),
    popularMenuItems: [...menuDemand.entries()]
      .map(([id, orders]) => {
        const item = data.menu.find((menu) => menu.id === id)!;
        return {
          id,
          name: item.name,
          category: item.category,
          orders,
          ingredientIds: item.recipes.map((recipe) => recipe.ingredientId),
        };
      })
      .sort((a, b) => b.orders - a.orders)
      .slice(0, 12),
    existingMenuItems: data.menu
      .filter((item) => item.name.trim())
      .slice(0, 500)
      .map((item) => ({
        name: item.name.trim().slice(0, 120),
        category: item.category.trim().slice(0, 40) || "Main Course",
      })),
  };
}

function getExpiringBatches(
  data: Workspace,
  windowDays: AnalysisPeriod,
): BatchInput[] {
  const now = Date.now();
  const ingredients = new Map(data.ingredients.map((item) => [item.id, item]));
  const accepted = new Set(["CONFIRMED", "PREPARING", "READY", "COMPLETED"]);
  const orderWindowMs = windowDays * dayMs;

  return data.batches
    .flatMap((batch) => {
      const ingredient = ingredients.get(batch.ingredient_id);
      if (!ingredient || batch.quantity <= 0) return [];
      const expiry = stockExpiry(batch, now);
      if (!expiry.value || expiry.deadline <= now) return [];
      const daysLeft = Math.ceil((expiry.deadline - now) / dayMs);
      if (daysLeft > windowDays) return [];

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
            .filter((order) => {
              if (!accepted.has(order.status)) return false;
              const orderTime = new Date(order.createdAt).getTime();
              return (
                Number.isFinite(orderTime) &&
                now - orderTime >= 0 &&
                now - orderTime <= orderWindowMs
              );
            })
            .flatMap((order) => order.lines)
            .filter((line) => line.itemId === menu.id)
            .reduce((total, line) => total + line.quantity, 0),
          maxServings: Math.max(
            1,
            Math.min(
              10000,
              Math.floor(
                Math.min(
                  batch.quantity /
                    Math.max(
                      menu.recipes.find(
                        (recipe) => recipe.ingredientId === ingredient.id,
                      )?.quantity ?? 1,
                      0.0001,
                    ),
                  menu.available_quantity ?? menu.remaining_quantity ?? 10000,
                ),
              ),
            ),
          ),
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

export default function WasteReductionRecommendations({
  wasteRecords,
  analysisError,
}: {
  wasteRecords: WasteRecordForAnalysis[];
  analysisError?: string | null;
}) {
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

  return (
    <WasteReductionPanel
      data={data}
      wasteRecords={wasteRecords}
      analysisError={analysisError}
    />
  );
}

function WasteReductionPanel({
  data,
  wasteRecords,
  analysisError,
}: {
  data: Workspace;
  wasteRecords: WasteRecordForAnalysis[];
  analysisError?: string | null;
}) {
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [stockSnapshot, setStockSnapshot] = useState<BatchInput[]>([]);
  const [approved, setApproved] = useState<Record<string, boolean>>({});
  const [approvingKey, setApprovingKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hasGenerated, setHasGenerated] = useState(false);
  const [notice, setNotice] = useState("");
  const [historyRecommendations, setHistoryRecommendations] = useState<
    HistoryRecommendation[]
  >([]);
  const [historyError, setHistoryError] = useState("");
  const [historyGenerated, setHistoryGenerated] = useState(false);
  const [historySummary, setHistorySummary] =
    useState<WasteHistorySummary | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"expiring" | "history">(
    "expiring",
  );
  const [showAllExpiring, setShowAllExpiring] = useState(false);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const modalRef = useRef<HTMLDialogElement>(null);
  const noticeTimer = useRef<number | null>(null);
  const storageKey = `kitchensync:waste-approvals-v2:${data.company.id}`;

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

  useEffect(() => {
    const modal = modalRef.current;
    if (!modal) return;
    if (modalOpen && !modal.open) modal.showModal();
    if (!modalOpen && modal.open) modal.close();
  }, [modalOpen]);

  async function generate(refreshHistory = true) {
    if (busy) return;
    const days = WASTE_DAYS;
    const batches = getExpiringBatches(data, days);
    setBusy(true);
    setError("");
    setHasGenerated(false);
    setStockSnapshot(batches);
    setRecommendations([]);
    setShowAllExpiring(false);
    setShowAllHistory(false);
    let historyInput: ReturnType<typeof buildWasteAnalysisInput> | null = null;
    if (refreshHistory) {
      setHistoryError(analysisError ?? "");
      setHistoryGenerated(false);
      setHistoryRecommendations([]);
      setHistorySummary(null);
      if (!analysisError) {
        historyInput = buildWasteAnalysisInput(
          data,
          wasteRecords,
          HISTORY_DAYS,
        );
        setHistorySummary({
          windowDays: HISTORY_DAYS,
          loadedWasteRecords: wasteRecords.length,
          wasteEvents: historyInput.ingredients.reduce(
            (total, item) => total + item.wasteEvents,
            0,
          ),
          purchasedIngredients: historyInput.ingredients.filter(
            (item) => item.purchasedQuantity > 0,
          ).length,
          demandedDishes: historyInput.popularMenuItems.length,
          wasteItems: historyInput.ingredients
            .filter((item) => item.wasteEvents > 0)
            .map((item) => ({
              name: item.name,
              quantity: item.wasteQuantity,
              unit: item.unit,
              events: item.wasteEvents,
            }))
            .sort((a, b) => b.events - a.events),
          purchases: historyInput.ingredients
            .filter((item) => item.purchasedQuantity > 0)
            .map((item) => ({
              name: item.name,
              quantity: item.purchasedQuantity,
              unit: item.unit,
              deliveries: item.purchaseDeliveries,
              estimatedUsage: item.estimatedMenuUsage,
            }))
            .sort((a, b) => b.quantity - a.quantity),
          dishes: historyInput.popularMenuItems.map((item) => ({
            name: item.name,
            orders: item.orders,
          })),
        });
      }
    }
    const expiringRequest = batches.length
      ? fetch("/api/ai/waste-recommendations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ batches, windowDays: days }),
        }).then(async (response) => {
          const payload = await response.json();
          if (!response.ok)
            throw new Error(
              payload.error || "Could not generate expiring-stock suggestions.",
            );
          return payload;
        })
      : Promise.resolve({ recommendations: [] });
    const historyRequest = historyInput
      ? fetch("/api/ai/waste-history-analysis", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(historyInput),
        }).then(async (response) => {
          const payload = await response.json();
          if (!response.ok)
            throw new Error(
              payload.error || "Could not analyze waste history.",
            );
          return payload;
        })
      : Promise.resolve(null);

    const [expiringResult, historyResult] = await Promise.allSettled([
      expiringRequest,
      historyRequest,
    ]);
    if (expiringResult.status === "fulfilled") {
      setRecommendations(expiringResult.value.recommendations ?? []);
    } else {
      setError(
        expiringResult.reason instanceof Error
          ? expiringResult.reason.message
          : "Could not generate expiring-stock suggestions.",
      );
    }
    if (historyInput) {
      if (historyResult.status === "fulfilled") {
        setHistoryRecommendations(historyResult.value?.recommendations ?? []);
        setHistoryGenerated(true);
      } else {
        setHistoryError(
          historyResult.reason instanceof Error
            ? historyResult.reason.message
            : "Could not analyze waste history.",
        );
      }
    }
    const expiringCount =
      expiringResult.status === "fulfilled"
        ? (expiringResult.value.recommendations?.length ?? 0)
        : 0;
    const historyCount =
      historyInput && historyResult.status === "fulfilled"
        ? (historyResult.value?.recommendations?.length ?? 0)
        : 0;
    const historyFailed = historyInput
      ? historyResult.status === "rejected"
      : Boolean(analysisError);
    setActiveTab(
      expiringCount === 0 && (historyCount > 0 || historyFailed)
        ? "history"
        : "expiring",
    );
    setHasGenerated(true);
    setBusy(false);
  }

  async function approveRecommendation(recommendation: Recommendation) {
    const key = `${recommendation.batchId}:${recommendation.menuItemId}`;
    if (approved[key] || approvingKey) return;
    const suggested = normalizeMenuDiscountPercent(
      recommendation.suggestedDiscount ??
        (recommendation.risk === "high"
          ? 30
          : recommendation.risk === "medium"
            ? 20
            : 10),
    );
    const suggestedServings =
      recommendation.suggestedServings == null
        ? null
        : Math.max(1, Math.round(recommendation.suggestedServings));
    setApprovingKey(key);
    setError("");
    try {
      await api<{ ok: boolean }>("menu/promo-suggestion", {
        itemId: recommendation.menuItemId,
        discountPercent: suggested,
        servings: suggestedServings,
      });
      const next = { ...approved, [key]: true };
      setApproved(next);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        setError("Approval could not be saved in this browser.");
      }
      setNotice("Suggestion sent to the owner's Menu page.");
      if (noticeTimer.current !== null)
        window.clearTimeout(noticeTimer.current);
      noticeTimer.current = window.setTimeout(() => setNotice(""), 3200);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save the discount suggestion.",
      );
    } finally {
      setApprovingKey(null);
    }
  }

  const batches = new Map(stockSnapshot.map((batch) => [batch.id, batch]));
  const menu = new Map(data.menu.map((item) => [item.id, item]));
  const ingredients = new Map(data.ingredients.map((item) => [item.id, item]));
  const orderedHistoryRecommendations = [...historyRecommendations].sort(
    (a, b) => Number(Boolean(b.menuIdea)) - Number(Boolean(a.menuIdea)),
  );
  const visibleRecommendations = showAllExpiring
    ? recommendations
    : recommendations.slice(0, 3);
  const visibleHistoryRecommendations = showAllHistory
    ? orderedHistoryRecommendations
    : orderedHistoryRecommendations.slice(0, 3);

  return (
    <section className="waste-recommendations" aria-label="AI waste reduction">
      <div className="waste-recommendations-action">
        <button
          className="waste-history-filter-button"
          type="button"
          disabled={busy}
          onClick={() => {
            setModalOpen(true);
            void generate();
          }}
        >
          <Sparkles size={15} aria-hidden="true" />
          {busy ? "Generating…" : "AI waste recommendation"}
        </button>
      </div>
      <dialog
        className="waste-analysis-modal"
        ref={modalRef}
        aria-labelledby="waste-analysis-modal-title"
        onClose={() => setModalOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="waste-analysis-modal-header">
          <h2 id="waste-analysis-modal-title">AI waste recommendations</h2>
          <div className="waste-analysis-modal-actions">
            <button
              className="waste-analysis-refresh"
              type="button"
              disabled={busy}
              aria-busy={busy}
              aria-label={
                busy
                  ? "Refreshing recommendations"
                  : hasGenerated
                    ? "Refresh recommendations"
                    : "Generate recommendations"
              }
              title={
                busy
                  ? "Refreshing recommendations"
                  : hasGenerated
                    ? "Refresh recommendations"
                    : "Generate recommendations"
              }
              onClick={() => void generate()}
            >
              <RotateCw size={16} strokeWidth={2.2} aria-hidden="true" />
            </button>
            <button
              className="waste-analysis-modal-close"
              type="button"
              aria-label="Close recommendations"
              onClick={() => modalRef.current?.close()}
            >
              <X size={17} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="waste-analysis-modal-content" aria-busy={busy}>
          {busy || !hasGenerated ? (
            <p className="waste-analysis-loading" role="status">
              <LoaderCircle
                className="waste-analysis-spinner"
                size={22}
                strokeWidth={2.2}
                aria-hidden="true"
              />
              <span>Analysing stock and waste…</span>
            </p>
          ) : (
            <>
              <div
                className="waste-analysis-tabs"
                role="tablist"
                aria-label="AI waste sections"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "expiring"}
                  onClick={() => setActiveTab("expiring")}
                >
                  Expiring stock
                  <span>{recommendations.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "history"}
                  onClick={() => setActiveTab("history")}
                >
                  Waste analysis
                  <span>{historyRecommendations.length}</span>
                </button>
              </div>
              {activeTab === "expiring" ? (
                <section
                  className="waste-panel waste-expiring-analysis"
                  aria-label="AI expiring stock analysis"
                >
                  <div className="waste-panel-head waste-panel-head-period">
                    <span>Next {WASTE_DAYS} days</span>
                  </div>
                  {stockSnapshot.length === 0 && (
                    <p className="waste-empty" role="status">
                      No expiring stock for available dishes.
                    </p>
                  )}
                  {stockSnapshot.length > 0 &&
                    recommendations.length === 0 &&
                    !error && (
                      <p className="waste-empty" role="status">
                        No suggestions for this stock.
                      </p>
                    )}
                  {error && (
                    <p className="waste-recommendations-error" role="alert">
                      {error}
                    </p>
                  )}
                  {recommendations.length > 0 && (
                    <div className="waste-recommendations-list">
                      {visibleRecommendations.map((recommendation) => {
                        const batch = batches.get(recommendation.batchId);
                        const dish = menu.get(recommendation.menuItemId);
                        const key = `${recommendation.batchId}:${recommendation.menuItemId}`;
                        const suggestedDiscount = normalizeMenuDiscountPercent(
                          recommendation.suggestedDiscount ??
                            (recommendation.risk === "high"
                              ? 30
                              : recommendation.risk === "medium"
                                ? 20
                                : 10),
                        );
                        return (
                          <article
                            className="waste-recommendation"
                            data-risk={recommendation.risk}
                            key={key}
                          >
                            <div className="waste-recommendation-body">
                              <div className="waste-recommendation-title-row">
                                <strong className="waste-recommendation-title">
                                  {dish?.name ??
                                    batch?.ingredientName ??
                                    "Waste reduction suggestion"}
                                </strong>
                                <span className="waste-recommendation-risk">
                                  {recommendation.risk}
                                </span>
                              </div>
                              <p className="waste-recommendation-meta">
                                {batch ? (
                                  <>
                                    <span className="waste-recommendation-expiring">
                                      Expiring
                                    </span>
                                    :{" "}
                                    <strong className="waste-recommendation-ingredient">
                                      {batch.ingredientName}
                                    </strong>{" "}
                                    · {formatQuantity(batch.quantity)}{" "}
                                    {batch.unit} ·{" "}
                                    {batch.daysLeft === 0
                                      ? "expires today"
                                      : `${batch.daysLeft}d left`}
                                  </>
                                ) : (
                                  "Expiring stock"
                                )}
                              </p>
                              <p className="waste-recommendation-copy">
                                {recommendation.promotionCopy}
                              </p>
                            </div>
                            <button
                              className="waste-recommendation-approve"
                              type="button"
                              aria-pressed={Boolean(approved[key])}
                              disabled={
                                Boolean(approved[key]) || approvingKey !== null
                              }
                              onClick={() =>
                                void approveRecommendation(recommendation)
                              }
                            >
                              <BadgeCheck size={13} aria-hidden="true" />
                              {approvingKey === key
                                ? "Saving..."
                                : approved[key]
                                  ? "Approved"
                                  : "Approve"}
                            </button>
                            {approved[key] && (
                              <div className="waste-recommendation-discount">
                                <div className="waste-recommendation-discount-suggested">
                                  <span>Suggested discount</span>
                                  <strong>{suggestedDiscount}%</strong>
                                </div>
                                {recommendation.suggestedServings != null && (
                                  <div className="waste-recommendation-discount-suggested">
                                    <span>Suggested servings</span>
                                    <strong>
                                      {Math.max(
                                        1,
                                        Math.round(
                                          recommendation.suggestedServings,
                                        ),
                                      )}
                                    </strong>
                                  </div>
                                )}
                                <span className="waste-recommendation-discount-note">
                                  Owner sets this in Menu.
                                </span>
                              </div>
                            )}
                          </article>
                        );
                      })}
                      {recommendations.length > 3 && (
                        <button
                          className="waste-show-more"
                          type="button"
                          onClick={() => setShowAllExpiring((value) => !value)}
                        >
                          {showAllExpiring
                            ? "Show less"
                            : `Show more (${recommendations.length - 3})`}
                        </button>
                      )}
                    </div>
                  )}
                </section>
              ) : (
                <section
                  className="waste-panel waste-history-analysis"
                  aria-label="AI waste history analysis"
                >
                  <div className="waste-panel-head waste-panel-head-period">
                    <span>Last {HISTORY_DAYS} days</span>
                  </div>
                  {historyError && (
                    <p className="waste-recommendations-error" role="alert">
                      {historyError}
                    </p>
                  )}
                  {historyGenerated && historyRecommendations.length === 0 && (
                    <p className="waste-empty" role="status">
                      {historySummary?.wasteEvents === 0
                        ? "No waste recorded in the last 30 days."
                        : "No clear pattern in the last 30 days."}
                    </p>
                  )}
                  {historyRecommendations.length > 0 && (
                    <div className="waste-history-analysis-list">
                      {visibleHistoryRecommendations.map((item) => {
                        const demandNames =
                          item.menuIdea?.demandMenuItemIds
                            .map((id) => menu.get(id)?.name)
                            .filter((name): name is string => Boolean(name)) ??
                          [];
                        const usageNames =
                          item.menuIdea?.ingredientIds
                            .map((id) => ingredients.get(id)?.name)
                            .filter((name): name is string => Boolean(name)) ??
                          [];
                        return (
                          <article
                            className="waste-history-analysis-item"
                            data-action={item.actionType}
                            key={item.ingredientId}
                          >
                            <div className="waste-history-analysis-heading">
                              <strong className="waste-history-analysis-title">
                                <span className="waste-history-analysis-icon">
                                  <Sparkles size={12} aria-hidden="true" />
                                </span>
                                Recommendation
                              </strong>
                            </div>
                            <p className="waste-history-recommendation-copy">
                              {item.recommendation}
                            </p>
                            {item.menuIdea && (
                              <div className="waste-history-menu-idea">
                                <span className="waste-history-menu-label">
                                  Menu idea
                                </span>
                                <strong className="waste-history-menu-name">
                                  {item.menuIdea.name}
                                </strong>
                                {(usageNames.length > 0 ||
                                  demandNames.length > 0) && (
                                  <span className="waste-history-menu-meta">
                                    {usageNames.length
                                      ? `Uses ${usageNames.join(", ")}`
                                      : ""}
                                    {usageNames.length && demandNames.length
                                      ? " · "
                                      : ""}
                                    {demandNames.length
                                      ? `Popular: ${demandNames.join(", ")}`
                                      : ""}
                                  </span>
                                )}
                              </div>
                            )}
                          </article>
                        );
                      })}
                      {historyRecommendations.length > 3 && (
                        <button
                          className="waste-show-more"
                          type="button"
                          onClick={() => setShowAllHistory((value) => !value)}
                        >
                          {showAllHistory
                            ? "Show less"
                            : `Show more (${historyRecommendations.length - 3})`}
                        </button>
                      )}
                    </div>
                  )}
                  {historyGenerated && historySummary && (
                    <details className="waste-history-details">
                      <summary>Data used</summary>
                      <div className="waste-history-detail-grid">
                        <div className="waste-detail-panel waste-detail-purchases">
                          <h4>Purchases</h4>
                          {historySummary.purchases.length ? (
                            <ul>
                              {historySummary.purchases.map((item) => (
                                <li key={item.name}>
                                  <div className="waste-detail-item-top">
                                    <strong>{item.name}</strong>
                                    <span>
                                      {formatQuantity(item.quantity)}{" "}
                                      {item.unit}
                                    </span>
                                  </div>
                                  <span className="waste-detail-meta">
                                    {item.deliveries}{" "}
                                    {item.deliveries === 1
                                      ? "delivery"
                                      : "deliveries"}{" "}
                                    · use ~{formatQuantity(item.estimatedUsage)}{" "}
                                    {item.unit}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p>None</p>
                          )}
                        </div>
                        <div className="waste-detail-panel waste-detail-demand">
                          <h4>Dish demand</h4>
                          {historySummary.dishes.length ? (
                            <ul>
                              {historySummary.dishes.map((item) => (
                                <li key={item.name}>
                                  <div className="waste-detail-item-top">
                                    <strong>{item.name}</strong>
                                    <span>{item.orders}</span>
                                  </div>
                                  <span className="waste-detail-meta">
                                    orders
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p>None</p>
                          )}
                        </div>
                        <div className="waste-detail-panel waste-detail-waste">
                          <h4>Recorded waste</h4>
                          {historySummary.wasteItems.length ? (
                            <ul>
                              {historySummary.wasteItems.map((item) => (
                                <li key={item.name}>
                                  <div className="waste-detail-item-top">
                                    <strong>{item.name}</strong>
                                    <span>
                                      {formatQuantity(item.quantity)}{" "}
                                      {item.unit}
                                    </span>
                                  </div>
                                  <span className="waste-detail-meta">
                                    {item.events}{" "}
                                    {item.events === 1 ? "record" : "records"}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p>None</p>
                          )}
                        </div>
                      </div>
                    </details>
                  )}
                </section>
              )}
              {notice && (
                <div
                  className="waste-approval-toast"
                  role="status"
                  aria-live="polite"
                >
                  <BadgeCheck size={17} aria-hidden="true" />
                  {notice}
                </div>
              )}
            </>
          )}
        </div>
      </dialog>
    </section>
  );
}
