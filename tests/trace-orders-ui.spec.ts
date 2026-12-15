import { expect, test, type Page } from "@playwright/test";
import { mkdir, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  DiningTable,
  RestaurantTable,
  TraceOrder,
  TraceOrderAction,
  Workspace,
} from "../src/lib/backend/types";
import { mergeOrdersIntoTrace } from "../src/lib/backend/trace-orders-source";

const base = process.env.KITCHENSYNC_TEST_BASE_URL;
const fixture = path.join(process.cwd(), "src/app/codex-trace-orders-test");
const orderId = "11111111-1111-4111-8111-111111111111";
const lineId = "22222222-2222-4222-8222-222222222222";
let created = false;
test.use({ channel: "chrome" });
test.skip(!base, "Set KITCHENSYNC_TEST_BASE_URL for browser checks.");

test.beforeAll(async () => {
  await mkdir(fixture);
  created = true;
  await writeFile(
    path.join(fixture, "page.tsx"),
    'import TraceOrdersPage from "@/components/trace-orders-page"; import WorkspaceDashboard from "@/components/workspace-dashboard"; export default async function Page({searchParams}:{searchParams:Promise<{orders?:string; table?:string; tables?:string; team?:string; view?:string; order?:string}>}) { const { orders, table, tables, team, view, order } = await searchParams; return team ? <WorkspaceDashboard initialTab="team" currentUserId="owner" /> : tables ? <WorkspaceDashboard initialTab="tables" /> : orders ? <WorkspaceDashboard initialTab="orders" initialTable={table} initialOrderView={view === "kitchen" ? "kitchen" : "active"} initialOrderId={order} /> : <TraceOrdersPage />; }',
  );
});
test.afterAll(async () => {
  if (!created) return;
  await unlink(path.join(fixture, "page.tsx"));
  await rmdir(fixture);
});

function order(overrides: Partial<TraceOrder> = {}): TraceOrder {
  return {
    id: orderId,
    createdAt: "2026-11-20T04:00:00Z",
    tableNumber: "5",
    fulfilment: "dine-in",
    status: "CONFIRMED",
    stage: "progress",
    startedAt: null,
    completedAt: null,
    completedBy: null,
    subtotalCents: 5000,
    serviceCents: 250,
    totalCents: 5250,
    lines: [
      {
        id: lineId,
        itemId: "33333333-3333-4333-8333-333333333333",
        name: "Chicken Chop",
        quantity: 2,
        priceCents: 2500,
        completedQuantity: 0,
      },
    ],
    ...overrides,
  };
}

async function mockBackend(page: Page, initial: TraceOrder[] = [order()]) {
  const state = {
    orders: structuredClone(initial),
    role: "employee",
    failLoad: false,
    loseResponse: false,
    loseServedResponse: false,
    reads: 0,
    staleNext: false,
  };
  const actions: TraceOrderAction[] = [];
  const servedRequests: { id: string; status: string }[] = [];
  const requests = new Map<string, string>();
  await page.route("**/api/backend/dining-tables", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/backend/account", (route) =>
    route.fulfill({
      json: {
        user: { id: state.role, email: `${state.role}@example.test` },
        membership: { role: state.role, company_id: "company" },
      },
    }),
  );
  await page.route("**/api/backend/trace-orders", (route) => {
    state.reads++;
    return state.failLoad
      ? route.fulfill({
          status: 503,
          json: { error: "Could not load saved orders." },
        })
      : route.fulfill({
          json: state.orders
            .filter((o) =>
              [
                "PENDING_CONFIRMATION",
                "CONFIRMED",
                "PREPARING",
                "READY",
                "COMPLETED",
              ].includes(o.status),
            )
            .map((o) =>
              o.status === "COMPLETED"
                ? {
                    ...o,
                    stage: "completed",
                    lines: o.lines.map((line) => ({
                      ...line,
                      completedQuantity: line.quantity,
                    })),
                  }
                : o,
            ),
        });
  });
  await page.route("**/api/backend/trace-orders/actions", async (route) => {
    const intent = route.request().postDataJSON() as TraceOrderAction;
    actions.push(intent);
    const saved = state.orders.find((o) => o.id === intent.orderId)!;
    if (!requests.has(intent.requestId)) {
      if (intent.action === "complete_portion") {
        const line = saved.lines.find((l) => l.id === intent.itemId)!;
        if (state.staleNext) {
          line.completedQuantity++;
          state.staleNext = false;
        }
        if (line.completedQuantity !== intent.expectedCompleted)
          return route.fulfill({
            status: 400,
            json: {
              error:
                "Dish progress changed. Refresh before completing another portion",
            },
          });
        line.completedQuantity++;
        saved.status = "PREPARING";
      } else if (intent.action === "complete_order") {
        saved.stage = "completed";
        saved.status = "PREPARING";
        saved.completedAt = "2026-11-20T04:10:00Z";
      } else {
        saved.stage = "ready";
        saved.status = "READY";
      }
      requests.set(intent.requestId, JSON.stringify(intent));
    } else expect(requests.get(intent.requestId)).toBe(JSON.stringify(intent));
    if (state.loseResponse) {
      state.loseResponse = false;
      return route.abort("failed");
    }
    return route.fulfill({ json: saved });
  });
  await page.route("**/api/backend/orders/status", async (route) => {
    const body = route.request().postDataJSON() as {
      id: string;
      status: string;
    };
    servedRequests.push(body);
    const saved = state.orders.find((o) => o.id === body.id)!;
    if (
      !["READY", "COMPLETED"].includes(saved.status) ||
      body.status !== "COMPLETED"
    )
      return route.fulfill({
        status: 400,
        json: { error: "Invalid order status transition" },
      });
    saved.status = "COMPLETED";
    if (state.loseServedResponse) {
      state.loseServedResponse = false;
      return route.abort("failed");
    }
    return route.fulfill({ json: { ok: true } });
  });
  return { state, actions, servedRequests };
}

test("Trace Orders navigation is only shown for employees", async ({
  page,
}) => {
  const { state } = await mockBackend(page);
  state.role = "owner";
  await page.goto(`${base}/codex-trace-orders-test`);
  await expect(
    page.getByRole("link", { name: "Team", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Trace orders", exact: true }),
  ).toHaveCount(0);
  state.role = "employee";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    page.getByRole("link", { name: "Trace orders", exact: true }),
  ).toBeVisible();
  state.role = "owner";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    page.getByRole("link", { name: "Trace orders", exact: true }),
  ).toHaveCount(0);
});

