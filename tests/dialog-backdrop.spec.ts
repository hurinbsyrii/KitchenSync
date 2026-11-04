import { expect, test, type Page } from "@playwright/test";

// Set KITCHENSYNC_TEST_BASE_URL to a running development server to enable these browser tests.
test.use({ channel: "chrome", viewport: { width: 1280, height: 800 } });
const baseUrl = process.env.KITCHENSYNC_TEST_BASE_URL;
test.skip(!baseUrl, "Set KITCHENSYNC_TEST_BASE_URL to run browser tests.");

async function drag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

async function checkBackdropBehavior(page: Page) {
  const dialog = page.locator("dialog.account-dialog");
  await expect(dialog).toBeVisible();
  const bounds = await dialog.boundingBox();
  expect(bounds).not.toBeNull();
  if (!bounds) throw new Error("Dialog bounds not available");

  // The dialog itself includes padding, so start inside it as well as on content.
  await drag(page, { x: bounds.x + 10, y: bounds.y + 10 }, { x: 5, y: 5 });
  await expect(dialog).toBeVisible();
  const content = dialog.locator("h2");
  const contentBounds = await content.boundingBox();
  expect(contentBounds).not.toBeNull();
  if (!contentBounds) throw new Error("Dialog content bounds not available");
  await drag(
    page,
    { x: contentBounds.x + 5, y: contentBounds.y + 5 },
    { x: 5, y: 5 },
  );
  await expect(dialog).toBeVisible();

  await drag(page, { x: 5, y: 5 }, { x: bounds.x + 10, y: bounds.y + 10 });
  await expect(dialog).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(dialog).not.toBeVisible();
}

test("homepage sign-in dismisses only intentional backdrop clicks", async ({
  page,
}) => {
  await page.goto(`${baseUrl}/`);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await checkBackdropBehavior(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog.account-dialog")).not.toBeVisible();
});

for (const name of ["Sign in", "Privacy", "Terms"]) {
  test(`registration ${name} dialog keeps drag gestures inside`, async ({
    page,
  }) => {
    await page.goto(`${baseUrl}/register`);
    await page.getByRole("button", { name, exact: true }).last().click();
    await checkBackdropBehavior(page);
    await page.getByRole("button", { name, exact: true }).last().click();
    await page.getByRole("button", { name: "Close dialog" }).click();
    await expect(page.locator("dialog.account-dialog")).not.toBeVisible();
  });
}
