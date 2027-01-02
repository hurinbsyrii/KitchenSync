import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test(
  "Trace Orders database lifecycle and permissions",
  { timeout: 120000 },
  async (t) => {
    const db = new PGlite();
    t.after(() => db.close());
    await db.exec(`
    create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema public,auth to anon,authenticated;
    grant execute on function auth.uid() to anon,authenticated;
  `);
    const directory = new URL("../supabase/migrations/", import.meta.url);
    const migration = "202611200001_trace_orders.sql";
    for (const file of (await readdir(directory))
      // Seed the historical schema before the kitchen upgrade. Later migrations
      // depend on trace_order_actions and are exercised by the full DB suite.
      .filter((f) => f.endsWith(".sql") && f < migration)
      .sort()) {
      await db.exec(await readFile(new URL(file, directory), "utf8"));
    }
    const scalar = async (sql, args = []) =>
      Object.values((await db.query(sql, args)).rows[0])[0];
    const rpc = (name, args = []) =>
      scalar(
        `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(",")})`,
        args,
      );
    async function asUser(id = null) {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id ?? "",
      ]);
      await db.exec(id ? "set role authenticated" : "set role anon");
    }
    const companyA = randomUUID(),
      companyB = randomUUID();
    await db.query(
      "insert into public.companies(id,name,registration_number,published) values($1,'Trace A','TRACE-A',true),($2,'Trace B','TRACE-B',true)",
      [companyA, companyB],
    );
    const owner = randomUUID(),
      employee = randomUUID(),
      colleague = randomUUID(),
      otherEmployee = randomUUID(),
      inactive = randomUUID(),
      customer = randomUUID();
    for (const [id, company, role, active] of [
      [owner, companyA, "owner", true],
      [employee, companyA, "employee", true],
      [colleague, companyA, "employee", true],
      [otherEmployee, companyB, "employee", true],
      [inactive, companyA, "employee", false],
      [customer, null, null, true],
    ]) {
      await db.query(
        "insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())",
        [id, `${id}@example.test`],
      );
      if (company)
        await db.query(
          "insert into public.company_memberships(user_id,company_id,role,active) values($1,$2,$3,$4)",
          [id, company, role, active],
        );
    }
    await asUser(owner);
    const supplier = await rpc("ks_save_supplier", [{ name: "Supplier" }]);
    const ingredient = await rpc("ks_save_ingredient", [
      {
        name: "Ingredient",
        supplierId: supplier,
        unit: "pcs",
        unitAmount: 1,
        minimumStock: 0,
        currentStock: 200,
      },
    ]);
    const rice = await rpc("ks_save_menu", [
      {
        name: "Nasi ayam",
        description: "",
        category: "Main Course",
        priceCents: 1000,
        image: "/images/menu.webp",
        available: true,
        recipes: [{ ingredientId: ingredient, quantity: 1 }],
      },
    ]);
    const noodles = await rpc("ks_save_menu", [
      {
        name: "Mee goreng",
        description: "",
        category: "Main Course",
        priceCents: 800,
        image: "/images/menu.webp",
        available: true,
        recipes: [{ ingredientId: ingredient, quantity: 2 }],
      },
    ]);
    const guest = "a".repeat(64);
    async function place(status = "PENDING_CONFIRMATION") {
      await asUser();
      const id = randomUUID();
      await rpc("ks_place_order", [
        id,
        guest,
        {
          restaurantId: companyA,
          fulfilment: "dine-in",
          tableNumber: "5",
          lines: [
            { itemId: rice, quantity: 2 },
            { itemId: noodles, quantity: 1 },
          ],
        },
      ]);
      await asUser(owner);
      if (status === "REJECTED") await rpc("ks_order_status", [id, status]);
      else if (status !== "PENDING_CONFIRMATION") {
        await rpc("ks_order_status", [id, "CONFIRMED"]);
        if (["READY", "COMPLETED"].includes(status)) {
          await rpc("ks_order_status", [id, "PREPARING"]);
          await rpc("ks_order_status", [id, "READY"]);
          if (status === "COMPLETED")
            await rpc("ks_order_status", [id, "COMPLETED"]);
        }
      }
      return id;
    }
    const tracked = await place("CONFIRMED");
    const pending = await place();
    const rejected = await place("REJECTED");
    const legacyReady = await place("READY");
    const served = await place("COMPLETED");
    // Migrate an already-populated database, including historical ready orders.
    await db.exec("reset role");
    await db.exec(await readFile(new URL(migration, directory), "utf8"));
    const board = () => rpc("ks_trace_orders");
    const action = (
      orderId,
      kind,
      item = null,
      expected = null,
      request = randomUUID(),
    ) => rpc("ks_trace_order_action", [request, orderId, kind, item, expected]);
    const stock = () =>
      scalar(
        "select sum(quantity)::int from public.ingredient_batches where ingredient_id=$1",
        [ingredient],
      );
    const stockBefore = await stock();
    const movementsBefore = await scalar(
      "select count(*)::int from public.stock_movements",
    );
    let riceLine, noodlesLine;

    await t.test(
      "upgrade preserves existing orders and exposes only active customer orders",
      async () => {
        await asUser(employee);
        const orders = await board();
        assert.deepEqual(
          new Set(orders.map((o) => o.id)),
          new Set([tracked, legacyReady]),
        );
        assert.ok(
          !orders.some((o) => [pending, rejected, served].includes(o.id)),
        );
        const order = orders.find((o) => o.id === tracked);
        assert.equal(order.stage, "progress");
        assert.equal(order.status, "CONFIRMED");
        assert.equal(order.startedAt, null);
        assert.equal(order.tableNumber, "5");
        assert.equal(order.subtotalCents, 2800);
        assert.equal(order.totalCents, 2940);
        assert.equal(
          order.lines.reduce((sum, l) => sum + l.completedQuantity, 0),
          0,
        );
        riceLine = order.lines.find((l) => l.itemId === rice).id;
        noodlesLine = order.lines.find((l) => l.itemId === noodles).id;
        const historical = orders.find((o) => o.id === legacyReady);
        assert.equal(historical.stage, "ready");
        assert.equal(historical.completedBy, null);
        assert.ok(
          historical.lines.every((l) => l.quantity === l.completedQuantity),
        );
        await db.exec("reset role");
        assert.equal(
          await scalar(
            "select kitchen_started_at from public.orders where id=$1",
            [tracked],
          ),
          null,
        );
        await asUser(employee);
      },
    );

    await t.test(
      "only active employees can use kitchen functions and direct writes are denied",
      async () => {
        for (const id of [owner, inactive, customer]) {
          await asUser(id);
          await assert.rejects(board(), /active employees only/);
          await assert.rejects(
            action(tracked, "complete_portion", riceLine, 0),
            /active employees only/,
          );
        }
        await asUser();
        await assert.rejects(board(), /permission denied/);
        await assert.rejects(
          action(tracked, "complete_portion", riceLine, 0),
          /permission denied/,
        );
        await asUser(otherEmployee);
        assert.deepEqual(await board(), []);
        await assert.rejects(
          action(tracked, "complete_portion", riceLine, 0),
          /not found/,
        );
        await asUser(employee);
        await assert.rejects(
          db.query(
            "update public.order_items set kitchen_completed_quantity=quantity where id=$1",
            [riceLine],
          ),
          /permission denied/,
        );
        await assert.rejects(
          db.query(
            "update public.orders set kitchen_completed_at=now() where id=$1",
            [tracked],
          ),
          /permission denied/,
        );
        await assert.rejects(
          db.query("delete from public.trace_order_actions"),
          /permission denied/,
        );
      },
    );

    await t.test(
      "invalid requests and unfinished milestones leave progress and audit unchanged",
      async () => {
        await assert.rejects(
          action(tracked, "complete_order"),
          /Complete every portion/,
        );
        await assert.rejects(
          action(tracked, "ready"),
          /Mark the kitchen order Completed/,
        );
        await assert.rejects(
          action(pending, "complete_portion", riceLine, 0),
          /Only accepted/,
        );
        await assert.rejects(
          action(rejected, "complete_portion", riceLine, 0),
          /Only accepted/,
        );
        await assert.rejects(
          action(served, "complete_portion", riceLine, 0),
          /Only accepted/,
        );
        await assert.rejects(
          action(tracked, "complete_portion", randomUUID(), 0),
          /item not found/,
        );
        await assert.rejects(
          action(tracked, "complete_portion", riceLine, null),
          /current completed quantity/,
        );
        await assert.rejects(
          action(tracked, "complete_portion", riceLine, -1),
          /current completed quantity/,
        );
        await assert.rejects(action(tracked, "unknown"), /Invalid Trace/);
        await assert.rejects(
          action(tracked, "complete_order", riceLine, 0),
          /do not accept/,
        );
        assert.equal(
          await scalar("select count(*)::int from public.trace_order_actions"),
          0,
        );
      },
    );

    await t.test(
      "one portion completes once and stale counts from another employee cannot over-complete",
      async () => {
        const request = randomUUID();
        const result = await action(
          tracked,
          "complete_portion",
          riceLine,
          0,
          request,
        );
        assert.equal(result.status, "PREPARING");
        assert.ok(result.startedAt);
        assert.equal(
          result.lines.find((l) => l.id === riceLine).completedQuantity,
          1,
        );
        const retry = await action(
          tracked,
          "complete_portion",
          riceLine,
          0,
          request,
        );
        assert.equal(
          retry.lines.find((l) => l.id === riceLine).completedQuantity,
          1,
        );
        assert.equal(
          await scalar("select count(*)::int from public.trace_order_actions"),
          1,
        );
        await assert.rejects(
          action(tracked, "complete_portion", riceLine, 1, request),
          /already used/,
        );
        await asUser(colleague);
        await assert.rejects(
          action(tracked, "complete_portion", riceLine, 0),
          /progress changed/,
        );
        await assert.rejects(
          action(tracked, "complete_portion", riceLine, 0, request),
          /already used/,
        );
        await action(tracked, "complete_portion", riceLine, 1);
        await assert.rejects(
          action(tracked, "complete_portion", riceLine, 2),
          /already complete/,
        );
        await assert.rejects(
          action(tracked, "complete_order"),
          /Complete every portion/,
        );
        await asUser(owner);
        await assert.rejects(
          rpc("ks_order_status", [tracked, "READY"]),
          /Complete every portion/,
        );
        await asUser(employee);
        const result2 = await action(
          tracked,
          "complete_portion",
          noodlesLine,
          0,
        );
        assert.ok(
          result2.lines.every((l) => l.completedQuantity === l.quantity),
        );
        assert.equal(result2.stage, "progress"); // 100% is not the Completed milestone.
        await assert.rejects(
          action(tracked, "ready"),
          /Mark the kitchen order Completed/,
        );
      },
    );

    await t.test(
      "Completed and Ready are explicit steps and never deduct stock again",
      async () => {
        const completeId = randomUUID();
        const completed = await action(
          tracked,
          "complete_order",
          null,
          null,
          completeId,
        );
        assert.equal(completed.stage, "completed");
        assert.equal(completed.status, "PREPARING");
        assert.equal(completed.completedBy, employee);
        assert.ok(completed.completedAt);
        await asUser(colleague);
        const again = await action(tracked, "complete_order");
        assert.equal(again.completedBy, employee);
        assert.equal(again.completedAt, completed.completedAt);
        await assert.rejects(
          action(tracked, "complete_portion", noodlesLine, 1),
          /already Completed/,
        );
        const readyId = randomUUID();
        const ready = await action(tracked, "ready", null, null, readyId);
        assert.equal(ready.stage, "ready");
        assert.equal(ready.status, "READY");
        assert.equal(
          (await action(tracked, "ready", null, null, readyId)).status,
          "READY",
        );
        assert.equal(await stock(), stockBefore);
        assert.equal(
          await scalar("select count(*)::int from public.stock_movements"),
          movementsBefore,
        );
        await asUser();
        const customerOrders = await rpc("ks_customer_orders", [guest]);
        assert.equal(
          customerOrders.find((o) => o.id === tracked).status,
          "READY",
        );
        await asUser(owner);
        await rpc("ks_order_status", [tracked, "COMPLETED"]);
        await rpc("ks_order_status", [tracked, "COMPLETED"]);
        assert.equal(await stock(), stockBefore);
        assert.equal(
          await scalar("select count(*)::int from public.trace_order_actions"),
          0,
        ); // RLS hides employee audit from owner.
        await asUser(employee);
        assert.ok(!(await board()).some((o) => o.id === tracked));
        assert.ok(
          (await scalar(
            "select count(*)::int from public.trace_order_actions",
          )) > 0,
        );
        await asUser(otherEmployee);
        assert.equal(
          await scalar("select count(*)::int from public.trace_order_actions"),
          0,
        );
      },
    );

    await t.test(
      "untracked Orders workflows remain compatible during staged integration",
      async () => {
        const untracked = await place("READY");
        await asUser(employee);
        const order = (await board()).find((o) => o.id === untracked);
        assert.equal(order.stage, "ready");
        assert.equal(order.startedAt, null);
        await db.exec("reset role");
        await assert.rejects(
          db.query(
            "update public.order_items set kitchen_completed_quantity=3 where id=$1",
            [riceLine],
          ),
          /order_items_kitchen_quantity/,
        );
        await assert.rejects(
          db.query(
            "update public.order_items set kitchen_completed_quantity=-1 where id=$1",
            [riceLine],
          ),
          /order_items_kitchen_quantity/,
        );
      },
    );
  },
);
