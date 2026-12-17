import { expect, test } from "@playwright/test";
import { mkdir, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Batch } from "../src/lib/backend/types";
import type { InventoryTransaction } from "../src/lib/inventory";

const base = process.env.KITCHENSYNC_TEST_BASE_URL;
const fixtureDir = path.join(process.cwd(), "src/app/codex-receive-stock-test");
const ingredientId = "11111111-1111-4111-8111-111111111111";
const supplierId = "22222222-2222-4222-8222-222222222222";
const pieceId = "33333333-3333-4333-8333-333333333333";
let created = false;
test.use({
  channel: "chrome",
  timezoneId: "America/Los_Angeles",
  actionTimeout: 15000,
});
test.skip(!base, "Set KITCHENSYNC_TEST_BASE_URL for browser checks.");
test.beforeAll(async () => {
  await mkdir(fixtureDir);
  created = true;
  await writeFile(
    path.join(fixtureDir, "page.tsx"),
    `import InventoryPage from "@/components/inventory-page";
import IngredientSetup from "@/app/ingredient/setup/setup";
import "@/app/ingredient/setup/setup.css";
import "@/app/employees/new/employee.css";
import "@/components/workspace-dashboard.css";
import "@/app/inventory/inventory.css";
export default async function Page({searchParams}:{searchParams:Promise<{view?:string}>}){const {view}=await searchParams;return view === "stock" ? <IngredientSetup/> : <InventoryPage/>;}`,
  );
  await expect
    .poll(
      async () => (await fetch(`${base}/codex-receive-stock-test`)).status,
      { timeout: 30000 },
    )
    .toBe(200);
});
test.afterAll(async () => {
  if (!created) return;
  await unlink(path.join(fixtureDir, "page.tsx"));
  await rmdir(fixtureDir);
});

for (const mode of ["Gemini", "on-device fallback"] as const) {
  test(`receipt scanning opens an editable draft using ${mode}`, async ({
    page,
  }) => {
    const fromCamera = mode === "Gemini";
    const filename = fromCamera ? "receipt.png" : "receipt.pdf";
    if (fromCamera) await page.setViewportSize({ width: 390, height: 900 });
    const workspace = {
      role: "owner",
      company: { id: "receipt-scan", name: "Test Kitchen" },
      ingredients: [],
      suppliers: [],
      receipts: [],
      batches: [],
      orders: [],
      menu: [],
      employees: [],
    };
    await page.route("**/api/backend/**", (route) => {
      const endpoint = new URL(route.request().url()).pathname
        .split("/")
        .at(-1);
      return route.fulfill({ json: endpoint === "workspace" ? workspace : [] });
    });
    let scanned = false;
    await page.route("**/api/receipts/scan", async (route) => {
      expect(route.request().method()).toBe("POST");
      expect(route.request().headers()["content-type"]).toContain(
        "multipart/form-data",
      );
      expect(
        route
          .request()
          .postDataBuffer()
          ?.includes(Buffer.from(`filename="${filename}"`)),
      ).toBe(true);
      scanned = true;
      if (mode === "on-device fallback") {
        return route.fulfill({
          status: 503,
          json: { error: "Gemini scanning is unavailable." },
        });
      }
      return route.fulfill({
        json: {
          receipt: {
            receipt_number: "GEMINI-001",
            supplier: "Gemini Test Supplier",
            purchase_date: "2026-10-12",
            currency: "MYR",
            total_amount: 6,
            items: [
              {
                ingredient_name: "Gemini Flour",
                quantity: 2,
                unit: "kg",
                unit_price: 3,
                total_price: 6,
              },
            ],
          },
        },
      });
    });
    await page.goto(`${base}/codex-receive-stock-test`);
    await page
      .getByRole("button", { name: "Receive stock", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Scan a receipt", exact: true })
      .click();
    const photoInput = page.getByLabel("Capture receipt photo");
    const fileInput = page.getByLabel("Upload purchase receipt");
    await expect(photoInput).toHaveAttribute("capture", "environment");
    await expect(fileInput).not.toHaveAttribute("capture");
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page
        .getByRole("button", {
          name: fromCamera ? "Take photo" : "Choose receipt",
          exact: true,
        })
        .click(),
    ]);
    expect(await chooser.element().getAttribute("aria-label")).toBe(
      fromCamera ? "Capture receipt photo" : "Upload purchase receipt",
    );
    await chooser.setFiles(path.join("tests", "fixtures", filename));
    await page
      .getByRole("button", { name: "Scan receipt", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: /Delivery details/ }),
    ).toBeVisible();
    expect(scanned).toBe(true);
    if (mode === "Gemini") {
      const receiptNumber = page.getByLabel("Receipt number (optional)");
      await expect(receiptNumber).toHaveValue("GEMINI-001");
      await expect(
        page.getByLabel("Ingredient name *", { exact: true }),
      ).toHaveValue("Gemini Flour");
      await receiptNumber.fill("REVIEWED-001");
      await expect(receiptNumber).toHaveValue("REVIEWED-001");
    } else {
      await expect(
        page.getByText(
          "Gemini was unavailable, so the receipt was scanned on this device.",
        ),
      ).toBeVisible();
      await expect(
        page.getByLabel("Ingredient name *", { exact: true }).first(),
      ).toHaveValue("Flour");
    }
  });
}

