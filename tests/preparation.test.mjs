import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test(
  "Mixed preparation and order stock lifecycle",
  { timeout: 120000 },
  async (t) => {
    const db = new PGlite();
    t.after(() => db.close());
    await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema public,auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;`);
    const directory = new URL("../supabase/migrations/", import.meta.url);
    const rawPiecesMigration = "202612130002_raw_stock_pieces.sql";
    for (const file of (await readdir(directory))
      .filter((f) => f.endsWith(".sql") && f !== rawPiecesMigration)
      .sort())
      await db.exec(await readFile(new URL(file, directory), "utf8"));
    async function user(id) {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id ?? "",
      ]);
      await db.exec(id ? "set role authenticated" : "set role anon");
    }
    async function scalar(sql, args = []) {
      return Object.values((await db.query(sql, args)).rows[0])[0];
    }
    async function rpc(name, args = []) {
      return scalar(
        `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(",")})`,
        args,
      );
    }
    async function owner(name) {
      await db.exec("reset role");
      const id = randomUUID();
      await db.query(
        "insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values($1,$2,now(),$3)",
        [
          id,
          `${name}@test.example`,
          {
            signup_kind: "business",
            company_name: name,
            registration_number: name,
            full_name: name,
          },
        ],
      );
      await user(id);
      const company = await rpc("ks_bootstrap");
      return { id, company };
    }
    const a = await owner("Prep A");
    const b = await owner("Prep B");
    await user(a.id);
    const supplier = await rpc("ks_save_supplier", [{ name: "Supplier" }]);
    const ingredient = (name, currentStock) =>
      rpc("ks_save_ingredient", [
        {
          name,
          supplierId: supplier,
          unit: "kg",
          unitAmount: 1,
          minimumStock: 0,
          currentStock,
        },
      ]);
    const rice = await ingredient("Raw rice", 10);
    const chicken = await ingredient("Raw chicken", 6);
    const componentData = {
      name: "Cooked rice",
      recipes: [{ ingredientId: rice, quantity: 0.1 }],
    };
    const component = await rpc("ks_save_component", [componentData]);
    const total = async (id) =>
      Number(
        await scalar(
          "select coalesce(sum(quantity),0) from public.ingredient_batches where ingredient_id=$1",
          [id],
        ),
      );
    const workspace = () => rpc("ks_workspace");
    const availability = async (id) =>
      (await workspace()).menu.find((m) => m.id === id).available_quantity;
    const future = new Date(Date.now() + 6 * 3600000).toISOString();
    const prepare = {
      componentId: component,
      portions: 50,
      expectedPortions: 50,
      useBy: future,
      ingredients: [{ ingredientId: rice, quantity: 5 }],
    };
    await t.test(
      "raw-only, tenant-safe component definitions and protected prepared balances",
      async () => {
        await user(b.id);
        await assert.rejects(
          rpc("ks_save_component", [{ ...componentData, id: component }]),
          /not found/,
        );
        await assert.rejects(
          rpc("ks_save_component", [componentData]),
          /raw ingredients/,
        );
        assert.deepEqual((await workspace()).preparationRecipes, []);
        await user(a.id);
        await assert.rejects(
          rpc("ks_save_component", [
            {
              name: "Nested rice",
              recipes: [{ ingredientId: component, quantity: 1 }],
            },
          ]),
          /raw ingredients/,
        );
        await assert.rejects(
          rpc("ks_save_ingredient", [{ id: component, currentStock: 10 }]),
          /Kitchen preparation/,
        );
        await assert.rejects(
          db.query("update public.ingredients set name=$1 where id=$2", [
            "Bypass",
            component,
          ]),
          /permission denied/,
        );
      },
    );
    let prepId = randomUUID();
    await t.test(
      "prepare a measured batch once, with atomic shortage rollback",
      async () => {
        await assert.rejects(
          rpc("ks_prepare_batch", [
            randomUUID(),
            {
              ...prepare,
              ingredients: [{ ingredientId: rice, quantity: 100 }],
            },
          ]),
          /Insufficient/,
        );
        assert.equal(await total(rice), 10);
        assert.equal(await total(component), 0);
        assert.equal((await workspace()).preparations.length, 0);
        await rpc("ks_prepare_batch", [prepId, prepare]);
        await rpc("ks_prepare_batch", [prepId, prepare]);
        assert.equal(await total(rice), 5);
        assert.equal(await total(component), 50);
        await assert.rejects(
          rpc("ks_prepare_batch", [prepId, { ...prepare, portions: 51 }]),
          /already used/,
        );
        assert.equal((await workspace()).preparations.length, 1);
        assert.equal((await workspace()).preparationMovements.length, 2);
        await assert.rejects(
          rpc("ks_prepare_batch", [
            randomUUID(),
            { ...prepare, ingredients: [] },
          ]),
          /Review ingredients/,
        );
        await assert.rejects(
          rpc("ks_prepare_batch", [
            randomUUID(),
            {
              ...prepare,
              ingredients: [{ ingredientId: chicken, quantity: 1 }],
            },
          ]),
          /recipe changed/,
        );
      },
    );
    const dishData = {
      name: "Chicken rice",
      category: "Main Course",
      priceCents: 1000,
      available: true,
      remainingQuantity: null,
      recipes: [
        { ingredientId: component, quantity: 1 },
        { ingredientId: chicken, quantity: 0.2 },
      ],
    };
    const dish = await rpc("ks_save_menu", [dishData]);
    const other = await rpc("ks_save_menu", [
      { ...dishData, name: "Another rice dish" },
    ]);
    await rpc("ks_save_company", [
      {
        name: "Prep A",
        address: "Kitchen",
        description: "",
        cuisine: "Local",
        published: true,
      },
    ]);
    const key = "a".repeat(64);
    const payload = (quantity, item = dish) => ({
      restaurantId: a.company,
      fulfilment: "pickup",
      address: "",
      tableNumber: "",
      lines: [{ itemId: item, quantity }],
    });
    const order = randomUUID();
    await t.test(
      "temporary sold out is reversible, tenant-safe, and blocks stale carts without changing stock",
      async () => {
        const before = (await workspace()).menu.find((m) => m.id === dish);
        const saved = randomUUID();
        await user();
        await rpc("ks_place_order", [saved, key, payload(1)]);
        await assert.rejects(
          rpc("ks_set_menu_sold_out", [dish, true]),
          /permission denied/,
        );
        await user(b.id);
        await assert.rejects(
          rpc("ks_set_menu_sold_out", [dish, true]),
          /not found/,
        );
        await user(a.id);
        await rpc("ks_set_menu_sold_out", [dish, true]);
        await rpc("ks_set_menu_sold_out", [dish, true]);
        const paused = (await workspace()).menu.find((m) => m.id === dish);
        assert.equal(paused.sold_out, true);
        assert.equal(
          (await workspace()).menu.find((m) => m.id === other).sold_out,
          false,
        );
        assert.equal(paused.remaining_quantity, before.remaining_quantity);
        assert.deepEqual(paused.recipes, before.recipes);
        assert.equal(paused.available, true);
        assert.equal(await total(component), 50);
        assert.equal(await total(chicken), 6);
        const snapshot = await rpc("ks_read_snapshot", ["catalog", null]);
        const visible = snapshot.data
          .find((r) => r.id === a.company)
          .menu.find((m) => m.id === dish);
        assert.equal(visible.available, false);
        assert.equal(
          snapshot.data
            .find((r) => r.id === a.company)
            .menu.find((m) => m.id === other).available,
          true,
        );
        assert.ok(visible.remainingQuantity > 0);
        await user();
        await assert.rejects(
          rpc("ks_place_order", [randomUUID(), key, payload(1)]),
          /temporarily sold out/,
        );
        // A retry of an order saved before the toggle is still safe.
        assert.equal(
          await rpc("ks_place_order", [saved, key, payload(1)]),
          saved,
        );
        await user(a.id);
        await rpc("ks_order_status", [saved, "REJECTED"]);
        await db.exec("reset role");
        const employee = randomUUID();
        await db.query(
          "insert into auth.users(id,email,email_confirmed_at) values($1,'soldout-staff@test.example',now())",
          [employee],
        );
        await db.query(
          "insert into public.company_memberships(user_id,company_id,role) values($1,$2,'employee')",
          [employee, a.company],
        );
        await user(employee);
        await rpc("ks_set_menu_sold_out", [dish, false]);
        assert.equal(
          (await workspace()).menu.find((m) => m.id === dish).sold_out,
          false,
        );
        const resumed = await rpc("ks_read_snapshot", [
          "catalog",
          snapshot.revision,
        ]);
        assert.notEqual(resumed.revision, snapshot.revision);
        assert.equal(
          resumed.data
            .find((r) => r.id === a.company)
            .menu.find((m) => m.id === dish).available,
          true,
        );
        await rpc("ks_set_menu_quantity", [dish, 0]);
        await rpc("ks_set_menu_sold_out", [dish, true]);
        await rpc("ks_set_menu_sold_out", [dish, false]);
        const empty = (await rpc("ks_catalog"))
          .find((r) => r.id === a.company)
          .menu.find((m) => m.id === dish);
        assert.equal(empty.remainingQuantity, 0);
        await user();
        await assert.rejects(
          rpc("ks_place_order", [randomUUID(), key, payload(1)]),
          /Only 0 portions/,
        );
        await user(employee);
        await rpc("ks_set_menu_quantity", [dish, null]);
        await user();
        const resumedOrder = randomUUID();
        await rpc("ks_place_order", [resumedOrder, key, payload(1)]);
        await user(a.id);
        await rpc("ks_order_status", [resumedOrder, "REJECTED"]);
        await db.exec("reset role");
        await db.query(
          "update public.company_memberships set active=false where user_id=$1",
          [employee],
        );
        await user(employee);
        await assert.rejects(
          rpc("ks_set_menu_sold_out", [dish, true]),
          /access denied/,
        );
        await user(a.id);
        assert.equal(await availability(dish), 30);
      },
    );
    await t.test(
      "shared stock determines availability; pending orders reserve both component and raw stock",
      async () => {
        assert.equal(await availability(dish), 30);
        assert.equal(await availability(other), 30);
        await rpc("ks_save_menu", [
          { ...dishData, id: dish, name: "Chicken rice edited" },
        ]);
        assert.equal(await total(rice), 5);
        assert.equal(await total(chicken), 6);
        await user();
        await rpc("ks_place_order", [order, key, payload(2)]);
        await rpc("ks_place_order", [order, key, payload(2)]);
        await user(a.id);
        assert.equal(await availability(dish), 28);
        assert.equal(await availability(other), 28);
        assert.equal(await total(component), 50);
        assert.equal(await total(chicken), 6);
        await user();
        await assert.rejects(
          rpc("ks_place_order", [randomUUID(), key, payload(29, other)]),
          /Insufficient/,
        );
        const catalog = await rpc("ks_catalog");
        assert.equal(
          catalog[0].menu.find((m) => m.id === dish).remainingQuantity,
          28,
        );
        await user(a.id);
      },
    );
    await t.test(
      "acceptance deducts cooked rice and raw chicken once, leaving raw rice unchanged",
      async () => {
        await rpc("ks_order_status", [order, "CONFIRMED"]);
        await rpc("ks_order_status", [order, "CONFIRMED"]);
        assert.equal(await total(component), 48);
        assert.equal(await total(chicken), 5.6);
        assert.equal(await total(rice), 5);
        assert.equal(await availability(dish), 28);
      },
    );
    await t.test(
      "rejection releases reservations and daily limits remain optional",
      async () => {
        const id = randomUUID();
        await user();
        await rpc("ks_place_order", [id, key, payload(3)]);
        await user(a.id);
        assert.equal(await availability(dish), 25);
        await rpc("ks_order_status", [id, "REJECTED"]);
        assert.equal(await availability(dish), 28);
        await assert.rejects(
          rpc("ks_set_menu_quantity", [dish, 29]),
          /cannot exceed 28/,
        );
        await assert.rejects(
          rpc("ks_save_menu", [
            {
              ...dishData,
              id: dish,
              name: "Should roll back",
              remainingQuantity: 29,
            },
          ]),
          /cannot exceed 28/,
        );
        assert.equal(
          (await workspace()).menu.find((m) => m.id === dish).name,
          "Chicken rice edited",
        );
        assert.equal(
          (await workspace()).menu.find((m) => m.id === dish)
            .remaining_quantity,
          null,
        );
        await rpc("ks_set_menu_quantity", [dish, 28]);
        assert.equal(await availability(dish), 28);
        await rpc("ks_set_menu_quantity", [dish, 0]);
        assert.equal(await availability(dish), 0);
        await rpc("ks_set_menu_quantity", [dish, 4]);
        assert.equal(await availability(dish), 4);
        await rpc("ks_set_menu_quantity", [dish, null]);
        assert.equal(await availability(dish), 28);
        assert.equal(await total(component), 48);
      },
    );
    await t.test(
      "waste and count corrections are auditable, idempotent, and do not consume raw rice again",
      async () => {
        const batch = (await workspace()).preparedBatches[0];
        const id = randomUUID();
        await assert.rejects(
          rpc("ks_record_waste", [batch.id, 1, randomUUID()]),
          /with a reason/,
        );
        const adjustment = {
          batchId: batch.id,
          quantity: 45,
          reason: "waste",
          note: "Unsold portions",
        };
        await rpc("ks_adjust_prepared_batch", [id, adjustment]);
        await rpc("ks_adjust_prepared_batch", [id, adjustment]);
        assert.equal(await total(component), 45);
        assert.equal(await total(rice), 5);
        await assert.rejects(
          rpc("ks_adjust_prepared_batch", [
            id,
            { ...adjustment, quantity: 44 },
          ]),
          /already used/,
        );
        await assert.rejects(
          rpc("ks_adjust_prepared_batch", [
            randomUUID(),
            { ...adjustment, note: "" },
          ]),
          /reason/,
        );
        await rpc("ks_adjust_prepared_batch", [
          randomUUID(),
          {
            ...adjustment,
            quantity: 44,
            reason: "correction",
            note: "Recount",
          },
        ]);
        assert.equal(await total(component), 44);
        assert.ok(
          (await workspace()).preparationMovements.some(
            (m) => m.note === "Recount" && m.quantity === -1,
          ),
        );
        await user(b.id);
        await assert.rejects(
          rpc("ks_adjust_prepared_batch", [randomUUID(), adjustment]),
          /Choose a batch/,
        );
        await user(a.id);
      },
    );
    await t.test(
      "prepared expiry blocks sales and acceptance without partial deduction; expired waste remains possible",
      async () => {
        const pending = randomUUID();
        await user();
        await rpc("ks_place_order", [pending, key, payload(1)]);
        await user(a.id);
        const beforeChicken = await total(chicken);
        await db.exec("reset role");
        await db.query(
          "update public.ingredient_batches set use_by=now()-interval '1 second' where ingredient_id=$1",
          [component],
        );
        await user(a.id);
        assert.equal(await availability(dish), 0);
        await assert.rejects(
          rpc("ks_order_status", [pending, "CONFIRMED"]),
          /Insufficient/,
        );
        assert.equal(await total(chicken), beforeChicken);
        assert.equal(
          (await workspace()).orders.find((o) => o.id === pending).status,
          "PENDING_CONFIRMATION",
        );
        await user();
        await assert.rejects(
          rpc("ks_place_order", [randomUUID(), key, payload(1)]),
          /Insufficient/,
        );
        await user(a.id);
        const batch = (await workspace()).preparedBatches[0];
        await assert.rejects(
          rpc("ks_adjust_prepared_batch", [
            randomUUID(),
            {
              batchId: batch.id,
              quantity: 50,
              reason: "correction",
              note: "Cannot revive expired food",
            },
          ]),
          /expired/,
        );
        await rpc("ks_adjust_prepared_batch", [
          randomUUID(),
          {
            batchId: batch.id,
            quantity: 0,
            reason: "waste",
            note: "Expired at closing",
          },
        ]);
        assert.equal(await total(component), 0);
        assert.equal(await total(rice), 5);
        await rpc("ks_order_status", [pending, "REJECTED"]);
      },
    );
    await t.test(
      "preparation respects pending raw ingredient reservations",
      async () => {
        const rawDish = await rpc("ks_save_menu", [
          {
            ...dishData,
            name: "Rice only",
            recipes: [{ ingredientId: rice, quantity: 1 }],
          },
        ]);
        const pending = randomUUID();
        await user();
        await rpc("ks_place_order", [pending, key, payload(4, rawDish)]);
        await user(a.id);
        await assert.rejects(
          rpc("ks_prepare_batch", [
            randomUUID(),
            {
              ...prepare,
              portions: 20,
              expectedPortions: 20,
              ingredients: [{ ingredientId: rice, quantity: 2 }],
            },
          ]),
          /Insufficient/,
        );
        assert.equal(await total(rice), 5);
        await rpc("ks_order_status", [pending, "REJECTED"]);
        await rpc("ks_prepare_batch", [
          randomUUID(),
          {
            ...prepare,
            portions: 17,
            expectedPortions: 20,
            ingredients: [{ ingredientId: rice, quantity: 2 }],
          },
        ]);
        assert.equal(await total(rice), 3);
        assert.equal(await total(component), 17);
      },
    );
    await t.test(
      "employees can prepare but cannot edit component recipes; guests cannot mutate",
      async () => {
        await db.exec("reset role");
        const employee = randomUUID();
        await db.query(
          "insert into auth.users(id,email,email_confirmed_at) values($1,'staff@test.example',now())",
          [employee],
        );
        await db.query(
          "insert into public.company_memberships(user_id,company_id,role) values($1,$2,'employee')",
          [employee, a.company],
        );
        await user(employee);
        await assert.rejects(
          rpc("ks_save_component", [componentData]),
          /access denied/,
        );
        await rpc("ks_prepare_batch", [
          randomUUID(),
          {
            ...prepare,
            portions: 1,
            expectedPortions: 1,
            ingredients: [{ ingredientId: rice, quantity: 0.1 }],
          },
        ]);
        await user();
        await assert.rejects(
          rpc("ks_prepare_batch", [randomUUID(), prepare]),
          /permission denied/,
        );
        await assert.rejects(rpc("ks_workspace"), /permission denied/);
      },
    );
    await t.test(
      "splitting whole chicken in kg creates counted part batches, saves presets, and supports orders/cancellation",
      async () => {
        await user(a.id);
        const beforeChicken = await total(chicken);
        const splitExpiry = new Date(Date.now() + 48 * 3600000).toISOString();
        const splitId = randomUUID();
        await rpc("ks_prepare_split", [
          splitId,
          {
            sourceIngredientId: chicken,
            sourceQuantity: 4,
            useBy: splitExpiry,
            parts: [
              { partName: "drumstick", quantity: 8, unitPrice: 3.25 },
              { partName: "thigh", quantity: 8, unitPrice: 3.5 },
              { partName: "breast", quantity: 8, unitPrice: 4.0 },
              { partName: "wing", quantity: 8, unitPrice: 2.25 },
            ],
          },
        ]);

        // Raw chicken deducted by exact 4 kg
        assert.equal(
          await total(chicken),
          Number((beforeChicken - 4).toFixed(4)),
        );

        const legacy = await workspace();
        const existingDrumstick = legacy.ingredients.find(
          (item) => item.name === "Raw chicken · part (drumstick)",
        );
        assert.equal(existingDrumstick.kind, "prepared");
        const wing = legacy.ingredients.find(
          (item) => item.name === "Raw chicken · part (wing)",
        );
        const cookedWingRun = randomUUID();
        await rpc("ks_prepare_batch", [
          cookedWingRun,
          {
            componentId: wing.id,
            portions: 1,
            expectedPortions: 1,
            useBy: splitExpiry,
            ingredients: [{ ingredientId: chicken, quantity: 0.125 }],
          },
        ]);
        await db.exec("reset role");
        await db.exec(
          await readFile(new URL(rawPiecesMigration, directory), "utf8"),
        );
        await user(a.id);
        const ws = await workspace();
        const rawWing = ws.ingredients.find(
          (item) => item.name === wing.name && item.kind === "raw",
        );
        assert.equal(rawWing.currentStock, 8);
        assert.equal(
          ws.ingredients.find((item) => item.id === wing.id).currentStock,
          1,
        );
        assert.equal(
          ws.preparedBatches.filter((batch) => batch.ingredient_id === wing.id)
            .length,
          1,
        );
        assert.equal(
          ws.preparations.some((run) => run.id === cookedWingRun),
          true,
        );
        assert.equal(
          ws.preparations.some((run) => run.component_id === rawWing.id),
          false,
        );
        const drumstick = ws.ingredients.find(
          (i) => i.name === "Raw chicken · part (drumstick)",
        );
        assert.ok(drumstick);
        assert.equal(drumstick.kind, "raw");
        assert.equal(drumstick.id, existingDrumstick.id);
        assert.equal(drumstick.unit, "part (drumstick)");
        assert.equal(drumstick.currentStock, 8);
        assert.equal(drumstick.availableStock, 8);

        const drumBatch = ws.batches.find(
          (b) => b.ingredient_id === drumstick.id,
        );
        assert.equal(
          ws.preparedBatches.some((b) => b.ingredient_id === drumstick.id),
          false,
        );
        assert.equal(Number(drumBatch.unit_price), 3.25);

        // Saved preset is persisted for next Whole Chicken delivery
        const preset = ws.splitPresets.find(
          (p) => p.sourceIngredientId === chicken,
        );
        assert.ok(preset);
        assert.equal(preset.parts.length, 4);
        assert.equal(preset.parts[0].partName, "drumstick");

        // Menu item using 2 drumsticks has capacity 4 (8 / 2), deducts on accept, restores on cancel
        const friedDrumstickId = await rpc("ks_save_menu", [
          {
            name: "Fried Drumsticks",
            description: "2 pcs",
            category: "Main Course",
            priceCents: 1500,
            available: true,
            remainingQuantity: null,
            recipes: [{ ingredientId: drumstick.id, quantity: 2 }],
          },
        ]);
        assert.equal(await availability(friedDrumstickId), 4);

        const guestOrderId = randomUUID();
        await user();
        await rpc("ks_place_order", [
          guestOrderId,
          "a".repeat(64),
          {
            restaurantId: a.company,
            fulfilment: "pickup",
            address: "",
            tableNumber: "",
            customerName: "Guest",
            lines: [{ itemId: friedDrumstickId, quantity: 1 }],
          },
        ]);
        await user(a.id);
        await rpc("ks_order_status", [guestOrderId, "CONFIRMED"]);
        assert.equal(await total(drumstick.id), 6);
        await rpc("ks_order_status", [guestOrderId, "CANCELLED"]);
        assert.equal(await total(drumstick.id), 8);
        const cookedDrumsticks = await rpc("ks_save_component", [
          {
            name: "Cooked drumsticks",
            recipes: [{ ingredientId: drumstick.id, quantity: 2 }],
          },
        ]);
        await rpc("ks_prepare_batch", [
          randomUUID(),
          {
            componentId: cookedDrumsticks,
            portions: 1,
            expectedPortions: 1,
            useBy: splitExpiry,
            ingredients: [{ ingredientId: drumstick.id, quantity: 2 }],
          },
        ]);
        assert.equal(await total(drumstick.id), 6);
        assert.equal(await total(cookedDrumsticks), 1);
        await rpc("ks_record_waste", [drumBatch.id, 1, randomUUID()]);
        assert.equal(await total(drumstick.id), 5);
      },
    );
    await t.test(
      "receive and convert atomically, then convert only the same batch with its original dates",
      async () => {
        await user(a.id);
        const received = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Kuala_Lumpur",
        }).format(new Date());
        const expiry = new Date(Date.now() + 7 * 86400000)
          .toISOString()
          .slice(0, 10);
        const line = {
          id: randomUUID(),
          ingredient_id: chicken,
          ingredient_name: "Raw chicken",
          supplier: "Supplier",
          quantity: "5",
          unit: "kg",
          unit_price: "10",
          received_date: received,
          expiry_date: expiry,
        };
        const parts = [{ partName: "leg", quantity: 6, unitPrice: 2 }];
        const payload = {
          receipt: {
            currency: "MYR",
            supplier: "Supplier",
            supplier_id: supplier,
            purchase_date: received,
          },
          items: [{ ...line, conversion: { sourceQuantity: 2, parts } }],
        };
        const invalidId = randomUUID();
        await assert.rejects(
          rpc("ks_confirm_receipt_with_conversions", [
            invalidId,
            {
              ...payload,
              items: [{ ...line, conversion: { sourceQuantity: 6, parts } }],
            },
          ]),
          /enough unexpired stock/,
        );
        assert.equal(
          await scalar(
            "select count(*)::int from public.receipts where id=$1",
            [invalidId],
          ),
          0,
        );

        const receiptId = randomUUID();
        await rpc("ks_confirm_receipt_with_conversions", [receiptId, payload]);
        await rpc("ks_confirm_receipt_with_conversions", [receiptId, payload]);
        const sourceId = await scalar(
          "select id from public.ingredient_batches where receipt_id=$1 and source_batch_id is null",
          [receiptId],
        );
        const remaining = async () =>
          Number(
            await scalar(
              "select quantity from public.ingredient_batches where id=$1",
              [sourceId],
            ),
          );
        const pieces = () =>
          db.query(
            "select quantity::int, received_date::text, expiry_date::text, use_by, receipt_id from public.ingredient_batches where source_batch_id=$1 order by quantity desc",
            [sourceId],
          );
        assert.equal(await remaining(), 3);
        const receivedWorkspace = await workspace();
        const rawLeg = receivedWorkspace.ingredients.find(
          (item) => item.name === "Raw chicken · part (leg)",
        );
        assert.equal(rawLeg.kind, "raw");
        assert.equal(
          receivedWorkspace.preparedBatches.some(
            (batch) => batch.ingredient_id === rawLeg.id,
          ),
          false,
        );
        assert.deepEqual((await pieces()).rows, [
          {
            quantity: 6,
            received_date: received,
            expiry_date: expiry,
            use_by: null,
            receipt_id: receiptId,
          },
        ]);

        const another = {
          sourceIngredientId: chicken,
          sourceBatchId: sourceId,
          sourceQuantity: 1,
          parts: [{ ...parts[0], quantity: 3 }],
        };
        const laterId = randomUUID();
        await assert.rejects(
          rpc("ks_prepare_delivery_split", [
            randomUUID(),
            { ...another, sourceQuantity: 4 },
          ]),
          /enough unexpired stock/,
        );
        await rpc("ks_prepare_delivery_split", [laterId, another]);
        await rpc("ks_prepare_delivery_split", [laterId, another]);
        assert.equal(await remaining(), 2);
        assert.deepEqual(
          (await pieces()).rows.map((part) => [
            part.quantity,
            part.expiry_date,
          ]),
          [
            [6, expiry],
            [3, expiry],
          ],
        );
        assert.equal(
          (await workspace()).batches.filter(
            (batch) => batch.source_batch_id === sourceId,
          ).length,
          2,
        );

        await user(b.id);
        await assert.rejects(
          rpc("ks_prepare_delivery_split", [randomUUID(), another]),
          /Raw ingredient not found|enough unexpired stock/,
        );
      },
    );
  },
);
