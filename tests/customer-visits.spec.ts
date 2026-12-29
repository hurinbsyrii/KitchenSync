import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { CustomerOrder } from "../src/components/customer/store";
import { readFile } from "node:fs/promises";
import { generateInvoicePdf } from "../src/lib/backend/invoice-pdf";
import QRCode from "qrcode";
import type {
  CheckoutPaymentMethod,
  DiningBill,
} from "../src/lib/restaurant-payment";

const baseUrl = process.env.KITCHENSYNC_TEST_BASE_URL;
const restaurantId = "11111111-1111-4111-8111-111111111111";
const tableCode = "22222222-2222-4222-8222-222222222222";
const itemId = "33333333-3333-4333-8333-333333333333";
const menuUrl = `${baseUrl}/customer/restaurants/${restaurantId}?table=${tableCode}`;
const href = (page: string) => `${baseUrl}/customer/${page}?table=${tableCode}`;
test.use({ channel: "chrome", actionTimeout: 15000, navigationTimeout: 30000 });
test.skip(!baseUrl, "Set KITCHENSYNC_TEST_BASE_URL for customer visit checks.");

async function enter(page: Page, phone?: string) {
  const welcome = page.getByRole("dialog");
  await expect(welcome).toBeVisible();
  if (phone) {
    await page.evaluate(
      (value) => sessionStorage.setItem("mock-telegram-number", value),
      phone.replace(/^\+60/, "0"),
    );
    // The menu is already open, so wait for the callback page before checking
    // that sign-in returns to it.
    const callback = page.waitForURL(/telegram=connected/, {
      waitUntil: "commit",
    });
    await welcome
      .getByRole("button", { name: "Continue with Telegram" })
      .click();
    await callback;
    await page.waitForURL(menuUrl);
    await expect.poll(() => token(page)).toMatch(/^[a-f0-9-]{36}$/);
  } else {
    await welcome.getByRole("button", { name: "Continue as Guest" }).click();
  }
  await expect(welcome).not.toBeVisible();
}
async function leave(page: Page) {
  await page.goto(href("account"));
  await page.getByRole("button", { name: /Leave this visit|Sign out/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
}
async function expectCart(page: Page, count: number) {
  await expect(
    page.getByRole("link", { name: `Cart, ${count} items`, exact: true }),
  ).toBeVisible();
}
async function expectHistory(page: Page, ids: string[]) {
  await page.goto(href("orders"));
  if (!ids.length) {
    await expect(
      page.getByRole("heading", { name: "No orders here yet" }),
    ).toBeVisible();
  } else {
    await expect(page.getByRole("article")).toHaveCount(ids.length);
    for (const id of ids)
      await expect(
        page.getByRole("article").filter({ hasText: id }),
      ).toBeVisible();
  }
}
async function token(page: Page) {
  return page.evaluate(
    () =>
      JSON.parse(
        sessionStorage.getItem("ks-customer-visit-v1") || '{"token":""}',
      ).token.split(".")[0] as string,
  );
}

test("table visits end on completion and phone profiles restore their saved cart and history", async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(120000);
  const histories = new Map<string, CustomerOrder[]>();
  const placed: string[] = [];
  let logoutRequests = 0;
  let unscopedOrders = 0;
  let tableVisitId: string | null = "55555555-5555-4555-8555-555555555555";
  let activePin: string | null = null;
  const tableGrants = new Set<string>();
  const paymentQr = await QRCode.toDataURL("payment test");
  let billEnabled = true;
  let paymentMethod: CheckoutPaymentMethod | null = null;
  function bill(): DiningBill {
    const orders = [...histories.values()]
      .flat()
      .filter(
        (order) =>
          order.tableVisitId === tableVisitId &&
          order.tableNumber === "Table 1" &&
          !["CANCELLED", "REJECTED"].includes(order.status),
      );
    const unpaid = orders.filter(
      (order) =>
        order.status === "COMPLETED" && order.paymentStatus === "UNPAID",
    );
    const ready =
      orders.length > 0 &&
      orders.every((order) => order.status === "COMPLETED");
    return {
      status: !ready
        ? "ordering"
        : unpaid.length === 0
          ? "paid"
          : paymentMethod
            ? "paying"
            : "ready",
      amountDueCents: unpaid.reduce(
        (total, order) => total + order.totalCents,
        0,
      ),
      unpaidCount: unpaid.length,
      paymentMethod,
      paymentDetails: paymentMethod
        ? {
            bankName: "Test Bank",
            accountName: "Visit test kitchen",
            accountNumber: "1234567890",
            qrImage: paymentQr,
          }
        : null,
    };
  }
  let invoiceFailures = 1;
  let downloads = 0;
  page.on("download", () => downloads++);
  async function installApi(target: BrowserContext) {
    // Mock the signed callback in each browser context. Sessions are unique
    // per visit but account history is keyed by the server's stable user ID.
    const identities = new Map<Page, string>();
    await target.route("**/api/backend/**", async (route) => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      let json: unknown = {};
      const source = request.frame().page();
      if (pathname.endsWith("/customer/logout")) {
        identities.delete(source);
      } else if (pathname.endsWith("/customer/telegram")) {
        const phone = await source.evaluate(
          () => sessionStorage.getItem("mock-telegram-number") || "0123456789",
        );
        identities.set(source, phone);
        json = { url: baseUrl + "/customer/account?telegram=connected" };
      } else if (pathname.endsWith("/customer/session")) {
        const phone = identities.get(source);
        json = {
          id:
            phone === "0123456789"
              ? "11111111-2222-4111-8111-111111111111"
              : "11111111-2222-4111-8111-111111111112",
          phone,
        };
      } else if (pathname.endsWith("/customer/profile")) {
        json = { name: "Pat", phone: identities.get(source), address: "" };
      } else if (pathname.endsWith("/catalog")) {
        json = [
          {
            id: restaurantId,
            name: "Visit test kitchen",
            cuisine: "Local",
            cuisineLabel: "Local",
            description: "Fresh meals",
            address: "Test address",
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
                description: "Fresh meal",
                priceCents: 500,
                available: true,
                remainingQuantity: 10,
                image: "/images/customer/chicken-chop.webp",
              },
            ],
          },
        ];
      } else if (pathname.endsWith("/table/bill")) {
        expect(request.headers()["x-kitchensync-visit"]).toMatch(
          /^[0-9a-f]{64}$/,
        );
        expect(request.postDataJSON().visitId).toBe(tableVisitId);
        expect(bill().status).toBe("ready");
        paymentMethod = request.postDataJSON().method;
        json = bill();
      } else if (pathname.endsWith("/table/access")) {
        const visit = request.headers()["x-kitchensync-visit"]?.split(".")[0];
        expect(visit).toMatch(/^(?:[0-9a-f]{64}|[0-9a-f-]{36})$/);
        const data = request.postDataJSON();
        expect(data.tableId).toBe(tableCode);
        expect(data.visitId).toBe(tableVisitId);
        if (data.pin !== activePin) {
          return route.fulfill({
            status: 403,
            json: { error: "Incorrect table PIN. Try again." },
          });
        }
        tableGrants.add(`${tableVisitId}:${visit}`);
        json = { ok: true };
      } else if (pathname.endsWith("/table")) {
        json = {
          restaurantId,
          label: "Table 1",
          visitId: tableVisitId,
          bill: billEnabled ? bill() : undefined,
          pinRequired: activePin !== null,
          accessGranted: tableGrants.has(
            `${tableVisitId}:${request.headers()["x-kitchensync-visit"]}`,
          ),
        };
      } else if (pathname.endsWith("/account")) {
        // An existing staff identity must not make previous guest orders visible.
        json = {
          user: { id: "owner", email: "owner@example.test" },
          membership: { company_id: restaurantId, role: "owner" },
          profile: null,
        };
      } else if (pathname.endsWith("/auth/logout")) {
        logoutRequests++;
      } else if (pathname.endsWith("/invoice")) {
        const visit = request.headers()["x-kitchensync-visit"]?.split(".")[0];
        const id = pathname.split("/").at(-2);
        const order = histories.get(visit)?.find((order) => order.id === id);
        expect(order?.status).toBe("COMPLETED");
        expect(order?.paymentStatus).not.toBe("UNPAID");
        if (invoiceFailures-- > 0) {
          await route.fulfill({
            status: 503,
            json: { error: "Invoice service is temporarily unavailable." },
          });
          return;
        }
        const body = await generateInvoicePdf({
          number: `INV-TEST-${order!.id}`,
          issuedAt: order!.createdAt,
          orderedAt: order!.createdAt,
          orderId: order!.id,
          currency: "MYR",
          seller: {
            name: order!.restaurantName,
            registrationNumber: "TEST-123",
            address: "Test address",
          },
          buyer: { name: "Guest", email: "", address: "" },
          fulfilment: order!.fulfilment,
          tableNumber: order!.tableNumber || "",
          lines: order!.lines,
          subtotalCents: order!.subtotalCents,
          serviceCents: order!.serviceCents,
          deliveryCents: order!.deliveryCents,
          totalCents: order!.totalCents,
        });
        await route.fulfill({
          body: Buffer.from(body),
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename="KitchenSync-${order!.id}.pdf"`,
          },
        });
        return;
      } else if (pathname.endsWith("/orders")) {
        const visit = request.headers()["x-kitchensync-visit"]?.split(".")[0];
        if (!visit) unscopedOrders++;
        expect(visit).toMatch(/^(?:[0-9a-f]{64}|[0-9a-f-]{36})$/);
        if (request.method() === "POST") {
          const data = request.postDataJSON();
          expect(data.tableVisitId).toBe(tableVisitId);
          expect(data).not.toHaveProperty("paymentMethod");
          if (activePin)
            expect(tableGrants.has(`${tableVisitId}:${visit}`)).toBe(true);
          const order: CustomerOrder = {
            id: data.id,
            restaurantId,
            restaurantName: "Visit test kitchen",
            status: "PENDING_CONFIRMATION",
            createdAt: new Date().toISOString(),
            fulfilment: "dine-in",
            payment: "cash-dine-in",
            paymentStatus: billEnabled ? "UNPAID" : undefined,
            address: "Test address",
            tableNumber: "Table 1",
            tableVisitId: data.tableVisitId,
            subtotalCents: 500,
            serviceCents: 25,
            deliveryCents: 0,
            totalCents: 525,
            reviewable: true,
            lines: [
              {
                itemId,
                name: "Test dish",
                image: "/images/customer/chicken-chop.webp",
                priceCents: 500,
                quantity: 1,
              },
            ],
          };
          histories.set(visit, [...(histories.get(visit) ?? []), order]);
          placed.push(data.id);
          json = { id: data.id };
        } else {
          json = histories.get(visit) ?? [];
        }
      }
      await route.fulfill({ json });
    });
  }
  async function orderAndStartAnotherCart() {
    await page.goto(menuUrl);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.goto(href("checkout"));
    await expect(
      page.getByRole("radio", { name: "Pay at the counter" }),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: "Place Order", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Order sent!" }),
    ).toBeVisible();
    await expectCart(page, 0);
    const id = placed.at(-1)!;
    await page.goto(menuUrl);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expectCart(page, 1);
    return id;
  }
  await installApi(context);
  // Old shared carts and an old welcome marker must not leak into a new visit.
  await page.addInitScript(
    ({ restaurantId, tableCode, itemId }) => {
      localStorage.setItem(
        `kitchensync-cart-table-${tableCode}`,
        JSON.stringify([{ restaurantId, itemId, quantity: 4 }]),
      );
      sessionStorage.setItem("ks-customer-entry-v2", "yes");
    },
    { restaurantId, tableCode, itemId },
  );
  await page.goto(menuUrl);
  await enter(page);
  await expectCart(page, 0);
  await expectHistory(page, []);
  const guestToken = await token(page);
  await page.clock.install();
  const guestOrder = await orderAndStartAnotherCart();
  await expectHistory(page, [guestOrder]);
  // Completion at a different table must not reset this table's guest cart.
  histories.get(guestToken)![0].status = "COMPLETED";
  histories.get(guestToken)![0].tableNumber = "Table 2";
  await page.reload();
  await expectHistory(page, [guestOrder]);
  expect(await token(page)).toBe(guestToken);
  await expectCart(page, 1);
  histories.get(guestToken)![0].status = "PENDING_CONFIRMATION";
  histories.get(guestToken)![0].tableNumber = "Table 1";

  const secondGuestOrder = await orderAndStartAnotherCart();
  histories.get(guestToken)![0].status = "COMPLETED";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expectHistory(page, [guestOrder, secondGuestOrder]);
  expect(await token(page)).toBe(guestToken);
  await expectCart(page, 1);

  // Both served orders must be paid before invoices and finishing are offered.
  const [firstBill, secondBill] = histories.get(guestToken)!;
  firstBill.paymentStatus = "UNPAID";
  secondBill.status = "COMPLETED";
  secondBill.paymentStatus = "UNPAID";
  const completion = page.getByRole("dialog", { name: "Table bill" });
  await expect(completion).toBeVisible({ timeout: 10000 });
  const amountDue = completion.locator(".ks-visit-amount-due");
  await expect(amountDue).toHaveText("RM10.50");
  await expect(completion.getByRole("radio")).toHaveCount(3);
  const viewport = page.viewportSize()!;
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const title = await completion
      .getByRole("heading", { name: "Payment method" })
      .boundingBox();
    const options = await completion
      .getByRole("group", { name: "Payment method" })
      .boundingBox();
    expect(title!.y + title!.height).toBeLessThanOrEqual(options!.y);
  }
  await page.setViewportSize(viewport);
  await completion.getByRole("button", { name: "Order more" }).click();
  await expect(page).toHaveURL(menuUrl);
  await expectCart(page, 1);
  await page.getByRole("button", { name: /View table bill/ }).click();
  await completion.getByText("DuitNow QR", { exact: true }).click();
  await completion.getByRole("button", { name: "Continue to payment" }).click();
  const code = completion.getByRole("img", { name: "Restaurant payment QR" });
  await expect(code).toBeVisible();
  await expect(completion.getByText(/Scan QR to pay.*RM10.50/)).toBeVisible();
  await expect(completion.getByRole("timer")).toHaveText(/04:59|05:00/);
  await page.clock.fastForward(301_000);
  await expect(code).toBeHidden();
  await completion.getByRole("button", { name: "Show QR again" }).click();
  await expect(code).toBeVisible();
  await expect(
    completion.getByRole("button", { name: "Finish visit" }),
  ).toHaveCount(0);
  await expect(
    completion.getByRole("button", { name: "View e-Invoice" }),
  ).toHaveCount(0);
  firstBill.paymentStatus = "PAID";
  secondBill.paymentStatus = "PAID";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(completion.getByText(/Payment confirmed/)).toBeVisible();
  await expect(
    completion.getByRole("button", { name: "View e-Invoice" }),
  ).toHaveCount(2);
  expect(await token(page)).toBe(guestToken);
  await completion
    .getByRole("button", { name: "View e-Invoice" })
    .first()
    .click();
  await expect(completion.getByRole("alert")).toHaveText(
    "Invoice service is temporarily unavailable.",
  );
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(
    completion.getByRole("img", { name: "e-Invoice page 1" }),
  ).toBeVisible();
  expect(downloads).toBe(0);
  const downloaded = page.waitForEvent("download");
  await completion.getByRole("link", { name: "Download PDF" }).click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe(`KitchenSync-${guestOrder}.pdf`);
  expect(
    (await readFile((await download.path())!)).subarray(0, 8).toString(),
  ).toBe("%PDF-1.7");
  await page.screenshot({
    path: test.info().outputPath("completed-visit-desktop.png"),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: test.info().outputPath("completed-visit-mobile.png"),
  });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole("button", { name: "Close invoice preview" }).click();
  await completion.getByRole("button", { name: "Finish visit" }).click();
  billEnabled = false;
  await expect(page).toHaveURL(menuUrl, { timeout: 10000 });
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectCart(page, 0);
  expect(
    await page.evaluate((oldToken) => {
      return {
        visit: sessionStorage.getItem("ks-customer-visit-v1"),
        cart: sessionStorage.getItem(`ks-visit-cart-v1:${oldToken}`),
      };
    }, guestToken),
  ).toEqual({ visit: null, cart: null });
  // Staff order records stay intact; the next customer gets a new capability.
  expect(histories.get(guestToken)).toHaveLength(2);
  await enter(page);
  expect(await token(page)).not.toBe(guestToken);
  await expectHistory(page, []);

  // Completion while the screen is closed must also reset on the next load.
  const returningGuestToken = await token(page);
  await orderAndStartAnotherCart();
  histories.get(returningGuestToken)![0].status = "COMPLETED";
  await page.reload();
  await expect(completion).toBeVisible();
  await completion.getByRole("button", { name: "Finish visit" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectCart(page, 0);
  await enter(page);
  await expectHistory(page, []);

  await leave(page);
  await enter(page);
  expect(await token(page)).not.toBe(guestToken);
  await expectCart(page, 0);
  await expectHistory(page, []);

  await leave(page);
  await enter(page, "0123456789");
  const phoneToken = await token(page);
  await expectCart(page, 0);
  await expectHistory(page, []);
  const phoneOrder = await orderAndStartAnotherCart();
  // A verified customer can restore the saved cart and paid order history.
  histories.get(phoneToken)![0].status = "COMPLETED";
  await expect(completion).toBeVisible({ timeout: 10000 });
  await completion.getByRole("button", { name: "Finish visit" }).click();
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10000 });
  await expectCart(page, 0);
  expect(
    await page.evaluate((oldToken) => {
      return {
        visit: sessionStorage.getItem("ks-customer-visit-v1"),
        cart: JSON.parse(
          localStorage.getItem(`ks-visit-cart-v1:account:${oldToken}`)!,
        ),
      };
    }, phoneToken),
  ).toEqual({
    visit: null,
    cart: [{ restaurantId, itemId, quantity: 1 }],
  });
  await enter(page);
  await expectCart(page, 0);
  await expectHistory(page, []);

  await leave(page);
  await enter(page, "0198765432");
  await expectCart(page, 0);
  await expectHistory(page, []);
  await leave(page);
  await enter(page, "+60123456789");
  expect(await token(page)).toBe(phoneToken);
  await expectCart(page, 1);
  await page.reload();
  await expectCart(page, 1);
  await expectHistory(page, [phoneOrder]);

  // Old completed history survives reloads without ending the restored visit.
  // A new order completing still ends this next visit, even while away.
  const secondPhoneOrder = await orderAndStartAnotherCart();
  histories.get(phoneToken)![1].status = "COMPLETED";
  await page.reload();
  await expect(completion).toBeVisible();
  await completion.getByRole("button", { name: "Finish visit" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectCart(page, 0);
  await enter(page, "0123456789");
  expect(await token(page)).toBe(phoneToken);
  await expectCart(page, 1);
  await expectHistory(page, [phoneOrder, secondPhoneOrder]);

  // Phone profiles persist across tabs in this browser.
  const anotherTab = await context.newPage();
  await anotherTab.goto(menuUrl);
  await enter(anotherTab, "0123456789");
  await expectCart(anotherTab, 1);
  await expectHistory(anotherTab, [phoneOrder, secondPhoneOrder]);
  await anotherTab.goto(href("cart"));
  await anotherTab
    .getByRole("button", { name: "Increase Test dish quantity" })
    .click();
  await expectCart(page, 2);

  // Another device can recover account history after approving the same Telegram identity.
  const otherBrowser = await browser.newContext();
  try {
    await installApi(otherBrowser);
    const stranger = await otherBrowser.newPage();
    await stranger.goto(menuUrl);
    await enter(stranger, "0123456789");
    expect(await token(stranger)).toBe(phoneToken);
    await expectCart(stranger, 0);
    await expectHistory(stranger, [phoneOrder, secondPhoneOrder]);
  } finally {
    await otherBrowser.close();
  }
  expect(logoutRequests).toBe(0);
  expect(unscopedOrders).toBe(0);

  // Restored order details show the same PDF inline before a separate download.
  await page.goto(href(`orders/${phoneOrder}`));
  await expect(
    page.getByRole("heading", { name: "Order Details" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "View e-Invoice" }).click();
  const preview = page.getByRole("dialog", { name: "e-Invoice preview" });
  await expect(
    preview.getByRole("img", { name: "e-Invoice page 1" }),
  ).toBeVisible();
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const frame = document.querySelector<HTMLIFrameElement>(
        'iframe[title="Printable invoice"]',
      );
      const printWindow = frame?.contentWindow;
      if (!printWindow) return;
      observer.disconnect();
      printWindow.print = () => {
        const pages = Array.from(
          printWindow.document.querySelectorAll("canvas"),
        );
        document.body.dataset.invoicePrinted = String(
          pages.filter(
            (canvas) =>
              canvas.getContext("2d")?.getImageData(0, 0, 1, 1).data[3],
          ).length,
        );
        printWindow.dispatchEvent(new Event("afterprint"));
      };
    });
    observer.observe(document.body, { childList: true });
  });
  await preview.getByRole("button", { name: "Print invoice" }).click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-invoice-printed",
    "1",
  );
  await expect(page.locator('iframe[title="Printable invoice"]')).toHaveCount(
    0,
  );
  const previewBounds = await preview.boundingBox();
  expect(previewBounds!.x).toBeGreaterThanOrEqual(0);
  expect(previewBounds!.y).toBeGreaterThanOrEqual(0);
  expect(previewBounds!.x + previewBounds!.width).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
  expect(previewBounds!.y + previewBounds!.height).toBeLessThanOrEqual(
    page.viewportSize()!.height,
  );
  expect(downloads).toBe(1);
  await preview.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: test.info().outputPath("invoice-preview-details-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await preview.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: test.info().outputPath("invoice-preview-details-mobile.png"),
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const detailDownload = page.waitForEvent("download");
  await preview.getByRole("link", { name: "Download PDF" }).click();
  expect((await detailDownload).suggestedFilename()).toBe(
    `KitchenSync-${phoneOrder}.pdf`,
  );
  await preview.getByRole("button", { name: "Close invoice preview" }).click();
  await expect(preview).not.toBeVisible();
  await page.getByRole("button", { name: "View e-Invoice" }).click();
  await expect(
    preview.getByRole("img", { name: "e-Invoice page 1" }),
  ).toBeVisible();
  await preview.getByRole("button", { name: "Close invoice preview" }).click();
  activePin = "0123";
  await page.goto(menuUrl);
  const pinInput = page.getByLabel("Table PIN", { exact: true });
  const unlock = page.getByRole("button", { name: "Unlock table" });
  await expect(pinInput).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Add", exact: true }),
  ).toHaveCount(0);
  await pinInput.fill("0123");
  await unlock.click();
  await expect(
    page.getByRole("button", { name: "Add", exact: true }),
  ).toBeVisible();
  tableVisitId = null;
  await page.goto(href("checkout"));
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Ask staff to seat your party" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Place Order", exact: true }),
  ).toBeDisabled();

  // The same QR code on a shared screen starts fresh after the next party is seated.
  tableVisitId = "66666666-6666-4666-8666-666666666666";
  activePin = "4321";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page).toHaveURL(menuUrl);
  await enter(page);
  expect(await token(page)).not.toBe(phoneToken);
  await pinInput.fill("0123");
  await unlock.click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Incorrect table PIN" }),
  ).toBeVisible();
  await pinInput.fill("4321");
  await unlock.click();
  await expect(
    page.getByRole("button", { name: "Add", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Add", exact: true }),
  ).toBeVisible();
  await expect(pinInput).toHaveCount(0);
  await expectCart(page, 0);
  await expectHistory(page, []);

  // A customer who opens their bank waits for staff to confirm the transfer.
  billEnabled = true;
  paymentMethod = null;
  const bankPaymentToken = await token(page);
  await orderAndStartAnotherCart();
  const [bankOrder] = histories.get(bankPaymentToken)!;
  bankOrder.status = "COMPLETED";
  await expect(completion).toBeVisible({ timeout: 10000 });
  await completion.getByText("FPX", { exact: true }).click();
  await completion.getByRole("button", { name: "Continue to payment" }).click();

  const status = completion.getByRole("status");
  const spinner = status.locator(".app-spinner");
  await expect(status).toHaveText("Awaiting payment confirmation");
  await expect(spinner).toHaveCount(0);
  await context.route("https://www.cimbclicks.com.my/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "Mock bank login" }),
  );
  const bankPage = context.waitForEvent("page");
  await completion.getByLabel("Choose your bank").selectOption("CIMB");
  const bank = await bankPage;
  await expect(bank).toHaveURL("https://www.cimbclicks.com.my/clicks/#/");
  await bank.close();
  await expect(status).toHaveText("Waiting for staff to confirm payment…");
  await expect(spinner).toBeVisible();

  bankOrder.paymentStatus = "PAID";
  await page.clock.fastForward(5000);
  await expect(completion.getByText(/Payment confirmed/)).toBeVisible();
  await expect(spinner).toHaveCount(0);
});

test("Telegram sign-in preserves the visit cart and uses the customer session for orders, profile and logout", async ({
  page,
}) => {
  const id = "12345678-1234-4234-8234-123456789abc";
  const phone = "0123456789";
  const profile = { name: "Pat", phone, address: "" };
  const observed: string[] = [];
  await page.route("**/api/backend/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.split("/backend/")[1];
    const visit = request.headers()["x-kitchensync-visit"];
    let json: unknown = {};
    if (path === "catalog") json = [];
    else if (path === "orders") {
      if (visit) observed.push(visit);
      json = [];
    } else if (path === "customer/telegram") {
      json = { url: baseUrl + "/customer/account?telegram=connected" };
    } else if (path === "customer/session") {
      json = { id, phone };
    } else if (path === "customer/profile") {
      expect(visit.startsWith(id + ".")).toBe(true);
      if (request.method() === "POST")
        Object.assign(profile, request.postDataJSON());
      json = profile;
    } else if (path === "customer/logout") observed.push("logout");
    else throw new Error(path);
    await route.fulfill({ json });
  });
  await page.goto(baseUrl + "/customer");
  const welcome = page.getByRole("dialog");
  await expect(
    welcome.locator('input[type="email"],input[type="password"]'),
  ).toHaveCount(0);
  await enter(page);
  const guestKey = await token(page);
  await page.evaluate(
    ({ guestKey, restaurantId, itemId }) => {
      sessionStorage.setItem(
        "ks-visit-cart-v1:" + guestKey,
        JSON.stringify([{ restaurantId, itemId, quantity: 2 }]),
      );
    },
    { guestKey, restaurantId, itemId },
  );
  await page.goto(baseUrl + "/customer/account");
  await page.goto(baseUrl + "/customer/account?telegram=failed");
  await expect(
    page.getByRole("alert").filter({ hasText: "Could not complete Telegram" }),
  ).toBeVisible();
  expect(await token(page)).toBe(guestKey);
  await page.getByRole("button", { name: "Continue with Telegram" }).click();
  await expect(
    page.getByRole("heading", { name: "012-345 6789" }),
  ).toBeVisible();
  const accountKey = await page.evaluate(
    () =>
      JSON.parse(sessionStorage.getItem("ks-customer-visit-v1")!)
        .token as string,
  );
  expect(accountKey.startsWith(id + ".")).toBe(true);
  expect(observed).toContain(accountKey);
  await expectCart(page, 2);
  await page.getByLabel("Full name").fill("Pat Lee");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Profile saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Full name")).toHaveValue("Pat Lee");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(welcome).toBeVisible();
  expect(observed).toContain("logout");
  await enter(page);
  expect(await token(page)).not.toBe(accountKey);
});
