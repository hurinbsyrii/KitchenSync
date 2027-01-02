"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight } from "@carbon/icons-react";
import {
  AlertTriangle,
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  History,
  MessageSquareWarning,
  PackageCheck,
  Receipt,
  Star,
  Trash2,
  UtensilsCrossed,
} from "lucide-react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { api } from "@/lib/backend/client";
import {
  pendingOrderStatus,
  type Batch,
  type DashboardInsights,
  type Workspace,
} from "@/lib/backend/types";
import { stockExpiry } from "@/lib/stock-expiry";
import { formatUnitDisplay } from "@/lib/units";
import { formatMoney } from "./customer/catalog";
import "./dashboard-analytics.css";

export type AnalyticsRange = "today" | "7d" | "30d";

type Order = Workspace["orders"][number];

/* Orders that count as sales: accepted by the kitchen, not rejected/cancelled. */
const SOLD = new Set(["CONFIRMED", "PREPARING", "READY", "COMPLETED"]);
const PREP = new Set(["CONFIRMED", "PREPARING"]);

const TOP_DISH_LIMIT = 8;
const DAY_MS = 86_400_000;

const qtyFormatter = new Intl.NumberFormat("en-MY", {
  maximumFractionDigits: 3,
});
const dateFormatter = new Intl.DateTimeFormat("en-MY", {
  day: "numeric",
  month: "short",
  timeZone: "Asia/Kuala_Lumpur",
});
const timeFormatter = new Intl.DateTimeFormat("en-MY", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kuala_Lumpur",
});

function startOfDay(date: Date) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function rangeWindow(range: AnalyticsRange, now: Date) {
  const days = range === "today" ? 1 : range === "7d" ? 7 : 30;
  const start = new Date(startOfDay(now).getTime() - (days - 1) * DAY_MS);
  const previousStart = new Date(start.getTime() - days * DAY_MS);
  return { days, start, previousStart };
}

function change(current: number, previous: number) {
  if (!previous) return null;
  return Math.round(((current - previous) / previous) * 100);
}

function hourLabel(hour: number) {
  const normalized = ((hour % 24) + 24) % 24;
  const suffix = normalized < 12 ? "am" : "pm";
  const display = normalized % 12 === 0 ? 12 : normalized % 12;
  return `${display} ${suffix}`;
}

function formatShortWhen(value: string) {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return value;
  const now = new Date();
  const date = new Date(time);
  if (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  ) {
    return `Today, ${timeFormatter.format(date)}`;
  }
  return `${dateFormatter.format(date)}, ${timeFormatter.format(date)}`;
}

