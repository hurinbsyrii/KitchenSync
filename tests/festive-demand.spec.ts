import { expect, test } from "@playwright/test";
import { buildFestiveDemandGuidance } from "../src/lib/festive-demand";

test("keeps normal weeks at the recent pace", () => {
  const guidance = buildFestiveDemandGuidance({
    today: "2026-10-01",
    days: 7,
  });

  expect(guidance.majorFestivals).toEqual([]);
  expect(guidance.festiveDayCount).toBe(0);
  expect(guidance.suggestedChangePercent).toBe(0);
  expect(guidance.summary).toContain("No major festival");
});

test("adds a clear festive guide for a 7-day Chinese New Year plan", () => {
  const guidance = buildFestiveDemandGuidance({
    today: "2027-02-05",
    days: 7,
  });

  expect(guidance.majorFestivals).toEqual(["Chinese New Year"]);
  expect(guidance.planningDays).toHaveLength(7);
  expect(
    guidance.planningDays.find((day) => day.date === "2027-02-05"),
  ).toMatchObject({
    factor: 1.15,
    reason: "Before Chinese New Year",
  });
  expect(
    guidance.planningDays.find((day) => day.date === "2027-02-06"),
  ).toMatchObject({
    factor: 1.3,
    reason: "Chinese New Year",
  });
  expect(guidance.suggestedChangePercent).toBeGreaterThanOrEqual(10);
  expect(guidance.summary).toContain("Chinese New Year");
  expect(guidance.summary).toContain("more demand");
});

test("a 30-day festive plan gets a smaller extra than a 7-day festive plan", () => {
  const sevenDays = buildFestiveDemandGuidance({
    today: "2027-02-05",
    days: 7,
  });
  const thirtyDays = buildFestiveDemandGuidance({
    today: "2027-02-05",
    days: 30,
  });

  expect(thirtyDays.majorFestivals).toEqual(["Chinese New Year"]);
  expect(thirtyDays.suggestedChangePercent).toBeGreaterThan(0);
  expect(thirtyDays.suggestedChangePercent).toBeLessThan(
    sevenDays.suggestedChangePercent,
  );
});

test("lowers the plan pace after the festive week has passed", () => {
  const guidance = buildFestiveDemandGuidance({
    today: "2027-02-09",
    days: 7,
  });

  expect(guidance.majorFestivals).toEqual([]);
  expect(guidance.recent7AverageFactor).toBeGreaterThan(1);
  expect(guidance.suggestedChangePercent).toBeLessThan(-5);
  expect(guidance.summary).toContain("less demand");
});
