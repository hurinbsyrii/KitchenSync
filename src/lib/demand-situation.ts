import type { Workspace, WorkspaceOrder } from "./backend/types";
import {
  addMalaysiaDays,
  formatMalaysiaCalendarDate,
  malaysiaDateOf,
  malaysiaToday,
} from "./malaysia-calendar";

/**
 * Current-demand helpers for AI purchase planning. They turn raw accepted
 * order history into recent vs previous comparisons so the model can weigh
 * what is happening now instead of relying only on a long-run average.
 */
export type TrendDirection = "rising" | "falling" | "steady" | "no-data";

export type TrendComparison = {
  changePercent: number | null;
  direction: TrendDirection;
};

export type UsageTrend = TrendComparison & {
  recent7DayAverage: number;
  previous7DayAverage: number;
  recent14DayAverage: number;
  previous14DayAverage: number;
  last30DayAverage: number;
};

export type DailyUsagePoint = {
  date: string;
  quantity: number;
};

export type DailyOrderPoint = {
  date: string;
  acceptedOrders: number;
};

export type CurrentSituation = TrendComparison & {
  today: string;
  openOrders: number;
  pendingOrders: number;
  acceptedOrdersLast7Days: number;
  acceptedOrdersPrevious7Days: number;
};

export type OrderSituationCounts = {
  openOrders: number;
  pendingOrders: number;
  acceptedOrdersLast7Days: number;
  acceptedOrdersPrevious7Days: number;
};

const ACCEPTED_ORDER_STATUSES = new Set([
  "CONFIRMED",
  "PREPARING",
  "READY",
  "COMPLETED",
]);

export function missingUsageReason(
  data: Pick<
    Workspace,
    "menu" | "orders" | "ingredients" | "preparationRecipes"
  >,
  ingredientId: string,
  today: string,
  historyDays: number,
) {
  const menus = data.menu.filter((item) =>
    item.recipes.some((recipe) => recipe.ingredientId === ingredientId),
  );
  if (!menus.length) {
    const components = new Set(
      data.preparationRecipes
        ?.filter((recipe) => recipe.ingredientId === ingredientId)
        .map((recipe) => recipe.componentId),
    );
    const prepared = data.ingredients
      .filter((item) => components.has(item.id) && item.kind === "prepared")
      .map((item) => item.name);
    if (prepared.length) {
      return `Used in preparation (${prepared.join(", ")}). This forecast only counts ingredients listed directly in menu recipes.`;
    }
    return "No menu recipe lists this ingredient. Check the recipe links in Menu.";
  }

  const ids = new Set(menus.map((menu) => menu.id));
  let latest = "";
  for (const order of data.orders) {
    if (!ACCEPTED_ORDER_STATUSES.has(order.status)) continue;
    if (!order.lines.some((line) => ids.has(line.itemId))) continue;
    const date = malaysiaDateOf(order.createdAt);
    if (date > latest) latest = date;
  }
  const names = menus.map((menu) => menu.name).join(", ");
  if (!latest)
    return `No accepted orders found for ${names} in the available records.`;
  if (latest < addMalaysiaDays(today, 1 - historyDays)) {
    return `Last accepted order for ${names} was on ${formatMalaysiaCalendarDate(latest)}, outside the ${historyDays}-day history used for this estimate.`;
  }
  return `Recent orders for ${names} have no matching usage record for this ingredient. Check the recipe quantity and unit.`;
}

const OPEN_ORDER_STATUSES = new Set(["CONFIRMED", "PREPARING", "READY"]);
const TREND_THRESHOLD_PERCENT = 10;

