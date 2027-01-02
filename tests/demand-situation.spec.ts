import { expect, test } from "@playwright/test";
import type { Workspace, WorkspaceOrder } from "../src/lib/backend/types";
import {
  analyzeUsageTrend,
  buildCurrentSituation,
  comparePeriods,
  missingUsageReason,
  recentDailyOrderHistory,
  recentIngredientHistory,
} from "../src/lib/demand-situation";
import { addMalaysiaDays } from "../src/lib/malaysia-calendar";

function dailyUsage(today: string, values: Record<number, number>) {
  return Object.entries(values).map(([offset, quantity]) => ({
    date: addMalaysiaDays(today, -Number(offset)),
    quantity,
  }));
}

test("explains missing purchase history using recipe links and accepted order dates", () => {
  const data = {
    ingredients: [{ id: "cooked", name: "Cooked rice", kind: "prepared" }],
    preparationRecipes: [
      { componentId: "cooked", ingredientId: "rice", quantity: 1 },
    ],
    menu: [
      {
        id: "pancake",
        name: "Lempeng",
        recipes: [{ ingredientId: "flour", quantity: 0.25 }],
      },
      {
        id: "juice",
        name: "Juice",
        recipes: [{ ingredientId: "orange", quantity: 1 }],
      },
    ],
    orders: [
      {
        status: "CANCELLED",
        createdAt: "2027-01-01T01:00:00Z",
        lines: [{ itemId: "juice" }],
      },
      {
        status: "COMPLETED",
        createdAt: "2026-11-25T02:00:00Z",
        lines: [{ itemId: "pancake" }],
      },
    ],
  } as unknown as Workspace;
  const reason = (id: string) => missingUsageReason(data, id, "2027-01-02", 28);
  expect(reason("lime")).toContain("No menu recipe");
  expect(reason("rice")).toContain("Cooked rice");
  expect(reason("orange")).toContain("No accepted orders found for Juice");
  expect(reason("flour")).toContain("25 Nov 2026");
  expect(reason("flour")).toContain("28-day");
  // Midnight in Malaysia at the start of the first included day.
  data.orders[1].createdAt = "2026-12-05T16:00:00Z";
  expect(reason("flour")).toContain("no matching usage record");
});

test("compares periods with a 10% threshold", () => {
  expect(comparePeriods(15, 10)).toEqual({
    changePercent: 50,
    direction: "rising",
  });
  expect(comparePeriods(10.5, 10)).toEqual({
    changePercent: 5,
    direction: "steady",
  });
  expect(comparePeriods(5, 10)).toEqual({
    changePercent: -50,
    direction: "falling",
  });
  expect(comparePeriods(4, 0)).toEqual({
    changePercent: null,
    direction: "rising",
  });
  expect(comparePeriods(0, 0)).toEqual({
    changePercent: null,
    direction: "no-data",
  });
});

test("detects a rising recent usage trend from the last 7 days", () => {
  const today = "2026-12-27";
  const values: Record<number, number> = {};
  for (let offset = 0; offset < 7; offset += 1) values[offset] = 15;
  for (let offset = 7; offset < 14; offset += 1) values[offset] = 10;
  for (let offset = 14; offset < 30; offset += 1) values[offset] = 8;

  const trend = analyzeUsageTrend(dailyUsage(today, values), today);

  expect(trend).toMatchObject({
    direction: "rising",
    changePercent: 50,
    recent7DayAverage: 15,
    previous7DayAverage: 10,
    recent14DayAverage: 12.5,
    previous14DayAverage: 8,
    last30DayAverage: 10.1,
  });
});

test("detects falling, steady, and no-data usage patterns", () => {
  const today = "2026-12-27";
  const fallingValues: Record<number, number> = {};
  for (let offset = 0; offset < 7; offset += 1) fallingValues[offset] = 5;
  for (let offset = 7; offset < 14; offset += 1) fallingValues[offset] = 10;
  expect(
    analyzeUsageTrend(dailyUsage(today, fallingValues), today),
  ).toMatchObject({
    direction: "falling",
    changePercent: -50,
  });

  const steadyValues: Record<number, number> = {};
  for (let offset = 0; offset < 7; offset += 1) steadyValues[offset] = 10.5;
  for (let offset = 7; offset < 14; offset += 1) steadyValues[offset] = 10;
  expect(
    analyzeUsageTrend(dailyUsage(today, steadyValues), today),
  ).toMatchObject({
    direction: "steady",
    changePercent: 5,
  });

  expect(analyzeUsageTrend([], today)).toBeNull();
  expect(
    analyzeUsageTrend(dailyUsage(today, { 0: 0, 1: 0, 10: 0 }), today),
  ).toMatchObject({ direction: "no-data" });
});

