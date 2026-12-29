import { expect, test } from "@playwright/test";
import { mkdir, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

// This opt-in test uses a temporary route to exercise the real component with
// mocked API responses, without creating accounts or data in Supabase.
const baseUrl = process.env.KITCHENSYNC_TEST_BASE_URL;
const fixtureDir = path.join(
  process.cwd(),
  "src",
  "app",
  "codex-ingredient-ui-test",
);
const fixtureFile = path.join(fixtureDir, "page.tsx");
let fixtureCreated = false;

test.use({ channel: "chrome", viewport: { width: 1280, height: 800 } });
test.skip(!baseUrl, "Set KITCHENSYNC_TEST_BASE_URL to run browser tests.");

test.beforeAll(async () => {
  await mkdir(fixtureDir);
  fixtureCreated = true;
  await writeFile(
    fixtureFile,
    `import IngredientSetup from "@/app/ingredient/setup/setup";
import "@/app/employees/new/employee.css";
import "@/app/ingredient/setup/setup.css";
import "@/components/workspace-dashboard.css";
export default async function Page({ searchParams }: { searchParams: Promise<{ suppliers?: string }> }) {
  return <IngredientSetup view={(await searchParams).suppliers ? "suppliers" : "inventory"} />;
}
`,
  );
});

test.afterAll(async () => {
  if (!fixtureCreated) return;
  await unlink(fixtureFile).catch(() => {});
  await rmdir(fixtureDir);
});

for (const role of ["owner", "employee"] as const) {
  test(`${role} can view Inventory and Suppliers`, async ({ page }) => {
    const savedIngredients: { minimumStock: number; unit: string }[] = [];
    await page.route("**/api/backend/ingredients", (route) => {
      savedIngredients.push(route.request().postDataJSON());
      return route.fulfill({ json: { id: "new-ingredient" } });
    });
    await page.route("**/api/backend/account", (route) =>
      route.fulfill({
        json: {
          user: { id: "user", email: "test@example.test" },
          membership: { company_id: "company", role },
          profile: null,
        },
      }),
    );
    await page.route("**/api/backend/workspace", (route) =>
      route.fulfill({
        json: {
          role,
          batches: [],
          ingredients: [
            {
              id: "ingredient",
              name: "Flour",
              unitAmount: 1,
              unit: "kg",
              minimumStock: 3,
              currentStock: 0,
              supplierId: "supplier",
            },
          ],
          suppliers: [
            {
              id: "supplier",
              name: "Flour Supplier",
              contactPerson: "Aina",
              phone: "0123456789",
              email: "supplier@example.test",
              address: "Test address",
            },
          ],
        },
      }),
    );
    await page.goto(`${baseUrl}/codex-ingredient-ui-test`);
    await expect(
      page.getByRole("heading", { name: "Ingredients and batches" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: "AI recommended purchase quantities",
      }),
    ).toBeVisible();
    const planningPeriod = page.getByLabel("Planning period");
    await expect(planningPeriod).toContainText("7 days");
    await planningPeriod.click();
    await page.getByRole("option", { name: "14 days" }).click();
    await expect(
      page.getByRole("cell", { name: "14 days", exact: true }),
    ).toHaveCount(1);
    await page.getByLabel("Safety stock method").selectOption("percentage");
    await expect(page.getByLabel("Safety percentage")).toBeVisible();
    await expect(
      page.getByRole("rowheader", { name: /^Flour\b/ }).first(),
    ).toBeVisible();
    const flourRow = page
      .getByRole("table", { name: "Out of stock" })
      .getByRole("row", { name: /^Flour/ });
    await expect(flourRow).toContainText("0 batches");
    await expect(flourRow).toContainText("Out of stock");
    await expect(flourRow).toContainText("Min. 3 kg");
    const addIngredient = page.getByRole("button", {
      name: /^Add ingredient$/i,
    });
    const editIngredient = page.getByRole("button", { name: "Edit Flour" });
    if (role === "owner") {
      await expect(addIngredient).toBeEnabled();
      await expect(editIngredient).toBeEnabled();
      await editIngredient.click();
      const editDialog = page.getByRole("dialog", { name: "Edit Ingredient" });
      const desktopViewport = page.viewportSize()!;
      for (const viewport of [desktopViewport, { width: 390, height: 700 }]) {
        await page.setViewportSize(viewport);
        await expect(editDialog).toBeVisible();
        const bounds = (await editDialog.boundingBox())!;
        expect(
          Math.abs(bounds.x + bounds.width / 2 - viewport.width / 2),
        ).toBeLessThan(1);
        expect(
          Math.abs(bounds.y + bounds.height / 2 - viewport.height / 2),
        ).toBeLessThan(1);
      }
      await page.setViewportSize(desktopViewport);
      await expect(
        page.getByRole("dialog").getByLabel("Supplier Name"),
      ).toHaveCount(0);
      await expect(page.getByRole("dialog")).toContainText(
        "There are no stock batches for this ingredient.",
      );
      await expect(page.getByLabel("Minimum Stock Level")).toHaveValue("3");
      await expect(page.getByLabel("Current Stock Level")).toHaveAttribute(
        "readonly",
        "",
      );
      await expect(
        page.getByRole("dialog").getByRole("link", { name: "Receive stock" }),
      ).toHaveAttribute("href", "/inventory/receive");
      await page.getByRole("button", { name: "Close dialog" }).click();
      await addIngredient.click();
      const dialog = page.getByRole("dialog");
      const measurement = dialog.getByLabel("Measurement", { exact: true });
      const minimum = dialog.getByLabel("Minimum Stock Level");
      for (const [unit, limit] of [
        ["kg", "2"],
        ["g", "2000"],
        ["ml", "2000"],
        ["l", "2"],
        ["pcs", "10"],
        ["pack", "5"],
        ["part", "10"],
      ]) {
        await measurement.selectOption(unit);
        await expect(minimum).toHaveValue(limit);
        await expect(minimum).toHaveAttribute("min", limit);
      }
      await measurement.selectOption("kg");
      await dialog.getByLabel("Ingredient Name").fill("Rice");
      await dialog.getByLabel("Amount", { exact: true }).fill("1");
      await dialog.getByLabel("Supplier Name").selectOption("supplier");
      await minimum.fill("1");
      await dialog
        .getByRole("button", { name: /^Add ingredient$/i, exact: true })
        .click();
      await expect(minimum).toHaveAttribute("aria-invalid", "true");
      expect(savedIngredients).toHaveLength(0);
      await minimum.fill("3");
      await dialog
        .getByRole("button", { name: /^Add ingredient$/i, exact: true })
        .click();
      await expect(dialog).not.toBeVisible();
      expect(savedIngredients).toMatchObject([{ unit: "kg", minimumStock: 3 }]);
      await expect(
        page.getByRole("link", { name: "Team", exact: true }),
      ).toBeVisible();
    } else {
      await expect(addIngredient).toHaveCount(0);
      await expect(editIngredient).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: "Team", exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByText(
          "Only the company owner can add, edit, or delete ingredients.",
          { exact: false },
        ),
      ).toBeVisible();
    }
    const suppliers = page.getByRole("link", {
      name: "Suppliers",
      exact: true,
    });
    await expect(suppliers).toHaveAttribute("href", "/suppliers");
    await page.goto(`${baseUrl}/codex-ingredient-ui-test?suppliers=1`);
    await expect(
      page.getByRole("heading", { name: "Suppliers", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Ingredients and batches" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Supplier Management" }),
    ).toBeVisible();
    await expect(
      page.getByRole("cell", { name: /^Flour Supplier/ }),
    ).toBeVisible();
    if (role === "owner")
      await expect(
        page.getByRole("button", { name: "Add Supplier" }),
      ).toBeEnabled();
    else
      await expect(
        page.getByRole("button", { name: "Add Supplier" }),
      ).toBeDisabled();
  });
}
