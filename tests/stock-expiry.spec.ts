import { expect, test } from "@playwright/test";
import { mkdir, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { stockExpiry } from "../src/lib/stock-expiry";
import type { Batch } from "../src/lib/backend/types";

test.use({
  channel: "chrome",
  timezoneId: "America/Los_Angeles",
  actionTimeout: 15000,
});

const now = Date.parse("2026-11-30T16:30:00Z"); // 1 December, 00:30 MYT
const raw: Batch = {
  id: "raw-today",
  ingredient_id: "flour",
  quantity: 5,
  received_date: "2026-11-29",
  expiry_date: "2026-12-01",
};

test("raw expiry includes the entire Malaysia date and warns within three calendar days", () => {
  expect(stockExpiry(raw, now).status).toBe("Expiring soon");
  expect(stockExpiry(raw, Date.parse("2026-12-01T15:59:59Z")).status).toBe(
    "Expiring soon",
  );
  expect(stockExpiry(raw, Date.parse("2026-12-01T16:00:00Z")).status).toBe(
    "Expired",
  );
  expect(stockExpiry({ ...raw, expiry_date: "2026-12-04" }, now).status).toBe(
    "Expiring soon",
  );
  expect(stockExpiry({ ...raw, expiry_date: "2026-12-05" }, now).status).toBe(
    "Available",
  );
});

test("prepared stock warns at two hours and respects the earlier of expiry and use by", () => {
  const use_by = new Date(now + 2 * 3600000).toISOString();
  expect(stockExpiry({ ...raw, use_by }, now).status).toBe("Expiring soon");
  expect(stockExpiry({ ...raw, use_by }, now + 2 * 3600000).status).toBe(
    "Expired",
  );
  expect(
    stockExpiry(
      { ...raw, use_by: new Date(now + 3 * 3600000).toISOString() },
      now,
    ).status,
  ).toBe("Available");
  const earlier = stockExpiry(
    { ...raw, expiry_date: "2026-11-30", use_by },
    now,
  );
  expect(earlier.status).toBe("Expired");
  expect(earlier.value).toBe("2026-11-30");
  expect(earlier.timed).toBe(false);
});

test("undated or invalid expiry is unknown rather than available", () => {
  for (const expiry_date of [null, "invalid"])
    expect(stockExpiry({ ...raw, expiry_date }, now).status).toBe(
      "Date unknown",
    );
});

const base = process.env.KITCHENSYNC_TEST_BASE_URL;
const fixtureDir = path.join(process.cwd(), "src/app/codex-stock-expiry-test");
let created = false;

test.describe("stock and expiry browser checks", () => {
  test.skip(!base, "Set KITCHENSYNC_TEST_BASE_URL for browser checks.");
  test.beforeAll(async () => {
    await mkdir(fixtureDir);
    created = true;
    await writeFile(
      path.join(fixtureDir, "page.tsx"),
      'import Dashboard from "@/components/workspace-dashboard"; export default function Page(){return <Dashboard initialTab="expiry"/>;}',
    );
    await expect
      .poll(
        async () => (await fetch(`${base}/codex-stock-expiry-test`)).status,
        { timeout: 30000 },
      )
      .toBe(200);
  });
  test.afterAll(async () => {
    if (!created) return;
    await unlink(path.join(fixtureDir, "page.tsx"));
    await rmdir(fixtureDir);
  });

  for (const width of [1280, 390]) {
    test(`statuses, filters, batch identity and safe waste at ${width}px`, async ({
      page,
    }) => {
      test.setTimeout(90000);
      await page.setViewportSize({ width, height: 900 });
      await page.clock.setFixedTime(now);
      const batches: Batch[] = [
        { ...raw, id: "raw-far", expiry_date: "2026-12-05" },
        { ...raw, id: "raw-unknown", expiry_date: null },
        { ...raw, id: "raw-expired", expiry_date: "2026-11-30" },
        { ...raw, id: "raw-near", expiry_date: "2026-12-04" },
        raw,
        {
          ...raw,
          id: "prepared-soon",
          ingredient_id: "cooked",
          expiry_date: null,
          use_by: new Date(now + 90 * 60000).toISOString(),
        },
        { ...raw, id: "empty-batch", quantity: 0 },
      ];
      let failRefresh = false;
      let failWaste = true;
      const requests: { id: string; quantity: number; requestId: string }[] =
        [];
      await page.route("**/api/backend/account", (route) =>
        route.fulfill({
          json: {
            user: { id: "owner", email: "test@example.test" },
            membership: { company_id: "company", role: "owner" },
            profile: null,
          },
        }),
      );
      await page.route("**/api/backend/workspace", (route) =>
        route.fulfill(
          failRefresh
            ? { status: 503, json: { error: "Offline" } }
            : {
                json: {
                  role: "owner",
                  company: {
                    id: "company",
                    name: "Test kitchen",
                    published: true,
                    kitchen_open: true,
                  },
                  suppliers: [],
                  receipts: [],
                  orders: [],
                  employees: [],
                  menu: [],
                  ingredients: [
                    {
                      id: "flour",
                      name: "Flour",
                      kind: "raw",
                      unit: "kg",
                      currentStock: 25,
                      minimumStock: 2,
                      supplierId: "",
                    },
                    {
                      id: "cooked",
                      name: "Cooked rice",
                      kind: "prepared",
                      unit: "pcs",
                      currentStock: 5,
                      minimumStock: 0,
                      supplierId: "",
                    },
                  ],
                  batches,
                },
              },
        ),
      );
      await page.route("**/api/backend/waste", async (route) => {
        const body = route.request().postDataJSON();
        requests.push(body);
        if (failWaste)
          return route.fulfill({
            status: 500,
            json: { error: "Temporary save failure" },
          });
        batches.find((batch) => batch.id === body.id)!.quantity -=
          body.quantity;
        failRefresh = true;
        await route.fulfill({ json: { ok: true } });
      });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`${base}/codex-stock-expiry-test`);
      const table = page.getByRole("table", { name: "Stock batches" });
      const rows = table.locator("tbody tr");
      await expect(rows).toHaveCount(6);
      await expect
        .poll(async () =>
          page
            .locator(".employee-body")
            .evaluate((element) => element.clientWidth),
        )
        .toBeGreaterThan(width > 640 ? 900 : 300);
      await expect(rows.nth(0)).toContainText("Batch -expired");
      await expect(rows.nth(1)).toContainText("Cooked rice");
      await expect(rows.nth(1)).toContainText("Expiring soon");
      await expect(rows.nth(2)).toContainText("Batch aw-today");
      await expect(rows.nth(5)).toContainText("No expiry recorded");
      await expect(
        page.getByText("Opening balance", { exact: true }),
      ).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: `test-results/stock-expiry-${width}.png`,
        fullPage: true,
      });
      await page
        .getByLabel("Expiry status", { exact: true })
        .selectOption("Expired");
      await expect(rows).toHaveCount(1);
      await page
        .getByLabel("Expiry status", { exact: true })
        .selectOption("All statuses");
      await page
        .getByLabel("Stock type", { exact: true })
        .selectOption("prepared");
      await expect(rows).toHaveCount(1);
      await expect(
        page.getByRole("link", { name: "Manage prepared stock" }),
      ).toHaveAttribute("href", "/preparation");
      await page.getByLabel("Stock type", { exact: true }).selectOption("raw");
      await page
        .getByRole("searchbox", { name: "Search stock" })
        .fill("raw-expired");
      await expect(rows).toHaveCount(1);
      const input = page.getByRole("spinbutton", {
        name: "Discard quantity for Flour, batch raw-expired",
        exact: true,
      });
      const submit = page.getByRole("button", {
        name: "Record waste",
        exact: true,
      });
      await input.fill("6");
      await submit.click();
      expect(requests).toHaveLength(0);
      await input.fill("1.25");
      page.once("dialog", (dialog) => dialog.dismiss());
      await submit.click();
      expect(requests).toHaveLength(0);
      page.once("dialog", (dialog) => dialog.accept());
      await submit.click();
      await expect(
        page.locator(".stock-expiry").getByRole("alert"),
      ).toContainText("Temporary save failure");
      failWaste = false;
      page.once("dialog", (dialog) => dialog.accept());
      await submit.click();
      await expect(
        page.getByRole("status").filter({ hasText: "Recorded" }),
      ).toContainText("1.25 kg of Flour");
      await expect(
        page.getByText(
          "Waste was saved, but balances could not be refreshed.",
          { exact: false },
        ),
      ).toBeVisible();
      expect(requests).toHaveLength(2);
      expect(requests[1]).toEqual(requests[0]);
      await expect(submit).toBeDisabled();
      await expect(input).toHaveValue("");
      failRefresh = false;
      await page
        .getByRole("button", { name: "Refresh balances", exact: true })
        .click();
      await expect(submit).toBeEnabled();
      await expect(rows.first()).toContainText("3.75");
      await page
        .getByRole("searchbox", { name: "Search stock" })
        .fill("missing");
      await expect(
        page.getByText("No batches match your filters."),
      ).toBeVisible();
      expect(errors).toEqual([]);
    });
  }
});
