import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test(
  "completed invoices preserve snapshots and enforce order ownership",
  { timeout: 120000 },
  async (t) => {
    const db = new PGlite();
    t.after(() => db.close());
    await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,phone text,phone_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
    create table auth.identities(user_id uuid references auth.users(id),provider text,identity_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema public,auth to anon,authenticated;
    grant execute on function auth.uid() to anon,authenticated;`);
    const directory = new URL("../supabase/migrations/", import.meta.url);
    const migration = "202611210001_order_invoices.sql";
    for (const file of (await readdir(directory))
      .filter((f) => f.endsWith(".sql") && f < migration)
      .sort())
      await db.exec(await readFile(new URL(file, directory), "utf8"));
    const company = randomUUID(),
      otherCompany = randomUUID();
    const owner = randomUUID(),
      employee = randomUUID(),
      outsider = randomUUID(),
      customer = randomUUID();
    await db.query(
      "insert into public.companies(id,name,registration_number,address) values($1,'Original Kitchen','REG-123','Original address'),($2,'Other Kitchen','REG-456','')",
      [company, otherCompany],
    );
    for (const [id, cid, role] of [
      [owner, company, "owner"],
      [employee, company, "employee"],
      [outsider, otherCompany, "owner"],
      [customer, null, null],
    ]) {
      await db.query(
        "insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())",
        [id, `${id}@example.test`],
      );
      if (cid)
        await db.query(
          "insert into public.company_memberships(user_id,company_id,role) values($1,$2,$3)",
          [id, cid, role],
        );
    }
    const menu = randomUUID();
    await db.query(
      "insert into public.menu_items(id,company_id,name,category,price_cents) values($1,$2,'Original dish','Main Course',1234)",
      [menu, company],
    );
    const guest = "a".repeat(64),
      stranger = "b".repeat(64);
    async function seed(status, buyer = null, fulfilment = "dine-in") {
      const id = randomUUID();
      await db.query(
        `insert into public.orders(id,company_id,customer_id,guest_key,customer_name,fulfilment,table_number,status,subtotal_cents,service_cents,delivery_cents,request_payload)
      values($1,$2,$3,$4,'A customer',$6,'5',$5,2468,123,0,'{}')`,
        [id, company, buyer, guest, status, fulfilment],
      );
      await db.query(
        "insert into public.order_items(company_id,order_id,menu_item_id,name,image,price_cents,quantity) values($1,$2,$3,'Original dish','',1234,2)",
        [company, id, menu],
      );
      return id;
    }
    const legacy = await seed("COMPLETED");
    const pending = await seed("PENDING_CONFIRMATION");
    const ready = await seed("READY", customer);
    await db.exec(await readFile(new URL(migration, directory), "utf8"));
    await db.exec(
      await readFile(
        new URL("202611240001_counter_payments.sql", directory),
        "utf8",
      ),
    );
    const newDineIn = await seed("READY");
    const pickup = await seed("READY", null, "pickup");
    async function asUser(id = null) {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id || "",
      ]);
      await db.exec(id ? "set role authenticated" : "set role anon");
    }
    async function invoice(id, key = guest, workspace = false) {
      return (
        await db.query("select public.ks_order_invoice($1,$2,$3) as data", [
          id,
          key,
          workspace,
        ])
      ).rows[0].data;
    }
    async function confirmPayment(id) {
      const { rows } = await db.query(
        "select public.ks_confirm_counter_payment($1) as paid_at",
        [id],
      );
      return rows[0].paid_at;
    }
    async function guestOrders() {
      const { rows } = await db.query(
        "select public.ks_customer_orders($1) as orders",
        [guest],
      );
      return rows[0].orders;
    }
    await asUser();
    await assert.rejects(confirmPayment(ready), /permission denied/);
    const historical = await invoice(legacy);
    assert.equal(historical.lines[0].priceCents, 1234);
    assert.equal(historical.totalCents, 2591);
    assert.ok(historical.number.includes(legacy.toUpperCase()));
    assert.equal(historical.seller.registrationNumber, "REG-123");
    for (const status of [pending, ready])
      await assert.rejects(invoice(status), /after the order is completed/);
    for (const key of [null, "", "a", stranger])
      await assert.rejects(invoice(legacy, key), /not found/);
    await assert.rejects(invoice(randomUUID()), /not found/);
    await assert.rejects(invoice(legacy, null, true), /not found/);
    await assert.rejects(
      db.query("select * from public.order_invoices"),
      /permission denied/,
    );

    await asUser(owner);
    await assert.rejects(confirmPayment(ready), /served dine-in order/);
    await db.query("select public.ks_order_status($1,'COMPLETED')", [ready]);
    await db.query("select public.ks_order_status($1,'COMPLETED')", [
      newDineIn,
    ]);
    await db.query("select public.ks_order_status($1,'COMPLETED')", [pickup]);
    assert.equal((await invoice(pickup, null, true)).orderId, pickup);
    await assert.rejects(confirmPayment(pickup), /served dine-in order/);
    await assert.rejects(confirmPayment(legacy), /served dine-in order/);
    await assert.rejects(invoice(ready, null, true), /confirm payment/);
    await assert.rejects(invoice(newDineIn, null, true), /confirm payment/);
    await asUser();
    await assert.rejects(invoice(ready), /confirm payment/);
    assert.equal(
      (await guestOrders()).find((o) => o.id === ready).paymentStatus,
      "UNPAID",
    );

    await asUser(outsider);
    await assert.rejects(confirmPayment(ready), /not found in your workspace/);
    await asUser(customer);
    await assert.rejects(confirmPayment(ready), /Workspace access denied/);
    await asUser(employee);
    const paidAt = await confirmPayment(ready);
    assert.ok(paidAt instanceof Date);
    assert.deepEqual(await confirmPayment(ready), paidAt);
    const completed = await invoice(ready, null, true);
    await asUser(owner);
    assert.deepEqual(await confirmPayment(ready), paidAt);
    await db.query("select public.ks_order_status($1,'COMPLETED')", [ready]);
    assert.deepEqual(await invoice(ready, null, true), completed);
    await assert.rejects(
      db.query("update public.order_invoices set number='changed'"),
      /permission denied/,
    );
    await db.exec("reset role");
    const { rows } = await db.query(
      "select paid_by from public.orders where id=$1",
      [ready],
    );
    assert.equal(rows[0].paid_by, employee);
    await db.query(
      "update public.companies set name='Changed Kitchen',address='Changed address' where id=$1",
      [company],
    );
    await db.query(
      "update public.menu_items set name='Changed dish',price_cents=9900 where id=$1",
      [menu],
    );
    await db.query(
      "update public.orders set customer_name='Changed customer' where id=$1",
      [ready],
    );
    await asUser(employee);
    assert.deepEqual(await invoice(ready, null, true), completed);
    await asUser(customer);
    assert.deepEqual(await invoice(ready, null), completed);
    await assert.rejects(invoice(legacy, null), /not found/);
    await assert.rejects(invoice(ready, null, true), /not found/);
    await asUser(outsider);
    await assert.rejects(invoice(ready, null, true), /not found/);
    await asUser();
    assert.equal(
      (await guestOrders()).find((o) => o.id === ready).paymentStatus,
      "PAID",
    );
    assert.deepEqual(await invoice(ready), completed);
    assert.deepEqual(await invoice(legacy), historical);
    await db.exec("reset role");
    await db.exec(
      await readFile(
        new URL("202612290001_customer_history.sql", directory),
        "utf8",
      ),
    );
    await db.exec(
      await readFile(
        new URL("202612290003_telegram_customer.sql", directory),
        "utf8",
      ),
    );
    const claim = (key) =>
      db
        .query("select public.ks_claim_customer_orders($1) as count", [key])
        .then((result) => result.rows[0].count);
    await asUser();
    await assert.rejects(claim(guest), /permission denied/);
    await asUser(customer);
    await assert.rejects(claim(guest), /Verify your mobile/);
    await db.exec("reset role");
    await db.query(
      "update auth.users set email=null,phone='60123456789',phone_confirmed_at=now(),email_confirmed_at=null where id=$1",
      [customer],
    );
    // A number outside the allowlisted claims is not proof of ownership.
    await db.query(
      "insert into auth.identities(user_id,provider,identity_data) values($1,'custom:telegram',$2)",
      [
        outsider,
        JSON.stringify({ phone_number: "60123456788", phone_verified: false }),
      ],
    );
    await db.query(
      "insert into auth.identities(user_id,provider,identity_data) values($1,'custom:telegram',$2)",
      [
        customer,
        JSON.stringify({
          phone_verified: false,
          custom_claims: {
            phone_number: "60123456789",
            phone_number_verified: true,
          },
        }),
      ],
    );
    await asUser(customer);
    assert.equal(await claim(stranger), 0);
    assert.equal(await claim(guest), 4);
    assert.equal(await claim(guest), 0);
    assert.deepEqual(await invoice(legacy, null), historical);
    await asUser(outsider);
    await assert.rejects(claim(guest), /Verify your mobile/);
    await assert.rejects(invoice(legacy, null), /not found/);
    await asUser();
    await assert.rejects(invoice(legacy, guest), /not found/);
    await db.exec("reset role");
    await db.query(
      "update public.company_memberships set active=false where user_id=$1",
      [employee],
    );
    await asUser(employee);
    await assert.rejects(confirmPayment(ready), /Workspace access denied/);
    await assert.rejects(invoice(ready, null, true), /not found/);
  },
);
