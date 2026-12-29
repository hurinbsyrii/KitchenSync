import {
  addMalaysiaDays,
  getMalaysiaHolidays,
  type MalaysiaHoliday,
} from "./malaysia-calendar";

/**
 * Transparent holiday-demand guide for AI purchase planning.
 * The percentages are starting planning assumptions (not measured history):
 * major festivals get the largest uplift, ordinary public holidays a small
 * one, and state-only holidays a lighter effect because the business state
 * is not stored yet. The holiday effect is measured against a normal
 * non-holiday week, never against the last 7 days, because recent actual
 * orders may already include a bigger past festival (for example Christmas)
 * and must not make an ordinary or New Year week look like a demand drop.
 * Recent order trend and actual usage still decide the final AI quantity.
 */
export type FestiveDemandDay = {
  date: string;
  factor: number;
  extraPercent: number;
  reason: string;
  isFestive: boolean;
};

export type FestiveDemandGuidance = {
  planningDays: FestiveDemandDay[];
  majorFestivals: string[];
  festiveDayCount: number;
  planningAverageFactor: number;
  recent7AverageFactor: number;
  recent30AverageFactor: number;
  suggestedMultiplier: number;
  suggestedChangePercent: number;
  summary: string;
};

type HolidayImpact = {
  factor: number;
  festival?: string;
  major: boolean;
  eveFactor?: number;
  afterFactor?: number;
};

const MAJOR_FESTIVALS: { match: string; label: string }[] = [
  { match: "chinese new year", label: "Chinese New Year" },
  { match: "hari raya aidilfitri", label: "Hari Raya Aidilfitri" },
  { match: "hari raya aidiladha", label: "Hari Raya Aidiladha" },
  { match: "deepavali", label: "Deepavali" },
  { match: "christmas day", label: "Christmas" },
  { match: "wesak day", label: "Wesak Day" },
  { match: "maulidur rasul", label: "Maulidur Rasul" },
  { match: "awal muharram", label: "Awal Muharram" },
  { match: "thaipusam", label: "Thaipusam" },
  { match: "gawai dayak", label: "Gawai Dayak" },
  { match: "tadau kaamatan", label: "Tadau Kaamatan" },
];

const NORMAL_DAY_FACTOR = 1;
const CHANGE_VISIBLE_PERCENT = 0.5;

