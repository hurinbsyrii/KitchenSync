import { expect, test } from "@playwright/test";
import { mkdir, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CustomerOrder } from "../src/components/customer/store";

// Exercise the real dashboard/customer components with local API fixtures.
const baseUrl = process.env.KITCHENSYNC_TEST_BASE_URL;
const fixtureDir = path.join(
  process.cwd(),
  "src/app/dashboard/codex-kitchen-status-test",
);
const fixtureUrl = `${baseUrl}/dashboard/codex-kitchen-status-test`;
const inventoryFixturePath = "/inventory/codex-order-notifications-test";
const inventoryFixtureDir = path.join(
  process.cwd(),
  "src/app",
  inventoryFixturePath.slice(1),
);
const restaurantId = "11111111-1111-4111-8111-111111111111";
const tableCode = "22222222-2222-4222-8222-222222222222";
const itemId = "33333333-3333-4333-8333-333333333333";
let created = false;

test.use({ channel: "chrome", actionTimeout: 15000, navigationTimeout: 30000 });
test.skip(
  !baseUrl,
  "Set KITCHENSYNC_TEST_BASE_URL to run kitchen browser checks.",
);

test.beforeAll(async () => {
  await mkdir(fixtureDir);
  created = true;
  await writeFile(
    path.join(fixtureDir, "page.tsx"),
    'import Dashboard from "@/components/workspace-dashboard";\nexport default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; order?: string }> }) { const { tab, order } = await searchParams; return <Dashboard key={JSON.stringify([tab, order])} initialTab={tab === "tables" ? "tables" : tab === "orders" ? "orders" : "overview"} initialOrderId={order} />; }\n',
  );
  await mkdir(inventoryFixtureDir);
  await writeFile(
    path.join(inventoryFixtureDir, "page.tsx"),
    'import WorkspaceSidebar from "@/components/workspace-sidebar";\nexport default function Page() { return <WorkspaceSidebar active="inventory" />; }\n',
  );
  await expect
    .poll(
      async () => {
        try {
          return (await fetch(fixtureUrl)).status;
        } catch {
          return 0;
        }
      },
      { timeout: 20000 },
    )
    .toBe(200);
});
test.afterAll(async () => {
  if (!created) return;
  await unlink(path.join(fixtureDir, "page.tsx"));
  await rmdir(fixtureDir);
  await unlink(path.join(inventoryFixtureDir, "page.tsx"));
  await rmdir(inventoryFixtureDir);
});

test("dashboard updates revenue and batch deadlines while open", async ({
  page,
}) => {
  const start = new Date(2027, 0, 2, 12).getTime();
  await page.clock.install({ time: start });
  const workspace = {
    role: "employee",
    company: {
      id: restaurantId,
      name: "Dashboard test kitchen",
      published: true,
      kitchen_open: true,
    },
    orders: [] as CustomerOrder[],
    preparedBatches: [
      {
        id: "rice",
        quantity: 3,
        use_by: new Date(start + 2 * 60 * 60 * 1000 + 15000).toISOString(),
      },
    ],
    ingredients: [],
    suppliers: [],
    menu: [],
    receipts: [],
    batches: [],
    employees: [],
  };
  await page.route("**/api/backend/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    await route.fulfill({
      json: path.endsWith("/workspace")
        ? workspace
        : { waste: [], reviews: [], diningTables: [] },
    });
  });
  await page.goto(fixtureUrl);
  const revenue = page.locator(".bento-hero-value");
  await expect(revenue).toHaveText("RM0.00");
  await expect(page.getByText("All stock is within safe dates")).toBeVisible();
  await page.clock.fastForward(5000);
  workspace.orders.push({
    id: "new-sale",
    restaurantId,
    restaurantName: workspace.company.name,
    status: "CONFIRMED",
    fulfilment: "pickup",
    payment: "cash-pickup",
    address: "",
    createdAt: new Date(start + 5000).toISOString(),
    lines: [],
    subtotalCents: 500,
    serviceCents: 25,
    deliveryCents: 0,
    totalCents: 525,
  });
  await page.clock.fastForward(20000);
  await expect(revenue).toHaveText("RM5.25");
  const batch = page
    .locator(".adm-row-card")
    .filter({ hasText: "Prepared batch" });
  await expect(batch).toContainText("Expiring soon");
  await page.clock.fastForward(2 * 60 * 60 * 1000);
  await expect(batch).toContainText("Expired");
});

