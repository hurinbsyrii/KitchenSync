import { expect, test } from "@playwright/test";
import { mkdir, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  stockExpiry,
  stockExpiryReminder,
  stockLevelReminders,
} from "../src/lib/stock-expiry";
import type { Batch, Ingredient } from "../src/lib/backend/types";
import { defaultLowStockLimit, lowStockLimit } from "../src/lib/stock-limits";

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

test("expiry reminders use three exclusive phases and Malaysia calendar dates", () => {
  for (const [day, phase, daysLeft] of [
    [1, 1, 0],
    [2, 1, 1],
    [3, 3, 2],
    [4, 3, 3],
    [5, 7, 4],
    [7, 7, 6],
    [8, 7, 7],
  ] as const) {
    expect(
      stockExpiryReminder(
        { ...raw, expiry_date: `2026-12-${String(day).padStart(2, "0")}` },
        now,
      ),
    ).toEqual({ phase, daysLeft });
  }
  for (const batch of [
    { ...raw, expiry_date: "2026-12-09" },
    { ...raw, expiry_date: "2026-11-30" },
    { ...raw, quantity: 0 },
    { ...raw, expiry_date: null },
    { ...raw, expiry_date: "invalid" },
  ])
    expect(stockExpiryReminder(batch, now)).toBeNull();
});

test("prepared reminders use the earliest valid expiry and stop at the exact use by time", () => {
  const use_by = "2026-12-03T16:00:00Z"; // 4 December, 00:00 MYT
  const prepared = { ...raw, expiry_date: null, use_by };
  expect(stockExpiryReminder(prepared, now)).toEqual({ phase: 3, daysLeft: 3 });
  expect(
    stockExpiryReminder({ ...prepared, expiry_date: "2026-12-02" }, now),
  ).toEqual({ phase: 1, daysLeft: 1 });
  expect(stockExpiryReminder(prepared, Date.parse(use_by))).toBeNull();
});

test("stock reminders use actual balances for empty and low-stock boundaries", () => {
  const ingredient: Ingredient = {
    id: "flour",
    name: "Flour",
    unit: "kg",
    unitAmount: 1,
    currentStock: 12,
    minimumStock: 10,
    supplierId: "",
  };
  expect(stockLevelReminders([ingredient])).toEqual([]);
  for (const [currentStock, availableStock, severity] of [
    [0, undefined, "out"],
    [2, undefined, "low"],
    [1.5, 0, "low"],
    [1.21, 0, "low"],
  ] as const) {
    expect(
      stockLevelReminders([{ ...ingredient, currentStock, availableStock }]),
    ).toMatchObject([{ severity, stock: currentStock }]);
  }
  expect(
    stockLevelReminders([{ ...ingredient, currentStock: 0, minimumStock: 0 }]),
  ).toMatchObject([{ severity: "out" }]);
});

test("each measurement uses its own low-stock limit, including equivalent mass and volume units", () => {
  for (const [unit, limit] of [
    ["kg", 2],
    ["g", 2000],
    ["ml", 2000],
    ["l", 2],
    ["pcs", 10],
    ["pack", 5],
    ["part (thigh)", 10],
  ] as const) {
    const ingredient: Ingredient = {
      id: unit,
      name: unit,
      unit,
      unitAmount: 1,
      currentStock: limit,
      minimumStock: 0,
      supplierId: "",
    };
    expect(stockLevelReminders([ingredient])).toMatchObject([
      { severity: "low", stock: limit, limit },
    ]);
    expect(
      stockLevelReminders([{ ...ingredient, currentStock: limit + 1 }]),
    ).toEqual([]);
    expect(
      stockLevelReminders([
        { ...ingredient, minimumStock: limit * 2, currentStock: limit + 1 },
      ]),
    ).toMatchObject([{ severity: "low", limit: limit * 2 }]);
  }
  expect(defaultLowStockLimit("litre")).toBe(defaultLowStockLimit("l"));
  expect(defaultLowStockLimit("part (drumstick)")).toBe(10);
  expect(lowStockLimit("g", 500)).toBe(2000);
  expect(lowStockLimit("kg", 5)).toBe(5);
});

test("stock labels follow actual balances even when availability for orders is zero", () => {
  const ingredient: Ingredient = {
    id: "anchovy",
    name: "Anchovy",
    unit: "kg",
    unitAmount: 1,
    currentStock: 1.21,
    availableStock: 0,
    minimumStock: 10,
    supplierId: "",
  };
  expect(stockLevelReminders([ingredient])).toMatchObject([
    { stock: 1.21, limit: 10, severity: "low" },
  ]);
  expect(
    stockLevelReminders([{ ...ingredient, currentStock: 0 }]),
  ).toMatchObject([{ stock: 0, severity: "out" }]);
  expect(stockLevelReminders([{ ...ingredient, currentStock: 12 }])).toEqual(
    [],
  );
});