test("the sidebar shows the saved account photo and falls back to initials", async ({
  page,
}) => {
  const photo =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX6kAAAAASUVORK5CYII=";
  let profilePicture: string | null = photo;
  const owner = {
    id: "owner",
    name: "Kitchen Owner",
    email: "owner@example.test",
    role: "owner",
    active: true,
  };
  await page.route("**/api/backend/account", (route) =>
    route.fulfill({
      json: {
        user: { id: owner.id, email: owner.email },
        membership: { role: "owner", company_id: "company" },
        profile: { full_name: owner.name },
        profilePicture,
      },
    }),
  );
  await page.route("**/api/backend/workspace", (route) =>
    route.fulfill({
      json: {
        company: {
          id: "company",
          name: "Test kitchen",
          published: true,
          kitchen_open: true,
        },
        role: "owner",
        suppliers: [],
        ingredients: [],
        receipts: [],
        menu: [],
        batches: [],
        employees: [owner],
        orders: [],
      },
    }),
  );
  await page.route("**/api/backend/employees/photos", (route) =>
    route.fulfill({ json: { [owner.id]: profilePicture } }),
  );
  await page.route("**/api/backend/employees/details**", (route) => {
    if (route.request().method() === "POST") {
      profilePicture = route.request().postDataJSON().profilePicture;
      expect(profilePicture).toBeNull();
    }
    return route.fulfill({
      json: { fullName: owner.name, phone: "", profilePicture },
    });
  });

  await page.goto(`${base}/codex-trace-orders-test?team=1`);
  const avatar = page
    .getByRole("button", { name: /Account menu/ })
    .locator(".workspace-avatar");
  const image = avatar.locator("img");
  await expect(image).toHaveAttribute("src", photo);
  await expect
    .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);

  await page.getByRole("button", { name: "Edit Kitchen Owner" }).click();
  const editor = page.getByRole("dialog", { name: "Edit your profile" });
  await editor.getByRole("button", { name: "Remove photo" }).click();
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(avatar).toHaveText("KO");
  await expect(image).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 900 });
  profilePicture = photo;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(image).toBeVisible();

  profilePicture = "/broken-profile.jpg";
  await page.route("**/broken-profile.jpg", (route) =>
    route.fulfill({ status: 404 }),
  );
  const brokenPhoto = page.waitForResponse("**/broken-profile.jpg");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await brokenPhoto;
  await expect(avatar).toHaveText("KO");
});

test("accepted orders link employees to Trace Orders while owners retain their Orders flow", async ({
  page,
}) => {
  const { state } = await mockBackend(page);
  let status = "CONFIRMED";
  await page.route("**/api/backend/workspace", (route) =>
    route.fulfill({
      json: {
        company: {
          id: "company",
          name: "PakMatWestern",
          published: true,
          kitchen_open: true,
        },
        role: state.role,
        suppliers: [],
        ingredients: [],
        receipts: [],
        menu: [],
        batches: [],
        employees: [],
        orders: [
          {
            id: orderId,
            status,
            fulfilment: "dine-in",
            tableNumber: "5",
            totalCents: 5250,
            createdAt: "2026-11-20T04:00:00Z",
            lines: [{ name: "Chicken Chop", quantity: 2 }],
          },
        ],
      },
    }),
  );
  await page.goto(`${base}/codex-trace-orders-test?orders=1`);
  await expect(
    page.getByRole("link", { name: "Trace order", exact: true }),
  ).toHaveAttribute(
    "href",
    `/dashboard?tab=orders&view=kitchen&order=${orderId}`,
  );
  await expect(
    page.getByRole("button", { name: "Start preparing", exact: true }),
  ).toHaveCount(0);
  status = "READY";
  await page.reload();
  await expect(
    page.getByRole("link", { name: "Trace order", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Complete order", exact: true }),
  ).toHaveCount(0);
  state.role = "owner";
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Complete order", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Trace order", exact: true }),
  ).toHaveCount(0);
});

