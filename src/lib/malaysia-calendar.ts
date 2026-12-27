/**
 * Malaysian public-holiday calendar used by AI demand planning.
 * National dates follow the federal gazette schedule; state entries are
 * included as demand hints because the business state is not stored yet.
 * Update the curated year entries when a new official schedule is gazetted.
 */
export type HolidayScope = "national" | "state";

export type MalaysiaHoliday = {
  date: string;
  name: string;
  scope: HolidayScope;
  states?: string;
};

export type MalaysiaCalendarDay = {
  date: string;
  weekday: string;
  isWeekend: boolean;
  isHoliday: boolean;
  holidays: { name: string; scope: HolidayScope }[];
};

export type MalaysiaCalendarHolidayWindow = MalaysiaHoliday & {
  weekday: string;
  daysFromStart: number;
  inPlanningPeriod: boolean;
};

export type MalaysiaCalendarContext = {
  country: "Malaysia";
  timezone: "Asia/Kuala_Lumpur";
  today: string;
  planningPeriod: {
    startDate: string;
    endDate: string;
    days: number;
  };
  planningDays: MalaysiaCalendarDay[];
  historyDays: MalaysiaCalendarDay[];
  holidaysInPeriod: MalaysiaHoliday[];
  nearbyHolidays: MalaysiaCalendarHolidayWindow[];
  weekendDays: number;
  holidayDays: number;
  nationalHolidayDays: number;
  stateHolidayDays: number;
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

const CURATED_YEARS = new Set(["2026", "2027"]);

const CURATED_HOLIDAYS: MalaysiaHoliday[] = [
  // 2026 federal and major state holidays (BKPP / JPM schedule).
  {
    date: "2026-01-01",
    name: "New Year's Day",
    scope: "state",
    states: "Most states except Johor, Kedah, Kelantan, Perlis and Terengganu",
  },
  {
    date: "2026-01-14",
    name: "Birthday of the Yang di-Pertuan Besar of Negeri Sembilan",
    scope: "state",
    states: "Negeri Sembilan",
  },
  {
    date: "2026-01-17",
    name: "Isra and Mi'raj",
    scope: "state",
    states: "Kedah, Negeri Sembilan, Perlis and Terengganu",
  },
  {
    date: "2026-02-01",
    name: "Federal Territory Day",
    scope: "state",
    states: "Kuala Lumpur, Labuan and Putrajaya",
  },
  {
    date: "2026-02-01",
    name: "Thaipusam",
    scope: "state",
    states:
      "Johor, Kedah, Negeri Sembilan, Penang, Perak, Selangor, Kuala Lumpur and Putrajaya",
  },
  {
    date: "2026-02-02",
    name: "Thaipusam / Federal Territory replacement holiday",
    scope: "state",
    states:
      "Johor, Negeri Sembilan, Penang, Perak, Selangor, Kuala Lumpur, Labuan and Putrajaya",
  },
  {
    date: "2026-02-17",
    name: "Chinese New Year",
    scope: "national",
  },
  {
    date: "2026-02-18",
    name: "Chinese New Year (Second Day)",
    scope: "national",
  },
  {
    date: "2026-02-19",
    name: "Awal Ramadan",
    scope: "state",
    states: "Johor, Kedah and Melaka",
  },
  {
    date: "2026-02-20",
    name: "Independence Declaration Day",
    scope: "state",
    states: "Melaka",
  },
  {
    date: "2026-03-04",
    name: "Sultan of Terengganu's Birthday",
    scope: "state",
    states: "Terengganu",
  },
  {
    date: "2026-03-07",
    name: "Nuzul Al-Quran",
    scope: "state",
    states:
      "Most states except Johor, Kedah, Melaka, Negeri Sembilan, Sabah and Sarawak",
  },
  {
    date: "2026-03-20",
    name: "Additional Hari Raya Aidilfitri Holiday",
    scope: "national",
  },
  {
    date: "2026-03-21",
    name: "Hari Raya Aidilfitri",
    scope: "national",
  },
  {
    date: "2026-03-22",
    name: "Hari Raya Aidilfitri (Second Day)",
    scope: "national",
  },
  {
    date: "2026-03-23",
    name: "Hari Raya Aidilfitri replacement holiday",
    scope: "state",
    states: "Most states except Kedah and Melaka",
  },
  {
    date: "2026-03-23",
    name: "Sultan of Johor's Birthday",
    scope: "state",
    states: "Johor",
  },
  {
    date: "2026-03-23",
    name: "Hari Raya Aidilfitri (Third Day)",
    scope: "state",
    states: "Melaka",
  },
  {
    date: "2026-03-30",
    name: "Sabah Governor's Birthday",
    scope: "state",
    states: "Sabah",
  },
  {
    date: "2026-04-03",
    name: "Good Friday",
    scope: "state",
    states: "Sabah and Sarawak",
  },
  {
    date: "2026-04-26",
    name: "Sultan of Terengganu's Birthday",
    scope: "state",
    states: "Terengganu",
  },
  {
    date: "2026-05-01",
    name: "Labour Day",
    scope: "national",
  },
  {
    date: "2026-05-17",
    name: "Raja of Perlis's Birthday",
    scope: "state",
    states: "Perlis",
  },
  {
    date: "2026-05-22",
    name: "Hari Hol of Pahang",
    scope: "state",
    states: "Pahang",
  },
  {
    date: "2026-05-26",
    name: "Arafah Day",
    scope: "state",
    states: "Kelantan and Terengganu",
  },
  {
    date: "2026-05-27",
    name: "Hari Raya Aidiladha (Qurban)",
    scope: "national",
  },
  {
    date: "2026-05-28",
    name: "Hari Raya Aidiladha (Second Day)",
    scope: "state",
    states: "Kedah, Kelantan, Perlis and Terengganu",
  },
  {
    date: "2026-05-30",
    name: "Tadau Kaamatan (Harvest Festival)",
    scope: "state",
    states: "Sabah and Labuan",
  },
  {
    date: "2026-05-31",
    name: "Tadau Kaamatan (Harvest Festival)",
    scope: "state",
    states: "Sabah and Labuan",
  },
  {
    date: "2026-05-31",
    name: "Wesak Day",
    scope: "national",
  },
  {
    date: "2026-06-01",
    name: "Yang di-Pertuan Agong's Birthday",
    scope: "national",
  },
  {
    date: "2026-06-02",
    name: "Wesak replacement holiday",
    scope: "state",
    states: "Most states except Kedah, Kelantan, Sarawak and Terengganu",
  },
  {
    date: "2026-06-01",
    name: "Gawai Dayak",
    scope: "state",
    states: "Sarawak",
  },
  {
    date: "2026-06-02",
    name: "Gawai Dayak (Second Day)",
    scope: "state",
    states: "Sarawak",
  },
  {
    date: "2026-06-17",
    name: "Awal Muharram (Maal Hijrah)",
    scope: "national",
  },
  {
    date: "2026-07-07",
    name: "George Town World Heritage City Day",
    scope: "state",
    states: "Penang",
  },
  {
    date: "2026-07-11",
    name: "Penang Governor's Birthday",
    scope: "state",
    states: "Penang",
  },
  {
    date: "2026-08-25",
    name: "Maulidur Rasul (Prophet Muhammad's Birthday)",
    scope: "national",
  },
  {
    date: "2026-08-31",
    name: "National Day (Merdeka)",
    scope: "national",
  },
  {
    date: "2026-09-16",
    name: "Malaysia Day",
    scope: "national",
  },
  {
    date: "2026-11-08",
    name: "Deepavali",
    scope: "national",
  },
  {
    date: "2026-12-25",
    name: "Christmas Day",
    scope: "national",
  },

  // 2027 federal and major state holidays (BKPP / JPM schedule).
  {
    date: "2027-01-01",
    name: "New Year's Day",
    scope: "state",
    states: "Most states except Johor, Kedah, Kelantan, Perlis and Terengganu",
  },
  {
    date: "2027-01-06",
    name: "Isra and Mi'raj",
    scope: "state",
    states: "Kedah, Negeri Sembilan, Perlis and Terengganu",
  },
  {
    date: "2027-01-14",
    name: "Birthday of the Yang di-Pertuan Besar of Negeri Sembilan",
    scope: "state",
    states: "Negeri Sembilan",
  },
  {
    date: "2027-01-22",
    name: "Thaipusam",
    scope: "state",
    states:
      "Johor, Negeri Sembilan, Penang, Perak, Selangor, Kuala Lumpur and Putrajaya",
  },
  {
    date: "2027-02-01",
    name: "Federal Territory Day",
    scope: "state",
    states: "Kuala Lumpur, Labuan and Putrajaya",
  },
  {
    date: "2027-02-06",
    name: "Chinese New Year",
    scope: "national",
  },
  {
    date: "2027-02-07",
    name: "Chinese New Year (Second Day)",
    scope: "national",
  },
  {
    date: "2027-02-08",
    name: "Chinese New Year replacement holiday",
    scope: "state",
    states: "Most states",
  },
  {
    date: "2027-02-24",
    name: "Nuzul Al-Quran",
    scope: "state",
    states:
      "Kelantan, Pahang, Penang, Perak, Perlis, Selangor, Terengganu, Kuala Lumpur, Labuan and Putrajaya",
  },
  {
    date: "2027-03-04",
    name: "Anniversary of the Installation of the Sultan of Terengganu",
    scope: "state",
    states: "Terengganu",
  },
  {
    date: "2027-03-10",
    name: "Hari Raya Aidilfitri",
    scope: "national",
  },
  {
    date: "2027-03-11",
    name: "Hari Raya Aidilfitri (Second Day)",
    scope: "national",
  },
  {
    date: "2027-03-12",
    name: "Hari Raya Aidilfitri (Third Day)",
    scope: "state",
    states: "Melaka",
  },
  {
    date: "2027-03-23",
    name: "Sultan of Johor's Birthday",
    scope: "state",
    states: "Johor",
  },
  {
    date: "2027-03-26",
    name: "Good Friday",
    scope: "state",
    states: "Sabah and Sarawak",
  },
  {
    date: "2027-04-26",
    name: "Sultan of Terengganu's Birthday",
    scope: "state",
    states: "Terengganu",
  },
  {
    date: "2027-05-01",
    name: "Labour Day",
    scope: "national",
  },
  {
    date: "2027-05-16",
    name: "Arafah Day",
    scope: "state",
    states: "Kelantan and Terengganu",
  },
  {
    date: "2027-05-17",
    name: "Hari Raya Aidiladha (Qurban)",
    scope: "national",
  },
  {
    date: "2027-05-18",
    name: "Hari Raya Aidiladha (Second Day)",
    scope: "state",
    states: "Kedah, Kelantan, Perlis and Terengganu",
  },
  {
    date: "2027-05-30",
    name: "Tadau Kaamatan (Harvest Festival)",
    scope: "state",
    states: "Sabah and Labuan",
  },
  {
    date: "2027-05-31",
    name: "Tadau Kaamatan (Harvest Festival)",
    scope: "state",
    states: "Sabah and Labuan",
  },
  {
    date: "2027-05-20",
    name: "Wesak Day",
    scope: "national",
  },
  {
    date: "2027-06-01",
    name: "Gawai Dayak",
    scope: "state",
    states: "Sarawak",
  },
  {
    date: "2027-06-02",
    name: "Gawai Dayak (Second Day)",
    scope: "state",
    states: "Sarawak",
  },
  {
    date: "2027-06-06",
    name: "Awal Muharram (Maal Hijrah)",
    scope: "national",
  },
  {
    date: "2027-06-07",
    name: "Yang di-Pertuan Agong's Birthday",
    scope: "national",
  },
  {
    date: "2027-06-08",
    name: "Awal Muharram replacement holiday",
    scope: "state",
    states: "Most states",
  },
  {
    date: "2027-08-15",
    name: "Maulidur Rasul (Prophet Muhammad's Birthday)",
    scope: "national",
  },
  {
    date: "2027-08-16",
    name: "Maulidur Rasul replacement holiday",
    scope: "state",
    states: "Most states",
  },
  {
    date: "2027-08-31",
    name: "National Day (Merdeka)",
    scope: "national",
  },
  {
    date: "2027-09-16",
    name: "Malaysia Day",
    scope: "national",
  },
  {
    date: "2027-10-28",
    name: "Deepavali",
    scope: "national",
  },
  {
    date: "2027-12-25",
    name: "Christmas Day",
    scope: "national",
  },
];

function parseDate(date: string) {
  return new Date(`${date}T00:00:00.000Z`);
}

function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function addMalaysiaDays(date: string, days: number) {
  const next = parseDate(date);
  next.setUTCDate(next.getUTCDate() + days);
  return isoDate(next);
}

function differenceInDays(from: string, to: string) {
  return Math.round(
    (parseDate(to).getTime() - parseDate(from).getTime()) / 86_400_000,
  );
}

function weekdayOf(date: string) {
  return WEEKDAYS[parseDate(date).getUTCDay()];
}

function isWeekendDate(date: string) {
  const day = parseDate(date).getUTCDay();
  return day === 0 || day === 6;
}

function dateRange(startDate: string, endDate: string) {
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

function fixedHolidaysForYear(year: number): MalaysiaHoliday[] {
  return [
    {
      date: `${year}-01-01`,
      name: "New Year's Day",
      scope: "state",
      states:
        "Most states except Johor, Kedah, Kelantan, Perlis and Terengganu",
    },
    { date: `${year}-05-01`, name: "Labour Day", scope: "national" },
    {
      date: `${year}-08-31`,
      name: "National Day (Merdeka)",
      scope: "national",
    },
    { date: `${year}-09-16`, name: "Malaysia Day", scope: "national" },
    { date: `${year}-12-25`, name: "Christmas Day", scope: "national" },
  ];
}

/**
 * Returns the current calendar date in Malaysia (UTC+8), regardless of the
 * server or browser timezone.
 */
export function malaysiaToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const value = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

/** Returns the Malaysia calendar date for an ISO timestamp. */
export function malaysiaDateOf(timestamp: string | Date) {
  const date = typeof timestamp === "string" ? new Date(timestamp) : timestamp;
  if (Number.isNaN(date.getTime())) return "";
  return malaysiaToday(date);
}

export function getMalaysiaHolidays(startDate: string, endDate: string) {
  const startYear = Number(startDate.slice(0, 4));
  const endYear = Number(endDate.slice(0, 4));
  if (!Number.isFinite(startYear) || !Number.isFinite(endYear))
    return [] as MalaysiaHoliday[];
  const seen = new Set<string>();
  const holidays: MalaysiaHoliday[] = [];
  for (let year = startYear; year <= endYear; year += 1) {
    const yearKey = String(year);
    const entries = CURATED_YEARS.has(yearKey)
      ? CURATED_HOLIDAYS.filter((holiday) =>
          holiday.date.startsWith(`${yearKey}-`),
        )
      : fixedHolidaysForYear(year);
    for (const holiday of entries) {
      if (holiday.date < startDate || holiday.date > endDate) continue;
      const key = `${holiday.date}|${holiday.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      holidays.push(holiday);
    }
  }
  return holidays.sort(
    (left, right) =>
      left.date.localeCompare(right.date) ||
      left.name.localeCompare(right.name),
  );
}

export function formatMalaysiaCalendarDate(
  date: string,
  style: "short" | "day-month" = "short",
) {
  return new Intl.DateTimeFormat("en-MY", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    ...(style === "short" ? { year: "numeric" } : {}),
  }).format(parseDate(date));
}

export function buildMalaysiaCalendarContext({
  days,
  startDate,
  today = malaysiaToday(),
}: {
  days: number;
  startDate?: string;
  today?: string;
}): MalaysiaCalendarContext {
  const planningDaysCount = Math.max(1, Math.trunc(days));
  const start = startDate ?? today;
  const end = addMalaysiaDays(start, planningDaysCount - 1);
  const historyStart = addMalaysiaDays(today, -29);
  const historyEnd = today;
  const nearbyStart = addMalaysiaDays(start, -3);
  const nearbyEnd = addMalaysiaDays(end, 3);

  const relevantHolidays = getMalaysiaHolidays(historyStart, nearbyEnd);
  const holidaysByDate = new Map<string, MalaysiaHoliday[]>();
  for (const holiday of relevantHolidays) {
    const entries = holidaysByDate.get(holiday.date) ?? [];
    entries.push(holiday);
    holidaysByDate.set(holiday.date, entries);
  }

  const dayInfo = (date: string): MalaysiaCalendarDay => {
    const holidays = holidaysByDate.get(date) ?? [];
    return {
      date,
      weekday: weekdayOf(date),
      isWeekend: isWeekendDate(date),
      isHoliday: holidays.length > 0,
      holidays: holidays.map(({ name, scope }) => ({ name, scope })),
    };
  };

  const planningDays = dateRange(start, end).map(dayInfo);
  const historyDays = dateRange(historyStart, historyEnd).map(dayInfo);
  const holidaysInPeriod = getMalaysiaHolidays(start, end);
  const nearbyHolidays = getMalaysiaHolidays(nearbyStart, nearbyEnd).map(
    (holiday) => ({
      ...holiday,
      weekday: weekdayOf(holiday.date),
      daysFromStart: differenceInDays(start, holiday.date),
      inPlanningPeriod: holiday.date >= start && holiday.date <= end,
    }),
  );
  const nationalDates = new Set(
    holidaysInPeriod
      .filter((holiday) => holiday.scope === "national")
      .map((holiday) => holiday.date),
  );
  const stateDates = new Set(
    holidaysInPeriod
      .filter((holiday) => holiday.scope === "state")
      .map((holiday) => holiday.date),
  );
  const holidayDates = new Set(holidaysInPeriod.map((holiday) => holiday.date));

  return {
    country: "Malaysia",
    timezone: "Asia/Kuala_Lumpur",
    today,
    planningPeriod: {
      startDate: start,
      endDate: end,
      days: planningDaysCount,
    },
    planningDays,
    historyDays,
    holidaysInPeriod,
    nearbyHolidays,
    weekendDays: planningDays.filter((day) => day.isWeekend).length,
    holidayDays: holidayDates.size,
    nationalHolidayDays: nationalDates.size,
    stateHolidayDays: stateDates.size,
  };
}