const base = process.env.KITCHENSYNC_TEST_BASE_URL;
const fixturePath = "/dashboard/codex-stock-expiry-test";
const fixtureDir = path.join(process.cwd(), "src/app", fixturePath.slice(1));
let created = false;

test.describe("stock and expiry browser checks", () => {
  test.skip(!base, "Set KITCHENSYNC_TEST_BASE_URL for browser checks.");
  test.beforeAll(async () => {
    await mkdir(fixtureDir);
    created = true;
    await writeFile(
      path.join(fixtureDir, "page.tsx"),
      `import IngredientSetup from "@/app/ingredient/setup/setup";
import PreparationPage from "@/components/preparation-page";
import "@/app/ingredient/setup/setup.css";
import "@/app/employees/new/employee.css";
import "@/components/workspace-dashboard.css";
export default async function Page({ searchParams }: { searchParams: Promise<{ destination?: string; ingredient?: string; batch?: string }> }) {
  const { destination, ingredient, batch } = await searchParams;
  if (destination === "preparation") return <PreparationPage key={ingredient} focusedIngredientId={ingredient} />;
  return <IngredientSetup key={JSON.stringify([ingredient, batch])} focusedIngredientId={ingredient} focusedBatchId={batch} />;
}`,
    );
    await expect
      .poll(async () => (await fetch(`${base}${fixturePath}`)).status, {
        timeout: 30000,
      })
      .toBe(200);
  });
  test.afterAll(async () => {
    if (!created) return;
    await unlink(path.join(fixtureDir, "page.tsx"));
    await rmdir(fixtureDir);
  });

  test("a delivery displays raw and converted stock in one row and converts its remainder", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1512, height: 854 });
    await page.clock.setFixedTime(now);
    let conversions = 0;
    await page.route("**/api/backend/preparation/split", async (route) => {
      expect(route.request().postDataJSON()).toMatchObject({
        sourceBatchId: "ayam-batch",
        sourceIngredientId: "ayam",
        sourceQuantity: conversions === 0 ? 1 : 4,
        parts: [{ partName: "drumstick", quantity: conversions === 0 ? 4 : 8 }],
      });
      expect(route.request().postDataJSON()).not.toHaveProperty("useBy");
      conversions++;
      await route.fulfill({ json: { id: "conversion" } });
    });
    await page.route("**/api/backend/account", (route) =>
      route.fulfill({ json: { user: null, membership: null, profile: null } }),
    );
    await page.route("**/api/backend/stock/split-sources?*", (route) => {
      expect(new URL(route.request().url()).searchParams.getAll("run")).toEqual(
        ["split-run"],
      );
      return route.fulfill({
        json: [
          {
            id: "split-run",
            sourceIngredientId: "ayam",
            partName: "drumstick",
          },
        ],
      });
    });
    await page.route("**/api/backend/workspace", (route) =>
      route.fulfill({
        json: {
          role: "owner",
          company: {
            id: "company",
            name: "Test kitchen",
            published: true,
            kitchen_open: true,
          },
          orders: [],
          receipts: [],
          employees: [],
          menu: [],
          suppliers: [],
          ingredients: [
            {
              id: "ayam",
              name: "Ayam",
              unit: "kg",
              kind: "raw",
              currentStock: 5,
              minimumStock: 0,
            },
            {
              id: "part",
              name: "Older ingredient name · part (drumstick)",
              unit: "part (drumstick)",
              kind: "raw",
              currentStock: 8,
              minimumStock: 0,
            },
            {
              id: "cooked",
              name: "Cooked rice",
              unit: "pcs",
              kind: "prepared",
              currentStock: 5,
              minimumStock: 0,
            },
          ],
          batches: [
            {
              ...raw,
              id: "ayam-batch",
              quantity: [5, 4, 0][conversions],
              ingredient_id: "ayam",
              expiry_date: "2026-12-09",
            },
            {
              ...raw,
              id: "part-batch",
              ingredient_id: "part",
              preparation_id: "split-run",
              quantity: [8, 12, 20][conversions],
              source_batch_id: "ayam-batch",
              expiry_date: "2026-12-09",
            },
            {
              ...raw,
              id: "older-part-batch",
              ingredient_id: "part",
              preparation_id: "split-run",
              quantity: 2,
              expiry_date: "2026-12-08",
            },
            {
              ...raw,
              id: "cooked-batch",
              ingredient_id: "cooked",
              expiry_date: null,
              use_by: "2026-11-30T17:45:00Z",
            },
          ],
        },
      }),
    );
    await page.goto(`${base}${fixturePath}?batch=part-batch`);
    const table = page.getByRole("table", {
      name: "Available stock",
      exact: true,
    });
    const delivery = table.getByRole("row", { name: /Ayam Batch.*5 kg Raw/ });
    await expect(delivery).toBeFocused();
    const actions = delivery.locator(".stock-expiry-action-buttons");
    const actionGap = () =>
      actions.evaluate((element) => {
        const [split, waste] = Array.from(
          element.querySelectorAll("button"),
          (button) => button.getBoundingClientRect(),
        );
        return {
          horizontal: waste.left - split.right,
          vertical: waste.top - split.bottom,
        };
      });
    await expect
      .poll(async () => (await actionGap()).horizontal)
      .toBeGreaterThanOrEqual(8);
    await page.setViewportSize({ width: 1280, height: 854 });
    await expect
      .poll(async () => (await actionGap()).horizontal)
      .toBeGreaterThanOrEqual(8);
    await page.setViewportSize({ width: 390, height: 854 });
    await expect
      .poll(async () => (await actionGap()).vertical)
      .toBeGreaterThanOrEqual(8);
    await page.setViewportSize({ width: 1512, height: 854 });
    await expect(delivery).toContainText(/8 pcs\s*Converted\s*drumstick/);
    await expect(
      delivery.getByRole("link", { name: "Manage prepared stock" }),
    ).toHaveCount(0);
    await expect(delivery.locator("td time")).toHaveCount(1);
    const ayam = table.getByRole("row", { name: /^Ayam 2 batches/ });
    await expect(ayam).toContainText("5 kg");
    await expect(ayam).toContainText("10 pcs");
    await expect(table.locator("tr.stock-expiry-batch")).toHaveCount(2);
    await delivery.getByRole("button", { name: "Record waste" }).click();
    await delivery
      .getByRole("combobox", { name: "Stock to discard for Ayam" })
      .selectOption("part-batch");
    await expect(
      delivery.getByRole("spinbutton", {
        name: "Discard quantity for drumstick, batch part-batch",
      }),
    ).toHaveAttribute("max", "8");
    await delivery
      .getByRole("button", { name: "Cancel recording waste for Ayam" })
      .click();

    const search = page.getByRole("combobox", { name: "Search inventory" });
    await search.fill("drumstick");
    await search.press("Escape");
    await expect(delivery).toBeVisible();
    await expect(table.getByRole("row", { name: /Cooked rice/ })).toHaveCount(
      0,
    );
    await delivery.getByRole("button", { name: "Split ingredient" }).click();
    const dialog = page.getByRole("dialog", { name: "Convert Ayam" });
    await expect(dialog).toContainText("5 kg available");
    await expect(dialog.locator('input[type="datetime-local"]')).toHaveCount(0);
    await dialog.getByLabel("Output label").fill("drumstick");
    await dialog.getByLabel("Pieces produced").fill("4");
    await dialog.getByRole("button", { name: "Confirm conversion" }).click();
    await expect(dialog).toHaveCount(0);
    const remainder = table.getByRole("row", { name: /Ayam Batch.*4 kg Raw/ });
    await expect(remainder).toContainText(/12 pcs\s*Converted\s*drumstick/);
    await remainder.getByRole("button", { name: "Split ingredient" }).click();
    await expect(dialog).toContainText("4 kg available");
    await dialog.getByLabel("Quantity to convert").fill("4");
    await dialog.getByLabel("Output label").fill("drumstick");
    await dialog.getByLabel("Pieces produced").fill("8");
    await dialog.getByRole("button", { name: "Confirm conversion" }).click();
    await expect(
      table.getByRole("row", { name: /Ayam.*Batch.*20 pcs/ }),
    ).toBeVisible();
    await expect(
      table.getByRole("button", { name: "Split ingredient" }),
    ).toHaveCount(0);
  });

  test("stock and expiry links open their records and keep separate unread counts", async ({
    page,
  }) => {
    await page.clock.setFixedTime(now);
    let flourStock = 0;
    await page.route("**/api/backend/**", (route) =>
      route.fulfill({
        json: new URL(route.request().url()).pathname.endsWith("/workspace")
          ? {
              role: "employee",
              company: { id: "company", name: "Test kitchen" },
              orders: [],
              suppliers: [],
              receipts: [],
              employees: [],
              menu: [],
              preparationRecipes: [],
              ingredients: [
                {
                  id: "flour",
                  name: "Flour",
                  unit: "kg",
                  currentStock: flourStock,
                  minimumStock: 2,
                },
                {
                  id: "rice",
                  name: "Cooked rice",
                  unit: "pcs",
                  kind: "prepared",
                  currentStock: 0,
                  minimumStock: 2,
                },
              ],
              batches: [{ ...raw, id: "due-batch", expiry_date: "2026-12-01" }],
            }
          : {},
      }),
    );
    await page.route(
      /\/(?:inventory|preparation)\?[^#]*(?:ingredient=|batch=)/,
      (route) => {
        const target = new URL(route.request().url());
        if (target.pathname === "/preparation")
          target.searchParams.set("destination", "preparation");
        return route.fulfill({
          status: 307,
          headers: { location: `${base}${fixturePath}${target.search}` },
        });
      },
    );

    await page.goto(`${base}${fixturePath}`);
    const bell = page.getByRole("button", { name: /^Open notifications/ });
    const panel = page.getByRole("dialog", { name: "Notifications" });
    const stock = panel.getByRole("tab", { name: "Low stock", exact: true });
    const expiry = panel.getByRole("tab", { name: "Expiry", exact: true });
    await expect(bell).toHaveAccessibleName("Open notifications (3 items)");
    await bell.click();
    await expect(stock).toHaveAccessibleDescription("2 unread");
    const flour = panel.getByRole("link", { name: /^Flour/ });
    await expect(flour).toHaveAttribute("href", "/inventory?ingredient=flour");
    await flour.click();
    await expect(
      page
        .getByRole("table", { name: "Available stock" })
        .locator(".stock-expiry-summary")
        .filter({ hasText: "Flour" }),
    ).toBeFocused();
    await expect(bell).toHaveAccessibleName("Open notifications (2 items)");

    await bell.click();
    await expect(stock).toHaveAccessibleDescription("1 unread");
    await expect(expiry).toHaveAccessibleDescription("1 unread");
    const rice = panel.getByRole("link", { name: /^Cooked rice/ });
    await expect(rice).toHaveAttribute("href", "/preparation?ingredient=rice");
    await rice.click();
    await expect(
      page.locator("summary").filter({ hasText: "Cooked rice" }),
    ).toBeFocused();
    await expect(bell).toHaveAccessibleName("Open notifications (1 item)");

    await bell.click();
    await expect(stock).toHaveAccessibleDescription("0 unread");
    const dueBatch = panel.getByRole("link", { name: /Batch ue-batch/ });
    await expect(dueBatch).toHaveAttribute(
      "href",
      "/inventory?batch=due-batch",
    );
    await dueBatch.click();
    await expect(
      page.getByRole("row", { name: /Batch ue-batch/ }),
    ).toBeFocused();
    await expect(bell).toHaveAccessibleName("Open notifications");
    await page.reload();
    await expect(bell).toHaveAccessibleName("Open notifications");
    await bell.click();
    await expect(expiry).toHaveAccessibleDescription("0 unread");
    await stock.click();
    await expect(flour).toBeVisible();

    flourStock = 20;
    await page.reload();
    await bell.click();
    await stock.click();
    await expect(flour).toHaveCount(0);
    flourStock = 0;
    await page.reload();
    await expect(bell).toHaveAccessibleName("Open notifications (1 item)");
  });

  for (const width of [1280, 390]) {
    test(`statuses, batch identity and safe waste at ${width}px`, async ({
      page,
    }) => {
      test.setTimeout(90000);
      await page.setViewportSize({ width, height: 900 });
      await page.clock.setFixedTime(now);
      const batches: Batch[] = [
        { ...raw, id: "raw-far", expiry_date: "2026-12-05" },
        { ...raw, id: "raw-unknown", expiry_date: null },
        { ...raw, id: "raw-expired", expiry_date: "2026-11-30" },
        { ...raw, id: "raw-expired-second", expiry_date: "2026-11-30" },
        { ...raw, id: "raw-near", expiry_date: "2026-12-04" },
        raw,
        {
          ...raw,
          id: "prepared-soon",
          ingredient_id: "cooked",
          expiry_date: null,
          use_by: new Date(now + 90 * 60000).toISOString(),
        },
        {
          ...raw,
          id: "prepared-expired",
          ingredient_id: "cooked",
          expiry_date: null,
          use_by: new Date(now - 60_000).toISOString(),
        },
        { ...raw, id: "empty-batch", quantity: 0 },
      ];
      let failRefresh = false;
      let failWaste = true;
      let partialWaste = true;
      const requests: { batchIds: string[]; requestId: string }[] = [];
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
                    {
                      id: "oil",
                      name: "Cooking oil",
                      kind: "raw",
                      unit: "l",
                      currentStock: 0,
                      minimumStock: 2,
                      supplierId: "",
                    },
                    {
                      id: "salt",
                      name: "Anchovy",
                      kind: "raw",
                      unit: "kg",
                      currentStock: 1.21,
                      availableStock: 0,
                      minimumStock: 10,
                      supplierId: "",
                    },
                  ],
                  batches,
                },
              },
        ),
      );
      await page.route("**/api/backend/waste/expired", async (route) => {
        const body = route.request().postDataJSON();
        requests.push(body);
        if (failWaste)
          return route.fulfill({
            status: 500,
            json: { error: "Temporary save failure" },
          });
        const completedIds = partialWaste
          ? ["raw-expired-second"]
          : body.batchIds;
        for (const batch of batches) {
          if (completedIds.includes(batch.id)) batch.quantity = 0;
        }
        failRefresh = !partialWaste;
        await route.fulfill({
          json: { disposed: completedIds.length, failed: partialWaste ? 1 : 0 },
        });
      });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`${base}${fixturePath}`);
      const reminder = page.getByRole("dialog", {
        name: "Notifications",
        exact: true,
      });
      const trigger = page.getByRole("button", {
        name: /^Open notifications/,
      });
      await trigger.click();
      await expect(reminder).toBeVisible();
      await expect(reminder.getByRole("listitem")).toHaveCount(3);
      await expect(
        reminder.getByRole("link", { name: "View stock" }),
      ).toHaveAttribute("href", "/inventory");
      expect(
        await reminder.evaluate((element) => element.matches(":modal")),
      ).toBe(true);
      await expect(
        reminder.getByRole("tab", { name: "Low stock", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(reminder.getByRole("tab")).toHaveCount(3);
      await expect(
        reminder.getByRole("tabpanel", { name: "Low stock", exact: true }),
      ).toContainText("Cooking oil");
      await expect(
        reminder.getByRole("tabpanel", { name: "Low stock", exact: true }),
      ).toContainText("0 l in stock");
      await expect(
        reminder.getByRole("tabpanel", { name: "Low stock", exact: true }),
      ).toContainText("1.21 kg in stock");
      await expect(
        reminder.getByRole("tabpanel", { name: "Low stock", exact: true }),
      ).toContainText("Low-stock limit: 10 kg");
      await expect(reminder.getByText("No usable stock")).toHaveCount(0);
      await expect(reminder.getByText(/^Available for orders:/)).toHaveCount(0);
      await expect(
        reminder.getByRole("tabpanel", { name: "Low stock", exact: true }),
      ).toContainText("Low-stock limit: 10 portions");
      await reminder.screenshot({
        path: `test-results/stock-reminder-${width}.png`,
      });
      await reminder
        .getByRole("tab", { name: "Low stock", exact: true })
        .focus();
      await page.keyboard.press("ArrowRight");
      await expect(
        reminder.getByRole("tab", { name: "Expiry", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(reminder.getByRole("listitem")).toHaveCount(4);
      await expect(
        reminder.getByRole("tabpanel", { name: "Expiry", exact: true }),
      ).toBeVisible();
      await expect(
        reminder.getByText("Expires in 3 days", { exact: true }),
      ).toHaveCount(1);
      await expect(
        reminder.getByText("Expires in 4 days", { exact: true }),
      ).toHaveCount(1);
      await expect(reminder).toContainText("Expires today");
      await expect(reminder).toContainText("Cooked rice");
      await expect(
        reminder.getByText("Batch -expired", { exact: false }),
      ).toHaveCount(0);
      await expect(reminder.getByText("No expiry recorded")).toHaveCount(0);
      await reminder.screenshot({
        path: `test-results/stock-reminder-expiry-${width}.png`,
      });
      await page.keyboard.press("ArrowLeft");
      await expect(
        reminder.getByRole("tab", { name: "Low stock", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await reminder
        .getByRole("button", { name: "Close notifications", exact: true })
        .click();
      await expect(reminder).not.toBeVisible();
      await expect(trigger).toBeFocused();
      await page.reload();
      await expect(reminder).not.toBeVisible();
      await trigger.click();
      await page.keyboard.press("Escape");
      await expect(reminder).not.toBeVisible();
      await expect(trigger).toBeFocused();
      await trigger.click();
      await page.mouse.click(2, 2);
      await expect(reminder).not.toBeVisible();
      const table = page.getByRole("table", {
        name: "Available stock",
        exact: true,
      });
      await expect(
        page.getByRole("link", { name: /^View expired stock/ }),
      ).toHaveCount(0);
      const expiredTable = page.getByRole("table", {
        name: "Expired stock",
        exact: true,
      });
      const expiredFlour = expiredTable
        .locator(".stock-expiry-summary")
        .filter({ hasText: "Flour" });
      const expiredToggle = expiredFlour.getByRole("button", {
        name: /^Flour/,
      });
      const summaries = table.locator(".stock-expiry-summary");
      const availableHeading = page.getByRole("region", {
        name: "Available stock",
        exact: true,
      });
      await expect(
        availableHeading.getByText("5 available batches", { exact: true }),
      ).toBeVisible();
      await expect(
        availableHeading.getByText("3 expiring soon", { exact: true }),
      ).toBeVisible();
      await expect(
        availableHeading.getByText("1 no expiry date", { exact: true }),
      ).toBeVisible();
      await expect(
        table.getByRole("columnheader", { name: "Actions", exact: true }),
      ).toBeAttached();
      await expect(
        page.getByRole("heading", {
          name: /^(Available stock|Out of stock|Expired stock)$/,
        }),
      ).toHaveText(["Available stock", "Out of stock", "Expired stock"]);
      await expect(summaries).toHaveCount(3);
      const oil = page
        .getByRole("table", { name: "Out of stock" })
        .getByRole("row", { name: /^Cooking oil/ });
      await expect(oil).toContainText("0 batches");
      await expect(oil).toContainText("Out of stock");
      await expect(oil.getByRole("cell", { name: "—" })).toBeVisible();
      await expect(summaries.filter({ hasText: "Anchovy" })).toContainText(
        "Expiry date not recorded",
      );
      const flour = summaries.filter({ hasText: "Flour" });
      const flourGroup = table.locator("tbody").filter({
        has: page.getByRole("button", { name: /^Flour/ }),
      });
      const flourToggle = flour.getByRole("button", { name: /^Flour/ });
      const flourBatches = flourGroup.locator("tr.stock-expiry-batch");
      await expect(flourToggle).toHaveAttribute("aria-expanded", "false");
      await expect(flour).toContainText("4 batches");
      await expect(flour).toContainText("20 kg");
      await expect(flour).toContainText("1 batch missing expiry date");
      await expect(expiredFlour).toContainText("2 batches");
      await expect(expiredFlour).toContainText("10 kg");
      await expect(expiredToggle).toHaveAttribute("aria-expanded", "false");
      await expect(flour.locator(".stock-expiry-deadline > *")).toHaveText([
        "Expires today",
        "1 Dec 2026",
      ]);
      await expect(table.locator("tr.stock-expiry-batch")).toHaveCount(0);
      await expect
        .poll(async () =>
          page
            .locator(".inventory-body")
            .evaluate((element) => element.clientWidth),
        )
        .toBeGreaterThan(width > 640 ? 900 : 300);
      await flourToggle.press("Enter");
      await expect(flourToggle).toHaveAttribute("aria-expanded", "true");
      await expect(flourBatches).toHaveCount(4);
      await expect(flourBatches.nth(0)).toContainText("Batch aw-today");
      await expect(flourBatches.nth(2)).toContainText("Batch raw-far");
      await expect(flourBatches.nth(3)).toContainText(
        "Expiry date not recorded",
      );
      await expect(
        flourBatches.nth(0).getByRole("button", { name: "Add expiry date" }),
      ).toHaveCount(0);
      await expect(
        table.getByRole("button", { name: "Add expiry date" }),
      ).toHaveCount(0);
      await flour.getByRole("button", { name: "Edit Flour" }).click();
      const editDialog = page.getByRole("dialog", { name: "Edit Ingredient" });
      await expect(editDialog).not.toContainText("Batch expiry dates");
      await expect(
        editDialog.getByRole("link", { name: "Add expiry date" }),
      ).toHaveCount(0);
      await expect(
        editDialog.getByRole("link", { name: "View stock batch" }),
      ).toHaveCount(0);
      await editDialog.getByRole("button", { name: "Close dialog" }).click();
      await expect(expiredToggle).toHaveAttribute("aria-expanded", "false");
      await expiredToggle.press("Enter");
      const expiredBatches = expiredTable.locator("tr.stock-expiry-batch");
      await expect(expiredBatches).toHaveCount(2);
      await expect(
        expiredBatches.filter({ hasText: "Batch -expired" }),
      ).toHaveCount(1);
      const filters = page.getByRole("button", {
        name: /^Filters/,
      });
      await filters.click();
      const filterPanel = page.getByRole("group", {
        name: "Filters",
        exact: true,
      });
      for (const label of ["Batch status", "Received or expiry date"]) {
        const fieldLabel = filterPanel.getByText(label, { exact: true });
        await expect(fieldLabel).toHaveCSS("margin-top", "0px");
        await expect(fieldLabel).toHaveCSS("margin-bottom", "0px");
      }
      const status = page.getByRole("combobox", { name: "Batch status" });
      const statusOptions = page.getByRole("listbox", { name: "Batch status" });
      await status.click();
      await statusOptions.getByRole("option", { name: /^Expired/ }).click();
      await expect(table).toHaveCount(0);
      await expect(expiredFlour).toContainText("2 matching batches");
      await expect(expiredBatches).toHaveCount(2);
      await expect(expiredBatches.nth(0)).toHaveAttribute(
        "data-status",
        "Expired",
      );
      await expect(expiredBatches.nth(1)).toHaveAttribute(
        "data-status",
        "Expired",
      );
      await status.click();
      await statusOptions.getByRole("option", { name: /^All batches/ }).click();
      await filters.press("Escape");
      await table.getByRole("button", { name: /^Cooked rice/ }).click();
      await expect(
        table
          .locator(".stock-expiry-batch time")
          .filter({ hasText: /Use by.*MYT/ }),
      ).toHaveCount(1);
      await expect(
        page.getByText("Opening balance", { exact: true }),
      ).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await expect
        .poll(async () =>
          page
            .locator(".inventory-body")
            .evaluate((element) => element.clientWidth),
        )
        .toBeGreaterThan(width > 640 ? 900 : 300);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: `test-results/stock-expiry-${width}.png`,
        animations: "disabled",
      });
      await expect(
        page.getByRole("searchbox", { name: "Search stock" }),
      ).toHaveCount(0);
      await expect(page.getByLabel("Stock type", { exact: true })).toHaveCount(
        0,
      );
      await expect(
        page.getByLabel("Expiry status", { exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: "Manage prepared stock" }),
      ).toHaveAttribute("href", "/preparation");
      await expect(
        expiredTable.getByRole("button", { name: "Record waste" }),
      ).toHaveCount(0);
      const disposeAll = page.getByRole("button", {
        name: "Dispose all expired stock for Flour",
        exact: true,
      });
      await expect(disposeAll).toHaveCount(1);
      const disposeRice = expiredTable.getByRole("button", {
        name: "Dispose all expired stock for Cooked rice",
      });
      await expect(disposeRice).toBeVisible();
      const search = page.getByRole("combobox", { name: "Search inventory" });
      await search.fill("Flour");
      await search.press("Escape");
      await expect(expiredTable.locator(".stock-expiry-summary")).toHaveCount(
        1,
      );

      const confirmation = page.getByRole("dialog", {
        name: "Dispose of expired stock?",
      });
      const confirmDisposal = confirmation.getByRole("button", {
        name: "Dispose all",
        exact: true,
      });
      await disposeAll.click();
      await expect(confirmation).toContainText("Flour");
      await expect(confirmation).toContainText("2 expired batches");
      await expect(
        confirmation.getByRole("button", { name: "Cancel" }),
      ).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(confirmation).toHaveCount(0);
      await expect(disposeAll).toBeFocused();
      await disposeAll.click();
      await confirmation.getByRole("button", { name: "Cancel" }).click();
      expect(requests).toHaveLength(0);
      await disposeAll.click();
      await confirmDisposal.click();
      await expect(
        page.locator(".stock-expiry").getByRole("alert"),
      ).toContainText("Temporary save failure");
      failWaste = false;
      await disposeAll.click();
      await confirmDisposal.click();
      await expect(
        page.getByRole("status").filter({ hasText: "Recorded" }),
      ).toContainText("Recorded 1 expired batch of Flour as waste.");
      await expect(
        page.locator(".stock-expiry").getByRole("alert"),
      ).toContainText("Could not dispose of 1 expired batch");
      await expect(
        page
          .getByRole("status")
          .getByRole("link", { name: "View waste history" }),
      ).toHaveAttribute("href", "/inventory/waste-history");
      await expect(page).toHaveURL(`${base}${fixturePath}`);
      expect(requests[1]).toEqual(requests[0]);
      expect(requests[1].batchIds.toSorted()).toEqual([
        "raw-expired",
        "raw-expired-second",
      ]);

      partialWaste = false;
      await disposeAll.click();
      await confirmDisposal.click();
      await expect(
        page.getByText(
          "Waste was saved, but balances could not be refreshed.",
          { exact: false },
        ),
      ).toBeVisible();
      expect(requests[2].batchIds).toEqual(["raw-expired"]);
      await expect(disposeAll).toBeDisabled();
      failRefresh = false;
      await page
        .getByRole("button", { name: "Refresh balances", exact: true })
        .click();
      await expect(expiredTable).toHaveCount(0);
      await search.fill("");
      await search.press("Escape");
      await expect(disposeRice).toBeVisible();
      await expect(disposeAll).toHaveCount(0);
      await expect(
        table.locator(".stock-expiry-summary").filter({ hasText: "Flour" }),
      ).toContainText("20 kg");
      expect(errors).toEqual([]);
      await expect(reminder).not.toBeVisible();
    });
  }

  test("a batch advances from seven to three to one day within the Expiry section", async ({
    page,
  }) => {
    await page.route("**/api/backend/account", (route) =>
      route.fulfill({ json: { user: null, membership: null, profile: null } }),
    );
    await page.route("**/api/backend/workspace", (route) =>
      route.fulfill({
        json: {
          role: "owner",
          company: {
            id: "company",
            name: "Test kitchen",
            published: true,
            kitchen_open: true,
          },
          orders: [],
          suppliers: [],
          receipts: [],
          employees: [],
          menu: [],
          ingredients: [
            {
              id: "flour",
              name: "Anchovy",
              unit: "kg",
              currentStock: 5,
              minimumStock: 0,
            },
          ],
          batches: [{ ...raw, expiry_date: "2026-12-08" }],
        },
      }),
    );
    for (const [date, days] of [
      ["2026-12-01", 7],
      ["2026-12-05", 3],
      ["2026-12-07", 1],
    ] as const) {
      await page.clock.setFixedTime(Date.parse(`${date}T00:30:00+08:00`));
      await page.goto(`${base}${fixturePath}`);
      const reminder = page.getByRole("dialog", {
        name: "Notifications",
        exact: true,
      });
      await page
        .getByRole("button", {
          name: /^Open notifications/,
        })
        .click();
      await expect(reminder).toBeVisible();
      await expect(
        reminder.getByRole("tab", { name: "Expiry", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(
        reminder
          .getByRole("tabpanel", { name: "Expiry", exact: true })
          .locator("[data-phase]"),
      ).toHaveAttribute("data-phase", String(days));
      await expect(reminder.getByRole("listitem")).toHaveCount(1);
      await expect(reminder).toContainText(
        days === 1 ? "Expires tomorrow" : `Expires in ${days} days`,
      );
      await expect(reminder.getByText(/(?:7|3|1)-day reminder/)).toHaveCount(0);
      await reminder
        .getByRole("button", { name: "Close notifications" })
        .click();
    }
  });

  test("stock-only reminders open even without batches and clear once stock is replenished", async ({
    page,
  }) => {
    await page.clock.setFixedTime(now);
    let replenished = false;
    await page.route("**/api/backend/account", (route) =>
      route.fulfill({ json: { user: null, membership: null, profile: null } }),
    );
    await page.route("**/api/backend/workspace", (route) =>
      route.fulfill({
        json: {
          role: "employee",
          company: {
            id: "company",
            name: "Test kitchen",
            published: true,
            kitchen_open: true,
          },
          orders: [],
          suppliers: [],
          receipts: [],
          employees: [],
          menu: [],
          ingredients: [
            {
              id: "flour",
              name: "Flour",
              unit: "kg",
              currentStock: replenished ? 20 : 0,
              minimumStock: 2,
            },
            {
              id: "cooked",
              name: "Cooked rice",
              unit: "pcs",
              kind: "prepared",
              currentStock: replenished ? 20 : 5,
              availableStock: replenished ? 20 : 0,
              minimumStock: 0,
            },
          ],
          batches: replenished
            ? [
                { ...raw, quantity: 20, expiry_date: null },
                {
                  ...raw,
                  id: "cooked-batch",
                  ingredient_id: "cooked",
                  quantity: 20,
                  expiry_date: null,
                },
              ]
            : [],
        },
      }),
    );
    await page.goto(`${base}${fixturePath}`);
    const reminder = page.getByRole("dialog", {
      name: "Notifications",
      exact: true,
    });
    const trigger = page.getByRole("button", {
      name: /^Open notifications/,
    });
    await trigger.click();
    await expect(reminder).toBeVisible();
    await expect(
      reminder
        .getByRole("tabpanel", { name: "Low stock", exact: true })
        .getByRole("listitem"),
    ).toHaveCount(2);
    await expect(reminder).toContainText("5 portions in stock");
    await expect(reminder.locator('[data-stock="low"]')).toContainText(
      "Cooked rice",
    );
    await expect(reminder.locator('[data-stock="out"]')).toContainText("Flour");
    await expect(reminder.getByText("No usable stock")).toHaveCount(0);
    await expect(
      reminder.getByRole("tabpanel", { name: "Expiry", exact: true }),
    ).toHaveCount(0);
    await reminder.getByRole("tab", { name: "Expiry", exact: true }).click();
    await expect(
      reminder.getByText("No batches are due to expire within 7 days."),
    ).toBeVisible();
    await reminder.getByRole("tab", { name: "Low stock", exact: true }).click();
    await reminder.getByRole("button", { name: "Close notifications" }).click();
    await page.reload();
    await expect(reminder).not.toBeVisible();
    await trigger.click();
    await expect(reminder).toBeVisible();
    await reminder.getByRole("button", { name: "Close notifications" }).click();
    replenished = true;
    await page.reload();
    await expect(
      page
        .getByRole("table", { name: "Available stock", exact: true })
        .locator("tr.stock-expiry-summary"),
    ).toHaveCount(2);
    await expect(reminder).not.toBeVisible();
    await expect(trigger).toHaveAccessibleName("Open notifications");
    await trigger.click();
    await expect(reminder).toContainText("Stock levels look good.");
  });

  test("no popup appears when usable stock is healthy and expiry reminders are absent", async ({
    page,
  }) => {
    await page.clock.setFixedTime(now);
    await page.route("**/api/backend/account", (route) =>
      route.fulfill({ json: { user: null, membership: null, profile: null } }),
    );
    await page.route("**/api/backend/workspace", (route) =>
      route.fulfill({
        json: {
          role: "owner",
          company: {
            id: "company",
            name: "Test kitchen",
            published: true,
            kitchen_open: true,
          },
          orders: [],
          ingredients: [
            {
              id: "flour",
              name: "Flour",
              unit: "kg",
              currentStock: 15,
              availableStock: 10,
              minimumStock: 2,
            },
          ],
          suppliers: [],
          receipts: [],
          employees: [],
          menu: [],
          batches: [
            { ...raw, id: "expired", expiry_date: "2026-11-30" },
            { ...raw, id: "unknown", expiry_date: null },
            { ...raw, id: "far", expiry_date: "2026-12-09" },
            { ...raw, id: "empty", quantity: 0 },
          ],
        },
      }),
    );
    await page.goto(`${base}${fixturePath}`);
    const table = page.getByRole("table", {
      name: "Available stock",
      exact: true,
    });
    await expect(table.locator("tr.stock-expiry-summary")).toHaveCount(1);
    await expect(table.getByRole("button", { name: /^Flour/ })).toContainText(
      "2 batches",
    );
    await expect(
      page
        .getByRole("table", { name: "Expired stock", exact: true })
        .getByRole("button", { name: /^Flour/ }),
    ).toContainText("1 batch");
    await expect(
      page.getByRole("dialog", { name: "Notifications", exact: true }),
    ).not.toBeVisible();
  });
});
