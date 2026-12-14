import { expect, test } from "@playwright/test";
import { mkdir, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CustomerOrder } from "../src/components/customer/store";

const base = process.env.KITCHENSYNC_TEST_BASE_URL;
const fixture = path.join(
  process.cwd(),
  "src/app/codex-order-cancellation-test",
);
const id = "11111111-1111-4111-8111-111111111111";
let created = false;
test.use({ channel: "chrome", actionTimeout: 15000 });
test.skip(!base, "Set KITCHENSYNC_TEST_BASE_URL for browser checks.");
test.beforeAll(async () => {
  await mkdir(fixture);
  created = true;
  await writeFile(
    path.join(fixture, "page.tsx"),
    'import Dashboard from "@/components/workspace-dashboard"; export default async function Page({searchParams}:{searchParams:Promise<{stock?:string}>}){const {stock}=await searchParams;return <Dashboard initialTab={stock ? "expiry" : "orders"}/>;}',
  );
  await expect
    .poll(
      async () => (await fetch(`${base}/codex-order-cancellation-test`)).status,
      { timeout: 30000 },
    )
    .toBe(200);
});
test.afterAll(async () => {
  if (!created) return;
  await unlink(path.join(fixture, "page.tsx"));
  await rmdir(fixture);
});

for (const [role, width] of [
  ["owner", 1280],
  ["employee", 390],
] as const) {
  test(`${role} accepts, cancels and sees restored stock at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const order: CustomerOrder = {
      id,
      restaurantId: id,
      restaurantName: "Test kitchen",
      fulfilment: "pickup",
      payment: "cash-pickup",
      address: "",
      status: "PENDING_CONFIRMATION",
      createdAt: new Date().toISOString(),
      lines: [
        {
          itemId: id,
          name: "Chicken rice",
          image: "",
          quantity: 1,
          priceCents: 1000,
        },
      ],
      subtotalCents: 1000,
      serviceCents: 0,
      deliveryCents: 0,
      totalCents: 1000,
    };
    let stock = 10;
    const requests: { id: string; status: string }[] = [];
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/api/backend/account", (route) =>
      route.fulfill({
        json: {
          user: { id: role, email: `${role}@example.test` },
          membership: { company_id: id, role },
          profile: null,
        },
      }),
    );
    await page.route("**/api/backend/dining-tables", (route) =>
      route.fulfill({ json: [] }),
    );
    await page.route("**/api/backend/workspace", (route) =>
      route.fulfill({
        json: {
          role,
          company: {
            id,
            name: "Test kitchen",
            published: true,
            kitchen_open: true,
          },
          orders: [order],
          ingredients: [
            {
              id,
              name: "Chicken",
              unit: "kg",
              unitAmount: 1,
              currentStock: stock,
              minimumStock: 0,
              supplierId: "",
            },
          ],
          batches: [
            {
              id,
              ingredient_id: id,
              quantity: stock,
              received_date: "2026-11-30",
              expiry_date: "2099-12-10",
            },
          ],
          menu: [],
          suppliers: [],
          receipts: [],
          employees: [],
          tables: [],
        },
      }),
    );
    await page.route("**/api/backend/orders/status", (route) => {
      const body = route.request().postDataJSON();
      requests.push(body);
      order.status = body.status;
      stock += body.status === "CANCELLED" ? 2 : -2;
      return route.fulfill({ json: { ok: true } });
    });
    await page.goto(`${base}/codex-order-cancellation-test`);
    await page
      .getByRole("button", { name: "Start preparing", exact: true })
      .click();
    const cancel = page.getByRole("button", {
      name: "Cancel order",
      exact: true,
    });
    await expect(cancel).toBeEnabled();
    expect(stock).toBe(8);
    page.once("dialog", (dialog) => dialog.dismiss());
    await cancel.click();
    expect(requests).toHaveLength(1);
    page.once("dialog", async (dialog) => {
      expect(dialog.message()).toContain("original stock batches");
      await dialog.accept();
    });
    await cancel.click();
    await expect(cancel).toHaveCount(0);
    expect(requests).toEqual([
      { id, status: "CONFIRMED" },
      { id, status: "CANCELLED" },
    ]);
    expect(stock).toBe(10);
    await page
      .getByRole("button", { name: "Order history", exact: false })
      .click();
    await expect(
      page.getByRole("table").getByText("Cancelled", { exact: true }),
    ).toBeVisible();
    await page.goto(`${base}/codex-order-cancellation-test?stock=1`);
    const stockRow = page
      .getByRole("table", { name: "Usable stock", exact: true })
      .locator("tr.stock-expiry-summary");
    await expect(stockRow).toHaveCount(1);
    await expect(stockRow.locator(".stock-expiry-quantity > div")).toHaveText(
      "10 kg",
    );
    await expect(stockRow).toContainText("10 Dec 2099");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  });
}