test("staff can mark the whole table bill paid from the order board", async ({
  page,
}) => {
  const visitId = "44444444-4444-4444-8444-444444444444";
  const orders: CustomerOrder[] = [1050, 3150].map((amount, index) => ({
    id: `11112222-0000-4000-8000-00000000000${index + 1}`,
    restaurantId,
    restaurantName: "Bill test kitchen",
    status: index === 0 ? "COMPLETED" : "READY",
    fulfilment: "dine-in",
    payment: "cash-dine-in",
    paymentStatus: "UNPAID",
    address: "",
    tableNumber: "3",
    tableVisitId: visitId,
    createdAt: new Date().toISOString(),
    lines: [],
    subtotalCents: amount,
    serviceCents: 0,
    deliveryCents: 0,
    totalCents: amount,
  }));
  let paymentCalls = 0;
  await page.route("**/api/backend/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    let json: unknown = {};
    if (pathname.endsWith("/workspace")) {
      json = {
        role: "employee",
        company: {
          id: restaurantId,
          name: "Bill test kitchen",
          published: true,
          kitchen_open: true,
        },
        orders,
        ingredients: [],
        suppliers: [],
        menu: [],
        receipts: [],
        batches: [],
        employees: [],
      };
    } else if (pathname.endsWith("/dining-tables")) {
      json = [
        {
          id: tableCode,
          label: "3",
          active: true,
          capacity: null,
          visitId,
          status: paymentCalls ? "ready-to-clear" : "occupied",
          openOrders: paymentCalls ? 0 : 2,
          awaitingPayment: paymentCalls
            ? 0
            : orders.filter((order) => order.status === "COMPLETED").length,
          billAmountCents:
            !paymentCalls &&
            orders.every((order) => order.status === "COMPLETED")
              ? 4200
              : null,
          billPaymentMethod: "counter",
        },
      ];
    } else if (pathname.endsWith("/dining-tables/payment")) {
      expect(route.request().postDataJSON()).toEqual({
        visitId,
        amountCents: 4200,
      });
      paymentCalls++;
      for (const order of orders) order.paymentStatus = "PAID";
      json = { paidAt: new Date().toISOString() };
    }
    await route.fulfill({ json });
  });
  await page.goto(`${fixtureUrl}?tab=orders`);
  const column = page.getByRole("region", { name: "Awaiting payment" });
  await expect(column.getByRole("article")).toHaveCount(1);
  await expect(column.getByRole("button", { name: "Mark paid" })).toHaveCount(
    0,
  );
  orders[1].status = "COMPLETED";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(column.getByRole("article")).toHaveCount(2);
  const confirm = column.getByRole("button", { name: "Mark paid" });
  await expect(confirm).toHaveCount(1);
  const diningTables = page.getByRole("region", { name: "Table availability" });
  await expect(diningTables.getByText(/RM42\.00 due/)).toBeVisible();
  await expect(
    diningTables.getByRole("button", { name: "View orders for Table 3" }),
  ).toBeVisible();
  await expect(
    diningTables.getByRole("button", { name: /mark.*paid/i }),
  ).toHaveCount(0);
  await expect(column.getByText("RM42.00", { exact: true })).toBeVisible();
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("RM42.00");
    await dialog.accept();
  });
  await confirm.click();
  await expect(column.getByRole("article")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Clear Table 3" }),
  ).toBeVisible();
  expect(paymentCalls).toBe(1);
});