function round(value: number, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function holidayImpact(holiday: MalaysiaHoliday): HolidayImpact {
  const name = holiday.name.toLowerCase();
  const major = MAJOR_FESTIVALS.find((festival) =>
    name.includes(festival.match),
  );
  if (major) {
    return holiday.scope === "national"
      ? {
          factor: 1.3,
          festival: major.label,
          major: true,
          eveFactor: 1.15,
          afterFactor: 1.1,
        }
      : {
          factor: 1.2,
          festival: major.label,
          major: true,
          eveFactor: 1.1,
          afterFactor: 1.05,
        };
  }
  if (name.includes("new year")) {
    return { factor: 1.1, major: false };
  }
  return holiday.scope === "national"
    ? { factor: 1.1, major: false }
    : { factor: 1.06, major: false };
}

type DayImpact = {
  factor: number;
  reason: string;
};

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

function collectImpacts(startDate: string, endDate: string) {
  const impacts = new Map<string, DayImpact>();
  const apply = (date: string, factor: number, reason: string) => {
    const existing = impacts.get(date);
    if (!existing || factor > existing.factor) {
      impacts.set(date, { factor, reason });
      return;
    }
    if (factor === existing.factor && !existing.reason.includes(reason)) {
      existing.reason = `${existing.reason} / ${reason}`;
    }
  };

  // Fetch one extra day on each side so eve/day-after effects cross the edges.
  const holidays = getMalaysiaHolidays(
    addMalaysiaDays(startDate, -1),
    addMalaysiaDays(endDate, 1),
  );
  for (const holiday of holidays) {
    const impact = holidayImpact(holiday);
    const label = impact.festival ?? holiday.name;
    apply(holiday.date, impact.factor, label);
    if (!impact.major) continue;
    if (impact.eveFactor)
      apply(
        addMalaysiaDays(holiday.date, -1),
        impact.eveFactor,
        `Before ${label}`,
      );
    if (impact.afterFactor)
      apply(
        addMalaysiaDays(holiday.date, 1),
        impact.afterFactor,
        `After ${label}`,
      );
  }
  return impacts;
}

function averageRangeFactor(
  impacts: Map<string, DayImpact>,
  startDate: string,
  endDate: string,
) {
  const dates = datesBetween(startDate, endDate);
  if (dates.length === 0) return NORMAL_DAY_FACTOR;
  const total = dates.reduce(
    (sum, date) => sum + (impacts.get(date)?.factor ?? NORMAL_DAY_FACTOR),
    0,
  );
  return total / dates.length;
}

export function buildFestiveDemandGuidance({
  today,
  days,
  startDate = today,
}: {
  today: string;
  days: number;
  startDate?: string;
}): FestiveDemandGuidance {
  const planningDaysCount = Math.max(1, Math.trunc(days));
  const planStart = startDate;
  const planEnd = addMalaysiaDays(planStart, planningDaysCount - 1);
  const recent7Start = addMalaysiaDays(today, -6);
  const recent30Start = addMalaysiaDays(today, -29);
  const latestDate = planEnd > today ? planEnd : today;
  const impacts = collectImpacts(recent30Start, latestDate);

  const planningDays: FestiveDemandDay[] = datesBetween(planStart, planEnd).map(
    (date) => {
      const impact = impacts.get(date);
      const factor = impact?.factor ?? NORMAL_DAY_FACTOR;
      return {
        date,
        factor,
        extraPercent: round((factor - 1) * 100, 1),
        reason: impact?.reason ?? "Normal day",
        isFestive: factor > NORMAL_DAY_FACTOR,
      };
    },
  );

  const majorFestivals = Array.from(
    new Set(
      getMalaysiaHolidays(planStart, planEnd).flatMap((holiday) => {
        const impact = holidayImpact(holiday);
        return impact.major && impact.festival ? [impact.festival] : [];
      }),
    ),
  );

  const planningAverageFactor = round(
    planningDays.reduce((sum, day) => sum + day.factor, 0) /
      planningDays.length,
  );
  const recent7AverageFactor = round(
    averageRangeFactor(impacts, recent7Start, today),
  );
  const recent30AverageFactor = round(
    averageRangeFactor(impacts, recent30Start, today),
  );
  // Compare the planning window with a normal non-holiday week (factor 1),
  // not with the last 7 days. Recent days can already contain a larger
  // festival, and using them as the baseline would wrongly tell staff to
  // buy less right after a busy holiday week.
  const suggestedMultiplier = round(planningAverageFactor / NORMAL_DAY_FACTOR);
  const suggestedChangePercent = round((suggestedMultiplier - 1) * 100, 1);
  const festiveDayCount = planningDays.filter((day) => day.isFestive).length;

  const festivalNote =
    majorFestivals.length > 0
      ? `${majorFestivals.join(", ")} ${
          majorFestivals.length === 1 ? "falls" : "fall"
        } in this ${planningDaysCount}-day plan.`
      : festiveDayCount > 0
        ? `Public holidays fall in this ${planningDaysCount}-day plan.`
        : `No major festival falls in this ${planningDaysCount}-day plan.`;
  const adjustmentNote =
    suggestedChangePercent >= CHANGE_VISIBLE_PERCENT
      ? `Compared with a normal week, plan for about ${suggestedChangePercent}% more demand for the holiday effect.`
      : suggestedChangePercent <= -CHANGE_VISIBLE_PERCENT
        ? `Compared with a normal week, plan for about ${Math.abs(
            suggestedChangePercent,
          )}% less demand for the holiday effect.`
        : "The holiday effect is about the same as a normal week.";

  return {
    planningDays,
    majorFestivals,
    festiveDayCount,
    planningAverageFactor,
    recent7AverageFactor,
    recent30AverageFactor,
    suggestedMultiplier,
    suggestedChangePercent,
    summary: `${festivalNote} ${adjustmentNote}`,
  };
}
