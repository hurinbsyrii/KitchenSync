"use client";

import { useEffect, useRef, useState } from "react";
import {
  BadgeCheck,
  Info,
  LoaderCircle,
  RotateCw,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "@/lib/backend/client";
import { batchLabel, batchSummary } from "@/lib/promo-batch";
import type { SavedMenu, Workspace } from "@/lib/backend/types";
import { menuIngredientCapacity } from "@/lib/menu-quantity";
import { formatUnitDisplay } from "@/lib/units";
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

function suggestedPromo(recommendation: Recommendation) {
  const { risk, suggestedDiscount, suggestedServings } = recommendation;
  return {
    discountPercent: normalizeMenuDiscountPercent(
      suggestedDiscount ?? (risk === "high" ? 30 : risk === "medium" ? 20 : 10),
    ),
    servings:
      suggestedServings == null
        ? null
        : Math.max(1, Math.round(suggestedServings)),
  };
}

// Each refresh can suggest new numbers, so the batch alone identifies the
// suggestion already sent. Show what was sent while stock still covers it.
function promoSelection(
  recommendation: Recommendation,
  dish: SavedMenu,
  batch: BatchInput,
) {
  const { discountPercent, servings } = suggestedPromo(recommendation);
  const sentDiscount = dish.suggested_discount_percent ?? 0;
  const sentServings = dish.suggested_promo_servings ?? 0;
  const maxServings =
    batch.dishes.find((item) => item.id === dish.id)?.maxServings ?? 0;
  const selected =
    dish.suggested_batch_id === recommendation.batchId && sentDiscount > 0;
  const sent = selected && sentServings > 0 && sentServings <= maxServings;
  return {
    selected,
    sent,
    suggestedDiscount: sent ? sentDiscount : discountPercent,
    servings: sent ? sentServings : servings,
  };
}

function batchUsage(dish: SavedMenu, ingredientId: string) {
  return dish.recipes.reduce(
    (sum, recipe) =>
      recipe.ingredientId === ingredientId ? sum + recipe.quantity : sum,
    0,
  );
}

function servingCount(count: number) {
  return `${count} ${count === 1 ? "serving" : "servings"}`;
}

function ServingExplanation({
  data,
  batch,
  dish,
  servings,
  promotionCopy,
}: {
  data: Workspace;
  batch: BatchInput;
  dish: SavedMenu;
  servings: number;
  promotionCopy: string;
}) {
  const candidate = batch.dishes.find((item) => item.id === dish.id);
  if (!candidate) return null;
  const { maxServings, recentOrders } = candidate;
  const capacity = menuIngredientCapacity(data, dish.recipes);
  const perServing = batchUsage(dish, batch.ingredientId);
  const unit = formatUnitDisplay(batch.unit);
  const used = perServing * servings;
  const left = Math.max(0, batch.quantity - used);
  const limit = capacity.limitingStock;
  const stockLimited = limit && capacity.max === maxServings;
  const batchLimited =
    Math.floor((batch.quantity + 1e-7) / perServing) === maxServings;
  const menuLimited = dish.remaining_quantity === maxServings;
  const title = stockLimited
    ? `${capacity.ingredient} limits you to ${servingCount(maxServings)}`
    : menuLimited
      ? `Menu limit: ${servingCount(maxServings)} left`
      : batchLimited
        ? `This batch makes ${servingCount(maxServings)}`
        : `Promo limit: ${servingCount(maxServings)}`;
  return (
    <div className="waste-serving-info">
      <Info size={15} aria-hidden="true" />
      <div>
        <strong>{title}</strong>
        <p>
          {left > 0
            ? `${formatQuantity(left)} ${unit} of ${batch.ingredientName} left if all promo servings sell.`
            : "Selling all promo servings would finish this batch."}
        </p>
        <details>
          <summary>Why?</summary>
          {stockLimited && (
            <p>
              {capacity.ingredient}: {formatQuantity(limit.remaining)}{" "}
              {formatUnitDisplay(limit.unit)} available ÷{" "}
              {formatQuantity(limit.perServing)} {formatUnitDisplay(limit.unit)}{" "}
              per serving = {servingCount(maxServings)}.
            </p>
          )}
          <p>
            {servingCount(servings)} × {formatQuantity(perServing)} {unit} of{" "}
            {batch.ingredientName} = {formatQuantity(used)} {unit} used.
          </p>
          <p>
            Sales: {servingCount(recentOrders)} in {WASTE_DAYS} days. AI
            considers recent sales, stock and time to expiry when assessing
            waste risk.
          </p>
          {servings < maxServings && (
            <p>
              AI suggests discounting {servings} of the {maxServings} possible
              servings.
            </p>
          )}
          <p>Promo idea: {promotionCopy}</p>
        </details>
      </div>
    </div>
  );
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
          maxServings: Math.min(
            10000,
            Math.floor(
              (batch.quantity + 1e-7) / batchUsage(menu, ingredient.id),
            ),
            menu.available_quantity ??
              menuIngredientCapacity(data, menu.recipes).max,
            menu.remaining_quantity ?? Infinity,
          ),
        }))
        .filter((dish) => dish.maxServings > 0)
        .slice(0, 12);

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
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [stockSnapshot, setStockSnapshot] = useState<BatchInput[]>([]);
  const [replacement, setReplacement] = useState<Recommendation | null>(null);
  const replaceDialog = useRef<HTMLDialogElement>(null);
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
    if (busy || approvingKey) return;
    const days = WASTE_DAYS;
    setBusy(true);
    setNotice("");
    setError("");
    setHasGenerated(false);
    let workspace: Workspace;
    try {
      workspace = await api<Workspace>("workspace");
    } catch {
      setError("Could not load current stock. Refresh to try again.");
      setStockSnapshot([]);
      setRecommendations([]);
      setActiveTab("expiring");
      setHasGenerated(true);
      setBusy(false);
      return;
    }
    setData(workspace);
    const batches = getExpiringBatches(workspace, days);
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
          workspace,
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

  function requestSuggestion(recommendation: Recommendation) {
    const dish = menu.get(recommendation.menuItemId);
    if (dish?.suggested_discount_percent) {
      setReplacement(recommendation);
      replaceDialog.current?.showModal();
      return;
    }
    void approveRecommendation(recommendation);
  }

  async function approveRecommendation(recommendation: Recommendation) {
    const key = `${recommendation.batchId}:${recommendation.menuItemId}`;
    const dish = menu.get(recommendation.menuItemId);
    const batch = data?.batches.find((b) => b.id === recommendation.batchId);
    const ingredient = ingredients.get(batch?.ingredient_id ?? "");
    if (approvingKey || !dish || !batch || !ingredient) return;
    const { discountPercent, servings } = suggestedPromo(recommendation);
    setApprovingKey(key);
    setError("");
    try {
      const saved = await api<{ at: string }>("menu/promo-suggestion", {
        batchId: batch.id,
        expectedAt: dish.suggested_discount_at ?? null,
        itemId: recommendation.menuItemId,
        discountPercent,
        servings,
      });
      setData(
        (current) =>
          current && {
            ...current,
            menu: current.menu.map((dish) =>
              dish.id === recommendation.menuItemId
                ? {
                    ...dish,
                    suggested_batch_id: batch.id,
                    suggested_batch: {
                      batchId: batch.id,
                      ingredient: ingredient.name,
                      expires: batch.expiry_date,
                      useBy: batch.use_by ?? null,
                      received: batch.received_date,
                    },
                    suggested_discount_at: saved.at,
                    suggested_discount_percent: discountPercent,
                    suggested_promo_servings: servings,
                  }
                : dish,
            ),
          },
      );
      setNotice(`${batchLabel(batch.id)} sent to Menu for owner review.`);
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
  const menu = new Map(data?.menu.map((item) => [item.id, item]));
  const ingredients = new Map(data?.ingredients.map((item) => [item.id, item]));
  const previous = replacement && menu.get(replacement.menuItemId);
  const incoming = replacement && batches.get(replacement.batchId);
  const earlierBatch = previous?.suggested_batch;
  const oldExpiry =
    earlierBatch &&
    stockExpiry(
      {
        expiry_date: earlierBatch.expires,
        use_by: earlierBatch.useBy,
      },
      0,
    ).deadline;
  const newBatch = data?.batches.find((b) => b.id === replacement?.batchId);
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
        onClose={(event) => {
          if (event.target === event.currentTarget) setModalOpen(false);
        }}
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
              disabled={busy || approvingKey !== null}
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
                  {stockSnapshot.length === 0 && !error && (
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
                        if (!dish || !batch || !data) return null;
                        const { selected, sent, suggestedDiscount, servings } =
                          promoSelection(recommendation, dish, batch);
                        return (
                          <article
                            className="waste-recommendation"
                            data-risk={recommendation.risk}
                            key={key}
                          >
                            <div className="waste-recommendation-body">
                              <div className="waste-recommendation-title-row">
                                <strong className="waste-recommendation-title">
                                  {dish.name}
                                </strong>
                                <span className="waste-recommendation-risk">
                                  {recommendation.risk} waste risk
                                </span>
                              </div>
                              <p className="waste-recommendation-meta">
                                <span className="waste-recommendation-expiring">
                                  Expiring
                                </span>
                                :{" "}
                                <strong className="waste-recommendation-ingredient">
                                  {batch.ingredientName}
                                </strong>{" "}
                                · {batchLabel(batch.id)} ·{" "}
                                {formatQuantity(batch.quantity)}{" "}
                                {formatUnitDisplay(batch.unit)} ·{" "}
                                {batch.daysLeft === 0
                                  ? "expires today"
                                  : batch.daysLeft === 1
                                    ? "1 day left"
                                    : `${batch.daysLeft} days left`}
                              </p>
                            </div>
                            <button
                              className="waste-recommendation-approve"
                              type="button"
                              data-sent={sent}
                              disabled={
                                sent ||
                                approvingKey !== null ||
                                servings === null
                              }
                              onClick={() => requestSuggestion(recommendation)}
                            >
                              <BadgeCheck size={13} aria-hidden="true" />
                              {approvingKey === key
                                ? "Sending…"
                                : sent
                                  ? "Sent to Menu"
                                  : selected
                                    ? "Review update"
                                    : dish.suggested_discount_percent
                                      ? "Review replacement"
                                      : "Send to Menu"}
                            </button>
                            <div className="waste-recommendation-discount">
                              <div className="waste-recommendation-discount-suggested">
                                <span>Discount</span>
                                <strong>{suggestedDiscount}%</strong>
                              </div>
                              {servings !== null && (
                                <div className="waste-recommendation-discount-suggested">
                                  <span>Promo servings</span>
                                  <strong>{servings}</strong>
                                </div>
                              )}
                              <span className="waste-recommendation-discount-note">
                                Owner activates in Menu.
                              </span>
                            </div>
                            {servings !== null && (
                              <ServingExplanation
                                data={data}
                                batch={batch}
                                dish={dish}
                                servings={servings}
                                promotionCopy={recommendation.promotionCopy}
                              />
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
        <dialog
          className="waste-replace"
          ref={replaceDialog}
          aria-labelledby="replace-promo-title"
          onClose={() => setReplacement(null)}
        >
          {previous && incoming && replacement && (
            <>
              <h3 id="replace-promo-title">Replace the current suggestion?</h3>
              <p>
                {previous.name} can have one pending suggestion. The active
                promo stays in place until the owner saves changes.
              </p>
              <div className="waste-compare">
                <span>Current</span>
                <strong>
                  {previous.suggested_discount_percent}% off ·{" "}
                  {previous.suggested_promo_servings
                    ? servingCount(previous.suggested_promo_servings)
                    : "No limit"}
                </strong>
                <small>
                  {earlierBatch
                    ? batchSummary(earlierBatch)
                    : "No batch selected"}
                </small>
              </div>
              <div className="waste-compare" data-new="true">
                <span>New</span>
                <strong>
                  {suggestedPromo(replacement).discountPercent}% off ·{" "}
                  {servingCount(replacement.suggestedServings ?? 0)}
                </strong>
                <small>
                  {newBatch &&
                    batchSummary({
                      batchId: newBatch.id,
                      ingredient: incoming.ingredientName,
                      expires: newBatch.expiry_date,
                      useBy: newBatch.use_by ?? null,
                      received: newBatch.received_date,
                    })}
                </small>
              </div>
              {oldExpiry &&
                newBatch &&
                oldExpiry < stockExpiry(newBatch, 0).deadline && (
                  <p className="waste-replace-warning">
                    The current batch expires sooner. Check its remaining stock
                    before switching.
                  </p>
                )}
              <footer>
                <button
                  type="button"
                  onClick={() => replaceDialog.current?.close()}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    replaceDialog.current?.close();
                    void approveRecommendation(replacement);
                  }}
                >
                  Replace suggestion
                </button>
              </footer>
            </>
          )}
        </dialog>
      </dialog>
    </section>
  );
}