test("Trace order jumps to the selected card in its current Kitchen status", async ({
  page,
}) => {
  const secondId = "44444444-4444-4444-8444-444444444444";
  const readyId = "55555555-5555-4555-8555-555555555555";
  const { state } = await mockBackend(page, [
    order(),
    order({ id: secondId, tableNumber: "6" }),
    order({ id: readyId, tableNumber: "7", status: "READY", stage: "ready" }),
  ]);
  await page.route("**/api/backend/workspace", (route) =>
    route.fulfill({
      json: {
        company: {
          id: "company",
          name: "Test kitchen",
          published: true,
          kitchen_open: true,
        },
        role: state.role,
        suppliers: [],
        ingredients: [],
        receipts: [],
        menu: [],
        batches: [],
        employees: [],
        orders: state.orders.map((item) => ({
          id: item.id,
          status: item.status,
          fulfilment: item.fulfilment,
          tableNumber: item.tableNumber,
          totalCents: item.totalCents,
          createdAt: item.createdAt,
          lines: item.lines.map((line) => ({
            name: line.name,
            quantity: line.quantity,
          })),
        })),
      },
    }),
  );

  await page.goto(`${base}/codex-trace-orders-test?orders=1`);
  await expect(
    page.getByRole("link", { name: "Trace order", exact: true }).nth(1),
  ).toHaveAttribute(
    "href",
    `/dashboard?tab=orders&view=kitchen&order=${secondId}`,
  );

  await page.goto(
    `${base}/codex-trace-orders-test?orders=1&view=kitchen&order=${secondId}`,
  );
  const selectedCard = page.getByRole("article", {
    name: `Order #${secondId}`,
    exact: true,
  });
  await expect(selectedCard).toBeFocused();
  await expect(
    page.getByRole("button", { name: /^In progress/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("article", { name: `Order #${orderId}` }),
  ).toBeVisible();
  await expect(
    page.getByRole("article", { name: `Order #${readyId}` }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: /^All\s/ }).click();
  await expect(
    page.getByRole("article", { name: `Order #${readyId}` }),
  ).toBeVisible();
  await expect(selectedCard).toBeVisible();

  await page.goto(
    `${base}/codex-trace-orders-test?orders=1&view=kitchen&order=${readyId}`,
  );
  const readyCard = page.getByRole("article", {
    name: `Order #${readyId}`,
    exact: true,
  });
  await expect(readyCard).toBeFocused();
  await expect(readyCard).toHaveAttribute("data-focused", "true");
  await expect(
    page.getByRole("button", { name: /^Ready to serve/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(selectedCard).toHaveCount(0);

  // Refreshing keeps the selected order visible in its current status view.
  await page.reload();
  await expect(readyCard).toBeFocused();
  await expect(
    page.getByRole("button", { name: /^Ready to serve/ }),
  ).toHaveAttribute("aria-pressed", "true");

  // A background refresh must preserve a filter chosen by staff afterwards.
  await page.getByRole("button", { name: /^In progress/ }).click();
  const nextRead = page.waitForResponse("**/api/backend/trace-orders");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await nextRead;
  await expect(
    page.getByRole("button", { name: /^In progress/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(readyCard).toHaveCount(0);
});

test("Trace Orders API requires a workspace session and rejects cross-origin writes", async ({
  request,
}) => {
  const read = await request.get(`${base}/api/backend/trace-orders`);
  expect(read.status()).toBe(401);
  const write = await request.post(`${base}/api/backend/trace-orders/actions`, {
    headers: { origin: "https://invalid.example" },
    data: { requestId: orderId, orderId, action: "ready" },
  });
  expect(write.status()).toBe(403);
});

for (const width of [1440, 768, 390, 320]) {
  test(`saved order progresses through Completed and Ready at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const { actions, state, servedRequests } = await mockBackend(page);
    await page.goto(`${base}/codex-trace-orders-test`);
    const card = page.getByRole("article", {
      name: `Order #${orderId}`,
      exact: true,
    });
    await expect(card.getByText("0 of 2 portions complete")).toBeVisible();
    await expect(page.getByText(/UI preview|Sample orders/)).toHaveCount(0);
    await expect(card.getByText("RM52.50", { exact: true })).toBeVisible();
    await expect(card.getByText("Table 5", { exact: true })).toBeVisible();
    await expect(
      card.getByRole("button", { name: "Completed", exact: true }),
    ).toBeDisabled();
    const portion = card.getByRole("button", {
      name: `Complete one portion of Chicken Chop for order ${orderId}`,
    });
    await portion.click();
    await expect(card.getByText("1 of 2 portions complete")).toBeVisible();
    expect(actions[0]).toMatchObject({
      action: "complete_portion",
      orderId,
      itemId: lineId,
      expectedCompleted: 0,
    });
    await page.reload();
    await expect(card.getByText("1 of 2 portions complete")).toBeVisible();
    await portion.click();
    await expect(card.getByText("2 of 2 portions complete")).toBeVisible();
    await expect(card.getByText("In progress", { exact: true })).toBeVisible();
    await expect(
      card.getByRole("button", { name: "Ready to serve", exact: true }),
    ).toHaveCount(0);
    await card.getByRole("button", { name: "Completed", exact: true }).click();
    const filters = page.getByRole("group", { name: "Filter kitchen orders" });
    await expect(
      filters.getByRole("button", { name: "Completed 1", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(card.getByText("All dishes done")).toBeVisible();
    await card
      .getByRole("button", { name: "Ready to serve", exact: true })
      .click();
    await expect(
      card.getByRole("button", { name: "Order served", exact: true }),
    ).toBeEnabled();
    await expect(
      filters.getByRole("button", { name: "Ready to serve 1", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await filters
      .getByRole("button", { name: "Completed 1", exact: true })
      .click();
    await expect(
      card.getByRole("button", { name: "Waiting to serve", exact: true }),
    ).toBeDisabled();
    await card
      .getByRole("button", { name: "Waiting to serve", exact: true })
      .evaluate((button: HTMLButtonElement) => button.click());
    expect(servedRequests).toEqual([]);
    await filters
      .getByRole("button", { name: "Ready to serve 1", exact: true })
      .click();
    await expect(
      card.getByRole("button", { name: "Order served", exact: true }),
    ).toBeEnabled();
    await expect(card.locator(".trace-ready-state")).toHaveCount(0);
    expect(state.orders[0].status).toBe("READY");
    expect(actions.map((a) => a.action)).toEqual([
      "complete_portion",
      "complete_portion",
      "complete_order",
      "ready",
    ]);
    expect(new Set(actions.map((a) => a.requestId)).size).toBe(4);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    expect(
      await card.evaluate((el) => el.getBoundingClientRect().width),
    ).toBeLessThanOrEqual(381);
    await page.screenshot({
      path: `test-results/trace-orders-live-${width}.png`,
      fullPage: true,
    });
    await page.reload();
    await expect(
      card.getByRole("button", { name: "Order served", exact: true }),
    ).toBeEnabled();
    await card
      .getByRole("button", { name: "Order served", exact: true })
      .click();
    await expect(card.getByText("Served", { exact: true })).toBeVisible();
    expect(state.orders[0].status).toBe("COMPLETED");
    expect(servedRequests).toEqual([{ id: orderId, status: "COMPLETED" }]);
    await page.reload();
    await expect(card.getByText("Served", { exact: true })).toBeVisible();
  });
}

test("marking ready retries a lost response and opens Ready to serve only after confirmation", async ({
  page,
}) => {
  const ready = order({ status: "PREPARING", stage: "completed" });
  ready.lines[0].completedQuantity = 2;
  const { state, actions, servedRequests } = await mockBackend(page, [ready]);
  state.loseResponse = true;
  await page.goto(`${base}/codex-trace-orders-test`);
  const filters = page.getByRole("group", { name: "Filter kitchen orders" });
  await filters
    .getByRole("button", { name: "Completed 1", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Ready to serve", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Retry saving" }),
  ).toBeVisible();
  await expect(
    filters.getByRole("button", { name: "Completed 1", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Retry saving" }).click();
  await expect(page.getByRole("button", { name: "Retry saving" })).toHaveCount(
    0,
  );
  await expect(
    filters.getByRole("button", { name: "Ready to serve 1", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "Order served", exact: true }),
  ).toBeEnabled();
  expect(actions).toHaveLength(2);
  expect(actions[1]).toEqual(actions[0]);
  expect(state.orders[0].status).toBe("READY");
  expect(servedRequests).toEqual([]);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Order served", exact: true }),
  ).toBeEnabled();
});

test("newly accepted orders arrive and served orders move to Completed on refresh", async ({
  page,
}) => {
  const { state } = await mockBackend(page, []);
  await page.goto(`${base}/codex-trace-orders-test`);
  await expect(page.getByText("No orders yet", { exact: true })).toBeVisible();
  state.orders = [order({ fulfilment: "pickup", tableNumber: "" })];
  await expect(page.getByRole("article")).toHaveCount(1, { timeout: 10000 });
  await expect(
    page.getByRole("heading", { name: "Pickup", exact: true }),
  ).toBeVisible();
  state.orders[0].status = "COMPLETED";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    page.getByRole("button", { name: "Completed 1", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Completed 1", exact: true }).click();
  await expect(page.getByText("Served", { exact: true })).toBeVisible();
});

test("a committed action with a lost response retries the same ID without double completion", async ({
  page,
}) => {
  const { state, actions } = await mockBackend(page);
  state.loseResponse = true;
  await page.goto(`${base}/codex-trace-orders-test`);
  const portion = page.getByRole("button", {
    name: `Complete one portion of Chicken Chop for order ${orderId}`,
  });
  await portion.click();
  await expect(
    page.getByRole("button", { name: "Retry saving" }),
  ).toBeVisible();
  await expect(portion).toBeDisabled();
  await page.getByRole("button", { name: "Retry saving" }).click();
  await expect(page.getByText("1 of 2 portions complete")).toBeVisible();
  await expect(portion).toBeEnabled();
  expect(actions).toHaveLength(2);
  expect(actions[1]).toEqual(actions[0]);
  expect(state.orders[0].lines[0].completedQuantity).toBe(1);
});

test("a stale portion count refreshes from the server before another action", async ({
  page,
}) => {
  const { state, actions } = await mockBackend(page);
  await page.goto(`${base}/codex-trace-orders-test`);
  state.staleNext = true;
  const portion = page.getByRole("button", {
    name: `Complete one portion of Chicken Chop for order ${orderId}`,
  });
  await portion.click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Dish progress changed",
  );
  await expect(page.getByText("1 of 2 portions complete")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry saving" })).toHaveCount(
    0,
  );
  await portion.click();
  await expect(page.getByText("2 of 2 portions complete")).toBeVisible();
  expect(actions[1]).toMatchObject({ expectedCompleted: 1 });
  expect(actions[1].requestId).not.toBe(actions[0].requestId);
});

test("loading errors never show sample orders and can recover", async ({
  page,
}) => {
  const { state } = await mockBackend(page);
  state.failLoad = true;
  await page.goto(`${base}/codex-trace-orders-test`);
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Could not load saved orders",
  );
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(page.getByText("No orders yet", { exact: true })).toHaveCount(0);
  state.failLoad = false;
  await page.getByRole("button", { name: "Refresh orders" }).click();
  await expect(page.getByRole("article")).toHaveCount(1);
});

for (const width of [1440, 390]) {
  test(`same-table kitchen orders stay partitioned by serving status at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const readyId = "44444444-4444-4444-8444-444444444444";
    const { state, servedRequests } = await mockBackend(page, [
      order(),
      order({ id: "other-table", tableNumber: "6" }),
      order({
        id: readyId,
        stage: "ready",
        status: "READY",
        lines: order().lines.map((line) => ({
          ...line,
          completedQuantity: line.quantity,
        })),
      }),
      order({ id: "pickup-one", fulfilment: "pickup", tableNumber: "5" }),
      order({ id: "pickup-two", fulfilment: "pickup", tableNumber: "" }),
    ]);
    await page.goto(`${base}/codex-trace-orders-test`);
    const table = page
      .getByRole("region", { name: "Ongoing orders", exact: true })
      .getByRole("region", {
        name: "Table 5 orders",
        exact: true,
      });
    await expect(table.getByRole("article")).toHaveCount(1);
    const readyTable = page
      .getByRole("region", { name: "Ready to serve", exact: true })
      .getByRole("region", { name: "Table 5 orders", exact: true });
    await expect(readyTable.getByRole("article")).toHaveCount(1);
    if (width === 1440) {
      expect(
        (await page.getByRole("main").boundingBox())!.width,
      ).toBeGreaterThan(700);
    }
    await expect(table.getByText("1 order", { exact: true })).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: "Table 6 orders", exact: true })
        .getByRole("article"),
    ).toHaveCount(1);
    await expect(
      page.getByRole("region", { name: "Pickup orders", exact: true }),
    ).toHaveCount(2);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `.next/table-order-groups-${width}.png`,
      fullPage: false,
    });

    await page.getByRole("button", { name: /^Ready to serve 1$/ }).click();
    const filteredReadyTable = page.getByRole("region", {
      name: "Table 5 orders",
      exact: true,
    });
    await expect(filteredReadyTable.getByRole("article")).toHaveCount(1);
    await filteredReadyTable
      .getByRole("button", { name: "Order served", exact: true })
      .click();
    await expect(
      page
        .getByRole("region", { name: "Complete served", exact: true })
        .getByRole("region", { name: "Table 5 orders", exact: true })
        .getByText("Served", { exact: true }),
    ).toBeVisible();
    expect(servedRequests).toEqual([{ id: readyId, status: "COMPLETED" }]);
    await page.getByRole("button", { name: /^All 5$/ }).click();
    await expect(table.getByRole("article")).toHaveCount(1);
    await expect(
      page
        .getByRole("region", { name: "Complete served", exact: true })
        .getByRole("article"),
    ).toHaveCount(1);
    state.orders.push(order({ id: "new-same-table" }));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(table.getByRole("article")).toHaveCount(2);
  });
}

test("incoming Orders appear in Trace Orders before acceptance without enabling kitchen actions", async ({
  page,
}) => {
  const pendingId = "55555555-5555-4555-8555-555555555555";
  const incoming: Workspace["orders"][number] = {
    id: pendingId,
    restaurantId: "company",
    restaurantName: "Trace test",
    createdAt: "2026-11-20T04:05:00Z",
    tableNumber: "5",
    status: "PENDING_CONFIRMATION",
    fulfilment: "dine-in",
    payment: "cash-dine-in",
    address: "",
    customerEmail: "private@example.test",
    subtotalCents: 2500,
    serviceCents: 125,
    deliveryCents: 0,
    totalCents: 2625,
    lines: [
      {
        itemId: "dish",
        name: "Incoming dish",
        image: "",
        priceCents: 2500,
        quantity: 1,
      },
    ],
  };
  const tracked = order();
  const original = structuredClone([tracked, incoming]);
  const merged = mergeOrdersIntoTrace(
    [tracked],
    [
      incoming,
      { ...incoming, id: tracked.id },
      { ...incoming, id: "rejected", status: "REJECTED" },
    ],
  );
  expect(merged).toHaveLength(2);
  expect(merged[0]).toEqual(tracked);
  expect(merged[1]).toMatchObject({
    id: pendingId,
    stage: "pending",
    totalCents: 2625,
  });
  expect(merged[1]).not.toHaveProperty("customerEmail");
  expect([tracked, incoming]).toEqual(original);

  const { state, actions } = await mockBackend(page, merged);
  await page.goto(`${base}/codex-trace-orders-test`);
  await expect(
    page.getByRole("button", { name: "All 2", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Needs review 1", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "In progress 1", exact: true }),
  ).toBeVisible();
  const pendingCard = page.getByRole("article", {
    name: `Order #${pendingId}`,
    exact: true,
  });
  await expect(pendingCard).toContainText("Awaiting acceptance");
  await expect(
    pendingCard.getByRole("button", {
      name: `Mark complete Incoming dish for order ${pendingId}`,
    }),
  ).toBeDisabled();
  await expect(
    pendingCard.getByRole("link", { name: "Review in Orders" }),
  ).toHaveAttribute("href", "/dashboard?tab=orders");
  await expect(
    pendingCard.getByRole("button", { name: "Completed", exact: true }),
  ).toHaveCount(0);

  // Updating another order must keep pending requests in the same table frame.
  await page
    .getByRole("button", {
      name: `Complete one portion of Chicken Chop for order ${orderId}`,
    })
    .click();
  await expect(pendingCard).toBeVisible();
  expect(actions).toHaveLength(1);
  await page
    .getByRole("button", { name: "Needs review 1", exact: true })
    .click();
  await expect(page.getByRole("article")).toHaveCount(1);

  // Acceptance in Orders is reflected by polling with actual kitchen line IDs.
  state.orders[1] = order({
    id: pendingId,
    lines: [
      {
        ...tracked.lines[0],
        id: "actual-order-line",
        name: "Incoming dish",
        quantity: 1,
      },
    ],
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    page.getByRole("button", { name: "Needs review 0", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "In progress 2", exact: true })
    .click();
  await pendingCard
    .getByRole("button", {
      name: `Mark complete Incoming dish for order ${pendingId}`,
    })
    .click();
  expect(actions[1]).toMatchObject({
    orderId: pendingId,
    itemId: "actual-order-line",
  });
});

test("every Trace Orders filter uses the corresponding Orders status and preserves kitchen progress", async ({
  page,
}) => {
  const sourceStatuses = [
    "PENDING_CONFIRMATION",
    "CONFIRMED",
    "PREPARING",
    "READY",
    "COMPLETED",
    "REJECTED",
    "CANCELLED",
  ] as const;
  const workspaceOrders: Workspace["orders"] = sourceStatuses.map(
    (status, i) => ({
      id: `source-${status}`,
      restaurantId: "company",
      restaurantName: "Status test",
      createdAt: "2026-11-20T04:00:00Z",
      status,
      tableNumber: String(i + 1),
      fulfilment: "dine-in",
      payment: "cash-dine-in",
      address: "",
      subtotalCents: 2500,
      serviceCents: 125,
      deliveryCents: 0,
      totalCents: 2625,
      lines: [
        {
          itemId: "dish",
          name: "Status dish",
          image: "",
          priceCents: 2500,
          quantity: 1,
        },
      ],
    }),
  );
  const kitchenCompleted = order({
    id: "kitchen-completed",
    status: "PREPARING",
    stage: "completed",
    completedAt: "2026-11-20T04:10:00Z",
    lines: order().lines.map((line) => ({
      ...line,
      completedQuantity: line.quantity,
    })),
  });
  workspaceOrders.push({ ...workspaceOrders[2], id: kitchenCompleted.id });
  const merged = mergeOrdersIntoTrace([kitchenCompleted], workspaceOrders);
  expect(merged).toHaveLength(6);
  expect(merged.find((o) => o.id === kitchenCompleted.id)).toEqual(
    kitchenCompleted,
  );
  expect(
    merged.find((o) => o.status === "READY")!.lines[0].completedQuantity,
  ).toBe(1);
  expect(
    merged.find((o) => o.status === "COMPLETED")!.lines[0].completedQuantity,
  ).toBe(1);
  await mockBackend(page, merged);
  await page.goto(`${base}/codex-trace-orders-test`);
  for (const [label, ids] of [
    ["All 6", merged.map((o) => o.id)],
    ["Needs review 1", ["source-PENDING_CONFIRMATION"]],
    ["In progress 2", ["source-CONFIRMED", "source-PREPARING"]],
    ["Ready to serve 1", ["source-READY"]],
    ["Completed 3", ["source-READY", "source-COMPLETED", "kitchen-completed"]],
  ] as const) {
    await page.getByRole("button", { name: label, exact: true }).click();
    await expect(page.getByRole("article")).toHaveCount(ids.length);
    for (const id of ids)
      await expect(
        page.getByRole("article", { name: `Order #${id}`, exact: true }),
      ).toBeVisible();
  }
  const served = page.getByRole("article", {
    name: "Order #source-COMPLETED",
    exact: true,
  });
  await expect(served.getByText("Served", { exact: true })).toBeVisible();
  await expect(served.getByRole("button")).toHaveCount(0);
  const awaitingReadySection = page.getByRole("region", {
    name: "Ready to serve",
    exact: true,
  });
  const servedSection = page.getByRole("region", {
    name: "Complete served",
    exact: true,
  });
  const awaitingReadyFrame = awaitingReadySection.getByRole("region", {
    name: "Table 5 orders",
    exact: true,
  });
  const servedFrame = servedSection.getByRole("region", {
    name: "Table 5 orders",
    exact: true,
  });
  await expect(awaitingReadyFrame.getByRole("article")).toHaveCount(1);
  await expect(servedFrame.getByRole("article")).toHaveCount(1);
  await expect(awaitingReadyFrame.getByRole("article")).toHaveAttribute(
    "aria-label",
    "Order #kitchen-completed",
  );
  await expect(servedFrame.getByRole("article")).toHaveAttribute(
    "aria-label",
    "Order #source-COMPLETED",
  );
  await expect(
    page
      .getByRole("article", { name: "Order #kitchen-completed", exact: true })
      .getByRole("button", { name: "Ready to serve", exact: true }),
  ).toBeEnabled();
  await page.reload();
  await page.getByRole("button", { name: "Completed 3", exact: true }).click();
  await expect(served.getByText("Served", { exact: true })).toBeVisible();
  await expect(awaitingReadyFrame.getByRole("article")).toHaveCount(1);
  await expect(servedFrame.getByRole("article")).toHaveCount(1);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    const readyHeading = awaitingReadySection.getByRole("heading", {
      name: "Ready to serve",
      exact: true,
      level: 2,
    });
    const servedHeading = servedSection.getByRole("heading", {
      name: "Complete served",
      exact: true,
      level: 2,
    });
    await expect(readyHeading).toBeVisible();
    await expect(servedHeading).toBeVisible();
    expect(
      (await readyHeading.boundingBox())!.y +
        (await readyHeading.boundingBox())!.height,
    ).toBeLessThan((await awaitingReadyFrame.boundingBox())!.y);
    expect(
      (await servedHeading.boundingBox())!.y +
        (await servedHeading.boundingBox())!.height,
    ).toBeLessThan((await servedFrame.boundingBox())!.y);
    await expect(
      awaitingReadyFrame.getByRole("heading", {
        level: 3,
        name: "Table 5",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      servedFrame.getByRole("heading", {
        level: 3,
        name: "Table 5",
        exact: true,
      }),
    ).toBeVisible();
    expect((await awaitingReadyFrame.boundingBox())!.y).toBeLessThan(
      (await servedFrame.boundingBox())!.y,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `.next/trace-completed-statuses-${width}.png`,
      fullPage: true,
      animations: "disabled",
    });
  }
  await awaitingReadyFrame
    .getByRole("button", { name: "Ready to serve", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Ready to serve 2", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Completed 3", exact: true }).click();
  await expect(
    awaitingReadyFrame.getByRole("button", {
      name: "Waiting to serve",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(servedFrame.getByRole("article")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Ready to serve 2", exact: true })
    .click();
  await page
    .getByRole("article", { name: "Order #kitchen-completed", exact: true })
    .getByRole("button", { name: "Order served", exact: true })
    .click();
  await expect(servedFrame.getByRole("article")).toHaveCount(2);
  await expect(awaitingReadyFrame).toHaveCount(0);
});

test("Completed orders filter by table and keep newest orders first", async ({
  page,
}) => {
  await mockBackend(page, [
    order({
      id: "old-table-five",
      status: "COMPLETED",
      createdAt: "2026-11-20T01:00:00Z",
    }),
    order({
      id: "new-table-five",
      status: "COMPLETED",
      createdAt: "2026-11-20T03:00:00Z",
    }),
    order({
      id: "newest-table-six",
      tableNumber: "6",
      status: "COMPLETED",
      createdAt: "2026-11-20T04:00:00Z",
    }),
    order({
      id: "ready-order",
      status: "READY",
      stage: "ready",
      createdAt: "2026-11-20T05:00:00Z",
    }),
    ...["10", "2", "1"].map((tableNumber) =>
      order({
        id: `served-table-${tableNumber}`,
        tableNumber,
        status: "COMPLETED",
        createdAt: "2026-11-20T06:00:00Z",
      }),
    ),
  ]);
  await page.goto(`${base}/codex-trace-orders-test`);
  const controls = page.getByRole("group", { name: "Filter kitchen orders" });
  const completed = controls.getByRole("button", { name: /^Completed/ });
  await completed.click();
  const served = page.getByRole("region", {
    name: "Kitchen orders",
    exact: true,
  });
  const search = page.getByRole("combobox", { name: "Find order" });
  const filters = page.getByRole("button", { name: /^Filters/ });
  const table = page.getByRole("combobox", { name: "Filter by table" });

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await filters.click();
    await expect(table.getByRole("option")).toHaveText([
      "All orders",
      "Table 1",
      "Table 2",
      "Table 5",
      "Table 6",
      "Table 10",
    ]);
    await table.selectOption("5");
    const cards = served.getByRole("article");
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toHaveAttribute(
      "aria-label",
      "Order #new-table-five",
    );
    await expect(cards.last()).toHaveAttribute(
      "aria-label",
      "Order #old-table-five",
    );

    await search.fill("old-table");
    await expect(page.getByRole("option", { name: /#old-tabl/ })).toBeVisible();
    await expect(cards).toHaveCount(1);
    await filters.click();
    await expect(table).toHaveValue("5");
    await page.getByRole("button", { name: "Clear all" }).click();
    await expect(search).toHaveValue("old-table");
    await page.getByRole("button", { name: "Clear search" }).click();
    await search.press("Escape");
    await expect(cards).toHaveCount(6);
  }
});

test("Orders shows active orders on a status board and past orders in an expandable table", async ({
  page,
}) => {
  await mockBackend(page);
  const orders = Array.from({ length: 21 }, (_, i) => ({
    ...order({
      id: `same-table-${i}`,
      status: i === 20 ? "READY" : "PENDING_CONFIRMATION",
    }),
    lines: [] as TraceOrder["lines"],
  }));
  orders.push({ ...order({ id: "other-table", tableNumber: "6" }), lines: [] });
  for (const status of ["COMPLETED", "CANCELLED", "REJECTED"]) {
    orders.unshift({ ...order({ id: `past-${status}`, status }), lines: [] });
  }
  let paymentStatus: Workspace["orders"][number]["paymentStatus"] = "UNPAID";
  await page.route("**/api/backend/orders/payment", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ id: "same-table-20" });
    paymentStatus = "PAID";
    await route.fulfill({ json: { paidAt: "2026-11-24T08:00:00Z" } });
  });
  await page.route("**/api/backend/workspace", (route) =>
    route.fulfill({
      json: {
        company: {
          id: "company",
          name: "Table test",
          published: true,
          kitchen_open: true,
        },
        role: "owner",
        suppliers: [],
        ingredients: [],
        receipts: [],
        menu: [],
        batches: [],
        employees: [],
        tables: [
          { label: "10", active: true },
          { label: "Patio 2", active: false },
          { label: "5", active: true },
          { label: "6", active: false },
        ],
        orders: orders.map((entry) =>
          entry.id === "same-table-20" ? { ...entry, paymentStatus } : entry,
        ),
      },
    }),
  );
  await page.goto(`${base}/codex-trace-orders-test?orders=1`);
  const ongoing = page.getByRole("region", {
    name: "Active orders",
    exact: true,
  });
  const past = page.getByRole("region", {
    name: "Order history",
    exact: true,
  });
  const column = (name: string) =>
    ongoing.getByRole("region", { name, exact: true });
  const review = column("Needs review");
  const kitchen = column("Preparing");
  const ready = column("Ready");
  const payment = column("Awaiting payment");
  // Each history row is headed by its order code.
  const pastOrders = past.getByRole("rowheader");
  const filters = page.getByRole("group", { name: "Order views" });
  const activeFilter = filters.getByRole("button", {
    name: "Active orders 22",
  });
  const historyFilter = filters.getByRole("button", { name: /^Order history/ });
  await expect(filters.getByRole("button")).toHaveCount(3);
  await expect(
    ongoing.getByRole("button", { name: "Trace orders", exact: true }),
  ).toHaveCount(0);
  const kitchenView = filters.getByRole("button", {
    name: "Kitchen",
    exact: true,
  });
  await kitchenView.click();
  await expect(kitchenView).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "Back to Active orders", exact: true }),
  ).toHaveCount(0);
  await activeFilter.click();
  await expect(activeFilter).toHaveAttribute("aria-pressed", "true");
  await expect(
    ongoing.locator("#active-order-board").getByRole("heading", { level: 3 }),
  ).toHaveText(["Needs review", "Preparing", "Ready", "Awaiting payment"]);
  await expect(review.getByRole("article")).toHaveCount(20);
  await expect(kitchen.getByRole("article")).toHaveCount(1);
  await expect(kitchen.getByText("Confirmed", { exact: true })).toBeVisible();
  await expect(kitchen.getByText("Table 6", { exact: true })).toBeVisible();
  await expect(ready.getByRole("article")).toHaveCount(1);
  await expect(payment.getByRole("article")).toHaveCount(0);
  await expect(past).toHaveCount(0);
  const orderFilters = ongoing.getByRole("button", { name: /^Filters/ });
  await orderFilters.click();
  const tableFilter = ongoing.getByRole("combobox", {
    name: "Filter by table",
  });
  await expect(tableFilter.getByRole("option")).toHaveText([
    "All orders",
    "Table 5",
    "Table 6",
    "Table 10",
  ]);
  await tableFilter.selectOption("5");
  await expect(ongoing.getByRole("article")).toHaveCount(21);
  await expect(kitchen.getByRole("article")).toHaveCount(0);
  await tableFilter.selectOption("10");
  await expect(
    ongoing.getByRole("heading", { name: "No open orders for Table 10" }),
  ).toBeVisible();
  await tableFilter.selectOption("");
  await orderFilters.press("Escape");
  await expect(ongoing.getByRole("article")).toHaveCount(22);
  // The board shows every active order; only history pages.
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
  const ongoingFinder = ongoing.getByRole("combobox", {
    name: "Find order",
    exact: true,
  });
  await ongoingFinder.fill("other-table");
  await expect(ongoing.getByRole("article")).toHaveCount(1);
  await expect(kitchen.getByRole("article")).toHaveCount(1);
  await ongoing.getByRole("button", { name: "Clear search" }).click();
  await expect(ongoing.getByRole("article")).toHaveCount(22);
  await historyFilter.click();
  await expect(historyFilter).toHaveAttribute("aria-pressed", "true");
  await expect(pastOrders).toHaveCount(3);
  await expect(
    past.getByRole("button", { name: "View e-Invoice" }),
  ).toHaveCount(1);
  await expect(ongoing).toHaveCount(0);

  // A served order stays active until staff record its counter payment.
  orders.find((entry) => entry.id === "same-table-20")!.status = "COMPLETED";
  await page.reload();
  await expect(activeFilter).toHaveAttribute("aria-pressed", "true");
  await expect(ready.getByRole("article")).toHaveCount(0);
  await expect(payment.getByRole("article")).toHaveCount(1);
  await orderFilters.click();
  await tableFilter.selectOption("5");
  await orderFilters.press("Escape");
  const paymentButton = payment.getByRole("button", { name: "Mark paid" });
  page.once("dialog", (dialog) => dialog.accept());
  await paymentButton.click();
  await expect(payment.getByRole("article")).toHaveCount(0);
  await orderFilters.click();
  await expect(tableFilter).toHaveValue("5");
  await expect(ongoing.getByRole("article")).toHaveCount(20);
  await tableFilter.selectOption("");
  await orderFilters.press("Escape");
  await expect(ongoing.getByRole("article")).toHaveCount(21);
  await expect(past).toHaveCount(0);
  await historyFilter.click();
  await expect(pastOrders).toHaveCount(4);
  await expect(past.getByText("Paid", { exact: true })).toBeVisible();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(past.getByRole("table")).toBeVisible();
  }

  orders.splice(
    0,
    orders.length,
    ...[
      order({ id: "oldfive1", createdAt: "2026-11-20T01:00:00Z" }),
      order({
        id: "newsix01",
        tableNumber: "6",
        createdAt: "2026-11-20T03:00:00Z",
      }),
      order({
        id: "newfive1",
        status: "READY",
        createdAt: "2026-11-20T02:00:00Z",
      }),
      ...["10", "2", "1"].map((tableNumber, index) =>
        order({
          id: `past-${tableNumber}`,
          status: "COMPLETED",
          tableNumber,
          createdAt: `2026-11-20T0${5 + index}:00:00Z`,
        }),
      ),
    ].map((entry) =>
      // past-2 keeps its line items so the expanded row can be checked.
      entry.id === "past-2" ? entry : { ...entry, lines: [] },
    ),
  );
  await page.reload();
  await orderFilters.click();
  await expect(tableFilter).toBeVisible();
  await orderFilters.press("Escape");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  // Each column lists the oldest order first, so the kitchen works in order.
  await expect(kitchen.getByRole("heading", { level: 4 })).toHaveText([
    "#oldfive1",
    "#newsix01",
  ]);
  await expect(ready.getByRole("heading", { level: 4 })).toHaveText([
    "#newfive1",
  ]);
  await expect(
    page.getByRole("combobox", { name: "Find order", exact: true }),
  ).toHaveCount(1);
  await ongoingFinder.fill(" #NEWFIVE1 ");
  await expect(ready.getByRole("heading", { level: 4 })).toHaveText([
    "#newfive1",
  ]);
  await expect(ongoing.getByRole("article")).toHaveCount(1);
  await ongoing.getByRole("button", { name: "Clear search" }).click();
  await expect(kitchen.getByRole("heading", { level: 4 })).toHaveText([
    "#oldfive1",
    "#newsix01",
  ]);
  await historyFilter.click();
  // History lists every past order newest first.
  await expect(pastOrders).toContainText(["#past-1", "#past-2", "#past-10"]);
  const expand = past.getByRole("button", {
    name: "Show items for order #past-2",
  });
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await expect(
    past.getByText("Chicken Chop", { exact: true }).locator("visible=true"),
  ).toHaveCount(0);
  await expand.click();
  const collapse = past.getByRole("button", {
    name: "Hide items for order #past-2",
  });
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
  await expect(
    past.getByText("Chicken Chop", { exact: true }).locator("visible=true"),
  ).toHaveCount(1);
  await expect(past.getByText("2 ×", { exact: true })).toBeVisible();
  // At this width the table column is hidden, so the details show it.
  await expect(
    past.getByText("Table 2", { exact: true }).locator("visible=true"),
  ).toHaveCount(1);
  await collapse.click();
  await expect(
    past.getByText("Chicken Chop", { exact: true }).locator("visible=true"),
  ).toHaveCount(0);
  const finder = past.getByRole("combobox", {
    name: "Find order",
    exact: true,
  });
  await finder.fill("past-2");
  await expect(pastOrders).toContainText(["#past-2"]);
  await expect(pastOrders).toHaveCount(1);
  await finder.fill("  #PAST-10  ");
  await expect(pastOrders).toContainText(["#past-10"]);
  await expect(pastOrders).toHaveCount(1);
  await finder.fill("99");
  await expect(
    past.getByRole("heading", { name: "No orders found" }),
  ).toBeVisible();
  await expect(pastOrders).toHaveCount(0);
  await past.getByRole("button", { name: "Clear search" }).click();
  await expect(pastOrders).toContainText(["#past-1", "#past-2", "#past-10"]);

  orders.push(
    ...Array.from({ length: 25 }, (_, i) => ({
      ...order({
        id: `${String(i + 1).padStart(8, "0")}-abcd-4abc-8abc-${String(i + 1).padStart(12, "0")}`,
        status: "COMPLETED",
        tableNumber: String(i + 1),
      }),
      lines: [],
    })),
  );
  await page.reload();
  await historyFilter.click();
  // 28 past orders: the 25 added last sort after the first page.
  await expect(pastOrders).toHaveCount(10);
  await expect(past.getByRole("rowheader", { name: /#00000025/ })).toHaveCount(
    0,
  );
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await finder.fill(
      width === 1440 ? "00000025" : "#00000025-ABCD-4ABC-8ABC-000000000025",
    );
    await expect(pastOrders).toHaveCount(1);
    await expect(pastOrders).toContainText(["#00000025"]);
    const searchBounds = (await finder.boundingBox())!;
    expect(searchBounds.width).toBeLessThanOrEqual(320);
    expect(searchBounds.height).toBeLessThanOrEqual(44);
    const clearBounds = (await past
      .getByRole("button", { name: "Clear search" })
      .boundingBox())!;
    expect(clearBounds.y + clearBounds.height / 2).toBeCloseTo(
      searchBounds.y + searchBounds.height / 2,
      0,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await finder.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `.next/completed-order-search-${width}.png`,
    });
  }
});

test("owners can add and edit table seating details", async ({ page }) => {
  const tableId = "44444444-4444-4444-8444-444444444444";
  const url = `${base}/customer/restaurants/company?table=${tableId}`;
  let table: (RestaurantTable & { url: string }) | undefined;
  await mockBackend(page);
  await page.route("**/api/backend/workspace", (route) =>
    route.fulfill({
      json: {
        company: {
          id: "company",
          name: "Test kitchen",
          published: true,
          kitchen_open: true,
        },
        role: "owner",
        suppliers: [],
        ingredients: [],
        receipts: [],
        menu: [],
        batches: [],
        employees: [],
        orders: [],
      },
    }),
  );
  await page.route("**/api/backend/tables", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: table ? [table] : [] });
    const body = route.request().postDataJSON();
    expect(body).toEqual({ label: "A2", capacity: 4 });
    table = { ...body, id: tableId, active: true, area: null, url };
    return route.fulfill({ json: { id: tableId } });
  });
  await page.route("**/api/backend/tables/details", (route) => {
    const body = route.request().postDataJSON();
    expect(body).toEqual({ id: tableId, capacity: 6 });
    table = { ...table!, capacity: body.capacity };
    return route.fulfill({ json: { ok: true } });
  });

  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(`${base}/codex-trace-orders-test?tables=1`);
  const capacity = page.getByRole("spinbutton", { name: "Seating capacity" });
  await expect(capacity).toBeVisible();
  await expect(page.getByLabel("Area (optional)")).toHaveCount(0);
  await page.getByLabel("Table label").fill("A2");
  await capacity.fill("0");
  await page.getByRole("button", { name: "Add table" }).click();
  await expect(capacity).toBeFocused();
  expect(table).toBeUndefined();
  await capacity.fill("4");
  await page.getByRole("button", { name: "Add table" }).click();
  await expect(page.getByText("4 seats", { exact: true })).toBeVisible();
  const edit = page.getByRole("button", {
    name: "Edit details for table A2",
  });
  await edit.click();
  const dialog = page.getByRole("dialog", { name: "Edit table A2" });
  const editCapacity = dialog.getByRole("spinbutton", {
    name: "Seating capacity",
  });
  await expect(editCapacity).toHaveValue("4");
  await editCapacity.fill("6");
  await expect(dialog.getByLabel("Area (optional)")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save details" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("6 seats", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open menu" })).toHaveAttribute(
    "href",
    url,
  );
});

test("Active orders shows the table floor and lets staff settle and clear a visit in one view", async ({
  page,
}) => {
  await mockBackend(page);
  const table: DiningTable = {
    id: "44444444-4444-4444-8444-444444444444",
    label: "5",
    active: true,
    capacity: 4,
    area: "Patio",
    visitId: null,
    pin: null,
    status: "available",
    openOrders: 0,
    awaitingPayment: 0,
  };
  const diningTables = [table];
  let orderPlaced = false;
  let paid = false;
  let seatCount = 0;
  await page.route("**/api/backend/workspace", (route) =>
    route.fulfill({
      json: {
        company: {
          id: "company",
          name: "Test kitchen",
          published: true,
          kitchen_open: true,
        },
        role: "employee",
        suppliers: [],
        ingredients: [],
        receipts: [],
        menu: [],
        batches: [],
        employees: [],
        orders: [
          ...(orderPlaced
            ? [
                {
                  ...order({ id: "table-five", status: "COMPLETED" }),
                  paymentStatus: paid ? "PAID" : "UNPAID",
                  lines: [],
                },
              ]
            : []),
          { ...order({ id: "table-six", tableNumber: "6" }), lines: [] },
        ],
      },
    }),
  );
  await page.route("**/api/backend/dining-tables", (route) =>
    route.fulfill({ json: diningTables }),
  );
  await page.route("**/api/backend/dining-tables/visit", (route) => {
    const body = route.request().postDataJSON();
    expect(body.tableId).toBe(table.id);
    if (body.action === "seat") {
      expect(body.visitId).toMatch(/^[0-9a-f-]{36}$/);
      table.visitId = body.visitId;
      table.status = "occupied";
      table.pin = ++seatCount === 1 ? "0123" : "4321";
    } else {
      expect(body.action).toBe("clear");
      expect(body.visitId).toBe(table.visitId);
      table.visitId = null;
      table.pin = null;
      table.status = "available";
    }
    return route.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/backend/orders/payment", (route) => {
    expect(route.request().postDataJSON()).toEqual({ id: "table-five" });
    paid = true;
    table.openOrders = 0;
    table.awaitingPayment = 0;
    table.status = "ready-to-clear";
    return route.fulfill({ json: { paidAt: "2026-11-24T08:00:00Z" } });
  });
  await page.goto(`${base}/codex-trace-orders-test?orders=1`);
  const views = page.getByRole("group", { name: "Order views" });
  await expect(
    views.getByRole("button", { name: "Tables", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Orders", exact: true }),
  ).toBeVisible();
  const floor = page.getByRole("region", { name: "Table availability" });
  await expect(
    page.getByRole("link", { name: "Tables", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Orders", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Table QR codes" })).toHaveCount(
    0,
  );
  await expect(floor.getByText("Available", { exact: true })).toBeVisible();
  await expect(floor.getByText("4 seats", { exact: true })).toBeVisible();
  await expect(floor.getByText(/Patio/)).toHaveCount(0);
  const tableColor = (label: string) =>
    floor
      .getByText(`Table ${label}`, { exact: true })
      .evaluate(
        (name) => getComputedStyle(name.parentElement!).backgroundColor,
      );
  const availableTableColor = await tableColor("5");
  await expect(floor.getByText("0123", { exact: true })).toHaveCount(0);
  await floor.getByRole("button", { name: "Seat party at Table 5" }).click();
  await expect(floor.getByText("Occupied", { exact: true })).toBeVisible();
  await expect(floor.getByText("0123", { exact: true })).toBeVisible();
  expect(await tableColor("5")).toBe(availableTableColor);

  orderPlaced = true;
  table.openOrders = 1;
  table.awaitingPayment = 1;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const tableOrders = floor.getByRole("button", {
    name: "View orders for Table 5",
  });
  await expect(floor.getByText("1 awaiting payment")).toBeVisible();
  expect(await tableColor("5")).toBe(availableTableColor);
  await expect(
    floor.getByRole("button", { name: "Clear Table 5" }),
  ).toHaveCount(0);

  await tableOrders.click();
  const activeTab = views.getByRole("button", { name: /^Active orders/ });
  await expect(activeTab).toHaveAttribute("aria-pressed", "true");
  const active = page.getByRole("region", {
    name: "Active orders",
    exact: true,
  });
  await expect(
    active.getByRole("heading", { name: "Order board" }),
  ).toBeFocused();
  const tableFilters = active.getByRole("button", { name: /^Filters/ });
  await tableFilters.click();
  await expect(
    active.getByRole("combobox", { name: "Filter by table" }),
  ).toHaveValue("5");
  await tableFilters.press("Escape");
  await expect(active.getByRole("article")).toHaveCount(1);
  await expect(active.getByRole("article")).toContainText("Table 5");
  await expect(
    floor.getByRole("heading", { name: "Dining tables" }),
  ).toBeVisible();
  await expect(floor.locator("[data-selected]")).toContainText("Table 5");
  page.once("dialog", (dialog) => dialog.accept());
  await active.getByRole("button", { name: "Mark paid" }).click();
  await expect(active.getByRole("article")).toHaveCount(0);
  await expect(
    floor.getByText("Ready to clear", { exact: true }),
  ).toBeVisible();
  await floor.getByRole("button", { name: "Clear Table 5" }).click();
  await expect(floor.getByText("Available", { exact: true })).toBeVisible();
  await expect(floor.getByText("0123", { exact: true })).toHaveCount(0);
  await floor.getByRole("button", { name: "Seat party at Table 5" }).click();
  await expect(floor.getByText("4321", { exact: true })).toBeVisible();

  const capacities = [1, 2, 3, 4, 6, 8, 35, null] as const;
  for (const [index, capacity] of capacities.entries()) {
    diningTables.push({
      ...table,
      id: `seat-count-${index}`,
      label: String(10 + index),
      capacity,
      visitId: null,
      pin: null,
      status: "available",
    });
  }
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(floor.getByRole("listitem")).toHaveCount(diningTables.length);

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const colors = new Map<number | null, string>();
    for (const { label, capacity } of diningTables) {
      const color = await tableColor(label);
      if (colors.has(capacity)) expect(color).toBe(colors.get(capacity));
      else colors.set(capacity, color);
      const card = floor.getByRole("listitem").filter({
        has: page.getByText(`Table ${label}`, { exact: true }),
      });
      const chairs = card.locator("[data-side] > span");
      await expect(chairs).toHaveCount(Math.min(capacity ?? 0, 32));
      if (capacity === 35) await expect(card.getByText("+3")).toBeVisible();
      expect(
        await chairs.evaluateAll((icons) => {
          const cardBounds = icons[0]?.closest("li")?.getBoundingClientRect();
          if (!cardBounds) return icons.length === 0;
          return icons.every((icon) => {
            const bounds = icon.getBoundingClientRect();
            return (
              bounds.width > 0 &&
              bounds.height > 0 &&
              bounds.left >= cardBounds.left &&
              bounds.right <= cardBounds.right &&
              bounds.top >= cardBounds.top &&
              bounds.bottom <= cardBounds.bottom
            );
          });
        }),
      ).toBe(true);
    }
    expect(new Set(colors.values()).size).toBe(colors.size);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await views.getByRole("button", { name: /^Order history/ }).click();
  await expect(floor).toHaveCount(0);
  await expect(
    page
      .getByRole("region", { name: "Order history" })
      .getByText("Paid", { exact: true }),
  ).toBeVisible();
});