function formatExpiryLabel(value: string | null, timed: boolean) {
  if (!value) return "No date";
  if (!timed) {
    const parsed = Date.parse(`${value}T00:00:00+08:00`);
    return Number.isFinite(parsed)
      ? dateFormatter.format(new Date(parsed))
      : value;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? formatShortWhen(value) : value;
}

function Delta({ value }: { value: number | null }) {
  if (value === null)
    return <span className="bento-delta">No earlier data</span>;
  const up = value >= 0;
  return (
    <span className="bento-delta" data-trend={up ? "up" : "down"}>
      {up ? "▲" : "▼"} {Math.abs(value)}% vs previous
    </span>
  );
}

function Corner({ href, label }: { href: string; label: string }) {
  return (
    <Link className="bento-corner" href={href} aria-label={label}>
      <ArrowUpRight size={16} aria-hidden="true" />
    </Link>
  );
}

type StockAlertItem = {
  id: string;
  name: string;
  kind: "ingredient" | "batch";
  quantity: number;
  unit: string;
  status: "Expired" | "Expiring soon";
  deadline: number;
  value: string | null;
  timed: boolean;
};

type ActivityItem = {
  id: string;
  type: "paid" | "waste" | "stock";
  title: string;
  detail: string;
  timestamp: number;
  href: string;
};

export default function DashboardAnalytics({
  data,
  onOpenOrders,
}: {
  data: Workspace;
  onOpenOrders?: () => void;
}) {
  const [range, setRange] = useState<AnalyticsRange>("today");
  const [focusedTop, setFocusedTop] = useState<"revenue" | "peak">("revenue");
  const [insights, setInsights] = useState<DashboardInsights | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    // Expiry deadlines and reporting periods can change even with a cached workspace.
    const updateClock = () => setNow(Date.now());
    const timer = window.setInterval(updateClock, 10000);
    window.addEventListener("focus", updateClock);
    document.addEventListener("visibilitychange", updateClock);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", updateClock);
      document.removeEventListener("visibilitychange", updateClock);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const load = () => {
      api<DashboardInsights>("dashboard-insights")
        .then((result) => {
          if (active) setInsights(result);
        })
        .catch(() => {
          if (active)
            setInsights(
              (current) =>
                current ?? { waste: [], reviews: [], diningTables: [] },
            );
        });
    };
    load();
    const timer = window.setInterval(load, 20000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [data.orders.length, data.receipts.length]);

  const ingredientMap = useMemo(
    () => new Map(data.ingredients.map((ing) => [ing.id, ing])),
    [data.ingredients],
  );

  const menuMap = useMemo(
    () => new Map(data.menu.map((item) => [item.id, item])),
    [data.menu],
  );

  const supplierMap = useMemo(
    () => new Map(data.suppliers.map((supplier) => [supplier.id, supplier])),
    [data.suppliers],
  );

  const stats = useMemo(() => {
    const currentNow = new Date(now);
    const { days, start, previousStart } = rangeWindow(range, currentNow);
    const sold = data.orders.filter((order) => SOLD.has(order.status));
    const inRange = (order: Order, from: Date, to: Date) => {
      const time = new Date(order.createdAt).getTime();
      return time >= from.getTime() && time < to.getTime();
    };
    const current = sold.filter((order) =>
      inRange(order, start, new Date(currentNow.getTime() + 1)),
    );
    const previous = sold.filter((order) =>
      inRange(order, previousStart, start),
    );
    const sum = (orders: Order[]) =>
      orders.reduce((total, order) => total + order.totalCents, 0);

    const revenue = sum(current);
    const previousRevenue = sum(previous);

    // Revenue series: hourly for day, daily for weekly/monthly.
    const series =
      range === "today"
        ? Array.from({ length: 24 }, (_, hour) => ({
            label: hourLabel(hour),
            value:
              current
                .filter(
                  (order) => new Date(order.createdAt).getHours() === hour,
                )
                .reduce((total, order) => total + order.totalCents, 0) / 100,
          })).slice(6, 24)
        : Array.from({ length: days }, (_, index) => {
            const dayStart = new Date(start.getTime() + index * DAY_MS);
            const dayEnd = new Date(dayStart.getTime() + DAY_MS);
            return {
              label: dayStart.toLocaleDateString(undefined, {
                day: "numeric",
                month: "short",
              }),
              value:
                current
                  .filter((order) => inRange(order, dayStart, dayEnd))
                  .reduce((total, order) => total + order.totalCents, 0) / 100,
            };
          });

    const dishes = new Map<string, number>();
    for (const order of current) {
      for (const line of order.lines) {
        dishes.set(line.name, (dishes.get(line.name) ?? 0) + line.quantity);
      }
    }
    const topDishes = [...dishes.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, TOP_DISH_LIMIT);

    // Peak hour only (no full busy hours grid).
    const hourTotals = Array(24).fill(0) as number[];
    for (const order of current) {
      hourTotals[new Date(order.createdAt).getHours()] += 1;
    }
    const peakOrders = Math.max(...hourTotals);
    const peakHour = peakOrders > 0 ? hourTotals.indexOf(peakOrders) : null;

    return {
      revenue,
      revenueChange: change(revenue, previousRevenue),
      series,
      topDishes,
      peakHour,
      peakOrders,
      capped: data.orders.length >= 200,
    };
  }, [data.orders, now, range]);

  const stockAlerts = useMemo(() => {
    const collect = (
      batches: Batch[] | undefined,
      kind: "ingredient" | "batch",
    ): StockAlertItem[] => {
      if (!batches) return [];
      const list: StockAlertItem[] = [];
      for (const batch of batches) {
        if (batch.quantity <= 0) continue;
        const expiry = stockExpiry(batch, now);
        if (expiry.status !== "Expired" && expiry.status !== "Expiring soon") {
          continue;
        }
        const ingredient = ingredientMap.get(batch.ingredient_id);
        list.push({
          id: `${kind}-${batch.id}`,
          name:
            ingredient?.name ??
            (kind === "batch" ? "Prepared batch" : "Ingredient"),
          kind,
          quantity: batch.quantity,
          unit: ingredient?.unit ?? "",
          status: expiry.status,
          deadline: expiry.deadline,
          value: expiry.value,
          timed: expiry.timed,
        });
      }
      return list;
    };

    const all = [
      ...collect(data.batches, "ingredient"),
      ...collect(data.preparedBatches, "batch"),
    ];
    all.sort((a, b) => {
      if (a.status !== b.status) return a.status === "Expired" ? -1 : 1;
      return a.deadline - b.deadline;
    });
    return {
      all,
      expiredCount: all.filter((item) => item.status === "Expired").length,
      soonCount: all.filter((item) => item.status === "Expiring soon").length,
      ingredientCount: all.filter((item) => item.kind === "ingredient").length,
      batchCount: all.filter((item) => item.kind === "batch").length,
    };
  }, [data.batches, data.preparedBatches, ingredientMap, now]);

  const pendingOrdersCount = useMemo(
    () =>
      data.orders.filter((order) => order.status === pendingOrderStatus).length,
    [data.orders],
  );

  const liveKitchen = useMemo(() => {
    const tables = insights?.diningTables ?? [];
    const activeTables = tables.filter((table) => table.active);
    const occupiedTables = activeTables.filter(
      (table) => table.status === "occupied",
    ).length;
    const prepOrders = data.orders.filter((order) => PREP.has(order.status));
    const readyOrders = data.orders.filter((order) => order.status === "READY");
    return {
      occupiedTables,
      totalTables: activeTables.length,
      prepCount: prepOrders.length,
      readyCount: readyOrders.length,
      readyPreview: readyOrders.slice(0, 2),
      prepPreview: prepOrders.slice(0, 2),
    };
  }, [data.orders, insights?.diningTables]);

  const wasteSummary = useMemo(() => {
    const entries = insights?.waste ?? [];
    const { start } = rangeWindow(range, new Date(now));
    const inPeriod = entries.filter(
      (entry) => Date.parse(entry.recorded_at) >= start.getTime(),
    );
    return {
      recent: entries.slice(0, 5),
      periodCount: inPeriod.length,
      totalLoaded: entries.length,
    };
  }, [insights?.waste, now, range]);

  const reviewsSummary = useMemo(() => {
    const reviews = [...(insights?.reviews ?? [])].sort((a, b) => {
      if (a.rating !== b.rating) return a.rating - b.rating;
      return Date.parse(b.created_at) - Date.parse(a.created_at);
    });
    const avg = reviews.length
      ? reviews.reduce((total, review) => total + review.rating, 0) /
        reviews.length
      : null;
    return {
      average: avg,
      count: reviews.length,
      items: reviews.slice(0, 5),
    };
  }, [insights?.reviews]);

  const recentActivity = useMemo(() => {
    const items: ActivityItem[] = [];

    for (const order of data.orders) {
      if (order.paymentStatus === "PAID" || order.status === "COMPLETED") {
        const ts = Date.parse(order.createdAt);
        if (!Number.isFinite(ts)) continue;
        const label =
          order.fulfilment === "dine-in" && order.tableNumber
            ? `Table ${order.tableNumber}`
            : order.fulfilment;
        items.push({
          id: `paid-${order.id}`,
          type: "paid",
          title: `Paid ${formatMoney(order.totalCents)}`,
          detail: `${label} · ${order.lines.reduce((s, l) => s + l.quantity, 0)} items`,
          timestamp: ts,
          href: "/dashboard?tab=orders&view=history",
        });
      }
    }

    for (const waste of insights?.waste ?? []) {
      const ts = Date.parse(waste.recorded_at);
      if (!Number.isFinite(ts)) continue;
      items.push({
        id: `waste-${waste.id}`,
        type: "waste",
        title: `Waste: ${waste.ingredient_name}`,
        detail: `${qtyFormatter.format(waste.quantity)} ${formatUnitDisplay(waste.unit)}${waste.reason ? ` · ${waste.reason}` : ""}`,
        timestamp: ts,
        href: "/inventory/waste-history",
      });
    }

    for (const receipt of data.receipts) {
      const rawDate = receipt.confirmed_at || receipt.receipt.purchase_date;
      const ts = rawDate ? Date.parse(rawDate) : NaN;
      if (!Number.isFinite(ts)) continue;
      const supplierName =
        receipt.receipt.supplier ||
        (receipt.receipt.supplier_id
          ? supplierMap.get(receipt.receipt.supplier_id)?.name
          : undefined) ||
        "Supplier";
      const itemCount = receipt.items?.length ?? 0;
      items.push({
        id: `stock-${receipt.id}`,
        type: "stock",
        title: `Stock entry · ${supplierName}`,
        detail: `${itemCount} ${itemCount === 1 ? "item" : "items"} received`,
        timestamp: ts,
        href: "/inventory/receive",
      });
    }

    return items.sort((a, b) => b.timestamp - a.timestamp).slice(0, 6);
  }, [data.orders, data.receipts, insights?.waste, supplierMap]);

  const topCount = stats.topDishes[0]?.[1] ?? 1;
  const rangeLabel =
    range === "today" ? "day" : range === "7d" ? "weekly" : "monthly";
  const hasAlerts = pendingOrdersCount > 0 || stockAlerts.all.length > 0;

  return (
    <section className="bento-wrap" aria-label="Restaurant dashboard">
      {/* 1. Alert container */}
      <div
        className="dash-alert-box"
        data-clear={!hasAlerts || undefined}
        role="status"
        aria-live="polite"
      >
        <div className="dash-alert-head">
          <span className="dash-alert-title">
            {hasAlerts ? (
              <AlertTriangle size={16} aria-hidden="true" />
            ) : (
              <CheckCircle2 size={16} aria-hidden="true" />
            )}
            Alerts
          </span>
          {hasAlerts && (
            <span className="dash-alert-count">
              {pendingOrdersCount + stockAlerts.all.length} need attention
            </span>
          )}
        </div>
        {hasAlerts ? (
          <div className="dash-alert-grid">
            {pendingOrdersCount > 0 && (
              <button
                type="button"
                className="dash-alert-item"
                data-tone="order"
                onClick={onOpenOrders}
              >
                <span className="dash-alert-badge">Orders</span>
                <strong>
                  {pendingOrdersCount}{" "}
                  {pendingOrdersCount === 1
                    ? "order needs review"
                    : "orders need review"}
                </strong>
                <span className="dash-alert-link">Review →</span>
              </button>
            )}
            {stockAlerts.batchCount > 0 && (
              <Link
                href="/preparation"
                className="dash-alert-item"
                data-tone="batch"
              >
                <span className="dash-alert-badge">Batch cook</span>
                <strong>
                  {stockAlerts.batchCount}{" "}
                  {stockAlerts.batchCount === 1 ? "batch" : "batches"} expiring
                  or expired
                </strong>
                <span className="dash-alert-link">Open prep →</span>
              </Link>
            )}
            {stockAlerts.ingredientCount > 0 && (
              <Link
                href="/inventory"
                className="dash-alert-item"
                data-tone="stock"
              >
                <span className="dash-alert-badge">Ingredients</span>
                <strong>
                  {stockAlerts.ingredientCount}{" "}
                  {stockAlerts.ingredientCount === 1 ? "item" : "items"}{" "}
                  expiring or expired
                </strong>
                <span className="dash-alert-link">Check stock →</span>
              </Link>
            )}
          </div>
        ) : (
          <p className="dash-alert-clear">
            All clear — no orders waiting for review and no ingredients or batch
            cook items expiring soon.
          </p>
        )}
      </div>

      {/* Top row: 2. Revenue chart + 4. Peak hour only */}
      <div className="bento bento-top-row" data-focus={focusedTop}>
        <article
          className="bento-tile bento-hero"
          onMouseEnter={() => setFocusedTop("revenue")}
          onFocus={() => setFocusedTop("revenue")}
        >
          <div className="bento-hero-top">
            <span className="bento-pill">revenue · {rangeLabel}</span>
            <div
              className="bento-range"
              role="group"
              aria-label="Revenue period"
            >
              {(
                [
                  ["today", "Day"],
                  ["7d", "Weekly"],
                  ["30d", "Monthly"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={range === value}
                  onClick={() => setRange(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <Corner href="/dashboard?tab=orders" label="Open orders" />
          <div className="bento-hero-meta">
            <strong className="bento-hero-value">
              {formatMoney(stats.revenue)}
            </strong>
            <Delta value={stats.revenueChange} />
            {stats.capped && (
              <span className="bento-note">Latest 200 orders</span>
            )}
          </div>
          <div className="bento-hero-chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={stats.series}
                margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
              >
                <defs>
                  <linearGradient
                    id="bento-revenue"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="0%" stopColor="#3e8a4f" stopOpacity={0.3} />
                    <stop
                      offset="100%"
                      stopColor="#3e8a4f"
                      stopOpacity={0.02}
                    />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  interval="preserveStartEnd"
                  minTickGap={40}
                  tick={{ fill: "#6b6f68", fontSize: 11 }}
                />
                <Tooltip
                  cursor={{ stroke: "#243b27", strokeWidth: 1 }}
                  formatter={(value) => [
                    formatMoney(Math.round(Number(value) * 100)),
                    "Revenue",
                  ]}
                  contentStyle={{
                    border: "1px solid #e6e6e6",
                    borderRadius: 6,
                    fontSize: 12,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke="#2f6b3c"
                  strokeWidth={2}
                  fill="url(#bento-revenue)"
                  isAnimationActive={false}
                  activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </article>

        {/* 4. Peak hour only (busy hours heatmap removed) */}
        <article
          className="bento-tile bento-peak"
          onMouseEnter={() => setFocusedTop("peak")}
          onFocus={() => setFocusedTop("peak")}
        >
          <span className="bento-pill bento-pill-light">peak hour</span>
          <div className="bento-peak-body">
            <p className="bento-peak-text">
              {stats.peakHour === null ? (
                "Waiting for the first rush"
              ) : (
                <>
                  {hourLabel(stats.peakHour)}
                  <br />
                  to {hourLabel(stats.peakHour + 1)}
                </>
              )}
            </p>
            <p className="bento-peak-sub">
              {stats.peakHour === null
                ? `No orders in this ${rangeLabel} view`
                : `${stats.peakOrders} ${stats.peakOrders === 1 ? "order" : "orders"} in busiest hour`}
            </p>
          </div>
        </article>
      </div>

      {/* Main grid: Admin-style clean cards (2-column rhythm) */}
      <div className="bento bento-main-grid">
        {/* 7. Live kitchen view */}
        <article className="bento-tile bento-span-7">
          <div className="adm-card-head">
            <div className="adm-card-title">
              <span className="adm-icon-box" aria-hidden="true">
                <ChefHat size={16} />
              </span>
              <h3>Live Kitchen View</h3>
            </div>
            <Link
              href="/dashboard?tab=orders&view=kitchen"
              className="adm-card-link"
            >
              Kitchen →
            </Link>
          </div>
          <div className="adm-kpi-grid">
            <div className="adm-kpi-card" data-accent="dark">
              <span className="adm-kpi-label">Tables occupied</span>
              <strong className="adm-kpi-val">
                {insights ? liveKitchen.occupiedTables : "–"}
                {liveKitchen.totalTables > 0 && (
                  <small>/{liveKitchen.totalTables}</small>
                )}
              </strong>
              <span className="adm-kpi-pill">
                {liveKitchen.totalTables > 0
                  ? `${Math.max(0, liveKitchen.totalTables - liveKitchen.occupiedTables)} free`
                  : "Floor live"}
              </span>
            </div>
            <div className="adm-kpi-card">
              <span className="adm-kpi-label">Order prep</span>
              <strong className="adm-kpi-val" data-tone="prep">
                {liveKitchen.prepCount}
              </strong>
              <span className="adm-kpi-pill" data-tone="prep">
                In progress
              </span>
            </div>
            <div className="adm-kpi-card">
              <span className="adm-kpi-label">Ready to serve</span>
              <strong className="adm-kpi-val" data-tone="ready">
                {liveKitchen.readyCount}
              </strong>
              <span className="adm-kpi-pill" data-tone="ready">
                At pass
              </span>
            </div>
          </div>
          <div className="adm-card-foot">
            {liveKitchen.readyPreview.length > 0 ? (
              <ul className="adm-row-cards">
                {liveKitchen.readyPreview.map((order) => (
                  <li key={order.id} className="adm-row-card">
                    <div className="adm-row-main">
                      <strong>
                        {order.tableNumber
                          ? `Table ${order.tableNumber}`
                          : order.fulfilment}
                      </strong>
                      <span>
                        {order.lines.reduce((s, l) => s + l.quantity, 0)} items
                        waiting at the pass
                      </span>
                    </div>
                    <em className="bento-chip" data-tone="ready">
                      • Ready
                    </em>
                  </li>
                ))}
              </ul>
            ) : liveKitchen.prepPreview.length > 0 ? (
              <ul className="adm-row-cards">
                {liveKitchen.prepPreview.map((order) => (
                  <li key={order.id} className="adm-row-card">
                    <div className="adm-row-main">
                      <strong>
                        {order.tableNumber
                          ? `Table ${order.tableNumber}`
                          : order.fulfilment}
                      </strong>
                      <span>
                        {order.lines.reduce((s, l) => s + l.quantity, 0)} items
                        being prepared
                      </span>
                    </div>
                    <em className="bento-chip" data-tone="prep">
                      • Preparing
                    </em>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="bento-empty">
                <Clock size={14} aria-hidden="true" /> No active orders in the
                kitchen right now
              </p>
            )}
          </div>
        </article>

        {/* 3. Expiring soon & expired stock */}
        <article className="bento-tile bento-span-5">
          <div className="adm-card-head">
            <div className="adm-card-title">
              <span
                className="adm-icon-box"
                data-tone="danger"
                aria-hidden="true"
              >
                <AlertTriangle size={16} />
              </span>
              <h3>Expiring &amp; Expired Stock</h3>
            </div>
            <Link href="/inventory" className="adm-card-link">
              All →
            </Link>
          </div>
          <div className="bento-inline-counts">
            <span className="adm-count-pill" data-tone="expired">
              <b>{stockAlerts.expiredCount}</b> expired
            </span>
            <span className="adm-count-pill" data-tone="soon">
              <b>{stockAlerts.soonCount}</b> expiring soon
            </span>
          </div>
          {stockAlerts.all.length ? (
            <ul className="adm-row-cards">
              {stockAlerts.all.slice(0, 4).map((item) => (
                <li key={item.id} className="adm-row-card">
                  <div className="adm-row-main">
                    <strong>{item.name}</strong>
                    <span>
                      {item.kind === "batch" ? "Batch cook" : "Ingredient"} ·{" "}
                      {qtyFormatter.format(item.quantity)}{" "}
                      {formatUnitDisplay(item.unit)} ·{" "}
                      {formatExpiryLabel(item.value, item.timed)}
                    </span>
                  </div>
                  <em
                    className="bento-chip"
                    data-tone={item.status === "Expired" ? "expired" : "soon"}
                  >
                    • {item.status}
                  </em>
                </li>
              ))}
            </ul>
          ) : (
            <p className="bento-empty">All stock is within safe dates</p>
          )}
        </article>

        {/* 6. Top dishes (Admin horizontal bar style) */}
        <article className="bento-tile bento-span-6">
          <div className="adm-card-head">
            <div className="adm-card-title">
              <span className="adm-icon-box" aria-hidden="true">
                <Flame size={16} />
              </span>
              <h3>Top Dishes</h3>
            </div>
            <Link href="/menu" className="adm-card-link">
              Menu →
            </Link>
          </div>
          {stats.topDishes.length ? (
            <ul className="adm-bars">
              {stats.topDishes.slice(0, 6).map(([name, count]) => (
                <li key={name} className="adm-bar-item">
                  <div className="adm-bar-meta">
                    <strong>{name}</strong>
                    <span>
                      {count} {count === 1 ? "order" : "orders"}
                    </span>
                  </div>
                  <div className="adm-bar-track">
                    <span
                      className="adm-bar-fill"
                      style={{
                        width: `${Math.max(6, Math.round((count / topCount) * 100))}%`,
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="bento-empty">
              <UtensilsCrossed size={14} aria-hidden="true" /> Top sellers
              appear after your first orders
            </p>
          )}
        </article>

        {/* 8. Customer rating (lowest rating top, Admin Recent Feedback style) */}
        <article className="bento-tile bento-span-6">
          <div className="adm-card-head">
            <div className="adm-card-title">
              <span className="adm-icon-box" aria-hidden="true">
                <MessageSquareWarning size={16} />
              </span>
              <h3>Customer Rating</h3>
            </div>
            {reviewsSummary.average !== null ? (
              <span className="adm-count-pill" data-tone="soon">
                <Star size={11} fill="currentColor" aria-hidden="true" />
                {reviewsSummary.average.toFixed(1)} · {reviewsSummary.count}
              </span>
            ) : (
              <span className="adm-card-muted">Lowest first</span>
            )}
          </div>
          {insights === null ? (
            <p className="bento-empty">Loading reviews…</p>
          ) : reviewsSummary.items.length ? (
            <ul className="adm-row-cards">
              {reviewsSummary.items.slice(0, 4).map((review) => {
                const dishName = review.menu_item_id
                  ? (menuMap.get(review.menu_item_id)?.name ?? "Menu item")
                  : "Overall order";
                return (
                  <li key={review.id} className="adm-row-card">
                    <div className="adm-row-main">
                      <strong>{dishName}</strong>
                      <span className="bento-review-comment">
                        {review.comment}
                      </span>
                    </div>
                    <div className="bento-list-side">
                      <em
                        className="bento-chip"
                        data-tone={
                          review.rating <= 2
                            ? "expired"
                            : review.rating === 3
                              ? "soon"
                              : "ready"
                        }
                      >
                        <Star
                          size={11}
                          fill="currentColor"
                          aria-hidden="true"
                        />
                        {review.rating}/5
                      </em>
                      <small>
                        {dateFormatter.format(new Date(review.created_at))}
                      </small>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="bento-empty">No customer ratings yet</p>
          )}
        </article>

        {/* 5. Waste logged */}
        <article className="bento-tile bento-span-6">
          <div className="adm-card-head">
            <div className="adm-card-title">
              <span
                className="adm-icon-box"
                data-tone="danger"
                aria-hidden="true"
              >
                <Trash2 size={16} />
              </span>
              <h3>Waste Logged</h3>
            </div>
            <Link href="/inventory/waste-history" className="adm-card-link">
              History →
            </Link>
          </div>
          <div className="bento-inline-counts">
            <span className="adm-count-pill">
              <b>{insights ? wasteSummary.periodCount : "–"}</b>{" "}
              {wasteSummary.periodCount === 1 ? "entry" : "entries"} (
              {rangeLabel})
            </span>
          </div>
          {insights === null ? (
            <p className="bento-empty">Loading waste logs…</p>
          ) : wasteSummary.recent.length ? (
            <ul className="adm-row-cards">
              {wasteSummary.recent.slice(0, 4).map((entry) => (
                <li key={entry.id} className="adm-row-card">
                  <div className="adm-row-main">
                    <strong>{entry.ingredient_name}</strong>
                    <span>
                      {entry.reason || "Logged waste"} ·{" "}
                      {formatShortWhen(entry.recorded_at)}
                    </span>
                  </div>
                  <strong className="bento-qty">
                    -{qtyFormatter.format(entry.quantity)}{" "}
                    {formatUnitDisplay(entry.unit)}
                  </strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="bento-empty">No waste logged yet</p>
          )}
        </article>

        {/* 9. Recent activity (paid, waste logged, stock entry) */}
        <article className="bento-tile bento-span-6">
          <div className="adm-card-head">
            <div className="adm-card-title">
              <span className="adm-icon-box" aria-hidden="true">
                <History size={16} />
              </span>
              <h3>Recent Activity</h3>
            </div>
            <span className="adm-card-muted">Paid · Waste · Stock</span>
          </div>
          {recentActivity.length ? (
            <ul className="adm-row-cards">
              {recentActivity.slice(0, 5).map((item) => {
                const Icon =
                  item.type === "paid"
                    ? Receipt
                    : item.type === "waste"
                      ? Trash2
                      : PackageCheck;
                return (
                  <li key={item.id}>
                    <Link
                      href={item.href}
                      className="adm-row-card adm-row-link"
                    >
                      <span
                        className="bento-activity-icon"
                        data-type={item.type}
                        aria-hidden="true"
                      >
                        <Icon size={14} />
                      </span>
                      <div className="adm-row-main">
                        <strong>{item.title}</strong>
                        <span>{item.detail}</span>
                      </div>
                      <small className="adm-row-time">
                        {formatShortWhen(
                          new Date(item.timestamp).toISOString(),
                        )}
                      </small>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="bento-empty">
              Paid orders, waste logs, and stock entries appear here
            </p>
          )}
        </article>
      </div>
    </section>
  );
}
