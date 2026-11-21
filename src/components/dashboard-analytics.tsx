"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight } from "@carbon/icons-react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { api } from "@/lib/backend/client";
import type { Workspace } from "@/lib/backend/types";
import { formatMoney } from "./customer/catalog";
import "./dashboard-analytics.css";

export type AnalyticsRange = "today" | "7d" | "30d";

type Order = Workspace["orders"][number];
type ForecastItem = {
  name: string;
  unit: string;
  daily: number;
  nextSevenDays: number;
};

/* Orders that count as sales: accepted by the kitchen, not rejected. */
const SOLD = new Set(["CONFIRMED", "PREPARING", "READY", "COMPLETED"]);

/* Validated categorical order (dine-in, pickup, delivery); always labelled. */
const MIX = [
  { key: "dine-in", label: "Dine-in", color: "#3e8a4f" },
  { key: "pickup", label: "Pickup", color: "#4a78c2" },
  { key: "delivery", label: "Delivery", color: "var(--ks-orange)" },
] as const;

/* Tilted tag positions for the top-dishes cloud (percent of the tile). */
const TAG_SPOTS = [
  { left: 6, top: 52, rotate: -12 },
  { left: 30, top: 18, rotate: 8 },
  { left: 54, top: 50, rotate: -6 },
  { left: 72, top: 14, rotate: 14 },
  { left: 22, top: 72, rotate: 6 },
  { left: 46, top: 78, rotate: -10 },
  { left: 76, top: 66, rotate: -16 },
  { left: 4, top: 16, rotate: 10 },
];

const DAY_MS = 86400000;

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
  const suffix = hour < 12 ? "am" : "pm";
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return `${display} ${suffix}`;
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

