export type AdminPeakSeries = {
  labels: string[];
  counts: number[];
  peakLabel: string;
  peakCount: number;
  totalEvents: number;
};

export const HOUR_SLOTS = [8, 10, 12, 14, 16, 18, 20, 22];
export const HOUR_LABELS = [
  "8 AM",
  "10 AM",
  "12 PM",
  "2 PM",
  "4 PM",
  "6 PM",
  "8 PM",
  "10 PM",
];
const DAY_MS = 86_400_000;

export function getKlParts(iso: string) {
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kuala_Lumpur",
    weekday: "short",
    hour: "2-digit",
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const hourNum = Number(get("hour")) % 24;
  const dayKey = `${get("year")}-${get("month")}-${get("day")}`;
  const weekdayMap: Record<string, number> = {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  };
  return {
    hour: hourNum,
    dayIdx: weekdayMap[get("weekday")] ?? 0,
    dayKey,
  };
}

export function bucketHour(hour: number) {
  let best = 0;
  let diff = Infinity;
  for (let i = 0; i < HOUR_SLOTS.length; i++) {
    const d = Math.abs(hour - HOUR_SLOTS[i]);
    if (d < diff) {
      diff = d;
      best = i;
    }
  }
  return best;
}

function buildPeakSeries(counts: number[], days = 1): AdminPeakSeries {
  // Always round daily averages up to whole events (e.g. 11.1 -> 12).
  const perDay = (value: number) => Math.ceil(value / days);
  const highest = Math.max(...counts);
  return {
    labels: HOUR_LABELS,
    counts: counts.map(perDay),
    peakLabel: highest > 0 ? HOUR_LABELS[counts.indexOf(highest)] : "-",
    peakCount: perDay(highest),
    totalEvents: perDay(counts.reduce((sum, value) => sum + value, 0)),
  };
}

/** Days are Malaysia calendar days. The average covers today and the six before. */
export function peakHours(timestamps: string[], now = Date.now()) {
  const empty = () => HOUR_SLOTS.map(() => 0);
  const today = empty();
  const weekend = empty();
  const week = empty();
  const recentDays = Array.from(
    { length: 7 },
    (_, index) =>
      getKlParts(new Date(now - index * DAY_MS).toISOString()).dayKey,
  );
  for (const timestamp of timestamps) {
    const { hour, dayIdx, dayKey } = getKlParts(timestamp);
    const slot = bucketHour(hour);
    if (dayKey === recentDays[0]) today[slot]++;
    if (dayIdx >= 5) weekend[slot]++;
    if (recentDays.includes(dayKey)) week[slot]++;
  }
  return {
    today: buildPeakSeries(today),
    weekend: buildPeakSeries(weekend),
    avg: buildPeakSeries(week, recentDays.length),
  };
}

export type AdminActivityKind = "order" | "receipt" | "stock";

export type AdminActivityEvent = {
  timestamp: string;
  kind: AdminActivityKind;
};

export type AdminPeakBreakdownRow = {
  label: string;
  orders: number;
  receipts: number;
  stock: number;
  total: number;
};

export type AdminPeakBreakdown = {
  rows: AdminPeakBreakdownRow[];
  quietestLabel: string;
  quietestCount: number;
  busiestLabel: string;
  busiestCount: number;
};

export function peakBreakdown(
  events: AdminActivityEvent[],
  now = Date.now(),
): Record<"today" | "weekend" | "avg", AdminPeakBreakdown> {
  const emptyBuckets = () =>
    HOUR_SLOTS.map(() => ({ orders: 0, receipts: 0, stock: 0 }));
  const today = emptyBuckets();
  const weekend = emptyBuckets();
  const week = emptyBuckets();
  const recentDays = Array.from(
    { length: 7 },
    (_, index) =>
      getKlParts(new Date(now - index * DAY_MS).toISOString()).dayKey,
  );

  for (const ev of events) {
    const { hour, dayIdx, dayKey } = getKlParts(ev.timestamp);
    const slot = bucketHour(hour);
    const add = (bucket: {
      orders: number;
      receipts: number;
      stock: number;
    }) => {
      if (ev.kind === "order") bucket.orders += 1;
      else if (ev.kind === "receipt") bucket.receipts += 1;
      else bucket.stock += 1;
    };
    if (dayKey === recentDays[0]) add(today[slot]);
    if (dayIdx >= 5) add(weekend[slot]);
    if (recentDays.includes(dayKey)) add(week[slot]);
  }

  const finalize = (
    buckets: { orders: number; receipts: number; stock: number }[],
    days = 1,
  ): AdminPeakBreakdown => {
    const ceilDiv = (n: number) => Math.ceil(n / days);
    const rows: AdminPeakBreakdownRow[] = buckets.map((b, i) => {
      const orders = ceilDiv(b.orders);
      const receipts = ceilDiv(b.receipts);
      const stock = ceilDiv(b.stock);
      return {
        label: HOUR_LABELS[i],
        orders,
        receipts,
        stock,
        total: orders + receipts + stock,
      };
    });
    let quietest = rows[0];
    let busiest = rows[0];
    for (const r of rows) {
      if (r.total < quietest.total) quietest = r;
      if (r.total > busiest.total) busiest = r;
    }
    return {
      rows,
      quietestLabel: quietest.label,
      quietestCount: quietest.total,
      busiestLabel: busiest.label,
      busiestCount: busiest.total,
    };
  };

  return {
    today: finalize(today),
    weekend: finalize(weekend),
    avg: finalize(week, recentDays.length),
  };
}

/** Count people once, however many companies they belong to. */
export function countPeople(
  memberships: { user_id: string; role: string; active: boolean }[],
  telegramUserIds: string[],
) {
  const members = new Set(memberships.map((m) => m.user_id));
  const owners = new Set(
    memberships.filter((m) => m.role === "owner").map((m) => m.user_id),
  );
  const customers = new Set(telegramUserIds.filter((id) => !members.has(id)));
  const active = new Set([
    ...memberships.filter((m) => m.active).map((m) => m.user_id),
    ...customers,
  ]);
  const totalUsers = members.size + customers.size;
  return {
    totalUsers,
    activeUsers: active.size,
    disabledUsers: totalUsers - active.size,
    owners: owners.size,
    staff: members.size - owners.size,
    customers: customers.size,
  };
}
