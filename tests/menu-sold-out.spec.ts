import { expect, test } from "@playwright/test";
import { mkdir, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const base = process.env.KITCHENSYNC_TEST_BASE_URL;
const fixture = path.join(process.cwd(), "src/app/codex-menu-sold-out-test");
const restaurantId = "11111111-1111-4111-8111-111111111111";
const itemId = "22222222-2222-4222-8222-222222222222";
const tableId = "33333333-3333-4333-8333-333333333333";
let created = false;
test.use({ channel: "chrome" });
test.skip(!base, "Set KITCHENSYNC_TEST_BASE_URL for browser checks.");
test.beforeAll(async () => {
  await mkdir(fixture);
  created = true;
  await writeFile(
    path.join(fixture, "page.tsx"),
    'import { Suspense } from "react"; import MenuPage from "@/components/menu-page"; export default function Page() { return <Suspense><MenuPage /></Suspense>; }',
  );
});
test.afterAll(async () => {
  if (!created) return;
  await unlink(path.join(fixture, "page.tsx"));
  await rmdir(fixture);
});

for (const role of ["employee", "owner"] as const) {
  test(`${role} toggles only the selected dish without dimming other switches`, async ({
    page,
  }) => {
    const secondId = "44444444-4444-4444-8444-444444444444";
    const items = [
      { id: itemId, name: "Ribeye steak", sold_out: false },
      { id: secondId, name: "Chicken rice", sold_out: false },
    ];
    const requests: string[] = [];
    let reverseMenu = false;
    let releaseSave = () => {};
    const pendingSave = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    await page.route("**/api/backend/**", async (route) => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      let json: unknown = {};
      if (pathname.endsWith("/workspace")) {
        json = {
          role,
          company: {
            id: restaurantId,
            name: "Test kitchen",
            published: true,
            kitchen_open: true,
          },
          ingredients: [],
          suppliers: [],
          receipts: [],
          orders: [],
          batches: [],
          employees: [],
          menu: (reverseMenu ? [...items].reverse() : items).map((item) => ({
            ...item,
            category: "Main Course",
            description: "",
            image: "/images/customer/chicken-chop.webp",
            price_cents: 500,
            available: true,
            remaining_quantity: 5,
            available_quantity: 5,
            recipes: [],
          })),
        };
      } else if (pathname.endsWith("/menu/sold-out")) {
        const body = request.postDataJSON();
        requests.push(body.itemId);
        await pendingSave;
        const item = items.find((item) => item.id === body.itemId);
        expect(item).toBeDefined();
        item!.sold_out = body.soldOut;
        reverseMenu = !reverseMenu;
        json = { ok: true };
      } else if (pathname.endsWith("/account")) {
        json = { user: null, membership: null, profile: null };
      }
      await route.fulfill({ json });
    });
    await page.goto(`${base}/codex-menu-sold-out-test`);
    const ribeye = page.getByRole("switch", {
      name: "Temporarily sold out for Ribeye steak",
    });
    const chicken = page.getByRole("switch", {
      name: "Temporarily sold out for Chicken rice",
    });
    await expect(ribeye).not.toBeChecked();
    await expect(chicken).not.toBeChecked();
    const initialOrder = await page
      .getByRole("switch")
      .evaluateAll((switches) =>
        switches.map((item) => item.getAttribute("aria-label")),
      );
    try {
      await ribeye.click();
      await expect(ribeye).toBeDisabled();
      await expect(ribeye).toContainText("Saving...");
      await expect(chicken).toBeEnabled();
      await expect(chicken).not.toBeChecked();
      await expect(chicken).toContainText("Off");
      expect(requests).toEqual([itemId]);
    } finally {
      releaseSave();
    }
    await expect(ribeye).toBeChecked();
    await expect(ribeye).toBeEnabled();
    await expect(chicken).not.toBeChecked();
    const nextRead = page.waitForResponse("**/api/backend/workspace");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await nextRead;
    // Saving a PostgreSQL row can change an unordered workspace response.
    // Cards must stay in place so the next click still targets the same dish.
    await expect
      .poll(() =>
        page
          .getByRole("switch")
          .evaluateAll((switches) =>
            switches.map((item) => item.getAttribute("aria-label")),
          ),
      )
      .toEqual(initialOrder);
    await chicken.click();
    await expect(chicken).toBeChecked();
    await expect(ribeye).toBeChecked();
    await ribeye.click();
    await expect(ribeye).not.toBeChecked();
    await expect(chicken).toBeChecked();
    expect(requests).toEqual([itemId, secondId, itemId]);
    await page.reload();
    await expect(ribeye).not.toBeChecked();
    await expect(chicken).toBeChecked();
  });
}