export default function DashboardAnalytics({ data }: { data: Workspace }) {
  const [range, setRange] = useState<AnalyticsRange>("7d");
  const [forecast, setForecast] = useState<ForecastItem[] | null>(null);

  useEffect(() => {
    let active = true;
    api<{ items: ForecastItem[] }>("forecast")
      .then((result) => {
        if (active) setForecast(result.items);
      })
      .catch(() => {
        if (active) setForecast([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const stats = useMemo(() => {
    const now = new Date();
    const { days, start, previousStart } = rangeWindow(range, now);
    const sold = data.orders.filter((order) => SOLD.has(order.status));
    const inRange = (order: Order, from: Date, to: Date) => {
      const time = new Date(order.createdAt).getTime();
      return time >= from.getTime() && time < to.getTime();
    };
    const current = sold.filter((order) =>
      inRange(order, start, new Date(now.getTime() + 1)),
    );
    const previous = sold.filter((order) =>
      inRange(order, previousStart, start),
    );
    const sum = (orders: Order[]) =>
      orders.reduce((total, order) => total + order.totalCents, 0);

    const revenue = sum(current);
    const previousRevenue = sum(previous);
    const average = current.length ? revenue / current.length : 0;
    const previousAverage = previous.length
      ? previousRevenue / previous.length
      : 0;

    // Revenue series: by hour for today, by day otherwise.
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

    const mix = MIX.map((slot) => ({
      ...slot,
      count: current.filter((order) => order.fulfilment === slot.key).length,
    }));

    const dishes = new Map<string, number>();
    for (const order of current) {
      for (const line of order.lines) {
        dishes.set(line.name, (dishes.get(line.name) ?? 0) + line.quantity);
      }
    }
    const topDishes = [...dishes.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, TAG_SPOTS.length);

    // Busy hours: weekday x hour counts across the range.
    const heat = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
    for (const order of current) {
      const created = new Date(order.createdAt);
      heat[(created.getDay() + 6) % 7][created.getHours()] += 1;
    }
    const hourTotals = Array.from({ length: 24 }, (_, hour) =>
      heat.reduce((total, row) => total + row[hour], 0),
    );
    const busiest = Math.max(...hourTotals);
    const peakHour = busiest > 0 ? hourTotals.indexOf(busiest) : null;
    const activeHours = hourTotals
      .map((count, hour) => (count > 0 ? hour : -1))
      .filter((hour) => hour >= 0);
    const firstHour = Math.min(8, ...activeHours);
    const lastHour = Math.max(21, ...activeHours);

    return {
      revenue,
      revenueChange: change(revenue, previousRevenue),
      orders: current.length,
      ordersChange: change(current.length, previous.length),
      average,
      averageChange: change(average, previousAverage),
      series,
      mix,
      topDishes,
      heat,
      peakHour,
      hours: Array.from(
        { length: lastHour - firstHour + 1 },
        (_, index) => firstHour + index,
      ),
      heatMax: Math.max(1, ...heat.flat()),
      capped: data.orders.length >= 200,
    };
  }, [data.orders, range]);

  const cover = useMemo(() => {
    if (!forecast) return null;
    return forecast
      .filter((item) => item.daily > 0)
      .map((item) => {
        const stock =
          data.ingredients.find(
            (ingredient) =>
              ingredient.name.toLowerCase() === item.name.toLowerCase(),
          )?.currentStock ?? 0;
        return { name: item.name, days: stock / item.daily };
      })
      .sort((a, b) => a.days - b.days)
      .slice(0, 5);
  }, [forecast, data.ingredients]);

  const shortCount = cover?.filter((item) => item.days < 7).length ?? 0;
  const mixTotal = stats.mix.reduce((total, slot) => total + slot.count, 0);
  const topCount = stats.topDishes[0]?.[1] ?? 1;
  const rangeLabel =
    range === "today"
      ? "today"
      : range === "7d"
        ? "last 7 days"
        : "last 30 days";

  return (
    <section className="bento-wrap" aria-label="Sales and kitchen analytics">
      <div className="bento-toolbar">
        <div className="bento-range" role="group" aria-label="Date range">
          {(
            [
              ["today", "Today"],
              ["7d", "7 days"],
              ["30d", "30 days"],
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
        {stats.capped && (
          <span className="bento-note">Based on your latest 200 orders</span>
        )}
      </div>

      <div className="bento">
        {/* Revenue hero */}
        <article className="bento-tile bento-hero">
          <span className="bento-pill">revenue · {rangeLabel}</span>
          <Corner href="/dashboard?tab=orders" label="Open orders" />
          <strong className="bento-hero-value">
            {formatMoney(stats.revenue)}
          </strong>
          <Delta value={stats.revenueChange} />
          <div className="bento-hero-chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={stats.series}
                margin={{ top: 8, right: 0, bottom: 0, left: 0 }}
              >
                <defs>
                  <linearGradient
                    id="bento-revenue"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="0%" stopColor="#3e8a4f" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#3e8a4f" stopOpacity={0} />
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

        {/* Order mix */}
        <article className="bento-tile bento-mix">
          <span className="bento-pill">order mix</span>
          {mixTotal ? (
            <>
              <div
                className="bento-mix-bar"
                role="img"
                aria-label={stats.mix
                  .map(
                    (slot) =>
                      `${slot.label} ${Math.round((slot.count / mixTotal) * 100)}%`,
                  )
                  .join(", ")}
              >
                {stats.mix
                  .filter((slot) => slot.count)
                  .map((slot) => (
                    <span
                      key={slot.key}
                      style={{
                        flexGrow: slot.count,
                        background: slot.color,
                      }}
                      title={`${slot.label}: ${slot.count} orders`}
                    />
                  ))}
              </div>
              <ul className="bento-legend">
                {stats.mix.map((slot) => (
                  <li key={slot.key}>
                    <i style={{ background: slot.color }} aria-hidden="true" />
                    {slot.label}
                    <b>{Math.round((slot.count / mixTotal) * 100)}%</b>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="bento-empty">No orders {rangeLabel}</p>
          )}
        </article>

        {/* Peak hour, tall photo tile */}
        <article className="bento-tile bento-peak">
          <Image
            key={data.company.image || "/images/cafe-morning.webp"}
            src={data.company.image || "/images/cafe-morning.webp"}
            alt=""
            fill
            unoptimized={Boolean(data.company.image?.startsWith("data:"))}
            sizes="(max-width: 1100px) 50vw, 25vw"
            className="bento-peak-photo"
          />
          <span className="bento-pill bento-pill-light">peak hour</span>
          <p className="bento-peak-text">
            {stats.peakHour === null ? (
              "Waiting for the first rush"
            ) : (
              <>
                Busiest
                <br />
                12 am to 1 pm
              </>
            )}
          </p>
        </article>

        {/* Stock cover */}
        <article className="bento-tile bento-stock">
          <span className="bento-pill">stock</span>
          <Corner href="/dashboard?tab=expiry" label="Open stock and expiry" />
          <strong className="bento-big">{cover ? shortCount : "–"}</strong>
          <p className="bento-caption">
            ingredients run out
            <br />
            within a week
          </p>
        </article>

        {/* Orders count */}
        <article className="bento-tile bento-orders">
          <span className="bento-pill">orders</span>
          <Corner href="/dashboard?tab=orders" label="Open orders" />
          <div className="bento-stat-row">
            <p className="bento-caption">
              orders served
              <br />
              {rangeLabel}
            </p>
            <strong className="bento-big">+{stats.orders}</strong>
          </div>
          <Delta value={stats.ordersChange} />
        </article>

        {/* Average order, solid accent */}
        <article className="bento-tile bento-average">
          <span className="bento-pill bento-pill-light">avg order</span>
          <div className="bento-stat-row">
            <p className="bento-caption">
              spent per order
              <br />
              {rangeLabel}
            </p>
            <strong className="bento-big">
              {stats.orders ? formatMoney(Math.round(stats.average)) : "–"}
            </strong>
          </div>
          <Delta value={stats.averageChange} />
        </article>

        {/* Top dishes tag cloud */}
        <article className="bento-tile bento-dishes">
          <span className="bento-pill">top dishes</span>
          <Corner href="/menu" label="Open menu" />
          {stats.topDishes.length ? (
            <ol className="bento-tags">
              {stats.topDishes.map(([name, count], index) => {
                const spot = TAG_SPOTS[index];
                return (
                  <li
                    key={name}
                    data-top={index === 0 || undefined}
                    style={{
                      left: `${spot.left}%`,
                      top: `${spot.top}%`,
                      transform: `rotate(${spot.rotate}deg)`,
                      fontSize: `${12 + Math.round((count / topCount) * 6)}px`,
                    }}
                    title={`${count} sold`}
                  >
                    {name}
                    <span className="bento-tag-count">{count}</span>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="bento-empty">
              Top sellers appear after your first orders
            </p>
          )}
        </article>

        {/* Busy hours heatmap */}
        <article className="bento-tile bento-hours">
          <span className="bento-pill">busy hours</span>
          <div
            className="bento-heat"
            style={{
              gridTemplateColumns: `28px repeat(${stats.hours.length}, minmax(0, 1fr))`,
            }}
            role="img"
            aria-label={
              stats.peakHour === null
                ? "No orders in this range"
                : `Most orders arrive around ${hourLabel(stats.peakHour)}`
            }
          >
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(
              (day, row) => (
                <div className="bento-heat-row" key={day}>
                  <span className="bento-heat-day">{day}</span>
                  {stats.hours.map((hour) => {
                    const count = stats.heat[row][hour];
                    return (
                      <span
                        key={hour}
                        className="bento-heat-cell"
                        style={{
                          background: count
                            ? `color-mix(in oklab, #2f6b3c ${Math.round(
                                18 + (count / stats.heatMax) * 82,
                              )}%, #eef2ec)`
                            : undefined,
                        }}
                        title={`${day} ${hourLabel(hour)}: ${count} order${count === 1 ? "" : "s"}`}
                      />
                    );
                  })}
                </div>
              ),
            )}
            <div className="bento-heat-row bento-heat-axis" aria-hidden="true">
              <span />
              {stats.hours.map((hour) => (
                <span key={hour}>{hour % 3 === 0 ? hourLabel(hour) : ""}</span>
              ))}
            </div>
          </div>
        </article>

        {/* Days of stock left */}
        <article className="bento-tile bento-cover">
          <span className="bento-pill">days of stock left</span>
          <Corner href="/inventory" label="Receive stock" />
          {cover === null ? (
            <p className="bento-empty">Loading forecast…</p>
          ) : cover.length ? (
            <ul className="bento-bars">
              {cover.map((item) => (
                <li key={item.name} title={`${item.days.toFixed(1)} days`}>
                  <span className="bento-bar-name">{item.name}</span>
                  <span className="bento-bar-track">
                    <span
                      className="bento-bar-fill"
                      style={{
                        width: `${Math.max(4, Math.min(100, (item.days / 14) * 100))}%`,
                      }}
                    />
                  </span>
                  <span className="bento-bar-value">
                    {item.days >= 14 ? "14+" : item.days.toFixed(1)}d
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="bento-empty">
              Forecast appears once orders use your recipes
            </p>
          )}
        </article>
      </div>
    </section>
  );
}
