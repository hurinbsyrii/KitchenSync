import { expect, test, type Page } from "@playwright/test";
import { mkdir, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { TraceOrder, TraceOrderAction } from "../src/lib/backend/types";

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
    'import TraceOrdersPage from "@/components/trace-orders-page"; import WorkspaceDashboard from "@/components/workspace-dashboard"; export default async function Page({searchParams}:{searchParams:Promise<{orders?:string}>}) { return (await searchParams).orders ? <WorkspaceDashboard initialTab="orders" /> : <TraceOrdersPage />; }',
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
  await page.route("**/api/backend/account", (route) =>
    route.fulfill({
      json: {
        user: { id: state.role },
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
          json: state.orders.filter((o) =>
            ["CONFIRMED", "PREPARING", "READY"].includes(o.status),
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
    page.getByRole("link", { name: "Trace Orders", exact: true }),
  ).toHaveCount(0);
  state.role = "employee";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    page.getByRole("link", { name: "Trace Orders", exact: true }),
  ).toBeVisible();
  state.role = "owner";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    page.getByRole("link", { name: "Trace Orders", exact: true }),
  ).toHaveCount(0);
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
  ).toHaveAttribute("href", "/trace-orders");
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
    await expect(page.getByText("No orders in this view")).toBeVisible();
    await filters
      .getByRole("button", { name: "Ready to serve 1", exact: true })
      .click();
    await expect(
      card.getByRole("button", { name: "Order served", exact: true }),
    ).toBeVisible();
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
    ).toBeVisible();
    await card
      .getByRole("button", { name: "Order served", exact: true })
      .click();
    await expect(card).toHaveCount(0);
    expect(state.orders[0].status).toBe("COMPLETED");
    expect(servedRequests).toEqual([{ id: orderId, status: "COMPLETED" }]);
    await page.reload();
    await expect(page.getByRole("article")).toHaveCount(0);
  });
}

test("Order served safely retries a lost response and stays in history after refresh", async ({
  page,
}) => {
  const ready = order({ status: "READY", stage: "ready" });
  ready.lines[0].completedQuantity = 2;
  const { state, servedRequests } = await mockBackend(page, [ready]);
  state.loseServedResponse = true;
  await page.goto(`${base}/codex-trace-orders-test`);
  await page.getByRole("button", { name: "Order served", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Retry saving" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Retry saving" }).click();
  await expect(page.getByRole("button", { name: "Retry saving" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("article")).toHaveCount(0);
  expect(servedRequests).toHaveLength(2);
  expect(servedRequests[1]).toEqual(servedRequests[0]);
  expect(state.orders[0].status).toBe("COMPLETED");
  await page.reload();
  await expect(page.getByText("No accepted orders yet")).toBeVisible();
});

test("newly accepted orders arrive and served orders leave on refresh", async ({
  page,
}) => {
  const { state } = await mockBackend(page, []);
  await page.goto(`${base}/codex-trace-orders-test`);
  await expect(page.getByText("No accepted orders yet")).toBeVisible();
  state.orders = [order({ fulfilment: "pickup", tableNumber: "" })];
  await expect(page.getByRole("article")).toHaveCount(1, { timeout: 10000 });
  await expect(page.getByText("Pickup", { exact: true })).toBeVisible();
  state.orders[0].status = "COMPLETED";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("No accepted orders yet")).toBeVisible();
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
  await expect(page.getByText("No accepted orders yet")).toHaveCount(0);
  state.failLoad = false;
  await page.getByRole("button", { name: "Refresh orders" }).click();
  await expect(page.getByRole("article")).toHaveCount(1);
});