function round(value: number, digits = 4) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function safeCount(value: number) {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

/** Compares two average or count values and reports a simple direction. */
export function comparePeriods(
  recent: number,
  previous: number,
): TrendComparison {
  const current = safeCount(recent);
  const prior = safeCount(previous);
  if (current === 0 && prior === 0)
    return { changePercent: null, direction: "no-data" };
  if (prior === 0)
    return {
      changePercent: null,
      direction: current > 0 ? "rising" : "no-data",
    };
  const changePercent = Math.round(((current - prior) / prior) * 100 * 10) / 10;
  if (changePercent >= TREND_THRESHOLD_PERCENT)
    return { changePercent, direction: "rising" };
  if (changePercent <= -TREND_THRESHOLD_PERCENT)
    return { changePercent, direction: "falling" };
  return { changePercent, direction: "steady" };
}

function windowAverage(
  byDate: Map<string, number>,
  endDate: string,
  days: number,
) {
  let total = 0;
  for (let offset = 0; offset < days; offset += 1) {
    total += byDate.get(addMalaysiaDays(endDate, -offset)) ?? 0;
  }
  return total / days;
}

export function analyzeUsageTrend(
  recentDailyUsage: DailyUsagePoint[],
  today: string,
): UsageTrend | null {
  if (recentDailyUsage.length === 0) return null;
  const byDate = new Map<string, number>();
  for (const entry of recentDailyUsage) {
    if (!Number.isFinite(entry.quantity) || entry.quantity <= 0) continue;
    byDate.set(entry.date, (byDate.get(entry.date) ?? 0) + entry.quantity);
  }

  const recent7DayAverage = round(windowAverage(byDate, today, 7));
  const previous7DayAverage = round(
    windowAverage(byDate, addMalaysiaDays(today, -7), 7),
  );
  const recent14DayAverage = round(windowAverage(byDate, today, 14));
  const previous14DayAverage = round(
    windowAverage(byDate, addMalaysiaDays(today, -14), 14),
  );
  const last30DayAverage = round(windowAverage(byDate, today, 30));
  const comparison = comparePeriods(recent7DayAverage, previous7DayAverage);

  return {
    ...comparison,
    recent7DayAverage,
    previous7DayAverage,
    recent14DayAverage,
    previous14DayAverage,
    last30DayAverage,
  };
}

/** Builds the current operational picture from workspace order counts. */
export function buildCurrentSituation({
  orders,
  today = malaysiaToday(),
}: {
  orders: Pick<WorkspaceOrder, "status" | "createdAt">[];
  today?: string;
}): CurrentSituation {
  const last7Start = addMalaysiaDays(today, -6);
  const previous7Start = addMalaysiaDays(today, -13);
  let openOrders = 0;
  let pendingOrders = 0;
  let acceptedOrdersLast7Days = 0;
  let acceptedOrdersPrevious7Days = 0;

  for (const order of orders) {
    if (order.status === "PENDING_CONFIRMATION") pendingOrders += 1;
    if (OPEN_ORDER_STATUSES.has(order.status)) openOrders += 1;
    if (!ACCEPTED_ORDER_STATUSES.has(order.status)) continue;

    const orderDate = malaysiaDateOf(order.createdAt);
    if (!orderDate || orderDate > today) continue;
    if (orderDate >= last7Start) acceptedOrdersLast7Days += 1;
    else if (orderDate >= previous7Start) acceptedOrdersPrevious7Days += 1;
  }

  return {
    today,
    openOrders,
    pendingOrders,
    acceptedOrdersLast7Days,
    acceptedOrdersPrevious7Days,
    ...comparePeriods(acceptedOrdersLast7Days, acceptedOrdersPrevious7Days),
  };
}

/**
 * Accepted orders per Malaysia calendar day for the recent window, including
 * days with zero orders so the AI can compare weekday and event patterns from
 * real order history.
 */
export function recentDailyOrderHistory(
  orders: Pick<WorkspaceOrder, "status" | "createdAt">[],
  today = malaysiaToday(),
  days = 90,
): DailyOrderPoint[] {
  const windowDays = Math.max(1, Math.trunc(days));
  const byDate = new Map<string, number>();
  for (let offset = 0; offset < windowDays; offset += 1) {
    byDate.set(addMalaysiaDays(today, -offset), 0);
  }
  for (const order of orders) {
    if (!ACCEPTED_ORDER_STATUSES.has(order.status)) continue;
    const date = malaysiaDateOf(order.createdAt);
    if (!byDate.has(date)) continue;
    byDate.set(date, (byDate.get(date) ?? 0) + 1);
  }
  return Array.from(byDate, ([date, acceptedOrders]) => ({
    date,
    acceptedOrders,
  })).sort((left, right) => left.date.localeCompare(right.date));
}

/**
 * Ingredients used by accepted orders over the last 30 Malaysia calendar
 * days, with missing dates kept as zero so averages reflect closed days too.
 */
export function recentIngredientHistory(
  data: Workspace,
  ingredientId: string,
  today = malaysiaToday(),
) {
  const dailyUsage = new Map<string, number>();
  for (let offset = 0; offset < 30; offset += 1) {
    dailyUsage.set(addMalaysiaDays(today, -offset), 0);
  }
  for (const order of data.orders) {
    if (!ACCEPTED_ORDER_STATUSES.has(order.status)) continue;
    const date = malaysiaDateOf(order.createdAt);
    if (!dailyUsage.has(date)) continue;
    for (const line of order.lines) {
      const recipe =
        data.menu.find((menuItem) => menuItem.id === line.itemId)?.recipes ??
        [];
      const requirement = recipe.find(
        (item) => item.ingredientId === ingredientId,
      );
      if (requirement) {
        dailyUsage.set(
          date,
          (dailyUsage.get(date) ?? 0) + requirement.quantity * line.quantity,
        );
      }
    }
  }
  return Array.from(dailyUsage, ([date, quantity]) => ({
    date,
    quantity,
  })).sort((left, right) => left.date.localeCompare(right.date));
}
