import { expect, test } from "@playwright/test";
import { mkdir, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const baseUrl = process.env.KITCHENSYNC_TEST_BASE_URL;
const fixtureDir = path.join(
  process.cwd(),
  "src/app/codex-dashboard-theme-test",
);
let created = false;
test.use({ channel: "chrome" });
test.skip(!baseUrl, "Set KITCHENSYNC_TEST_BASE_URL to run browser checks.");
test.beforeAll(async () => {
  await mkdir(fixtureDir);
  created = true;
  await writeFile(
    path.join(fixtureDir, "page.tsx"),
    `import Dashboard from "@/components/workspace-dashboard";
export default function Page(){return <Dashboard/>;}`,
  );
});
test.afterAll(async () => {
  if (!created) return;
  await unlink(path.join(fixtureDir, "page.tsx"));
  await rmdir(fixtureDir);
});

for (const width of [1280, 390]) {
  test(`dashboard keeps the café theme and usable tabs at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/backend/account", (route) =>
      route.fulfill({
        json: {
          user: { id: "owner", email: "owner@example.test" },
          membership: { company_id: "company", role: "owner" },
          profile: null,
        },
      }),
    );
    await page.route("**/api/backend/workspace", (route) =>
      route.fulfill({
        json: {
          role: "owner",
          company: {
            id: "company",
            name: "KitchenSync Café",
            address: "",
            description: "",
            cuisine: "Local",
            delivery_fee_cents: 300,
            published: false,
          },
          ingredients: [
            {
              id: "ingredient",
              name: "Flour",
              unit: "kg",
              currentStock: 5,
              minimumStock: 2,
            },
          ],
          suppliers: [],
          menu: [],
          receipts: [],
          orders: [],
          batches: [],
          employees: [],
        },
      }),
    );
    await page.route("**/api/backend/forecast", (route) =>
      route.fulfill({ json: { days: 28, orders: 0, items: [] } }),
    );
    await page.goto(`${baseUrl}/codex-dashboard-theme-test`);
    await expect(
      page.getByRole("heading", { name: "A little more in sync." }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Stock on hand" }),
    ).toBeVisible();
    const headingFont = await page
      .locator("h1")
      .evaluate((element) => getComputedStyle(element).fontFamily);
    expect(headingFont).toContain("Georgia");
    expect(
      await page
        .locator(".backend-workspace")
        .evaluate((element) => getComputedStyle(element).backgroundColor),
    ).toBe("rgb(247, 244, 239)");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `output/dashboard-theme-${width}.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Restaurant settings" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Menu and recipes" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}