for (const role of ["employee", "owner"] as const) {
  for (const width of [1280, 390]) {
    test(`${role} can pause and restore a dish, including a saved cart at ${width}px`, async ({
      context,
      page: staff,
    }) => {
      test.setTimeout(60000);
      let soldOut = false;
      let remainingQuantity = 5;
      let failSave = false;
      let orders = 0;
      await context.route("**/api/backend/**", async (route) => {
        const request = route.request();
        const pathname = new URL(request.url()).pathname;
        let json: unknown = {};
        if (pathname.endsWith("/menu/sold-out")) {
          const body = request.postDataJSON();
          expect(body.itemId).toBe(itemId);
          expect(typeof body.soldOut).toBe("boolean");
          if (failSave) {
            await route.fulfill({
              status: 503,
              json: { error: "Could not save availability." },
            });
            return;
          }
          soldOut = body.soldOut;
          json = { ok: true };
        } else if (pathname.endsWith("/workspace")) {
          json = {
            role,
            company: {
              id: restaurantId,
              name: "Test kitchen",
              published: true,
              kitchen_open: true,
            },
            ingredients: [],
            suppliers: [],
            receipts: [],
            orders: [],
            batches: [],
            employees: [],
            menu: [
              {
                id: itemId,
                name: "Test dish",
                category: "Main Course",
                description: "A fresh meal",
                image: "/images/customer/chicken-chop.webp",
                price_cents: 500,
                available: true,
                sold_out: soldOut,
                remaining_quantity: 5,
                available_quantity: 5,
                recipes: [],
              },
            ],
          };
        } else if (pathname.endsWith("/catalog")) {
          json = [
            {
              id: restaurantId,
              name: "Test kitchen",
              cuisine: "Local",
              cuisineLabel: "Local",
              address: "Test address",
              description: "Fresh food",
              image: "/images/customer/restaurant-interior.webp",
              rating: 0,
              reviews: 0,
              preparationMinutes: "Ask the restaurant",
              available: true,
              halal: false,
              menu: [
                {
                  id: itemId,
                  name: "Test dish",
                  category: "Main Course",
                  description: "A fresh meal",
                  image: "/images/customer/chicken-chop.webp",
                  priceCents: 500,
                  available: !soldOut,
                  remainingQuantity,
                },
              ],
            },
          ];
        } else if (pathname.endsWith("/table")) {
          json = { restaurantId, label: "Table 1" };
        } else if (pathname.endsWith("/account")) {
          json = { user: null, membership: null, profile: null };
        } else if (pathname.endsWith("/orders")) {
          if (request.method() === "POST") orders++;
          json = [];
        }
        await route.fulfill({ json });
      });
      await context.addInitScript(() => {
        sessionStorage.setItem("ks-customer-entry-v2", "yes");
        sessionStorage.setItem(
          "ks-customer-visit-v1",
          JSON.stringify({ mode: "guest", token: "a".repeat(64) }),
        );
      });
      await staff.setViewportSize({ width, height: 900 });
      await staff.goto(`${base}/codex-menu-sold-out-test`);
      const toggle = staff.getByRole("switch", {
        name: "Temporarily sold out for Test dish",
      });
      await expect(toggle).not.toBeChecked();
      const customer = await context.newPage();
      await customer.setViewportSize({ width, height: 900 });
      const menuUrl = `${base}/customer/restaurants/${restaurantId}?table=${tableId}`;
      await customer.goto(menuUrl);
      await customer.getByRole("button", { name: "Add", exact: true }).click();
      await expect(
        customer.getByRole("link", { name: "Cart, 1 items" }),
      ).toBeVisible();

      failSave = true;
      await toggle.click();
      await expect(
        staff
          .getByRole("alert")
          .filter({ hasText: "Could not save availability." }),
      ).toBeVisible();
      await expect(toggle).not.toBeChecked();
      failSave = false;
      await toggle.click();
      await expect(toggle).toBeChecked();
      await expect(
        staff.getByRole("article", { name: "Test dish", exact: true }),
      ).toContainText("5 remaining");
      await staff.reload();
      await expect(toggle).toBeChecked();
      await customer.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(
        customer.getByRole("button", {
          name: "Temporarily unavailable",
          exact: true,
        }),
      ).toBeDisabled();
      const dish = customer.locator('.ks-menu-item[data-sold-out="true"]');
      await expect(dish).toBeVisible();
      await expect(dish.locator(".ks-menu-sold-out")).toHaveText(
        "Temporarily unavailable",
      );
      await expect(dish.locator(".ks-food-image")).toHaveCSS(
        "filter",
        "grayscale(1)",
      );
      await customer.goto(`${base}/customer/cart?table=${tableId}`);
      await expect(
        customer.getByRole("link", { name: /Continue to checkout/ }),
      ).toHaveAttribute("aria-disabled", "true");
      await expect(
        customer.getByText("Temporarily unavailable", { exact: true }),
      ).toBeVisible();
      await customer.goto(`${base}/customer/checkout?table=${tableId}`);
      await expect(
        customer.getByRole("button", { name: "Place Order", exact: true }),
      ).toBeDisabled();
      expect(orders).toBe(0);

      await toggle.click();
      await expect(toggle).not.toBeChecked();
      await customer.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(
        customer.getByRole("button", { name: "Place Order", exact: true }),
      ).toBeEnabled();
      await customer.goto(menuUrl);
      await expect(
        customer.getByRole("button", { name: "Add", exact: true }),
      ).toBeEnabled();
      remainingQuantity = 0;
      await customer.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(
        customer.getByRole("button", { name: "Sold Out", exact: true }),
      ).toBeDisabled();
      await expect(dish.locator(".ks-menu-sold-out")).toHaveText("Sold Out");
      await staff.screenshot({
        path: `.next/menu-toggle-${role}-${width}.png`,
        fullPage: true,
      });
      for (const page of [staff, customer]) {
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
      }
    });
  }
}
