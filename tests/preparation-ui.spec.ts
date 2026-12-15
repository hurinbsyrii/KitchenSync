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
const chickenWing = "66666666-6666-4666-8666-666666666666";
let created = false;
test.use({ channel: "chrome", actionTimeout: 15000, navigationTimeout: 30000 });
test.skip(!base, "Set KITCHENSYNC_TEST_BASE_URL for browser checks");
test.beforeAll(async () => {
  await mkdir(fixture);
  created = true;
  await writeFile(
    path.join(fixture, "page.tsx"),
    'import PreparationPage from "@/components/preparation-page"; import MenuPage from "@/components/menu-page"; export default async function Page({searchParams}:{searchParams:Promise<{menu?:string;view?:string}>}) { const {menu, view} = await searchParams; return menu || view ? <MenuPage /> : <PreparationPage/>; }',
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
    let dishNameFromServer = "Chicken rice";
    const now = Date.now();
    const sauce = "55555555-5555-4555-8555-555555555555";
    let role: "owner" | "employee" = "owner";
    const requests: Record<string, unknown>[] = [];
    const componentRequests: Record<string, unknown>[] = [];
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
            id: chickenWing,
            name: "Chicken · part (kepak)",
            unit: "part (kepak)",
            unitAmount: 1,
            minimumStock: 0,
            currentStock: 50,
            availableStock: 50,
            kind: "raw",
            supplierId: "",
          },
          {
            id: cooked,
            name: "Cooked rice",
            unit: "pcs",
            unitAmount: 1,
            minimumStock: 0,
            currentStock: prepared ? 63 : 0,
            availableStock: prepared ? 42 : 0,
            kind: "prepared",
            supplierId: "",
          },
          {
            id: sauce,
            name: "Curry sauce",
            unit: "pcs",
            unitAmount: 1,
            minimumStock: 0,
            currentStock: prepared ? 12 : 0,
            availableStock: prepared ? 12 : 0,
            kind: "prepared",
            supplierId: "",
          },
        ],
        menu: [
          {
            id: chicken,
            name: dishNameFromServer,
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
          { componentId: sauce, ingredientId: rice, quantity: 0.4 },
          { componentId: sauce, ingredientId: chicken, quantity: 0.3 },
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
                use_by: new Date(now + 3600000).toISOString(),
              },
              {
                id: "66666666-6666-4666-8666-666666666666",
                ingredient_id: cooked,
                quantity: 10,
                received_date: "2026-11-18",
                expiry_date: null,
                use_by: new Date(now + 4 * 3600000).toISOString(),
              },
              {
                id: "77777777-7777-4777-8777-777777777777",
                ingredient_id: cooked,
                quantity: 5,
                received_date: "2026-11-18",
                expiry_date: new Date(now - 2 * 86400000)
                  .toISOString()
                  .slice(0, 10),
              },
              {
                id: "88888888-8888-4888-8888-888888888888",
                ingredient_id: sauce,
                quantity: 12,
                received_date: "2026-11-18",
                expiry_date: null,
                use_by: new Date(now + 6 * 3600000).toISOString(),
              },
            ]
          : [],
        preparationMovements: [],
      }) as unknown as Workspace;
    await page.route("**/api/backend/**", async (route) => {
      const endpoint = new URL(route.request().url()).pathname;
      if (endpoint.endsWith("/workspace"))
        return route.fulfill({ json: workspace() });
      if (endpoint.endsWith("/stock/ingredient-parts"))
        return route.fulfill({ json: { [chickenWing]: chicken } });
      if (endpoint.endsWith("/account"))
        return route.fulfill({
          json: { user: { id: rice }, membership: { role } },
        });
      const body = route.request().postDataJSON();
      if (endpoint.endsWith("/preparation/components")) {
        componentRequests.push(body);
        return route.fulfill({ json: { id: body.id } });
      }
      requests.push(body);
      if (endpoint.endsWith("/preparation/batches")) prepared = true;
      if (endpoint.endsWith("/menu")) dishNameFromServer = body.name;
      return route.fulfill({ json: { id: batch, ok: true } });
    });
    await page.goto(`${base}/codex-preparation-test`);
    await expect(
      page.getByRole("combobox", { name: "Search workspace pages" }),
    ).toBeVisible();
    const addBatch = page.getByRole("button", {
      name: "Prepare batch",
      exact: true,
    });
    const modal = page.getByRole("dialog", { name: "Add prepared batch" });
    await expect(
      page.getByRole("button", { name: "Prepared stock", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByRole("button", { name: "Prepare batches", exact: true }),
    ).toHaveCount(0);
    const canPrepare = page.getByRole("region", {
      name: "What can I prepare?",
    });
    const cookedCapacity = canPrepare.getByText("Up to 100 portions", {
      exact: true,
    });
    await expect(cookedCapacity).toBeVisible();
    await expect(canPrepare.getByText("Up to 20 portions")).toBeVisible();
    await canPrepare.getByText("Curry sauce", { exact: true }).click();
    await expect(
      canPrepare.getByText("6 kg available · 0.3 kg per portion"),
    ).toBeVisible();
    await expect(
      canPrepare.getByText("10 kg available · 0.4 kg per portion"),
    ).toBeVisible();
    await expect(modal).toHaveCount(0);
    await addBatch.click();
    await expect(
      modal.getByRole("heading", { name: "Batch details" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);
    await expect(addBatch).toBeFocused();
    await addBatch.click();
    await expect(modal.getByLabel("What are you preparing?")).toHaveValue(
      cooked,
    );
    await expect(modal.locator(`option[value="${cooked}"]`)).toHaveText(
      "Cooked rice — Up to 100 portions",
    );
    await modal.getByLabel("Actual portions produced").fill("48");
    await modal.getByRole("button", { name: "Next", exact: true }).click();
    await expect(
      modal.getByRole("heading", { name: "Ingredients used" }),
    ).toBeFocused();
    await expect(modal.getByLabel("Actual portions produced")).toHaveCount(0);
    const usedRice = modal.getByLabel(/^Raw rice \(kg\)/);
    await expect(usedRice).toHaveValue("5");
    await usedRice.clear();
    await expect(usedRice).toHaveValue("");
    await usedRice.pressSequentially("2.1234");
    await expect(usedRice).toHaveValue("2.1234");
    await usedRice.fill("4.75");
    await modal.getByRole("button", { name: "Back", exact: true }).click();
    await expect(modal.getByLabel("Actual portions produced")).toHaveValue(
      "48",
    );
    await modal.getByRole("button", { name: "Next", exact: true }).click();
    await expect(usedRice).toHaveValue("4.75");
    await modal.getByRole("button", { name: "Review batch" }).click();
    await expect(
      modal.getByRole("heading", { name: "Review preparation" }),
    ).toBeFocused();
    await expect(usedRice).toHaveCount(0);
    await modal.screenshot({
      path: `test-results/preparation-batch-review-${width}.png`,
    });
    expect(requests).toHaveLength(0);
    await expect(
      page.getByText("Add 48 portions of Cooked rice"),
    ).toBeVisible();
    await page.getByRole("button", { name: "Confirm preparation" }).click();
    await expect(
      page.getByRole("status").filter({
        hasText: "Batch prepared.",
      }),
    ).toBeVisible();
    await expect(canPrepare.getByText("Up to 50 portions")).toBeVisible();
    await expect(canPrepare.getByText("Up to 12 portions")).toBeVisible();
    await expect(
      canPrepare.getByText("5 kg available · 0.4 kg per portion"),
    ).toBeVisible();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      componentId: cooked,
      portions: 48,
      expectedPortions: 50,
      ingredients: [{ ingredientId: rice, quantity: 4.75 }],
    });
    await expect(modal).toHaveCount(0);
    await expect(addBatch).toBeFocused();
    const overview = page.getByLabel("Prepared stock summary");
    await expect(overview.locator("dd.prep-overview-value")).toHaveText([
      "2",
      "1",
      "1",
    ]);
    const summaries = page
      .getByRole("region", { name: "Prepared items" })
      .locator(".prep-stock-group > summary");
    await expect(summaries).toHaveCount(2);
    const riceSummary = summaries.first();
    await expect(riceSummary).toContainText("Cooked rice");
    await expect(riceSummary).toContainText("42 portions");
    await expect(riceSummary.getByText("Expiring soon")).toBeVisible();
    await expect(summaries.nth(1)).toContainText("Curry sauce");
    await expect(page.getByText("48 portions left")).toBeHidden();
    const expired = page.locator(".prep-stock-expired");
    await expect(expired).not.toHaveAttribute("open", "");
    await expired.locator("summary").click();
    await expect(expired.getByText("5 portions left")).toBeVisible();
    await expired.locator("summary").click();
    await page.screenshot({ path: `test-results/prepared-stock-${width}.png` });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await riceSummary.click();
    await expect(page.getByText("48 portions left")).toBeVisible();
    await expect(page.getByText("10 portions left")).toBeVisible();
    const firstBatch = page.getByRole("article", {
      name: "Cooked rice, batch 33333333",
    });
    await firstBatch.getByRole("button", { name: "Record waste" }).click();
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
    const run = page.getByText("Cooked rice · 48 portions", { exact: true });
    await expect(run).toBeVisible();
    await expect(page.getByText("Planned yield", { exact: true })).toBeHidden();
    await run.click();
    await expect(
      page.getByText("Planned yield", { exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: `test-results/preparation-history-${width}.png`,
    });
    await expect(
      page.getByRole("link", { name: "Production Recipes", exact: true }),
    ).toHaveCount(0);
    await page.goto(`${base}/codex-preparation-test?menu=1`);
    const menuItemsTab = page.getByRole("link", {
      name: "Menu items",
      exact: true,
    });
    const componentRecipesTab = page.getByRole("link", {
      name: "Production Recipes",
      exact: true,
    });
    await expect(menuItemsTab).toHaveAttribute("aria-current", "page");
    // Same-page tabs should work even when the router cannot fetch a new page.
    const menuRoute = "**/codex-preparation-test?*";
    await page.route(menuRoute, (route) => route.abort());
    await componentRecipesTab.click();
    await expect(page).toHaveURL(/\?view=components$/);
    await expect(componentRecipesTab).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("region", { name: "Menu items" })).toHaveCount(
      0,
    );
    await page.goBack();
    await expect(page).toHaveURL(/\?menu=1$/);
    await expect(menuItemsTab).toHaveAttribute("aria-current", "page");
    await expect(
      page.getByRole("region", { name: "Menu items" }),
    ).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(/\?view=components$/);
    await expect(componentRecipesTab).toHaveAttribute("aria-current", "page");
    const newComponent = page.getByRole("button", {
      name: "New production recipe",
    });
    await newComponent.click();
    await expect(
      page.getByRole("heading", { name: "New production recipe" }),
    ).toBeFocused();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(newComponent).toBeFocused();
    await expect(page.getByLabel("Prepared item name")).toHaveCount(0);
    const recipeButton = page.getByRole("button", {
      name: "Cooked rice 42 portions available",
    });
    await recipeButton.click();
    await expect(
      page.getByRole("heading", { name: "Edit production recipe" }),
    ).toBeFocused();
    await expect(page.getByLabel("Amount per portion")).toHaveValue("0.1");
    const amount = page.getByLabel("Amount per portion");
    await amount.clear();
    await expect(amount).toHaveValue("");
    await amount.pressSequentially("2.1234");
    await expect(amount).toHaveValue("2.1234");
    await amount.fill("0.1");
    await page.getByRole("button", { name: "Add ingredient" }).click();
    await expect(page.getByLabel("Amount per portion").nth(1)).toHaveValue("");
    await page.getByRole("button", { name: "Remove ingredient 2" }).click();
    await page.screenshot({
      path: `test-results/preparation-${width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByLabel("Prepared item name")).toHaveCount(0);
    await expect(recipeButton).toBeFocused();
    await recipeButton.click();
    await page.getByRole("button", { name: "Save recipe" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Production recipe saved." }),
    ).toBeVisible();
    expect(componentRequests).toMatchObject([
      {
        id: cooked,
        name: "Cooked rice",
        recipes: [{ ingredientId: rice, quantity: 0.1 }],
      },
    ]);
    await expect(recipeButton).toBeFocused();
    await menuItemsTab.click();
    await expect(menuItemsTab).toHaveAttribute("aria-current", "page");
    await page.unroute(menuRoute);
    const next = page.getByRole("button", { name: "Next", exact: true });
    const previous = page.getByRole("button", {
      name: "Previous",
      exact: true,
    });
    const dishName = page.getByRole("textbox", { name: "Name", exact: true });
    const recipe = page.getByRole("region", { name: "Recipe per serving" });
    const sellingPrice = page.getByLabel("Selling price (MYR)");
    const availability = page.getByRole("region", { name: "Availability" });
    const newDish = page.getByRole("button", { name: "New dish" });
    const search = page.getByRole("combobox", { name: "Find a dish" });
    await expect(newDish).toBeVisible();
    const searchBounds = await search.boundingBox();
    const newDishBounds = await newDish.boundingBox();
    if (!searchBounds || !newDishBounds)
      throw new Error("Menu search and New dish must both be visible.");
    if (width > 520) {
      expect(newDishBounds.x).toBeGreaterThan(
        searchBounds.x + searchBounds.width,
      );
      expect(newDishBounds.y + newDishBounds.height / 2).toBeCloseTo(
        searchBounds.y + searchBounds.height / 2,
        0,
      );
    } else {
      expect(newDishBounds.y).toBeGreaterThan(
        searchBounds.y + searchBounds.height,
      );
    }
    await newDish.click();
    await expect(previous).toBeDisabled();
    await expect(sellingPrice).toBeHidden();
    await dishName.fill("   ");
    await next.click();
    await expect(dishName).toBeFocused();
    await expect(recipe).toHaveCount(0);
    await dishName.fill("New chicken dish");
    await next.click();
    await expect(recipe.getByRole("heading")).toBeFocused();
    await next.click();
    const ingredientPicker = recipe.getByRole("button", {
      name: /^Recipe ingredient 1:/,
    });
    await expect(ingredientPicker).toBeFocused();
    await expect(
      page.getByText("Choose an ingredient for each recipe row."),
    ).toBeVisible();
    await expect(availability).toHaveCount(0);
    await expect(sellingPrice).toHaveValue("");
    const unitPicker = recipe.getByRole("combobox", {
      name: "Recipe unit 1",
      exact: true,
    });
    await expect(unitPicker).toBeDisabled();
    await ingredientPicker.press("ArrowDown");
    const ingredientSearch = recipe.getByRole("combobox", {
      name: "Search recipe ingredient 1",
    });
    await expect(ingredientSearch).toBeFocused();
    const chickenGroup = recipe.getByRole("treeitem", {
      name: "Chicken",
      exact: true,
    });
    const wing = recipe.getByRole("treeitem", { name: "kepak", exact: true });
    await expect(chickenGroup).toHaveAttribute("aria-expanded", "false");
    await expect(wing).toHaveCount(0);
    await ingredientSearch.fill("kepak");
    await expect(chickenGroup).toBeVisible();
    await ingredientSearch.press("Enter");
    await expect(chickenGroup).toHaveAttribute("aria-expanded", "true");
    await wing.click();
    await expect(ingredientPicker).toHaveText("Chicken · part (kepak)");
    await page.mouse.move(0, 0);
    await ingredientPicker.press("ArrowDown");
    await ingredientSearch.fill("Chicken");
    await ingredientSearch.press("Enter");
    await ingredientSearch.press("ArrowDown");
    await ingredientSearch.press("Enter");
    await expect(ingredientPicker).toHaveText("Chicken (kg)");
    await unitPicker.click();
    const units = recipe.getByRole("listbox", { name: "Recipe unit 1" });
    await units.getByRole("option", { name: "g", exact: true }).click();
    await expect(unitPicker).toHaveText("g");
    await recipe.getByLabel("Quantity per serving 1").fill("200");
    await expect(recipe.getByText("Deducts 0.2 kg per serving")).toBeVisible();
    const priceSummary = recipe.getByRole("status").filter({
      hasText: "Estimated cost",
    });
    await expect(priceSummary).toBeVisible();
    await sellingPrice.fill("0");
    await expect(priceSummary).toContainText(/Loss of RM.* per serving/);
    await recipe.getByRole("button", { name: /Use minimum/ }).click();
    await expect(priceSummary).toContainText(/Profit of RM.* per serving/);
    const newPrice = await sellingPrice.inputValue();
    await next.click();
    await expect(availability.getByRole("heading")).toBeFocused();
    await previous.click();
    await expect(sellingPrice).toHaveValue(newPrice);
    await previous.click();
    await expect(dishName).toHaveValue("New chicken dish");
    expect(requests).toHaveLength(2);
    await page.getByRole("button", { name: "Back to menu" }).click();
    const existingDish = page.getByRole("button", {
      name: /Chicken rice.*30 remaining/,
    });
    await expect(existingDish).toContainText(/Est\..* per serving/);
    await existingDish.click();
    await dishName.fill("Updated chicken rice");
    await next.click();
    await expect(ingredientPicker).toHaveText("Cooked rice (portions)");
    await ingredientPicker.click();
    const ingredientOptions = recipe.getByRole("tree", {
      name: "Recipe ingredient 1",
    });
    await expect(
      ingredientOptions.getByRole("group", { name: "Raw ingredients" }),
    ).toBeVisible();
    await expect(
      ingredientOptions
        .getByRole("group", { name: "Prepared components" })
        .getByRole("treeitem", { name: /Cooked rice/ }),
    ).toHaveAttribute("aria-selected", "true");
    await ingredientSearch.press("Escape");
    await expect(ingredientPicker).toBeFocused();
    await sellingPrice.fill("12.34");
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
    await expect(
      page.getByRole("region", { name: "Menu items" }),
    ).toBeFocused();
    await expect(
      page.getByRole("article", { name: "Updated chicken rice", exact: true }),
    ).toBeVisible();
    expect(requests[2]).toMatchObject({
      name: "Updated chicken rice",
      priceCents: 1234,
      remainingQuantity: 30,
      recipes: [
        { ingredientId: cooked, quantity: 1 },
        { ingredientId: chicken, quantity: 0.2 },
      ],
    });
    role = "employee";
    await page.goto(`${base}/codex-preparation-test`);
    await expect(canPrepare.getByText("Up to 50 portions")).toBeVisible();
    await page.goto(`${base}/codex-preparation-test?view=components`);
    await expect(
      page.getByRole("region", { name: "Menu items" }),
    ).toBeVisible();
    await expect(componentRecipesTab).toHaveCount(0);
    await page
      .getByRole("button", { name: /Updated chicken rice.*30 remaining/ })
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
