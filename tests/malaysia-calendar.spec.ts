import { expect, test } from "@playwright/test";
import {
  buildMalaysiaCalendarContext,
  malaysiaToday,
} from "../src/lib/malaysia-calendar";

test("resolves the Malaysia calendar date in UTC+8", () => {
  expect(malaysiaToday(new Date("2026-12-27T04:00:00Z"))).toBe("2026-12-27");
  expect(malaysiaToday(new Date("2026-12-27T16:30:00Z"))).toBe("2026-12-28");
});

test("flags New Year's Day in a 7-day window starting 27 Dec 2026", () => {
  const calendar = buildMalaysiaCalendarContext({
    days: 7,
    today: "2026-12-27",
    startDate: "2026-12-27",
  });

  expect(calendar.planningPeriod).toEqual({
    startDate: "2026-12-27",
    endDate: "2027-01-02",
    days: 7,
  });
  expect(calendar.weekendDays).toBe(2);
  expect(calendar.holidayDays).toBe(1);
  expect(calendar.stateHolidayDays).toBe(1);
  expect(calendar.nationalHolidayDays).toBe(0);
  expect(calendar.holidaysInPeriod).toEqual([
    {
      date: "2027-01-01",
      name: "New Year's Day",
      scope: "state",
      states:
        "Most states except Johor, Kedah, Kelantan, Perlis and Terengganu",
    },
  ]);

  const newYear = calendar.planningDays.find(
    (day) => day.date === "2027-01-01",
  );
  expect(newYear).toMatchObject({
    weekday: "Friday",
    isWeekend: false,
    isHoliday: true,
  });
  const christmas = calendar.historyDays.find(
    (day) => day.date === "2026-12-25",
  );
  expect(christmas).toMatchObject({ isHoliday: true });
});

test("includes state holidays and weekends across 14 and 30-day windows", () => {
  const fourteen = buildMalaysiaCalendarContext({
    days: 14,
    today: "2026-12-27",
    startDate: "2026-12-27",
  });
  expect(fourteen.planningPeriod.endDate).toBe("2027-01-09");
  expect(fourteen.weekendDays).toBe(4);
  expect(fourteen.holidaysInPeriod.map((holiday) => holiday.date)).toEqual([
    "2027-01-01",
    "2027-01-06",
  ]);

  const thirty = buildMalaysiaCalendarContext({
    days: 30,
    today: "2026-12-27",
    startDate: "2026-12-27",
  });
  expect(thirty.planningPeriod.endDate).toBe("2027-01-25");
  expect(thirty.holidaysInPeriod.map((holiday) => holiday.name)).toEqual([
    "New Year's Day",
    "Isra and Mi'raj",
    "Birthday of the Yang di-Pertuan Besar of Negeri Sembilan",
    "Thaipusam",
  ]);
  expect(thirty.nationalHolidayDays).toBe(0);
  expect(thirty.stateHolidayDays).toBe(4);
});

test("marks national and replacement days around Chinese New Year 2027", () => {
  const calendar = buildMalaysiaCalendarContext({
    days: 7,
    today: "2027-02-05",
    startDate: "2027-02-05",
  });
  expect(calendar.planningPeriod.endDate).toBe("2027-02-11");
  expect(calendar.nationalHolidayDays).toBe(2);
  expect(calendar.stateHolidayDays).toBe(1);
  expect(calendar.holidayDays).toBe(3);
  expect(calendar.holidaysInPeriod.map((holiday) => holiday.date)).toEqual([
    "2027-02-06",
    "2027-02-07",
    "2027-02-08",
  ]);
});