for (const [role, width, audioAvailable] of [
  ["owner", 1280, true],
  ["owner", 390, true],
  ["owner", 1280, false],
  ["employee", 1280, true],
  ["employee", 390, true],
  ["employee", 1280, false],
] as const) {
  test(`new orders always chime once for ${role} at ${width}px (audio ${audioAvailable})`, async ({
    page,
  }) => {
    const makeOrder = (id: string): CustomerOrder => ({
      id,
      restaurantId,
      restaurantName: "Sound test kitchen",
      status: "PENDING_CONFIRMATION",
      fulfilment: "pickup",
      payment: "cash-pickup",
      address: "",
      createdAt: new Date().toISOString(),
      lines: [],
      subtotalCents: 500,
      serviceCents: 25,
      deliveryCents: 0,
      totalCents: 525,
    });
    const orders = [makeOrder("existing-order")];
    await page.route("**/api/backend/**", async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      const json = pathname.endsWith("/workspace")
        ? {
            role,
            company: {
              id: restaurantId,
              name: "Sound test kitchen",
              published: true,
              kitchen_open: true,
            },
            orders,
            ingredients: [],
            suppliers: [],
            menu: [],
            receipts: [],
            batches: [],
            employees: [],
          }
        : pathname.endsWith("/forecast")
          ? { items: [] }
          : {};
      await route.fulfill({ json });
    });
    await page.addInitScript((available) => {
      const soundWindow = window as typeof window & {
        orderSoundStarts: number;
      };
      soundWindow.orderSoundStarts = 0;
      if (!available) {
        Object.defineProperty(window, "AudioContext", { value: undefined });
        return;
      }
      // Observe actual Web Audio playback without replacing the browser's audio engine.
      const originalStart = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function (when) {
        soundWindow.orderSoundStarts++;
        originalStart.call(this, when);
      };
    }, audioAvailable);
    const starts = () =>
      page.evaluate(
        () =>
          (window as typeof window & { orderSoundStarts: number })
            .orderSoundStarts,
      );
    await page.clock.install();
    await page.setViewportSize({ width, height: 900 });
    await page.goto(fixtureUrl);
    await expect(
      page.getByRole("switch", { name: "Accept customer orders" }),
    ).toBeChecked();
    await expect(
      page.getByRole("button", { name: /order sound/i }),
    ).toHaveCount(0);
    await expect(page.locator(".backend-order-notice")).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Orders, 1 order needs review" }),
    ).toBeVisible();
    // Existing orders do not make a sound on load or when audio is unlocked.
    expect(await starts()).toBe(0);
    // Ordinary interactions unlock sound without any enable/mute control.
    if (role === "employee") {
      await page.keyboard.press("Enter");
    } else {
      await page.getByRole("heading", { level: 1 }).click();
    }
    if (!audioAvailable) {
      orders.push(makeOrder("new-without-audio"));
      await page.clock.runFor(10000);
      await expect(page.locator(".backend-order-notice")).toContainText(
        "1 new customer order",
      );
      expect(await starts()).toBe(0);
      return;
    }
    expect(await starts()).toBe(0);
    orders.push(makeOrder("new-order"));
    await page.clock.runFor(10000);
    await expect(page.locator(".backend-order-notice")).toContainText(
      "1 new customer order",
    );
    await expect.poll(starts).toBe(2);
    await page.clock.runFor(10000);
    expect(await starts()).toBe(2);
    await page
      .getByRole("button", { name: "Dismiss new order notification" })
      .press("Enter");
    await page.clock.runFor(10000);
    await expect(page.locator(".backend-order-notice")).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Orders, 2 orders need review" }),
    ).toBeVisible();
    expect(await starts()).toBe(2);

    orders.push(makeOrder("next-order"));
    await page.clock.runFor(10000);
    await expect(page.locator(".backend-order-notice")).toContainText(
      "1 new customer order",
    );
    await expect.poll(starts).toBe(4);
    orders.push(makeOrder("another-order"), makeOrder("one-more-order"));
    await page.clock.runFor(10000);
    await expect(page.locator(".backend-order-notice")).toContainText(
      "3 new customer orders",
    );
    await expect.poll(starts).toBe(6);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test("opening an order clears its unread count while the order still needs review", async ({
  page,
}) => {
  const firstOrderId = "11112222-0000-4000-8000-000000000001";
  const secondOrderId = "33334444-0000-4000-8000-000000000002";
  const orders: CustomerOrder[] = [];
  const addOrder = (id: string) =>
    orders.push({
      id,
      restaurantId,
      restaurantName: "Notification test kitchen",
      status: "PENDING_CONFIRMATION",
      fulfilment: "pickup",
      payment: "cash-pickup",
      address: "",
      createdAt: new Date().toISOString(),
      lines: [],
      subtotalCents: 500,
      serviceCents: 25,
      deliveryCents: 0,
      totalCents: 525,
    });
  await page.route("**/api/backend/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith("/orders/status")) {
      const { id, status } = route.request().postDataJSON();
      orders.find((order) => order.id === id)!.status = status;
    }
    await route.fulfill({
      json: pathname.endsWith("/workspace")
        ? {
            role: "owner",
            company: {
              id: restaurantId,
              name: "Notification test kitchen",
              published: true,
              kitchen_open: true,
            },
            orders,
            ingredients: [],
            suppliers: [],
            menu: [],
            receipts: [],
            batches: [],
            employees: [],
          }
        : {},
    });
  });

  await page.clock.install();
  await page.goto(`${baseUrl}${inventoryFixturePath}`);
  const bell = page.getByRole("button", { name: /^Open notifications/ });
  await expect(bell).toHaveAccessibleName("Open notifications");

  addOrder(firstOrderId);
  addOrder(secondOrderId);
  await page.clock.runFor(10000);
  await expect(bell).toHaveAccessibleName("Open notifications (2 items)");
  await expect(
    page.getByRole("link", { name: "Orders, 2 orders need review" }),
  ).toBeVisible();
  await bell.click();
  const notifications = page.getByRole("dialog", { name: "Notifications" });
  await expect(
    notifications.getByRole("tab", { name: "Orders", selected: true }),
  ).toBeVisible();
  const orderLink = notifications.getByRole("link", {
    name: /Order #11112222/,
  });
  await expect(orderLink).toHaveAttribute(
    "href",
    `/dashboard?tab=orders&order=${firstOrderId}`,
  );
  await page.route(/\/dashboard\?[^#]*\border=/, (route) => {
    const target = new URL(route.request().url());
    return route.fulfill({
      status: 307,
      headers: { location: `${fixtureUrl}${target.search}` },
    });
  });
  await orderLink.click();
  await expect(page.getByRole("heading", { name: "#11112222" })).toBeFocused();
  await expect(page.getByRole("heading", { name: "#33334444" })).toHaveCount(0);
  await expect(bell).toHaveAccessibleName("Open notifications (1 item)");
  await expect(
    page.getByRole("link", { name: "Orders, 2 orders need review" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Orders, 1 order needs review" }),
  ).toBeVisible();
  await expect(bell).toHaveAccessibleName("Open notifications (1 item)");
  await bell.click();
  await expect(orderLink).toHaveCount(0);
  await expect(
    notifications.getByRole("link", { name: /Order #33334444/ }),
  ).toBeVisible();
  await notifications.getByRole("link", { name: /Order #33334444/ }).click();
  await expect(page.getByRole("heading", { name: "#33334444" })).toBeFocused();
  await expect(bell).toHaveAccessibleName("Open notifications");
  await page.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Orders", exact: true }),
  ).toBeVisible();
  await expect(bell).toHaveAccessibleName("Open notifications");
});

for (const width of [1280, 390]) {
  test(`kitchen toggle pauses a live menu and saved checkout at ${width}px`, async ({
    context,
    page: staff,
  }) => {
    test.setTimeout(90000);
    let open = true;
    let failSave = false;
    let orderRequests = 0;
    await context.route("**/api/backend/**", async (route) => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      let json: unknown = {};
      if (pathname.endsWith("/kitchen/status")) {
        if (failSave) {
          await route.fulfill({
            status: 503,
            json: { error: "Try again later." },
          });
          return;
        }
        open = request.postDataJSON().open;
        json = { open };
      } else if (pathname.endsWith("/workspace")) {
        json = {
          role: "owner",
          company: {
            id: restaurantId,
            name: "Kitchen test",
            address: "Test address",
            cuisine: "Local",
            description: "Fresh food",
            published: true,
            kitchen_open: open,
          },
          ingredients: [],
          suppliers: [],
          menu: [],
          receipts: [],
          orders: [],
          batches: [],
          employees: [],
        };
      } else if (pathname.endsWith("/catalog")) {
        json = [
          {
            id: restaurantId,
            name: "Kitchen test",
            cuisine: "Local",
            cuisineLabel: "Local",
            description: "Fresh food",
            address: "Test address",
            image: "/images/customer/restaurant-interior.webp",
            rating: 0,
            reviews: 0,
            preparationMinutes: "Ask the restaurant",
            available: open,
            halal: false,
            menu: [
              {
                id: itemId,
                name: "Test dish",
                category: "Main Course",
                description: "A fresh meal",
                priceCents: 500,
                available: true,
                remainingQuantity: 5,
                image: "/images/customer/chicken-chop.webp",
              },
            ],
          },
        ];
      } else if (pathname.endsWith("/table")) {
        json = { restaurantId, label: "Table 1" };
      } else if (pathname.endsWith("/account")) {
        json = { user: null, membership: null, profile: null };
      } else if (pathname.endsWith("/orders")) {
        if (request.method() === "POST") orderRequests++;
        json = [];
      } else if (pathname.endsWith("/forecast")) {
        json = { days: 28, orders: 0, items: [] };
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
    await staff.goto(fixtureUrl);
    const toggle = staff.getByRole("switch", {
      name: "Accept customer orders",
    });
    await expect(toggle).toBeChecked();
    const customer = await context.newPage();
    await customer.setViewportSize({ width, height: 900 });
    const menuUrl = `${baseUrl}/customer/restaurants/${restaurantId}?table=${tableCode}`;
    await customer.goto(menuUrl);
    await expect(
      customer.getByRole("button", { name: "Add", exact: true }),
    ).toBeEnabled();
    await customer.getByRole("button", { name: "Add", exact: true }).click();
    await expect(
      customer.getByRole("link", { name: "Cart, 1 items" }),
    ).toBeVisible();

    await toggle.click();
    await expect(toggle).not.toBeChecked();
    // Leave the menu open: its catalog polling must pick up the new status.
    await expect(
      customer.getByRole("button", { name: "Kitchen closed", exact: true }),
    ).toBeDisabled({ timeout: 12000 });
    await expect(
      customer.getByRole("status").filter({ hasText: "Kitchen closed." }),
    ).toBeVisible();
    await staff.reload();
    await expect(toggle).not.toBeChecked();
    await staff
      .locator(".dash-kitchen")
      .screenshot({ path: `.next/kitchen-toggle-${width}.png` });
    await customer.screenshot({
      path: `.next/kitchen-closed-${width}.png`,
      fullPage: true,
    });
    expect(
      await staff.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(
      await customer.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);

    await customer.goto(`${baseUrl}/customer/cart?table=${tableCode}`);
    const checkout = customer.getByRole("link", {
      name: /Proceed to checkout/,
    });
    await expect(checkout).toHaveAttribute("aria-disabled", "true");
    await checkout.click({ force: true });
    await expect(customer).toHaveURL(/\/customer\/cart\?/);
    await customer.goto(`${baseUrl}/customer/checkout?table=${tableCode}`);
    const placeOrder = customer.getByRole("button", {
      name: "Place Order",
      exact: true,
    });
    await expect(placeOrder).toBeDisabled();
    expect(orderRequests).toBe(0);

    // A failed save must keep the persisted OFF state and report the error.
    failSave = true;
    await toggle.click();
    await expect(
      staff.getByRole("alert").filter({ hasText: "Try again later." }),
    ).toBeVisible();
    await expect(toggle).not.toBeChecked();
    failSave = false;
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(placeOrder).toBeEnabled({ timeout: 12000 });
    await customer.goto(menuUrl);
    await expect(
      customer.getByRole("button", { name: "Add", exact: true }),
    ).toBeEnabled();
    await expect(
      customer.getByRole("link", { name: "Cart, 1 items" }),
    ).toBeVisible();
  });
}

for (const entry of ["guest", "phone"] as const) {
  test(`Open menu keeps the staff session when continuing with ${entry}`, async ({
    context,
    page: staff,
  }) => {
    let signedIn = true;
    let logoutRequests = 0;
    const menuUrl = `${baseUrl}/customer/restaurants/${restaurantId}?table=${tableCode}`;
    await context.route("**/api/backend/**", async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      let json: unknown = {};
      if (pathname.endsWith("/auth/logout")) {
        signedIn = false;
        logoutRequests++;
        json = { ok: true };
      } else if (pathname.endsWith("/account")) {
        json = {
          user: signedIn ? { id: "owner", email: "owner@example.test" } : null,
          membership: signedIn
            ? { company_id: restaurantId, role: "owner" }
            : null,
          profile: signedIn
            ? { full_name: "Owner", phone: "", address: "" }
            : null,
        };
      } else if (pathname.endsWith("/workspace")) {
        if (!signedIn) {
          await route.fulfill({
            status: 401,
            json: { error: "Please sign in to your workspace." },
          });
          return;
        }
        json = {
          role: "owner",
          company: {
            id: restaurantId,
            name: "Session test kitchen",
            address: "Test address",
            cuisine: "Local",
            description: "",
            published: true,
            kitchen_open: true,
          },
          ingredients: [],
          suppliers: [],
          menu: [],
          receipts: [],
          orders: [],
          batches: [],
          employees: [],
        };
      } else if (pathname.endsWith("/tables")) {
        json = [
          { id: tableCode, label: "Table 1", active: true, url: menuUrl },
        ];
      } else if (pathname.endsWith("/table")) {
        json = { restaurantId, label: "Table 1" };
      } else if (pathname.endsWith("/catalog")) {
        json = [
          {
            id: restaurantId,
            name: "Session test kitchen",
            cuisine: "Local",
            cuisineLabel: "Local",
            description: "",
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
                description: "",
                priceCents: 500,
                available: true,
                remainingQuantity: 5,
                image: "/images/customer/chicken-chop.webp",
              },
            ],
          },
        ];
      } else if (pathname.endsWith("/orders")) {
        json = [];
      }
      await route.fulfill({ json });
    });
    await staff.goto(`${fixtureUrl}?tab=tables`);
    await expect(
      staff.getByRole("button", { name: "Log out", exact: true }),
    ).toBeVisible();
    const popup = staff.waitForEvent("popup");
    await staff.getByRole("link", { name: "Open menu", exact: true }).click();
    const customer = await popup;
    const welcome = customer.getByRole("dialog");
    await expect(welcome).toBeVisible();
    if (entry === "guest") {
      await welcome.getByRole("button", { name: "Continue as Guest" }).click();
    } else {
      await welcome
        .getByRole("button", { name: "Continue with Phone Number" })
        .click();
      await welcome
        .getByRole("textbox", { name: "Phone number" })
        .fill("0123456789");
      await welcome.getByRole("button", { name: "Continue to Menu" }).click();
    }
    await expect(welcome).not.toBeVisible();
    expect(logoutRequests).toBe(0);
    await expect(
      customer.getByRole("button", { name: "Add", exact: true }),
    ).toBeEnabled();
    await staff.reload();
    await expect(
      staff.getByRole("heading", { name: "Table ordering", exact: true }),
    ).toBeVisible();
    await expect(
      staff.getByRole("button", { name: "Log out", exact: true }),
    ).toBeVisible();
    expect(signedIn).toBe(true);
    // Explicit logout must still end the staff session.
    await staff.getByRole("button", { name: "Log out", exact: true }).click();
    await expect.poll(() => logoutRequests).toBe(1);
    expect(signedIn).toBe(false);
  });
}
