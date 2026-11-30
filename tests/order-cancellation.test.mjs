import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test(
  "order cancellation returns original allocations atomically and once",
  { timeout: 120000 },
  async (t) => {
    const db = new PGlite();
    t.after(() => db.close());
    await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema public,auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;`);
    const directory = new URL("../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(directory))
      .filter((name) => name.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(new URL(file, directory), "utf8"));
    const scalar = async (sql, args = []) =>
      Object.values((await db.query(sql, args)).rows[0])[0];
    const rpc = (name, args = []) =>
      scalar(
        `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")})`,
        args,
      );
    async function user(id = null) {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id ?? "",
      ]);
      await db.exec(id ? "set role authenticated" : "set role anon");
    }
    async function seed() {
      await db.exec("reset role");
      const company = randomUUID(),
        owner = randomUUID(),
        employee = randomUUID(),
        raw = randomUUID(),
        prepared = randomUUID(),
        menu = randomUUID();
      const batches = [randomUUID(), randomUUID(), randomUUID()];
      await db.query(
        "insert into public.companies(id,name,registration_number,published,kitchen_open) values($1::uuid,'Cancellation kitchen',$1::uuid::text,true,true)",
        [company],
      );
      for (const [id, role] of [
        [owner, "owner"],
        [employee, "employee"],
      ]) {
        await db.query(
          "insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())",
          [id, `${id}@example.test`],
        );
        await db.query(
          "insert into public.company_memberships(user_id,company_id,role) values($1,$2,$3)",
          [id, company, role],
        );
      }
      await db.query(
        "insert into public.ingredients(id,company_id,name,unit,kind) values($1,$3,'Raw chicken','kg','raw'),($2,$3,'Prepared rice','pcs','prepared')",
        [raw, prepared, company],
      );
      await db.query(
        `insert into public.ingredient_batches(id,company_id,ingredient_id,quantity,expiry_date,use_by) values
      ($1,$4,$5,3,(now() at time zone 'Asia/Kuala_Lumpur')::date+1,null),
      ($2,$4,$5,7,(now() at time zone 'Asia/Kuala_Lumpur')::date+10,null),
      ($3,$4,$6,5,null,now()+interval '4 hours')`,
        [...batches, company, raw, prepared],
      );
      await db.query(
        "insert into public.menu_items(id,company_id,name,category,price_cents,available,remaining_quantity) values($1,$2,'Chicken rice','Main Course',1000,true,5)",
        [menu, company],
      );
      await db.query(
        "insert into public.recipes(company_id,menu_item_id,ingredient_id,quantity) values($1,$2,$3,2),($1,$2,$4,1)",
        [company, menu, raw, prepared],
      );
      const payload = {
        restaurantId: company,
        fulfilment: "pickup",
        address: "",
        tableNumber: "",
        lines: [{ itemId: menu, quantity: 2 }],
      };
      const order = randomUUID();
      await user();
      await rpc("ks_place_order", [order, "a".repeat(64), payload]);
      await user(owner);
      return {
        company,
        owner,
        employee,
        raw,
        prepared,
        menu,
        batches,
        order,
        payload,
      };
    }
    async function quantities(ids) {
      const values = [];
      for (const id of ids)
        values.push(
          Number(
            await scalar(
              "select quantity from public.ingredient_batches where id=$1",
              [id],
            ),
          ),
        );
      return values;
    }
    const movements = (order) =>
      scalar(
        "select count(*)::int from public.stock_movements where order_id=$1 and reason='order_return'",
        [order],
      );

    await t.test(
      "acceptance deducts across batches; cancellation uses those allocations after recipe changes",
      async () => {
        const s = await seed();
        const before = (await rpc("ks_workspace")).batches;
        await rpc("ks_order_status", [s.order, "CONFIRMED"]);
        await rpc("ks_order_status", [s.order, "CONFIRMED"]);
        assert.deepEqual(await quantities(s.batches), [0, 6, 3]);
        await db.exec("reset role");
        await db.query(
          "update public.recipes set quantity=99 where menu_item_id=$1",
          [s.menu],
        );
        await user(s.employee);
        await rpc("ks_order_status", [s.order, "CANCELLED"]);
        await rpc("ks_order_status", [s.order, "CANCELLED"]);
        assert.deepEqual(await quantities(s.batches), [3, 7, 5]);
        assert.equal(await movements(s.order), 3);
        assert.equal(
          await scalar(
            "select remaining_quantity from public.menu_items where id=$1",
            [s.menu],
          ),
          5,
        );
        const ws = await rpc("ks_workspace");
        assert.equal(
          ws.orders.find((order) => order.id === s.order).status,
          "CANCELLED",
        );
        for (const original of before) {
          const returned = ws.batches.find((batch) => batch.id === original.id);
          assert.equal(returned.expiry_date, original.expiry_date);
          assert.equal(returned.use_by, original.use_by);
        }
        assert.equal(
          Number(
            await scalar(
              "select sum(quantity) from public.stock_movements where order_id=$1",
              [s.order],
            ),
          ),
          0,
        );
        await assert.rejects(
          rpc("ks_order_status", [s.order, "CONFIRMED"]),
          /transition/,
        );
      },
    );
    await t.test(
      "pending cancellation releases reservations without minting ingredients",
      async () => {
        const s = await seed();
        assert.equal(
          await scalar(
            "select remaining_quantity from public.menu_items where id=$1",
            [s.menu],
          ),
          3,
        );
        await rpc("ks_order_status", [s.order, "CANCELLED"]);
        await rpc("ks_order_status", [s.order, "CANCELLED"]);
        assert.deepEqual(await quantities(s.batches), [3, 7, 5]);
        assert.equal(await movements(s.order), 0);
        assert.equal(
          await scalar(
            "select remaining_quantity from public.menu_items where id=$1",
            [s.menu],
          ),
          5,
        );
        assert.equal(
          (await rpc("ks_workspace")).orders.find(
            (order) => order.id === s.order,
          ).deductedAt,
          null,
        );
      },
    );
    await t.test(
      "preparing and ready orders return stock; completed and rejected orders stay closed",
      async () => {
        for (const status of ["PREPARING", "READY", "COMPLETED", "REJECTED"]) {
          const s = await seed();
          if (status === "REJECTED")
            await rpc("ks_order_status", [s.order, status]);
          else {
            await rpc("ks_order_status", [s.order, "CONFIRMED"]);
            await rpc("ks_order_status", [s.order, "PREPARING"]);
            if (status !== "PREPARING")
              await rpc("ks_order_status", [s.order, "READY"]);
            if (status === "COMPLETED")
              await rpc("ks_order_status", [s.order, "COMPLETED"]);
          }
          if (["PREPARING", "READY"].includes(status)) {
            await rpc("ks_order_status", [s.order, "CANCELLED"]);
            assert.deepEqual(await quantities(s.batches), [3, 7, 5]);
          } else {
            const before = await quantities(s.batches);
            await assert.rejects(
              rpc("ks_order_status", [s.order, "CANCELLED"]),
              /transition/,
            );
            assert.deepEqual(await quantities(s.batches), before);
          }
        }
      },
    );
    await t.test(
      "expired returned stock keeps its expiry and remains unavailable",
      async () => {
        const s = await seed();
        await rpc("ks_order_status", [s.order, "CONFIRMED"]);
        await db.exec("reset role");
        await db.query(
          "update public.ingredient_batches set use_by=now()-interval '1 second' where id=$1",
          [s.batches[2]],
        );
        await user(s.owner);
        await rpc("ks_order_status", [s.order, "CANCELLED"]);
        assert.deepEqual(await quantities(s.batches), [3, 7, 5]);
        assert.equal(
          (await rpc("ks_workspace")).ingredients.find(
            (ingredient) => ingredient.id === s.prepared,
          ).availableStock,
          0,
        );
      },
    );
    await t.test(
      "another order's allocations are untouched and cancellation respects tenant access",
      async () => {
        const s = await seed();
        await rpc("ks_order_status", [s.order, "CONFIRMED"]);
        const second = randomUUID();
        await user();
        await rpc("ks_place_order", [second, "a".repeat(64), s.payload]);
        await assert.rejects(
          rpc("ks_order_status", [s.order, "CANCELLED"]),
          /permission denied|sign|workspace/i,
        );
        await user(s.owner);
        await rpc("ks_order_status", [second, "CONFIRMED"]);
        await seed();
        await assert.rejects(
          rpc("ks_order_status", [s.order, "CANCELLED"]),
          /Invalid order/,
        );
        await user(s.owner);
        await rpc("ks_order_status", [s.order, "CANCELLED"]);
        assert.deepEqual(await quantities(s.batches), [3, 3, 3]);
        assert.equal(
          (await rpc("ks_workspace")).orders.find(
            (order) => order.id === second,
          ).status,
          "CONFIRMED",
        );
        assert.equal(await movements(second), 0);
      },
    );
    await t.test(
      "manual deductions return stock without increasing an unreserved menu limit",
      async () => {
        const s = await seed();
        await rpc("ks_order_status", [s.order, "REJECTED"]);
        const manual = randomUUID();
        await rpc("ks_deduct_recipes", [
          manual,
          { lines: [{ itemId: s.menu, quantity: 1 }] },
        ]);
        const limit = await scalar(
          "select remaining_quantity from public.menu_items where id=$1",
          [s.menu],
        );
        await rpc("ks_order_status", [manual, "CANCELLED"]);
        assert.deepEqual(await quantities(s.batches), [3, 7, 5]);
        assert.equal(
          await scalar(
            "select remaining_quantity from public.menu_items where id=$1",
            [s.menu],
          ),
          limit,
        );
      },
    );
  },
);
