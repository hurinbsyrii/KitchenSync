import { test, expect } from "@playwright/test";
import { mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import type { Workspace } from "../src/lib/backend/types";

const base = process.env.KITCHENSYNC_TEST_BASE_URL;
const fixture = path.join(process.cwd(), "src/app/codex-preparation-test");
const rice = "11111111-1111-4111-8111-111111111111";
const cooked = "22222222-2222-4222-8222-222222222222";
const batch = "33333333-3333-4333-8333-333333333333";
const chicken = "44444444-4444-4444-8444-444444444444";
let created = false;
test.use({ channel: "chrome", actionTimeout: 15000, navigationTimeout: 30000 });
test.skip(!base, "Set KITCHENSYNC_TEST_BASE_URL for browser checks");
test.beforeAll(async () => {
  await mkdir(fixture);
  created = true;
  await writeFile(
    path.join(fixture, "page.tsx"),
    'import PreparationPage from "@/components/preparation-page"; import MenuPage from "@/components/menu-page"; export default async function Page({searchParams}:{searchParams:Promise<{menu?:string}>}) { return (await searchParams).menu ? <MenuPage/> : <PreparationPage/>; }',
  );
  await expect
    .poll(async () => (await fetch(`${base}/codex-preparation-test`)).status, {
      timeout: 30000,
    })
    .toBe(200);
});
test.afterAll(async () => {
  if (created) await rm(fixture, { recursive: true });
});

for (const width of [1280, 390]) {
  test(`prepare, review, waste, history, and mixed menu at ${width}px`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: 900 });
    let prepared = false;
    let role: "owner" | "employee" = "owner";
    const requests: Record<string, unknown>[] = [];
    const workspace = () =>
      ({
        role,
        company: {
          id: rice,
          name: "Test kitchen",
          published: true,
          kitchen_open: true,
        },
        suppliers: [],
        receipts: [],
        orders: [],
        employees: [],
        ingredients: [
          {
            id: rice,
            name: "Raw rice",
            unit: "kg",
            unitAmount: 1,
            minimumStock: 0,
            currentStock: prepared ? 5 : 10,
            availableStock: prepared ? 5 : 10,
            kind: "raw",
            supplierId: rice,
          },
          {
            id: chicken,
            name: "Chicken",
            unit: "kg",
            unitAmount: 1,
            minimumStock: 0,
            currentStock: 6,
            availableStock: 6,
            kind: "raw",
            supplierId: rice,
          },
          {
            id: cooked,
            name: "Cooked rice",
            unit: "pcs",
            unitAmount: 1,
            minimumStock: 0,
            currentStock: prepared ? 48 : 0,
            availableStock: prepared ? 48 : 0,
            kind: "prepared",
            supplierId: "",
          },
        ],
        menu: [
          {
            id: chicken,
            name: "Chicken rice",
            image: "/images/customer/chicken-chop.webp",
            price_cents: 1000,
            category: "Main Course",
            description: "",
            available: true,
            remaining_quantity: null,
            available_quantity: prepared ? 30 : 0,
            recipes: [
              { ingredientId: cooked, quantity: 1 },
              { ingredientId: chicken, quantity: 0.2 },
            ],
          },
        ],
        batches: [],
        preparationRecipes: [
          { componentId: cooked, ingredientId: rice, quantity: 0.1 },
        ],
        preparations: prepared
          ? [
              {
                id: batch,
                component_id: cooked,
                portions: 48,
                expected_portions: 50,
                created_at: new Date().toISOString(),
                use_by: new Date(Date.now() + 3600000).toISOString(),
                staff_name: "Owner",
              },
            ]
          : [],
        preparedBatches: prepared
          ? [
              {
                id: batch,
                ingredient_id: cooked,
                quantity: 48,
                received_date: "2026-11-18",
                expiry_date: null,
                use_by: new Date(Date.now() + 3600000).toISOString(),
              },
            ]
          : [],
        preparationMovements: [],
      }) as unknown as Workspace;
    await page.route("**/api/backend/**", async (route) => {
      const endpoint = new URL(route.request().url()).pathname;
      if (endpoint.endsWith("/workspace"))
        return route.fulfill({ json: workspace() });
      if (endpoint.endsWith("/account"))
        return route.fulfill({
          json: { user: { id: rice }, membership: { role } },
        });
      const body = route.request().postDataJSON();
      requests.push(body);
      if (endpoint.endsWith("/preparation/batches")) prepared = true;
      return route.fulfill({ json: { id: batch, ok: true } });
    });
    await page.goto(`${base}/codex-preparation-test`);
    await expect(
      page.getByRole("heading", { name: "Prepare Cooked rice" }),
    ).toBeVisible();
    const usedRice = page.getByLabel(/^Raw rice \(kg\)/);
    await usedRice.clear();
    await expect(usedRice).toHaveValue("");
    await usedRice.pressSequentially("2.1234");
    await expect(usedRice).toHaveValue("2.1234");
    await usedRice.fill("5");
    await page.getByLabel("Actual portions produced").fill("48");
    await page.getByRole("button", { name: "Review batch" }).click();
    expect(requests).toHaveLength(0);
    await expect(
      page.getByText("Add 48 portions of Cooked rice"),
    ).toBeVisible();
    await page.getByRole("button", { name: "Confirm preparation" }).click();
    await expect(
      page.getByText(
        "Batch prepared. Ingredients deducted and prepared portions added.",
      ),
    ).toBeVisible();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      componentId: cooked,
      portions: 48,
      expectedPortions: 50,
      ingredients: [{ ingredientId: rice, quantity: 5 }],
    });
    await page
      .getByRole("button", { name: "Prepared stock", exact: true })
      .click();
    await expect(page.getByText("48 portions left")).toBeVisible();
    await page.getByRole("button", { name: "Record waste" }).click();
    await page.getByLabel("Portions to discard").fill("3");
    await page.getByLabel("Reason", { exact: true }).fill("Unsold at closing");
    await page.getByRole("button", { name: "Confirm waste" }).click();
    await expect(page.getByText("Waste recorded.")).toBeVisible();
    expect(requests[1]).toMatchObject({
      batchId: batch,
      quantity: 45,
      reason: "waste",
      note: "Unsold at closing",
    });
    await page.getByRole("button", { name: "History", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Cooked rice · 48 portions" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Component recipes", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Cooked rice 48 portions available" })
      .click();
    await expect(page.getByLabel("Amount per portion")).toHaveValue("0.1");
    const amount = page.getByLabel("Amount per portion");
    await amount.clear();
    await expect(amount).toHaveValue("");
    await amount.pressSequentially("2.1234");
    await expect(amount).toHaveValue("2.1234");
    await amount.fill("0.1");
    await page.getByRole("button", { name: "Add raw ingredient" }).click();
    await expect(page.getByLabel("Amount per portion").nth(1)).toHaveValue("");
    await page.getByRole("button", { name: "Remove raw ingredient 2" }).click();
    await page.screenshot({
      path: `test-results/preparation-${width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.goto(`${base}/codex-preparation-test?menu=1`);
    const next = page.getByRole("button", { name: "Next", exact: true });
    const previous = page.getByRole("button", {
      name: "Previous",
      exact: true,
    });
    const dishName = page.getByRole("textbox", { name: "Name", exact: true });
    const recipe = page.getByRole("region", { name: "Recipe per serving" });
    const availability = page.getByRole("region", { name: "Availability" });
    await page.getByRole("button", { name: "New dish" }).click();
    await expect(previous).toBeDisabled();
    await dishName.fill("   ");
    await next.click();
    await expect(dishName).toBeFocused();
    await expect(recipe).toHaveCount(0);
    await dishName.fill("New chicken dish");
    await next.click();
    await expect(recipe.getByRole("heading")).toBeFocused();
    await next.click();
    await expect(
      page.getByRole("combobox", { name: "Recipe ingredient 1" }),
    ).toBeFocused();
    await expect(availability).toHaveCount(0);
    await previous.click();
    await expect(dishName).toHaveValue("New chicken dish");
    expect(requests).toHaveLength(2);
    await page.getByRole("button", { name: "Back to menu" }).click();
    await page
      .getByRole("button", { name: /Chicken rice.*30 remaining/ })
      .click();
    await dishName.fill("Updated chicken rice");
    await next.click();
    await expect(
      page
        .getByLabel("Recipe ingredient 1")
        .locator('optgroup[label="Prepared components · already cooked"]'),
    ).toHaveCount(1);
    await expect(page.getByLabel("Recipe ingredient 1")).toHaveValue(cooked);
    const perServing = page.getByLabel("Quantity per serving 2");
    await perServing.clear();
    await expect(perServing).toHaveValue("");
    await perServing.pressSequentially("2.1234");
    await expect(perServing).toHaveValue("2.1234");
    await perServing.fill("0.2");
    await page
      .getByRole("button", { name: "Add ingredient", exact: true })
      .click();
    await expect(page.getByLabel("Quantity per serving 3")).toHaveValue("");
    await page
      .getByRole("button", { name: "Remove", exact: true })
      .nth(2)
      .click();
    await next.click();
    await expect(availability.getByRole("heading")).toBeFocused();
    const automatic = page.getByRole("checkbox", {
      name: "Calculate availability from stock automatically",
    });
    await expect(automatic).toBeChecked();
    await automatic.uncheck();
    const limit = page.getByRole("spinbutton", {
      name: "Sales limit",
      exact: true,
    });
    await limit.fill("31");
    await expect(
      page.getByRole("alert").filter({ hasText: "Sales limit cannot exceed" }),
    ).toHaveText(
      "Sales limit cannot exceed 30 portions supported by available stock.",
    );
    await expect(
      page.getByRole("button", { name: "Save menu item", exact: true }),
    ).toBeDisabled();
    expect(requests).toHaveLength(2);
    await limit.fill("30");
    await previous.click();
    await expect(perServing).toHaveValue("0.2");
    await next.click();
    await expect(limit).toHaveValue("30");
    await page
      .getByRole("button", { name: "Save menu item", exact: true })
      .click();
    await expect(page.getByText("Menu item saved.")).toBeVisible();
    expect(requests[2]).toMatchObject({
      name: "Updated chicken rice",
      remainingQuantity: 30,
      recipes: [
        { ingredientId: cooked, quantity: 1 },
        { ingredientId: chicken, quantity: 0.2 },
      ],
    });
    role = "employee";
    await page.goto(`${base}/codex-preparation-test?menu=1`);
    await page
      .getByRole("button", { name: /Chicken rice.*30 remaining/ })
      .click();
    await page
      .getByRole("checkbox", {
        name: "Calculate availability from stock automatically",
      })
      .uncheck();
    await page
      .getByRole("spinbutton", { name: "Sales limit", exact: true })
      .fill("31");
    await expect(
      page.getByRole("button", { name: "Update sales limit", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("alert").filter({ hasText: "Sales limit cannot exceed" }),
    ).toHaveText(
      "Sales limit cannot exceed 30 portions supported by available stock.",
    );
    expect(requests).toHaveLength(3);
    await page
      .getByRole("spinbutton", { name: "Sales limit", exact: true })
      .fill("30");
    await page
      .getByRole("button", { name: "Update sales limit", exact: true })
      .click();
    await expect(page.getByText("Sales limit updated.")).toBeVisible();
    expect(requests[3]).toMatchObject({ quantity: 30 });
  });
}