for (const width of [1280, 390]) {
  test(`supplier delivery dates reach Inventory as separate batches at ${width}px`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: 900 });
    await page.clock.setFixedTime(Date.parse("2026-11-30T16:30:00Z"));
    const batches: Batch[] = [];
    const receipts: InventoryTransaction[] = [];
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/api/backend/account", (route) =>
      route.fulfill({
        json: {
          user: { id: "owner", email: "owner@example.test" },
          membership: { company_id: "company", role: "owner" },
          profile: null,
        },
      }),
    );
    await page.route("**/api/backend/receipt-aliases", (route) =>
      route.fulfill({ json: [] }),
    );
    await page.route("**/api/backend/stock/split-sources?*", (route) =>
      route.fulfill({
        json: [
          {
            id: "rice-split",
            sourceIngredientId: ingredientId,
            partName: "pcs",
          },
        ],
      }),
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
          employees: [],
          menu: [],
          batches,
          receipts,
          suppliers: [{ id: supplierId, name: "Flour Supplier" }],
          ingredients: [
            {
              id: ingredientId,
              name: "Flour",
              unit: "kg",
              unitAmount: 1,
              currentStock: batches.reduce(
                (sum, batch) =>
                  sum +
                  (batch.ingredient_id === ingredientId ? batch.quantity : 0),
                0,
              ),
              minimumStock: 2,
              supplierId,
            },
            {
              id: pieceId,
              name: "Flour · part (pcs)",
              kind: "raw",
              unit: "part (pcs)",
              currentStock: 4,
              minimumStock: 0,
            },
          ],
        },
      }),
    );
    await page.route("**/api/backend/receipts", async (route) => {
      const transaction = route
        .request()
        .postDataJSON() as InventoryTransaction;
      receipts.push({ ...transaction, confirmed_at: "2026-11-30T16:30:00Z" });
      for (const item of transaction.items) {
        const received = {
          id: item.id,
          ingredient_id: item.ingredient_id!,
          quantity:
            Number(item.quantity) - (item.conversion?.sourceQuantity ?? 0),
          received_date: item.received_date,
          expiry_date: item.expiry_date,
        };
        batches.push(received);
        if (item.conversion) {
          batches.push({
            ...received,
            id: "converted-pieces",
            preparation_id: "rice-split",
            ingredient_id: pieceId,
            source_batch_id: item.id,
            quantity: item.conversion.parts[0].quantity,
          });
        }
      }
      await route.fulfill({ json: { id: transaction.id } });
    });
    await page.goto(`${base}/codex-receive-stock-test`);
    await expect
      .poll(async () =>
        page
          .locator(".inventory-body")
          .evaluate((element) => element.clientWidth),
      )
      .toBeGreaterThan(width > 640 ? 900 : 300);
    const history = page.getByRole("region", { name: "Recent deliveries" });
    const receiveStock = history.getByRole("button", { name: "Receive stock" });
    await expect(history).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Scan a receipt" }),
    ).toBeHidden();
    await receiveStock.click();
    const deliveryMethod = page.getByRole("dialog", { name: "Add delivery" });
    await expect(deliveryMethod).toBeVisible();
    const [scanOption, manualOption] = await deliveryMethod
      .locator(".inventory-delivery-options")
      .getByRole("button")
      .evaluateAll((buttons) =>
        buttons.map((button) => {
          const { top, left, right } = button.getBoundingClientRect();
          return { top, left, right };
        }),
      );
    expect(scanOption.top).toBe(manualOption.top);
    expect(scanOption.right).toBeLessThan(manualOption.left);
    await page.keyboard.press("Escape");
    await expect(deliveryMethod).toBeHidden();
    await expect(receiveStock).toBeFocused();
    await receiveStock.click();
    await deliveryMethod
      .getByRole("button", { name: "Scan a receipt" })
      .click();
    await expect(deliveryMethod).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Choose receipt" }),
    ).toBeVisible();
    await expect(history).toBeHidden();
    const backToHistory = page.getByRole("button", {
      name: "Back to recent deliveries",
    });
    await backToHistory.click();
    await receiveStock.click();
    await deliveryMethod
      .getByRole("button", { name: "Enter delivery manually" })
      .click();
    await expect(deliveryMethod).toBeHidden();
    const supplierDropdown = page.getByRole("combobox", {
      name: "Receipt supplier",
    });
    await supplierDropdown.press("ArrowDown");
    const supplierOptions = page.getByRole("listbox", {
      name: "Receipt suppliers",
    });
    await expect(supplierOptions).toBeVisible();
    await supplierDropdown.press("ArrowDown");
    await supplierDropdown.press("Enter");
    await expect(supplierOptions).toBeHidden();
    await expect(supplierDropdown).toHaveText("Flour Supplier");
    await page.getByLabel("Purchase date (if known)").fill("2026-11-30");
    await backToHistory.click();
    await history.getByRole("button", { name: "Resume delivery" }).click();
    await expect(page.getByLabel("Purchase date (if known)")).toHaveValue(
      "2026-11-30",
    );
    const row1 = page.getByRole("listitem", {
      name: "Ingredient 1",
      exact: true,
    });
    await row1
      .getByLabel("Stock ingredient", { exact: false })
      .selectOption(ingredientId);
    await row1.getByLabel("Quantity", { exact: false }).fill("5");
    await row1.getByLabel("Total price", { exact: false }).fill("15");
    await expect(row1).toContainText("MYR 3.00 / kg");
    await expect(
      row1.getByLabel("Received date", { exact: false }),
    ).toHaveValue("2026-12-01");
    await page
      .getByRole("button", { name: "Review update", exact: true })
      .click();
    await expect(
      row1.getByLabel("Expiry date", { exact: false }),
    ).toHaveAttribute("aria-invalid", "true");
    expect(receipts).toHaveLength(0);
    await row1.getByLabel("Expiry date", { exact: false }).fill("2026-11-30");
    await page
      .getByRole("button", { name: "Review update", exact: true })
      .click();
    await expect(
      row1.getByLabel("Expiry date", { exact: false }),
    ).toHaveAttribute("aria-invalid", "true");
    await row1.getByLabel("Expiry date", { exact: false }).fill("2026-12-03");
    await row1.getByRole("button", { name: "Split ingredient" }).click();
    const dialog = page.getByRole("dialog", { name: "Convert Flour" });
    await expect(dialog).toContainText("Expires 2026-12-03");
    await expect(dialog.locator('input[type="datetime-local"]')).toHaveCount(0);
    await dialog.getByLabel("Pieces produced").fill("4");
    await dialog.getByRole("button", { name: "Confirm conversion" }).click();
    await expect(dialog).toHaveCount(0);
    await page
      .getByRole("button", { name: "Add ingredient", exact: true })
      .click();
    const row2 = page.getByRole("listitem", {
      name: "Ingredient 2",
      exact: true,
    });
    await row2
      .getByLabel("Stock ingredient", { exact: false })
      .selectOption(ingredientId);
    await row2.getByLabel("Quantity", { exact: false }).fill("2");
    await row2.getByLabel("Total price", { exact: false }).fill("6");
    await row2.getByLabel("Expiry date", { exact: false }).fill("2026-12-10");
    await expect
      .poll(async () =>
        page
          .locator(".inventory-body")
          .evaluate((element) => element.clientWidth),
      )
      .toBeGreaterThan(width > 640 ? 900 : 300);
    await page.screenshot({
      path: `test-results/receive-stock-${width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page
      .getByRole("button", { name: "Review update", exact: true })
      .click();
    const summary = page.getByRole("region", { name: "Confirmation summary" });
    await expect(summary).toContainText("2026-12-03");
    await expect(summary).toContainText("2026-12-10");
    await page
      .getByRole("button", { name: "Confirm stock update", exact: true })
      .click();
    await expect(
      page.getByText("Delivery saved.", { exact: false }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "View inventory" }),
    ).toHaveAttribute("href", "/inventory");
    expect(receipts).toHaveLength(1);
    expect(receipts[0].receipt.supplier_id).toBe(supplierId);
    expect(receipts[0].items[0].conversion).toEqual({
      sourceQuantity: 1,
      parts: [{ partName: "pcs", quantity: 4, unitPrice: 0.75 }],
    });
    expect(receipts[0].items[1].conversion).toBeUndefined();
    expect(receipts[0].items.map((item) => item.expiry_date)).toEqual([
      "2026-12-03",
      "2026-12-10",
    ]);
    await backToHistory.click();
    await expect(history).toBeVisible();
    await expect(receiveStock).toBeVisible();
    await page.goto(`${base}/codex-receive-stock-test?view=stock`);
    const stock = page.getByRole("table", {
      name: "Available stock",
      exact: true,
    });
    await expect(stock.locator(".stock-expiry-summary")).toHaveCount(1);
    const flour = stock.getByRole("button", { name: /^Flour/ });
    await expect(flour).toContainText("2 batches");
    await flour.click();
    const stockRows = stock.locator("tr.stock-expiry-batch");
    await expect(stockRows).toHaveCount(2);
    await expect(stockRows.nth(0)).toContainText("3 Dec 2026");
    await expect(stockRows.nth(0)).toContainText(/4 kg\s*Raw/);
    await expect(stockRows.nth(0)).toContainText(/4 pcs\s*Converted/);
    await expect(stockRows.nth(1)).toContainText("10 Dec 2026");
    expect(errors).toEqual([]);
  });
}
