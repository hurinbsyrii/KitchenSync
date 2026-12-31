import { addMalaysiaDays, getMalaysiaHolidays } from "./malaysia-calendar";

/**
 * Raw demand evidence for AI purchase planning.
 *
 * This module intentionally does not calculate expected orders, uplift
 * percentages, or fixed holiday factors. It only supplies the AI with real
 * accepted-order history and the calendar/event labels attached to each day
 * so the model can compare upcoming dates with similar past dates itself.
 */
export type DailyOrderObservation = {
  date: string;
  acceptedOrders: number;
};

export type DemandEventMark = {
  date: string;
  name: string;
};

export type DemandHistoryDay = {
  date: string;
  weekday: string;
  acceptedOrders: number;
  events: string[];
};

export type DemandUpcomingDay = {
  date: string;
  weekday: string;
  events: string[];
};

export type DemandEvidence = {
  today: string;
  dataAvailable: boolean;
  historyDays: number;
  historyStart: string | null;
  historyEnd: string | null;
  dailyHistory: DemandHistoryDay[];
  upcomingDays: DemandUpcomingDay[];
  eventsInPlan: string[];
  eventDayCount: number;
};

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const MAX_HISTORY_DAYS = 365;

function parseDate(date: string) {
  return new Date(`${date}T00:00:00.000Z`);
}

function isValidDate(date: unknown): date is string {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date))
    return false;
  return !Number.isNaN(parseDate(date).getTime());
}

function weekdayOf(date: string) {
  return WEEKDAYS[parseDate(date).getUTCDay()];
}

function datesBetween(startDate: string, endDate: string) {
  const dates: string[] = [];
  for (
    let current = startDate;
    current <= endDate;
    current = addMalaysiaDays(current, 1)
  ) {
    dates.push(current);
  }
  return dates;
}

function normalizeEventName(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function buildDemandEvidence({
  today,
  days,
  startDate = today,
  dailyOrders = [],
  events = [],
}: {
  today: string;
  days: number;
  startDate?: string;
  dailyOrders?: DailyOrderObservation[];
  events?: DemandEventMark[];
}): DemandEvidence {
  const planningDaysCount = Math.max(1, Math.trunc(days));
  const planStart = startDate;
  const planEnd = addMalaysiaDays(planStart, planningDaysCount - 1);
  const cleanObservations = dailyOrders.filter(
    (entry) =>
      isValidDate(entry.date) &&
      entry.date <= today &&
      Number.isFinite(entry.acceptedOrders),
  );
  const earliestObservation = cleanObservations.reduce(
    (earliest, entry) =>
      earliest === null || entry.date < earliest ? entry.date : earliest,
    null as string | null,
  );
  const boundedHistoryStart = addMalaysiaDays(today, -(MAX_HISTORY_DAYS - 1));
  const historyStart =
    earliestObservation && earliestObservation > boundedHistoryStart
      ? earliestObservation
      : earliestObservation
        ? boundedHistoryStart
        : null;
  const historyEnd = historyStart ? today : null;
  const historyDates =
    historyStart && historyEnd ? datesBetween(historyStart, historyEnd) : [];

  const ordersByDate = new Map<string, number>();
  for (const entry of cleanObservations) {
    if (!historyStart || entry.date < historyStart) continue;
    ordersByDate.set(
      entry.date,
      (ordersByDate.get(entry.date) ?? 0) + Math.max(0, entry.acceptedOrders),
    );
  }

  const calendarStart = historyStart ?? today;
  const eventNameByDate = new Map<string, Map<string, string>>();
  const addEvent = (date: string, name: string) => {
    if (!isValidDate(date) || date < calendarStart || date > planEnd) return;
    const key = normalizeEventName(name);
    if (!key) return;
    const names = eventNameByDate.get(date) ?? new Map<string, string>();
    if (names.has(key)) return;
    names.set(key, name.trim());
    eventNameByDate.set(date, names);
  };
  for (const holiday of getMalaysiaHolidays(calendarStart, planEnd)) {
    addEvent(holiday.date, holiday.name);
  }
  for (const event of events) {
    if (isValidDate(event.date)) addEvent(event.date, event.name);
  }
  const eventsOnDate = (date: string) =>
    Array.from(eventNameByDate.get(date)?.values() ?? []);

  const dailyHistory: DemandHistoryDay[] = historyDates.map((date) => ({
    date,
    weekday: weekdayOf(date),
    acceptedOrders: ordersByDate.get(date) ?? 0,
    events: eventsOnDate(date),
  }));

  const upcomingDays: DemandUpcomingDay[] = datesBetween(
    planStart,
    planEnd,
  ).map((date) => ({
    date,
    weekday: weekdayOf(date),
    events: eventsOnDate(date),
  }));

  const eventsInPlan = Array.from(
    new Set(upcomingDays.flatMap((day) => day.events)),
  );
  const eventDayCount = upcomingDays.filter(
    (day) => day.events.length > 0,
  ).length;
  const historyDays = historyDates.length;
  const dataAvailable = historyStart !== null && historyDays >= 7;

  return {
    today,
    dataAvailable,
    historyDays,
    historyStart,
    historyEnd,
    dailyHistory,
    upcomingDays,
    eventsInPlan,
    eventDayCount,
  };
}