test("builds current situation from open, pending, and accepted orders", () => {
  const orders = [
    { status: "CONFIRMED", createdAt: "2026-12-27T01:00:00Z" },
    { status: "PREPARING", createdAt: "2026-12-21T00:00:00Z" },
    { status: "READY", createdAt: "2026-12-19T16:30:00Z" },
    { status: "COMPLETED", createdAt: "2026-12-15T01:00:00Z" },
    { status: "PENDING_CONFIRMATION", createdAt: "2026-12-27T02:00:00Z" },
    { status: "REJECTED", createdAt: "2026-12-26T01:00:00Z" },
  ] as Pick<WorkspaceOrder, "status" | "createdAt">[];

  const situation = buildCurrentSituation({
    orders,
    today: "2026-12-27",
  });

  expect(situation).toEqual({
    today: "2026-12-27",
    openOrders: 3,
    pendingOrders: 1,
    acceptedOrdersLast7Days: 2,
    acceptedOrdersPrevious7Days: 2,
    changePercent: 0,
    direction: "steady",
  });

  expect(
    buildCurrentSituation({
      orders: [
        { status: "CONFIRMED", createdAt: "2026-12-20T16:30:00Z" },
      ] as Pick<WorkspaceOrder, "status" | "createdAt">[],
      today: "2026-12-27",
    }),
  ).toMatchObject({
    acceptedOrdersLast7Days: 1,
    acceptedOrdersPrevious7Days: 0,
    direction: "rising",
    changePercent: null,
  });
});

test("recent daily order history fills missing days and keeps accepted orders only", () => {
  const orders = [
    { status: "CONFIRMED", createdAt: "2026-12-27T01:00:00Z" },
    { status: "COMPLETED", createdAt: "2026-12-27T02:00:00Z" },
    { status: "READY", createdAt: "2026-12-25T16:30:00Z" },
    { status: "PENDING_CONFIRMATION", createdAt: "2026-12-26T02:00:00Z" },
    { status: "REJECTED", createdAt: "2026-12-26T03:00:00Z" },
  ] as Pick<WorkspaceOrder, "status" | "createdAt">[];

  const history = recentDailyOrderHistory(orders, "2026-12-27", 5);

  expect(history).toEqual([
    { date: "2026-12-23", acceptedOrders: 0 },
    { date: "2026-12-24", acceptedOrders: 0 },
    { date: "2026-12-25", acceptedOrders: 0 },
    { date: "2026-12-26", acceptedOrders: 1 },
    { date: "2026-12-27", acceptedOrders: 2 },
  ]);
});

test("recent ingredient history uses Malaysia dates and accepted orders only", () => {
  const workspace = {
    menu: [
      {
        id: "dish",
        recipes: [{ ingredientId: "chicken", quantity: 2 }],
      },
    ],
    orders: [
      {
        status: "CONFIRMED",
        createdAt: "2026-12-20T16:30:00Z",
        lines: [{ itemId: "dish", quantity: 3 }],
      },
      {
        status: "PENDING_CONFIRMATION",
        createdAt: "2026-12-27T02:00:00Z",
        lines: [{ itemId: "dish", quantity: 100 }],
      },
      {
        status: "REJECTED",
        createdAt: "2026-12-26T01:00:00Z",
        lines: [{ itemId: "dish", quantity: 100 }],
      },
    ],
  } as unknown as Workspace;

  const history = recentIngredientHistory(workspace, "chicken", "2026-12-27");

  expect(history).toHaveLength(30);
  expect(history[0].date).toBe("2026-11-28");
  expect(history[history.length - 1].date).toBe("2026-12-27");
  expect(history.find((entry) => entry.date === "2026-12-21")?.quantity).toBe(
    6,
  );
  expect(history.find((entry) => entry.date === "2026-12-20")?.quantity).toBe(
    0,
  );
});
