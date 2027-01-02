import { expect, test } from "@playwright/test";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

// Exercise the real component with local API fixtures.
const baseUrl = process.env.KITCHENSYNC_TEST_BASE_URL;
const route = "/dashboard/codex-waste-promo-test";
const fixtureDir = path.join(process.cwd(), "src/app", route.slice(1));
const batchA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const batchB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const dishId = "33333333-3333-4333-8333-333333333333";
const chicken = "44444444-4444-4444-8444-444444444444";
let created = false;

test.use({ channel: "chrome", actionTimeout: 15000, navigationTimeout: 30000 });
test.skip(!baseUrl, "Set KITCHENSYNC_TEST_BASE_URL to run browser checks.");

test.beforeAll(async () => {
  await mkdir(fixtureDir);
  created = true;
  await writeFile(
    path.join(fixtureDir, "page.tsx"),
    'import Waste from "@/components/waste-reduction-recommendations";\nexport default function Page() { return <Waste wasteRecords={[]} analysisError="Skipped" />; }\n',
  );
  await expect
    .poll(
      async () => {
        try {
          return (await fetch(baseUrl + route)).status;
        } catch {
          return 0;
        }
      },
      { timeout: 20000 },
    )
    .toBe(200);
});
test.afterAll(async () => {
  if (created) await rm(fixtureDir, { recursive: true });
});

test("only the other batch offers a replacement after AI numbers change", async ({
  page,
}) => {
  const day = (offset: number) =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const batch = (id: string, expiry: string) => ({
    id,
    ingredient_id: chicken,
    quantity: 10,
    received_date: day(-1),
    expiry_date: expiry,
  });
  const dish: Record<string, unknown> = {
    id: dishId,
    name: "Chicken crispy",
    description: "",
    category: "Main Course",
    price_cents: 1000,
    discount_percent: 0,
    available: true,
    remaining_quantity: null,
    image: "/images/customer/chicken-chop.webp",
    recipes: [{ ingredientId: chicken, quantity: 1 }],
  };
  const batches = [batch(batchA, day(2)), batch(batchB, day(3))];
  let discount = 20;

  await page.route("**/api/backend/workspace", (r) =>
    r.fulfill({
      json: {
        role: "owner",
        ingredients: [{ id: chicken, name: "Ayam", unit: "pcs" }],
        batches,
        menu: [dish],
        orders: [],
      },
    }),
  );
  await page.route("**/api/ai/waste-recommendations", (r) =>
    r.fulfill({
      json: {
        recommendations: [batchA, batchB].map((batchId) => ({
          batchId,
          menuItemId: dishId,
          risk: "high",
          promotionCopy: "Try the chicken today.",
          suggestedDiscount: discount,
          suggestedServings: discount / 5,
        })),
      },
    }),
  );
  await page.route("**/api/backend/menu/promo-suggestion", (r) => {
    const body = r.request().postDataJSON();
    Object.assign(dish, {
      suggested_batch_id: body.batchId,
      suggested_batch: {
        batchId: body.batchId,
        ingredient: "Ayam",
        expires: day(2),
        useBy: null,
        received: day(-1),
      },
      suggested_discount_percent: body.discountPercent,
      suggested_promo_servings: body.servings,
      suggested_discount_at: new Date().toISOString(),
    });
    return r.fulfill({ json: { at: dish.suggested_discount_at } });
  });

  await page.goto(baseUrl + route);
  await page.getByRole("button", { name: "AI waste recommendation" }).click();
  const refresh = page.getByRole("button", { name: "Refresh recommendations" });
  const card = (id: string) =>
    page.locator(".waste-recommendation", { hasText: id.slice(-8) });
  const action = (id: string) =>
    card(id).locator(".waste-recommendation-approve");

  await action(batchA).click();
  await expect(action(batchA)).toHaveText("Sent to Menu");
  await expect(action(batchB)).toHaveText("Review replacement");

  // A refresh can return different numbers for the batch already sent.
  discount = 30;
  await refresh.click();
  await expect(action(batchB)).toHaveText("Review replacement");
  await expect(card(batchB)).toContainText("30%");
  await expect(action(batchA)).toHaveText("Sent to Menu");
  await expect(card(batchA)).toContainText("20%");

  await action(batchB).click();
  await page.getByRole("button", { name: "Replace suggestion" }).click();
  await expect(action(batchB)).toHaveText("Sent to Menu");
  await expect(action(batchA)).toHaveText("Review replacement");
  discount = 25;
  await refresh.click();
  await expect(action(batchA)).toHaveText("Review replacement");
  await expect(action(batchB)).toHaveText("Sent to Menu");
  await expect(card(batchB)).toContainText("30%");

  // Stock fell below the six promo servings already sent for batch B.
  batches[1].quantity = 5;
  await refresh.click();
  await expect(action(batchB)).toHaveText("Review update");
});
