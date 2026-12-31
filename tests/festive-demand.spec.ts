import { expect, test } from "@playwright/test";
import {
  buildDemandEvidence,
  type DailyOrderObservation,
} from "../src/lib/festive-demand";
import { addMalaysiaDays } from "../src/lib/malaysia-calendar";

function historyBetween(
  start: string,
  end: string,
  ordersFor: (date: string) => number,
): DailyOrderObservation[] {
  const rows: DailyOrderObservation[] = [];
  for (let date = start; date <= end; date = addMalaysiaDays(date, 1)) {
    rows.push({ date, acceptedOrders: ordersFor(date) });
  }
  return rows;
}

test("reports missing history without inventing expected orders", () => {
  const evidence = buildDemandEvidence({
    today: "2026-10-01",
    days: 7,
  });

  expect(evidence.dataAvailable).toBe(false);
  expect(evidence.historyDays).toBe(0);
  expect(evidence.dailyHistory).toEqual([]);
  expect(evidence.upcomingDays).toHaveLength(7);
  expect(evidence.upcomingDays.every((day) => day.events.length >= 0)).toBe(
    true,
  );
});

test("returns raw accepted orders with real event labels for the AI", () => {
  const eventName = "Local Food Fair";
  const pastEventDates = new Set(["2026-03-14", "2026-03-28"]);
  const orders = historyBetween("2026-03-01", "2026-04-10", (date) =>
    pastEventDates.has(date) ? 40 : 15,
  );

  const evidence = buildDemandEvidence({
    today: "2026-04-10",
    startDate: "2026-04-11",
    days: 1,
    dailyOrders: orders,
    events: [
      { date: "2026-03-14", name: eventName },
      { date: "2026-03-28", name: eventName },
      { date: "2026-04-11", name: eventName },
    ],
  });

  expect(evidence.dataAvailable).toBe(true);
  expect(evidence.historyDays).toBe(41);
  expect(evidence.dailyHistory).toHaveLength(41);
  expect(
    evidence.dailyHistory.find((day) => day.date === "2026-03-14"),
  ).toMatchObject({
    acceptedOrders: 40,
    weekday: "Saturday",
    events: [eventName],
  });
  expect(
    evidence.dailyHistory.find((day) => day.date === "2026-04-10"),
  ).toMatchObject({ acceptedOrders: 15, events: [] });
  expect(evidence.upcomingDays).toEqual([
    { date: "2026-04-11", weekday: "Saturday", events: [eventName] },
  ]);
  expect(evidence.eventsInPlan).toEqual([eventName]);
});

test("labels upcoming holidays without calculating any spike", () => {
  const orders = historyBetween("2026-03-01", "2026-04-10", () => 10);

  const evidence = buildDemandEvidence({
    today: "2026-04-10",
    startDate: "2026-05-01",
    days: 1,
    dailyOrders: orders,
  });

  expect(evidence.upcomingDays[0]).toMatchObject({
    date: "2026-05-01",
    events: ["Labour Day"],
  });
  expect(evidence.eventsInPlan).toContain("Labour Day");
});

test("fills days with no orders as zero instead of dropping them", () => {
  const evidence = buildDemandEvidence({
    today: "2026-04-10",
    days: 7,
    dailyOrders: [
      { date: "2026-03-01", acceptedOrders: 3 },
      { date: "2026-04-10", acceptedOrders: 5 },
    ],
  });

  expect(evidence.historyDays).toBe(41);
  expect(evidence.historyStart).toBe("2026-03-01");
  expect(evidence.historyEnd).toBe("2026-04-10");
  expect(evidence.dailyHistory[0]).toMatchObject({
    date: "2026-03-01",
    acceptedOrders: 3,
  });
  expect(evidence.dailyHistory[1]).toMatchObject({
    date: "2026-03-02",
    acceptedOrders: 0,
  });
  expect(evidence.dailyHistory[evidence.dailyHistory.length - 1]).toMatchObject(
    { date: "2026-04-10", acceptedOrders: 5 },
  );
});
