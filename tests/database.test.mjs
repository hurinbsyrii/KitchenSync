import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test(
  "KitchenSync PostgreSQL migrations and security",
  { timeout: 120000 },
  async (t) => {
    const db = new PGlite();
    t.after(() => db.close());
    await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,phone text,phone_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
    create table auth.identities(user_id uuid references auth.users(id),provider text,identity_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema public,auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;`);
    const directory = new URL("../supabase/migrations/", import.meta.url);
    for (const name of (await readdir(directory))
      .filter((n) => n.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(new URL(name, directory), "utf8"));
    async function asUser(id = null) {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id || "",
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
    async function addUser(email, metadata = {}, confirmed = true) {
      const id = randomUUID();
      await db.exec("reset role");
      await db.query(
        "insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values($1,$2,$3,$4)",
        [
          id,
          email,
          confirmed ? new Date().toISOString() : null,
          JSON.stringify(metadata),
        ],
      );
      return id;
    }
    const ownerA = await addUser("owner-a@example.test", {
      signup_kind: "business",
      company_name: "Test Kitchen A",
      registration_number: "TEST-A",
      full_name: "Owner A",
    });
    await asUser(ownerA);
    const companyA = await rpc("ks_bootstrap");
    const ownerB = await addUser("owner-b@example.test", {
      signup_kind: "business",
      company_name: "Test Kitchen B",
      registration_number: "TEST-B",
    });
    await asUser(ownerB);
    const companyB = await rpc("ks_bootstrap");
    let supplier, ingredient, menu, order;
    const guest = "a".repeat(64);
    const date = await scalar(
      "select ((now() at time zone 'Asia/Kuala_Lumpur')::date)::text",
    );
    const future = await scalar(
      "select (((now() at time zone 'Asia/Kuala_Lumpur')::date)+10)::text",
    );
    await t.test(
      "only owners can manage expiry email and dispatch data is private",
      async () => {
        await asUser(ownerA);
        assert.deepEqual(await rpc("ks_expiry_preferences"), {
          daily: true,
          prepared: false,
          employees: false,
        });
        await rpc("ks_set_expiry_preferences", [false, true, true]);
        await assert.rejects(
          rpc("ks_expiry_snapshot", [companyB, true]),
          /permission denied/,
        );
        await asUser(ownerB);
        assert.deepEqual(await rpc("ks_expiry_preferences"), {
          daily: true,
          prepared: false,
          employees: false,
        });
        await asUser();
        await assert.rejects(rpc("ks_expiry_preferences"), /permission denied/);
        await db.exec("reset role");
        assert.equal(await rpc("ks_expiry_snapshot", [companyA, true]), null);
        const snapshot = await rpc("ks_expiry_snapshot", [companyA, false]);
        assert.deepEqual(
          snapshot.recipients.map((r) => r.id),
          [ownerA],
        );
        for (let i = 0; i < 2; i++)
          await rpc("ks_record_expiry_delivery", [
            companyA,
            ownerA,
            ["batch:1"],
            "resend-id",
          ]);
        const next = await rpc("ks_expiry_snapshot", [companyA, false]);
        assert.deepEqual(next.recipients[0].sent, ["batch:1"]);
        await asUser(ownerA);
        await rpc("ks_set_expiry_preferences", [true, false, false]);
        await asUser(ownerB);
      },
    );
    const earlier = await scalar(
      "select (((now() at time zone 'Asia/Kuala_Lumpur')::date)+2)::text",
    );
    function receipt(items) {
      return {
        receipt: {
          receipt_number: "TEST-1",
          supplier: "Supplier A",
          purchase_date: date,
          currency: "MYR",
          total_amount: "7",
        },
        items: items.map((i) => ({
          id: randomUUID(),
          ingredient_name: "Flour",
          supplier: "Supplier A",
          unit: "g",
          unit_price: "1",
          total_price: null,
          received_date: date,
          ...i,
        })),
        notes: "Synthetic test receipt",
      };
    }
    await t.test(
      "owner onboarding is idempotent and cannot be done before email verification",
      async () => {
        await asUser(ownerA);
        assert.equal(await rpc("ks_bootstrap"), companyA);
        assert.notEqual(companyA, companyB);
        const pending = await addUser(
          "pending@example.test",
          {
            signup_kind: "business",
            company_name: "Pending",
            registration_number: "PENDING",
          },
          false,
        );
        await asUser(pending);
        await assert.rejects(rpc("ks_bootstrap"), /Verify your email/);
        await asUser(ownerA);
      },
    );
    await t.test(
      "tenant isolation applies to reads, writes, and cross-company foreign keys",
      async () => {
        supplier = await rpc("ks_save_supplier", [
          {
            name: "Supplier A",
            contactPerson: "Test",
            phone: "",
            email: "",
            address: "",
          },
        ]);
        ingredient = await rpc("ks_save_ingredient", [
          {
            name: "Flour",
            supplierId: supplier,
            unit: "g",
            unitAmount: 1,
            currentStock: 0,
            minimumStock: 2,
          },
        ]);
        await asUser(ownerB);
        assert.equal(
          await scalar("select count(*)::int from public.suppliers"),
          0,
        );
        await assert.rejects(
          rpc("ks_save_supplier", [{ id: supplier, name: "Hijacked" }]),
          /not found/,
        );
        await assert.rejects(
          rpc("ks_save_ingredient", [
            {
              name: "Other",
              supplierId: supplier,
              unit: "g",
              unitAmount: 1,
              currentStock: 0,
              minimumStock: 0,
            },
          ]),
          /foreign key/,
        );
        await assert.rejects(
          db.query(
            "insert into public.company_memberships(user_id,company_id,role) values($1,$2,'owner')",
            [randomUUID(), companyA],
          ),
          /permission denied/,
        );
        await asUser();
        await assert.rejects(
          db.query("select * from public.ingredients"),
          /permission denied/,
        );
        await assert.rejects(rpc("ks_workspace"), /permission denied/);
        await asUser(ownerA);
      },
    );
    await t.test(
      "receipts save atomically and retries cannot duplicate stock",
      async () => {
        const id = randomUUID();
        const data = receipt([
          {
            quantity: "5",
            expiry_date: future,
            ingredient_id: ingredient,
            receipt_item_name: "  TEPUNG   GANDUM ",
          },
          { quantity: "2", expiry_date: earlier },
        ]);
        data.receipt.supplier_id = supplier;
        await rpc("ks_confirm_receipt", [id, data]);
        await rpc("ks_confirm_receipt", [id, data]);
        const receivedBatches = (await rpc("ks_workspace")).batches
          .filter((batch) => batch.ingredient_id === ingredient)
          .sort((a, b) => a.expiry_date.localeCompare(b.expiry_date));
        assert.equal(receivedBatches.length, 2);
        assert.deepEqual(
          receivedBatches.map((batch) => ({
            received: batch.received_date,
            expires: batch.expiry_date,
            quantity: Number(batch.quantity),
          })),
          [
            { received: date, expires: earlier, quantity: 2 },
            { received: date, expires: future, quantity: 5 },
          ],
        );
        for (const dates of [
          { expiry_date: null },
          { expiry_date: "" },
          { received_date: null, expiry_date: future },
          { received_date: future, expiry_date: earlier },
        ]) {
          await assert.rejects(
            rpc("ks_confirm_receipt", [
              randomUUID(),
              receipt([{ quantity: "1", ...dates }]),
            ]),
            /Invalid receipt|date/,
          );
        }
        assert.deepEqual(await rpc("ks_receipt_aliases"), [
          {
            supplierId: supplier,
            receiptItemName: "tepung gandum",
            ingredientId: ingredient,
          },
        ]);
        assert.equal(
          Number(
            await scalar("select sum(quantity) from public.ingredient_batches"),
          ),
          7,
        );
        await assert.rejects(
          rpc("ks_confirm_receipt", [id, { ...data, notes: "changed" }]),
          /already used/,
        );
        const invalid = receipt([
          { quantity: "3", expiry_date: future },
          { quantity: "-1", expiry_date: future },
        ]);
        await assert.rejects(
          rpc("ks_confirm_receipt", [randomUUID(), invalid]),
          /Invalid receipt/,
        );
        assert.equal(
          Number(
            await scalar("select sum(quantity) from public.ingredient_batches"),
          ),
          7,
        );
        assert.equal(
          await scalar("select count(*)::int from public.receipts"),
          1,
        );
      },
    );
    await t.test(
      "receipt matches reject foreign IDs and incompatible units, and learn only on confirmation",
      async () => {
        const data = receipt([
          {
            quantity: "1",
            expiry_date: future,
            ingredient_id: ingredient,
            receipt_item_name: "TEPUNG GANDUM",
          },
        ]);
        await asUser(ownerB);
        assert.deepEqual(await rpc("ks_receipt_aliases"), []);
        await assert.rejects(
          rpc("ks_confirm_receipt", [
            randomUUID(),
            {
              ...data,
              receipt: { ...data.receipt, supplier_id: supplier },
            },
          ]),
          /supplier is unavailable/,
        );
        await assert.rejects(
          rpc("ks_confirm_receipt", [randomUUID(), data]),
          /ingredient is unavailable/,
        );
        assert.equal(
          await scalar("select count(*)::int from public.suppliers"),
          0,
        );

        const local = receipt([
          {
            quantity: "1",
            expiry_date: future,
            receipt_item_name: "TEPUNG GANDUM",
          },
        ]);
        await rpc("ks_confirm_receipt", [randomUUID(), local]);
        const [localMatch] = await rpc("ks_receipt_aliases");
        assert.notEqual(localMatch.ingredientId, ingredient);
        assert.notEqual(localMatch.supplierId, supplier);

        await asUser(ownerA);
        data.receipt.supplier_id = supplier;
        data.items[0].unit = "kg";
        data.items[0].receipt_item_name = "WRONG UNIT";
        await assert.rejects(
          rpc("ks_confirm_receipt", [randomUUID(), data]),
          /unit has changed/,
        );
        assert.deepEqual(await rpc("ks_receipt_aliases"), [
          {
            supplierId: supplier,
            receiptItemName: "tepung gandum",
            ingredientId: ingredient,
          },
        ]);
        assert.equal(
          await scalar("select count(*)::int from public.receipts"),
          1,
        );

        await asUser();
        await assert.rejects(rpc("ks_receipt_aliases"), /permission denied/);
        await asUser(ownerA);
      },
    );
    await t.test(
      "orders use database prices and keep a recipe snapshot",
      async () => {
        menu = await rpc("ks_save_menu", [
          {
            name: "Bread",
            category: "Main Course",
            priceCents: 1000,
            available: true,
            recipes: [{ ingredientId: ingredient, quantity: 3 }],
          },
        ]);
        await rpc("ks_save_company", [
          {
            name: "Test Kitchen A",
            address: "Test address",
            description: "",
            cuisine: "Local",
            deliveryFeeCents: 300,
            published: true,
          },
        ]);
        await asUser();
        order = randomUUID();
        const payload = {
          restaurantId: companyA,
          fulfilment: "pickup",
          address: "",
          tableNumber: "",
          lines: [{ itemId: menu, quantity: 2, priceCents: 1 }],
          subtotalCents: 1,
        };
        await rpc("ks_place_order", [order, guest, payload]);
        await rpc("ks_place_order", [order, guest, payload]);
        const orders = await rpc("ks_customer_orders", [guest]);
        assert.equal(orders.length, 1);
        assert.equal(orders[0].subtotalCents, 2000);
        assert.equal(orders[0].totalCents, 2100);
        assert.deepEqual(await rpc("ks_customer_orders", ["b".repeat(64)]), []);
        await asUser(ownerA);
        await rpc("ks_save_menu", [
          {
            id: menu,
            name: "Bread",
            category: "Main Course",
            priceCents: 1500,
            available: true,
            recipes: [{ ingredientId: ingredient, quantity: 100 }],
          },
        ]);
      },
    );
    await t.test(
      "acceptance uses earliest expiry and deducts exactly once",
      async () => {
        await rpc("ks_order_status", [order, "CONFIRMED"]);
        await rpc("ks_order_status", [order, "CONFIRMED"]);
        assert.equal(
          Number(
            await scalar("select sum(quantity) from public.ingredient_batches"),
          ),
          1,
        );
        assert.equal(
          Number(
            await scalar(
              "select sum(quantity) from public.ingredient_batches where expiry_date=$1",
              [earlier],
            ),
          ),
          0,
        );
        const workspace = await rpc("ks_workspace");
        assert.equal(workspace.orders[0].status, "CONFIRMED");
        const forecast = await rpc("ks_forecast");
        assert.equal(forecast.orders, 1);
        assert.equal(forecast.items[0].daily, 6);
      },
    );
    await t.test(
      "insufficient stock rolls back all allocation and status changes",
      async () => {
        await asUser();
        const id = randomUUID();
        await assert.rejects(
          rpc("ks_place_order", [
            id,
            guest,
            {
              restaurantId: companyA,
              fulfilment: "pickup",
              address: "",
              tableNumber: "",
              lines: [{ itemId: menu, quantity: 1 }],
            },
          ]),
          /Insufficient/,
        );
        await asUser(ownerA);
        assert.equal(
          Number(
            await scalar("select sum(quantity) from public.ingredient_batches"),
          ),
          1,
        );
        const workspace = await rpc("ks_workspace");
        assert.equal(
          workspace.orders.find((o) => o.id === id),
          undefined,
        );
        await asUser(ownerB);
        await assert.rejects(
          rpc("ks_order_status", [id, "REJECTED"]),
          /Invalid order/,
        );
        await asUser(ownerA);
      },
    );
    await t.test(
      "payment settings are owner-managed and scoped to the workspace",
      async () => {
        const settings = {
          bankName: "Test Bank",
          accountName: "Test Kitchen A",
          accountNumber: "1234567890",
          qrImage: "data:image/jpeg;base64,/9j/QQ==",
        };
        await asUser(ownerA);
        assert.deepEqual(
          await rpc("ks_save_payment_settings", [settings]),
          settings,
        );
        const updated = {
          ...settings,
          accountNumber: "1098765432",
          qrImage: "",
        };
        assert.deepEqual(
          await rpc("ks_save_payment_settings", [updated]),
          updated,
        );
        assert.deepEqual(await rpc("ks_owner_payment_settings"), updated);

        await asUser(ownerB);
        assert.equal(
          (await rpc("ks_owner_payment_settings")).accountNumber,
          "",
        );
        await asUser();
        await assert.rejects(
          rpc("ks_restaurant_payment_settings", [companyA]),
          /permission denied/,
        );
        await assert.rejects(
          rpc("ks_save_payment_settings", [settings]),
          /permission denied/,
        );
        await assert.rejects(
          rpc("ks_owner_payment_settings"),
          /permission denied/,
        );
      },
    );
    await t.test(
      "menu pricing settings are scoped to each restaurant",
      async () => {
        await asUser(ownerA);
        const catalog = await rpc("ks_catalog");
        const before = await rpc("ks_read_snapshot", ["workspace", null]);
        assert.equal(before.data.company.menu_overhead_percent, 15);
        assert.equal(before.data.company.menu_profit_margin_percent, 25);

        await rpc("ks_save_menu_pricing_settings", [0, 30.5]);
        const after = await rpc("ks_read_snapshot", [
          "workspace",
          before.revision,
        ]);
        assert.equal(after.data.company.menu_overhead_percent, 0);
        assert.equal(after.data.company.menu_profit_margin_percent, 30.5);
        assert.deepEqual(after.data.menu, before.data.menu);
        assert.deepEqual(await rpc("ks_catalog"), catalog);
        await assert.rejects(
          rpc("ks_save_menu_pricing_settings", [15, 100]),
          /check constraint/,
        );

        await asUser(ownerB);
        assert.equal(
          (await rpc("ks_workspace")).company.menu_profit_margin_percent,
          25,
        );
        await asUser();
        await assert.rejects(
          rpc("ks_save_menu_pricing_settings", [15, 20]),
          /permission denied/,
        );
      },
    );
    await t.test(
      "snapshots suppress unchanged payloads and enforce existing access rules",
      async () => {
        await asUser(ownerA);
        const workspace = await rpc("ks_read_snapshot", ["workspace", null]);
        assert.deepEqual(workspace.data, await rpc("ks_workspace"));
        assert.deepEqual(
          await rpc("ks_read_snapshot", ["workspace", workspace.revision]),
          { revision: workspace.revision },
        );
        const trace = await rpc("ks_read_snapshot", ["trace-orders", null]);
        assert.deepEqual(trace.data.traced, await rpc("ks_trace_orders"));
        assert.deepEqual(trace.data.orders, (await rpc("ks_workspace")).orders);
        assert.deepEqual(
          await rpc("ks_read_snapshot", ["trace-orders", trace.revision]),
          { revision: trace.revision },
        );
        await asUser(ownerB);
        const other = await rpc("ks_read_snapshot", [
          "workspace",
          workspace.revision,
        ]);
        assert.notEqual(other.revision, workspace.revision);
        assert.equal(other.data.company.id, companyB);

        await asUser();
        await assert.rejects(
          rpc("ks_read_snapshot", ["workspace", workspace.revision]),
          /permission denied/,
        );
        const catalog = await rpc("ks_read_snapshot", ["catalog", null]);
        assert.deepEqual(catalog.data, await rpc("ks_catalog"));
        assert.deepEqual(
          await rpc("ks_read_snapshot", ["catalog", catalog.revision]),
          { revision: catalog.revision },
        );

        await asUser(ownerA);
        await rpc("ks_set_kitchen_open", [false]);
        await asUser();
        const changed = await rpc("ks_read_snapshot", [
          "catalog",
          catalog.revision,
        ]);
        assert.notEqual(changed.revision, catalog.revision);
        assert.equal(
          changed.data.find((restaurant) => restaurant.id === companyA)
            .available,
          false,
        );
        await asUser(ownerA);
        await rpc("ks_set_kitchen_open", [true]);
      },
    );
    await t.test(
      "employees cannot create owners and deactivation removes access",
      async () => {
        const token = "c".repeat(64);
        await rpc("ks_invite_employee", [
          "employee@example.test",
          "Employee",
          "",
          token,
        ]);
        const wrong = await addUser("wrong@example.test");
        await asUser(wrong);
        await assert.rejects(rpc("ks_accept_invite", [token]), /another email/);
        const employee = await addUser("employee@example.test", {
          signup_kind: "employee",
          invite_token: token,
          role: "owner",
        });
        await asUser(employee);
        assert.equal(await rpc("ks_bootstrap"), companyA);
        await assert.rejects(
          rpc("ks_set_expiry_preferences", [true, true, true]),
          /denied/,
        );
        await asUser(ownerA);
        await rpc("ks_set_expiry_preferences", [true, false, true]);
        await db.exec("reset role");
        const emails = await rpc("ks_expiry_snapshot", [companyA, true]);
        assert.deepEqual(
          emails.recipients.map((r) => r.id).sort(),
          [ownerA, employee].sort(),
        );
        assert.ok(emails.batches.length > 0);
        assert.ok(
          emails.batches.every((batch) => batch.quantity > 0 && batch.name),
        );
        await asUser(employee);
        const employeeWorkspace = await rpc("ks_workspace");
        assert.equal(employeeWorkspace.role, "employee");
        assert.equal(employeeWorkspace.company.id, companyA);
        await assert.rejects(
          rpc("ks_save_menu_pricing_settings", [15, 20]),
          /owner|access denied/i,
        );
        const trace = await rpc("ks_read_snapshot", ["trace-orders", null]);
        assert.deepEqual(trace.data.traced, await rpc("ks_trace_orders"));
        assert.deepEqual(trace.data.orders, employeeWorkspace.orders);
        assert.deepEqual(
          await rpc("ks_read_snapshot", ["trace-orders", trace.revision]),
          { revision: trace.revision },
        );
        await rpc("ks_set_kitchen_open", [false]);
        assert.equal((await rpc("ks_workspace")).company.kitchen_open, false);
        await rpc("ks_set_kitchen_open", [true]);
        assert.ok(
          employeeWorkspace.suppliers.some((row) => row.id === supplier),
        );
        assert.ok(
          employeeWorkspace.ingredients.some((row) => row.id === ingredient),
        );
        await assert.rejects(
          rpc("ks_invite_employee", [
            "other@example.test",
            "Other",
            "",
            "d".repeat(64),
          ]),
          /access denied/,
        );
        await assert.rejects(
          rpc("ks_save_supplier", [{ name: "Forbidden" }]),
          /access denied/,
        );
        await assert.rejects(
          rpc("ks_delete_setup", ["ingredients", ingredient]),
          /access denied/,
        );
        await asUser(ownerA);
        await rpc("ks_employee_status", [employee, false]);
        await db.exec("reset role");
        const activeRecipients = await rpc("ks_expiry_snapshot", [
          companyA,
          true,
        ]);
        assert.deepEqual(
          activeRecipients.recipients.map((r) => r.id),
          [ownerA],
        );
        await asUser(ownerA);
        await rpc("ks_set_expiry_preferences", [true, false, false]);
        await asUser(employee);
        await assert.rejects(rpc("ks_workspace"), /access denied/);
        await assert.rejects(
          rpc("ks_set_kitchen_open", [false]),
          /access denied/,
        );
        assert.equal(
          await scalar("select count(*)::int from public.ingredients"),
          0,
        );
        await asUser(ownerA);
      },
    );
    await t.test(
      "employee photos and profile edits stay within the company",
      async () => {
        const picture = "data:image/jpeg;base64,/9j/AA==";
        const token = "p".repeat(64);
        const email = "photo-employee@example.test";
        await rpc("ks_invite_employee", [
          email,
          "Photo employee",
          "",
          token,
          picture,
        ]);
        const employee = await addUser(email, { invite_token: token }, false);
        await asUser(employee);
        await assert.rejects(rpc("ks_bootstrap"), /Verify your email/);
        await db.exec("reset role");
        await db.query(
          "update auth.users set email_confirmed_at=now() where id=$1",
          [employee],
        );
        await asUser(employee);
        assert.equal(await rpc("ks_bootstrap"), companyA);
        await rpc("ks_save_profile", [
          "Photo employee",
          "",
          "Existing address",
        ]);
        await assert.rejects(
          rpc("ks_update_employee_details", [employee, "Forbidden", "", null]),
          /access denied/,
        );
        await assert.rejects(
          rpc("ks_invite_employee", [
            "other-photo@example.test",
            "Other",
            "",
            "q".repeat(64),
            picture,
          ]),
          /access denied/,
        );
        await asUser(ownerB);
        await assert.rejects(
          rpc("ks_employee_details", [employee]),
          /Employee not found/,
        );
        await assert.rejects(
          rpc("ks_update_employee_details", [employee, "Forbidden", "", null]),
          /Employee not found/,
        );
        assert.equal(
          await scalar(
            "select count(*)::int from public.company_memberships where user_id=$1 and profile_picture is not null",
            [employee],
          ),
          0,
        );
        await asUser(ownerA);
        assert.equal(
          await scalar(
            "select profile_picture from public.company_memberships where user_id=$1",
            [employee],
          ),
          picture,
        );
        await db.exec("reset role");
        await db.exec(
          "alter table public.employee_invitations drop constraint employee_invitations_profile_picture_check",
        );
        const photoMigration = await readFile(
          new URL("202611240002_employee_profile_pictures.sql", directory),
          "utf8",
        );
        await db.exec(photoMigration);
        await db.exec(photoMigration);
        await asUser(ownerA);
        assert.deepEqual(await rpc("ks_employee_details", [employee]), {
          fullName: "Photo employee",
          phone: "",
          profilePicture: picture,
        });
        const updated = {
          fullName: "Updated employee",
          phone: "+60 12-345 6789",
          profilePicture: null,
        };
        assert.deepEqual(
          await rpc("ks_update_employee_details", [
            employee,
            updated.fullName,
            updated.phone,
            null,
          ]),
          updated,
        );
        assert.deepEqual(await rpc("ks_employee_details", [employee]), updated);
        assert.equal(
          (await rpc("ks_workspace")).employees.find(
            (row) => row.id === employee,
          ).name,
          updated.fullName,
        );
        await asUser(employee);
        assert.equal(
          await scalar("select address from public.profiles where id=$1", [
            employee,
          ]),
          "Existing address",
        );
        await asUser(ownerA);
        await assert.rejects(
          rpc("ks_invite_employee", [
            "invalid-photo@example.test",
            "Invalid",
            "",
            "r".repeat(64),
            "https://example.test/photo.svg",
          ]),
          /check constraint/,
        );
      },
    );
    await t.test("owners can edit their own profile from Team", async () => {
      const otherOwner = await addUser("another-owner@example.test");
      await db.query(
        "insert into public.company_memberships (user_id, company_id, role) values ($1, $2, 'owner')",
        [otherOwner, companyA],
      );
      await asUser(ownerA);
      const original = await rpc("ks_employee_details", [ownerA]);
      const updated = {
        fullName: "Updated owner",
        phone: "+60 12-555 6789",
        profilePicture: "data:image/jpeg;base64,/9j/AA==",
      };
      assert.deepEqual(
        await rpc("ks_update_employee_details", [
          ownerA,
          updated.fullName,
          updated.phone,
          updated.profilePicture,
        ]),
        updated,
      );
      assert.deepEqual(await rpc("ks_employee_details", [ownerA]), updated);
      assert.equal(
        (await rpc("ks_workspace")).employees.find((row) => row.id === ownerA)
          .name,
        updated.fullName,
      );
      await assert.rejects(
        rpc("ks_employee_details", [otherOwner]),
        /Employee not found/,
      );
      await assert.rejects(
        rpc("ks_update_employee_details", [otherOwner, "Forbidden", "", null]),
        /Employee not found/,
      );
      await rpc("ks_update_employee_details", [
        ownerA,
        original.fullName,
        original.phone,
        original.profilePicture,
      ]);
    });
    await t.test(
      "expired stock cannot fulfil orders and waste retries deduct once",
      async () => {
        const yesterday = await scalar(
          "select (((now() at time zone 'Asia/Kuala_Lumpur')::date)-1)::text",
        );
        const expired = receipt([
          { quantity: "200", received_date: yesterday, expiry_date: yesterday },
        ]);
        expired.receipt.purchase_date = yesterday;
        await rpc("ks_confirm_receipt", [randomUUID(), expired]);
        await asUser();
        const id = randomUUID();
        await assert.rejects(
          rpc("ks_place_order", [
            id,
            guest,
            {
              restaurantId: companyA,
              fulfilment: "pickup",
              address: "",
              tableNumber: "",
              lines: [{ itemId: menu, quantity: 1 }],
            },
          ]),
          /Insufficient/,
        );
        await asUser(ownerA);
        const batch = await scalar(
          "select id from public.ingredient_batches where expiry_date=$1",
          [yesterday],
        );
        const request = randomUUID();
        await rpc("ks_record_waste", [batch, 10, request]);
        await rpc("ks_record_waste", [batch, 10, request]);
        assert.equal(
          Number(
            await scalar(
              "select quantity from public.ingredient_batches where id=$1",
              [batch],
            ),
          ),
          190,
        );
        await assert.rejects(
          rpc("ks_record_waste", [batch, 20, request]),
          /already used/,
        );
      },
    );
    await t.test(
      "guest capabilities and invitation hashes are never table-readable",
      async () => {
        await assert.rejects(
          db.query("select guest_key from public.orders"),
          /permission denied/,
        );
        await assert.rejects(
          db.query("select token_hash from public.employee_invitations"),
          /permission denied/,
        );
        const hash = createHash("sha256").update("unknown").digest("hex");
        await asUser();
        assert.deepEqual(await rpc("ks_customer_orders", [hash]), []);
      },
    );
    await t.test(
      "table links route guest orders to the owning restaurant",
      async () => {
        await asUser(ownerA);
        await assert.rejects(
          rpc("ks_create_table", ["Invalid capacity", 0, ""]),
          /check constraint/,
        );
        const table = await rpc("ks_create_table", ["Patio 2", 4, " Patio "]);
        assert.deepEqual(await rpc("ks_tables"), [
          {
            id: table,
            label: "Patio 2",
            active: true,
            capacity: 4,
            area: "Patio",
          },
        ]);
        await rpc("ks_update_table_details", [table, 6, " Terrace "]);
        await asUser(ownerB);
        assert.deepEqual(await rpc("ks_tables"), []);
        await assert.rejects(
          rpc("ks_table_status", [table, false]),
          /Table not found/,
        );
        await assert.rejects(
          rpc("ks_update_table_details", [table, 2, null]),
          /Table not found/,
        );
        const unpublished = await rpc("ks_create_table", ["Patio 2"]);
        assert.deepEqual(await rpc("ks_tables"), [
          {
            id: unpublished,
            label: "Patio 2",
            active: true,
            capacity: null,
            area: null,
          },
        ]);
        await assert.rejects(
          rpc("ks_update_table_visit", [table, randomUUID(), "seat"]),
          /Table not found/,
        );
        await asUser(ownerA);
        const floorTable = async () =>
          (await rpc("ks_dining_floor")).find((entry) => entry.id === table);
        assert.equal((await floorTable()).status, "available");
        assert.equal((await floorTable()).capacity, 6);
        assert.equal((await floorTable()).area, "Terrace");
        await rpc("ks_confirm_receipt", [
          randomUUID(),
          receipt([
            { quantity: "120", received_date: date, expiry_date: future },
          ]),
        ]);
        await asUser();
        assert.equal(await rpc("ks_public_table", [unpublished]), null);
        assert.deepEqual(await rpc("ks_public_table", [table]), {
          restaurantId: companyA,
          label: "Patio 2",
          visitId: null,
          pinRequired: true,
        });
        await assert.rejects(rpc("ks_tables"), /permission denied/);
        await assert.rejects(
          rpc("ks_create_table", ["Guest table", 4, null]),
          /permission denied/,
        );
        await assert.rejects(rpc("ks_dining_floor"), /permission denied/);
        await assert.rejects(
          db.query("select pin from public.dining_table_visits"),
          /permission denied/,
        );
        const id = randomUUID();
        const tableGuest = "d".repeat(64);
        const payload = {
          restaurantId: companyA,
          fulfilment: "dine-in",
          tableNumber: "Wrong table",
          address: "",
          paymentMethod: "qr",
          lines: [{ itemId: menu, quantity: 1 }],
        };
        await assert.rejects(
          rpc("ks_place_table_order", [id, tableGuest, payload, table]),
          /seat your party/,
        );
        const visit = randomUUID();
        await asUser(ownerA);
        await rpc("ks_update_table_visit", [table, visit, "seat"]);
        const pin = (await floorTable()).pin;
        assert.match(pin, /^[0-9]{4}$/);
        await rpc("ks_update_table_visit", [table, visit, "seat"]);
        assert.equal((await floorTable()).pin, pin);
        await assert.rejects(
          rpc("ks_update_table_visit", [table, randomUUID(), "seat"]),
          /already occupied/,
        );
        assert.equal((await floorTable()).status, "occupied");
        assert.equal((await floorTable()).openOrders, 0);
        await asUser();
        assert.deepEqual(await rpc("ks_public_table", [table]), {
          restaurantId: companyA,
          label: "Patio 2",
          visitId: visit,
          pinRequired: true,
        });
        assert.equal(
          await rpc("ks_table_has_access", [visit, tableGuest]),
          false,
        );
        payload.tableVisitId = visit;
        await assert.rejects(
          rpc("ks_place_order", [
            id,
            tableGuest,
            { ...payload, tableNumber: "Patio 2" },
          ]),
          /Scan the QR/,
        );
        await assert.rejects(
          rpc("ks_place_table_order", [
            id,
            tableGuest,
            { ...payload, restaurantId: companyB },
            table,
          ]),
          /table is unavailable/,
        );
        await assert.rejects(
          rpc("ks_place_table_order", [id, tableGuest, payload, table]),
          /Enter the table PIN/,
        );
        await assert.rejects(
          rpc("ks_place_order", [id, tableGuest, payload]),
          /Scan the QR/,
        );
        await assert.rejects(
          rpc("ks_place_order", [
            id,
            tableGuest,
            { ...payload, tableNumber: "Patio 2", tableCode: table },
          ]),
          /Enter the table PIN/,
        );
        assert.equal(
          await rpc("ks_verify_table_pin", [
            unpublished,
            visit,
            pin,
            tableGuest,
          ]),
          "closed",
        );
        assert.equal(
          await rpc("ks_verify_table_pin", [table, visit, pin, tableGuest]),
          "granted",
        );
        assert.equal(
          await rpc("ks_table_has_access", [visit, tableGuest]),
          true,
        );
        assert.equal(
          await rpc("ks_verify_table_pin", [table, visit, pin, "1".repeat(64)]),
          "granted",
        );
        const incorrectPin = pin === "0000" ? "0001" : "0000";
        for (let i = 0; i < 10; i++) {
          assert.equal(
            await rpc("ks_verify_table_pin", [
              table,
              visit,
              incorrectPin,
              randomUUID().replaceAll("-", "").repeat(2),
            ]),
            "incorrect",
          );
        }
        assert.equal(
          await rpc("ks_verify_table_pin", [table, visit, pin, "2".repeat(64)]),
          "limited",
        );
        assert.equal(
          await rpc("ks_verify_table_pin", [table, visit, pin, tableGuest]),
          "granted",
        );
        await assert.rejects(
          rpc("ks_place_table_order", [
            id,
            tableGuest,
            { ...payload, fulfilment: "pickup" },
            table,
          ]),
          /table is unavailable/,
        );
        await rpc("ks_place_table_order", [id, tableGuest, payload, table]);
        await rpc("ks_place_table_order", [id, tableGuest, payload, table]);
        const orders = await rpc("ks_customer_orders", [tableGuest]);
        assert.equal(orders.length, 1);
        assert.equal(orders[0].tableNumber, "Patio 2");
        assert.equal(orders[0].restaurantId, companyA);
        assert.equal(orders[0].tableVisitId, visit);
        assert.equal(orders[0].payment, "qr");
        assert.equal(orders[0].paymentStatus, "UNPAID");
        assert.equal(
          (await rpc("ks_customer_dining_bill", [visit, tableGuest])).status,
          "ordering",
        );

        await asUser(ownerA);
        assert.equal((await floorTable()).openOrders, 1);
        await assert.rejects(
          rpc("ks_update_table_visit", [table, visit, "clear"]),
          /Finish all orders/,
        );
        const workspace = await rpc("ks_workspace");
        assert.equal(
          workspace.orders.find((order) => order.id === id)?.payment,
          "qr",
        );
        assert.equal(
          workspace.orders.find((order) => order.id === id)?.tableNumber,
          "Patio 2",
        );
        await rpc("ks_confirm_receipt", [
          randomUUID(),
          receipt([
            { quantity: "120", received_date: date, expiry_date: future },
          ]),
        ]);
        const before = Number(
          await scalar(
            "select sum(quantity) from public.ingredient_batches where ingredient_id=$1 and (expiry_date is null or expiry_date >= (now() at time zone 'Asia/Kuala_Lumpur')::date)",
            [ingredient],
          ),
        );
        await assert.rejects(
          rpc("ks_order_status", [id, "READY"]),
          /transition/,
        );
        await rpc("ks_order_status", [id, "CONFIRMED"]);
        await rpc("ks_order_status", [id, "PREPARING"]);
        await rpc("ks_order_status", [id, "PREPARING"]);
        await rpc("ks_order_status", [id, "READY"]);
        await rpc("ks_order_status", [id, "COMPLETED"]);
        assert.equal((await floorTable()).awaitingPayment, 1);
        assert.equal((await floorTable()).status, "occupied");
        await assert.rejects(
          rpc("ks_update_table_visit", [table, visit, "clear"]),
          /collect payment/,
        );
        await rpc("ks_confirm_dining_bill", [visit, orders[0].totalCents]);
        assert.equal((await floorTable()).status, "ready-to-clear");
        assert.equal(
          Number(
            await scalar(
              "select sum(quantity) from public.ingredient_batches where ingredient_id=$1 and (expiry_date is null or expiry_date >= (now() at time zone 'Asia/Kuala_Lumpur')::date)",
              [ingredient],
            ),
          ),
          before - 100,
        );
        assert.ok(
          (await rpc("ks_workspace")).orders.find((row) => row.id === id)
            .deductedAt,
        );
        assert.equal((await rpc("ks_forecast")).orders, 2);
        await asUser();
        assert.equal(
          (await rpc("ks_customer_orders", [tableGuest]))[0].status,
          "COMPLETED",
        );
        await assert.rejects(
          rpc("ks_submit_review", [id, "b".repeat(64), menu, 5, "Lovely food"]),
          /Order not found/,
        );
        await assert.rejects(
          rpc("ks_submit_review", [order, guest, menu, 5, "Too early"]),
          /completed/,
        );
        await assert.rejects(
          rpc("ks_submit_review", [id, tableGuest, menu, 0, "Lovely food"]),
          /Choose 1 to 5 stars/,
        );
        await assert.rejects(
          rpc("ks_submit_review", [id, tableGuest, menu, 5, "  "]),
          /Choose 1 to 5 stars/,
        );
        await assert.rejects(
          rpc("ks_submit_review", [
            id,
            tableGuest,
            randomUUID(),
            5,
            "Not ordered",
          ]),
          /not in your order/,
        );
        const review = await rpc("ks_submit_review", [
          id,
          tableGuest,
          menu,
          5,
          "  Lovely food  ",
        ]);
        assert.equal(review.rating, 5);
        assert.equal(review.comment, "Lovely food");
        assert.equal(
          (await rpc("ks_customer_orders", [tableGuest]))[0].lines[0].review.id,
          review.id,
        );
        const restaurant = (await rpc("ks_catalog")).find(
          (entry) => entry.id === companyA,
        );
        assert.equal(restaurant.rating, 5);
        assert.equal(restaurant.reviews, 1);
        assert.equal(restaurant.reviewEntries[0].comment, "Lovely food");
        const reviewedItem = restaurant.menu.find((item) => item.id === menu);
        assert.equal(reviewedItem.rating, 5);
        assert.equal(reviewedItem.reviews, 1);
        assert.equal(reviewedItem.reviewEntries[0].comment, "Lovely food");
        await assert.rejects(
          rpc("ks_submit_review", [id, tableGuest, menu, 1, "Changed my mind"]),
          /already reviewed/,
        );
        const orderReview = await rpc("ks_submit_review", [
          id,
          tableGuest,
          null,
          4,
          "  Great meal overall  ",
        ]);
        assert.equal(orderReview.rating, 4);
        assert.equal(orderReview.comment, "Great meal overall");
        assert.equal(
          (await rpc("ks_customer_orders", [tableGuest]))[0].review.id,
          orderReview.id,
        );
        const restaurantAfterOrderReview = (await rpc("ks_catalog")).find(
          (entry) => entry.id === companyA,
        );
        assert.equal(restaurantAfterOrderReview.rating, 4.5);
        assert.equal(restaurantAfterOrderReview.reviews, 2);
        assert.equal(
          restaurantAfterOrderReview.reviewEntries[0].comment,
          "Great meal overall",
        );
        assert.equal(
          restaurantAfterOrderReview.reviewEntries[0].itemName,
          null,
        );
        assert.equal(
          restaurantAfterOrderReview.menu.find((item) => item.id === menu)
            .reviews,
          1,
        );
        await assert.rejects(
          rpc("ks_submit_review", [id, tableGuest, null, 3, "Duplicate order"]),
          /already reviewed this order/,
        );
        await assert.rejects(
          db.query("select * from public.order_reviews"),
          /permission denied/,
        );
        await assert.rejects(
          db.query(
            "insert into public.order_reviews(company_id,order_id,rating,comment) values($1,$2,5,'Bypass')",
            [companyA, id],
          ),
          /permission denied/,
        );
        await asUser(ownerA);
        await rpc("ks_update_table_visit", [table, visit, "clear"]);
        assert.equal((await floorTable()).status, "available");
        assert.equal((await floorTable()).pin, null);
        const nextVisit = randomUUID();
        await rpc("ks_update_table_visit", [table, nextVisit, "seat"]);
        await rpc("ks_update_table_visit", [table, visit, "clear"]);
        await rpc("ks_update_table_visit", [table, visit, "seat"]);
        assert.equal((await floorTable()).visitId, nextVisit);
        const nextPin = (await floorTable()).pin;
        assert.match(nextPin, /^[0-9]{4}$/);
        assert.notEqual(nextPin, pin);
        await asUser();
        const nextOrder = randomUUID();
        const nextGuest = "b".repeat(64);
        assert.equal(
          await rpc("ks_table_has_access", [visit, tableGuest]),
          false,
        );
        assert.equal(
          await rpc("ks_verify_table_pin", [table, visit, pin, tableGuest]),
          "closed",
        );
        assert.equal(
          await rpc("ks_verify_table_pin", [table, nextVisit, pin, nextGuest]),
          "incorrect",
        );
        assert.equal(
          await rpc("ks_verify_table_pin", [
            table,
            nextVisit,
            nextPin,
            nextGuest,
          ]),
          "granted",
        );
        await assert.rejects(
          rpc("ks_place_table_order", [nextOrder, tableGuest, payload, table]),
          /table visit has changed/,
        );
        await rpc("ks_place_table_order", [
          nextOrder,
          nextGuest,
          { ...payload, tableVisitId: nextVisit },
          table,
        ]);
        assert.deepEqual(
          (await rpc("ks_customer_orders", [nextGuest])).map(
            (entry) => entry.id,
          ),
          [nextOrder],
        );
        assert.deepEqual(
          (await rpc("ks_customer_orders", [tableGuest])).map(
            (entry) => entry.id,
          ),
          [id],
        );
        await asUser(ownerA);
        await rpc("ks_order_status", [nextOrder, "REJECTED"]);
        await rpc("ks_update_table_visit", [table, nextVisit, "clear"]);
        await rpc("ks_table_status", [table, false]);
        await asUser();
        assert.equal(await rpc("ks_public_table", [table]), null);
        await assert.rejects(
          rpc("ks_place_table_order", [
            randomUUID(),
            tableGuest,
            payload,
            table,
          ]),
          /table is unavailable/,
        );
      },
    );
    await t.test(
      "kitchen status persists, isolates tenants, and blocks new orders without losing existing orders",
      async () => {
        await asUser(ownerA);
        assert.equal((await rpc("ks_workspace")).company.kitchen_open, true);
        await assert.rejects(
          rpc("ks_set_kitchen_open", [null]),
          /Choose whether/,
        );
        await rpc("ks_confirm_receipt", [
          randomUUID(),
          receipt([
            {
              ingredient_id: ingredient,
              quantity: "1000",
              expiry_date: future,
            },
          ]),
        ]);
        const dish = await rpc("ks_save_menu", [
          {
            name: "Kitchen status test dish",
            category: "Main Course",
            priceCents: 500,
            available: true,
            remainingQuantity: 5,
            recipes: [{ ingredientId: ingredient, quantity: 1 }],
          },
        ]);
        const table = await rpc("ks_create_table", ["Kitchen test"]);
        const payload = {
          restaurantId: companyA,
          fulfilment: "pickup",
          address: "",
          tableNumber: "",
          lines: [{ itemId: dish, quantity: 1 }],
        };
        const key = "f".repeat(64);
        const saved = randomUUID();
        await asUser();
        await assert.rejects(
          rpc("ks_set_kitchen_open", [false]),
          /permission denied/,
        );
        await rpc("ks_place_order", [saved, key, payload]);
        await asUser(ownerB);
        await rpc("ks_set_kitchen_open", [false]);
        assert.equal((await rpc("ks_workspace")).company.kitchen_open, false);
        await asUser(ownerA);
        assert.equal((await rpc("ks_workspace")).company.kitchen_open, true);
        await assert.rejects(
          db.query(
            "update public.companies set kitchen_open=false where id=$1",
            [companyB],
          ),
          /permission denied/,
        );
        await rpc("ks_set_kitchen_open", [false]);
        await rpc("ks_set_kitchen_open", [false]);
        let workspace = await rpc("ks_workspace");
        assert.equal(workspace.company.kitchen_open, false);
        assert.equal(workspace.company.published, true);
        const before = workspace.menu.find(
          (item) => item.id === dish,
        ).remaining_quantity;
        assert.equal(before, 4);
        await rpc("ks_save_company", [
          { ...workspace.company, kitchen_open: true },
        ]);
        assert.equal((await rpc("ks_workspace")).company.kitchen_open, false);
        await asUser();
        const closed = (await rpc("ks_catalog")).find(
          (entry) => entry.id === companyA,
        );
        assert.equal(closed.available, false);
        assert.ok(closed.menu.some((item) => item.id === dish));
        assert.deepEqual(await rpc("ks_public_table", [table]), {
          restaurantId: companyA,
          label: "Kitchen test",
          visitId: null,
          pinRequired: true,
        });
        await assert.rejects(
          rpc("ks_place_order", [randomUUID(), key, payload]),
          /Kitchen closed/,
        );
        await assert.rejects(
          rpc("ks_place_table_order", [
            randomUUID(),
            key,
            {
              ...payload,
              fulfilment: "dine-in",
              tableNumber: "Kitchen test",
            },
            table,
          ]),
          /Kitchen closed/,
        );
        assert.equal(await rpc("ks_place_order", [saved, key, payload]), saved);
        assert.equal((await rpc("ks_customer_orders", [key])).length, 1);
        const outsider = await addUser("kitchen-outsider@example.test");
        await asUser(outsider);
        await assert.rejects(
          rpc("ks_set_kitchen_open", [true]),
          /access denied/,
        );
        await asUser(ownerA);
        workspace = await rpc("ks_workspace");
        assert.equal(
          workspace.menu.find((item) => item.id === dish).remaining_quantity,
          before,
        );
        await rpc("ks_order_status", [saved, "CONFIRMED"]);
        assert.equal(
          (await rpc("ks_workspace")).orders.find((o) => o.id === saved).status,
          "CONFIRMED",
        );
        await rpc("ks_set_kitchen_open", [true]);
        await asUser();
        const reopened = (await rpc("ks_catalog")).find(
          (entry) => entry.id === companyA,
        );
        assert.equal(reopened.available, true);
        assert.equal(
          reopened.menu.find((item) => item.id === dish).remainingQuantity,
          before,
        );
        await rpc("ks_place_order", [randomUUID(), key, payload]);
        assert.equal((await rpc("ks_customer_orders", [key])).length, 2);
        await asUser(ownerB);
        assert.equal((await rpc("ks_workspace")).company.kitchen_open, false);
      },
    );
    await t.test(
      "staff see only their dining tables and open orders older than recent history",
      async () => {
        await asUser(ownerB);
        const table = await rpc("ks_create_table", ["Window 1"]);
        await rpc("ks_table_status", [table, false]);
        const token = "e".repeat(64);
        await rpc("ks_invite_employee", [
          "table-staff@example.test",
          "Table Staff",
          "",
          token,
        ]);
        const employee = await addUser("table-staff@example.test", {
          signup_kind: "employee",
          invite_token: token,
        });
        const unpaid = randomUUID();
        const oldClosed = randomUUID();
        const open = randomUUID();
        await db.query(
          `insert into public.orders
            (id,company_id,fulfilment,table_number,status,subtotal_cents,service_cents,delivery_cents,request_payload,created_at)
          select gen_random_uuid(),$1::uuid,'dine-in','Patio 2','REJECTED',0,0,0,'{}'::jsonb,'2100-01-01'::timestamptz
            from generate_series(1,201)
          union all
          select seed.id,$1,'dine-in','Patio 2',seed.status,0,0,0,'{}','2000-01-01'
            from (values ($2::uuid,'COMPLETED'),($3::uuid,'REJECTED'),($4::uuid,'READY')) seed(id,status)`,
          [companyB, unpaid, oldClosed, open],
        );
        await asUser(employee);
        assert.equal(await rpc("ks_bootstrap"), companyB);
        const workspace = await rpc("ks_workspace");
        assert.deepEqual(workspace.tables, [
          { label: "Patio 2", active: true },
          { label: "Window 1", active: false },
        ]);
        assert.equal(workspace.orders.length, 202);
        assert.equal(
          workspace.orders.find((entry) => entry.id === unpaid)?.paymentStatus,
          "UNPAID",
        );
        assert.equal(
          workspace.orders.find((entry) => entry.id === open)?.status,
          "READY",
        );
        assert.ok(!workspace.orders.some((entry) => entry.id === oldClosed));
        await assert.rejects(rpc("ks_tables"), /access denied/);
        await assert.rejects(
          rpc("ks_create_table", ["Staff table", 4, null]),
          /access denied/,
        );
        const employeeFloor = await rpc("ks_dining_floor");
        assert.deepEqual(
          employeeFloor.map((entry) => entry.label),
          ["Patio 2"],
        );
        await assert.rejects(
          rpc("ks_update_table_details", [employeeFloor[0].id, 4, null]),
          /access denied/,
        );
        const employeeVisit = randomUUID();
        await rpc("ks_update_table_visit", [
          employeeFloor[0].id,
          employeeVisit,
          "seat",
        ]);
        await rpc("ks_update_table_visit", [
          employeeFloor[0].id,
          employeeVisit,
          "clear",
        ]);
        await asUser(ownerA);
        const otherWorkspace = await rpc("ks_workspace");
        assert.ok(
          !otherWorkspace.tables.some((entry) => entry.label === "Window 1"),
        );
        assert.ok(!otherWorkspace.orders.some((entry) => entry.id === unpaid));
      },
    );
    await t.test(
      "one table bill settles orders from multiple verified diners",
      async () => {
        await db.exec("reset role");
        await db.query(
          "update public.companies set published = true where id = $1",
          [companyA],
        );
        await asUser(ownerA);
        const table = await rpc("ks_create_table", ["Shared bill", 4, ""]);
        const visit = randomUUID();
        await rpc("ks_update_table_visit", [table, visit, "seat"]);
        const pin = (await rpc("ks_dining_floor")).find(
          (entry) => entry.id === table,
        ).pin;
        const firstGuest = "8".repeat(64),
          secondGuest = "9".repeat(64);
        const first = randomUUID(),
          second = randomUUID();
        await asUser();
        for (const guestKey of [firstGuest, secondGuest]) {
          assert.equal(
            await rpc("ks_verify_table_pin", [table, visit, pin, guestKey]),
            "granted",
          );
        }
        assert.equal(
          await rpc("ks_customer_dining_bill", [visit, guest]),
          null,
        );
        await db.exec("reset role");
        const payload = { tableCode: table, tableVisitId: visit };
        await db.query(
          `insert into public.orders(id,company_id,guest_key,fulfilment,table_number,status,subtotal_cents,service_cents,delivery_cents,request_payload)
          values ($1,$3,$4,'dine-in','Shared bill','COMPLETED',1000,50,0,$6),
                 ($2,$3,$5,'dine-in','Shared bill','READY',2000,100,0,$6)`,
          [first, second, companyA, firstGuest, secondGuest, payload],
        );
        await asUser();
        await assert.rejects(
          rpc("ks_start_dining_bill", [visit, firstGuest, "fpx"]),
          /until all orders are served/,
        );
        await asUser(ownerA);
        await assert.rejects(
          rpc("ks_confirm_dining_bill", [visit, 1050]),
          /no served bill/,
        );
        await rpc("ks_order_status", [second, "COMPLETED"]);
        await asUser();
        assert.equal(
          (await rpc("ks_customer_dining_bill", [visit, secondGuest]))
            .amountDueCents,
          3150,
        );
        const started = await rpc("ks_start_dining_bill", [
          visit,
          firstGuest,
          "fpx",
        ]);
        assert.equal(started.status, "paying");
        assert.equal(started.paymentDetails.accountNumber, "1098765432");
        assert.deepEqual(
          await rpc("ks_start_dining_bill", [visit, secondGuest, "counter"]),
          started,
        );
        await db.exec("reset role");
        await assert.rejects(
          db.query(
            `insert into public.orders(id,company_id,guest_key,fulfilment,table_number,subtotal_cents,service_cents,delivery_cents,request_payload)
          values ($1,$2,$3,'dine-in','Shared bill',500,25,0,$4)`,
            [randomUUID(), companyA, secondGuest, payload],
          ),
          /bill is being settled/,
        );
        await asUser(ownerB);
        await assert.rejects(
          rpc("ks_confirm_dining_bill", [visit, 3150]),
          /unavailable/,
        );
        await asUser(ownerA);
        await assert.rejects(
          rpc("ks_confirm_counter_payment", [first]),
          /whole table bill/,
        );
        await assert.rejects(
          rpc("ks_confirm_dining_bill", [visit, 1050]),
          /bill changed/,
        );
        const paidAt = await rpc("ks_confirm_dining_bill", [visit, 3150]);
        assert.deepEqual(
          await rpc("ks_confirm_dining_bill", [visit, 3150]),
          paidAt,
        );
        await asUser();
        assert.equal(
          (await rpc("ks_customer_dining_bill", [visit, secondGuest])).status,
          "paid",
        );
        assert.equal(
          (await rpc("ks_customer_orders", [firstGuest]))[0].paymentStatus,
          "PAID",
        );
        assert.equal(
          (await rpc("ks_customer_orders", [secondGuest]))[0].paymentStatus,
          "PAID",
        );
      },
    );
    await t.test(
      "suppliers stay fixed and missing expiry can be recorded for a delivery",
      async () => {
        await asUser(ownerA);
        const alternateSupplier = await rpc("ks_save_supplier", [
          { name: "Alternate supplier" },
        ]);
        const ingredientData = {
          name: "Undated stock",
          supplierId: supplier,
          unit: "kg",
          unitAmount: 1,
          currentStock: 4,
          minimumStock: 2,
        };
        const ingredientId = await rpc("ks_save_ingredient", [ingredientData]);
        const batchId = await scalar(
          "select id from public.ingredient_batches where ingredient_id=$1",
          [ingredientId],
        );
        await assert.rejects(
          rpc("ks_save_ingredient", [
            {
              ...ingredientData,
              id: ingredientId,
              supplierId: alternateSupplier,
            },
          ]),
          /supplier is fixed/,
        );
        await rpc("ks_save_ingredient", [
          { ...ingredientData, id: ingredientId, minimumStock: 3 },
        ]);

        const childId = randomUUID();
        const alreadyDatedId = randomUUID();
        await db.exec("reset role");
        await db.query(
          `insert into public.ingredient_batches(id, company_id, ingredient_id, source_batch_id, quantity, received_date, expiry_date)
        values ($1,$2,$3,$4,2,$5,null), ($6,$2,$3,$4,3,$5,$7)`,
          [
            childId,
            companyA,
            ingredientId,
            batchId,
            date,
            alreadyDatedId,
            earlier,
          ],
        );

        await asUser(ownerB);
        await assert.rejects(
          rpc("ks_record_batch_expiry", [batchId, future]),
          /batch not found/,
        );
        await asUser(ownerA);
        await assert.rejects(
          rpc("ks_record_batch_expiry", [batchId, "2000-01-01"]),
          /on or after receipt/,
        );
        await rpc("ks_record_batch_expiry", [childId, future]);
        await rpc("ks_record_batch_expiry", [childId, future]);
        await assert.rejects(
          rpc("ks_record_batch_expiry", [batchId, earlier]),
          /missing expiry date/,
        );
        const { rows } = await db.query(
          "select id, expiry_date::text as expiry_date, quantity::int as quantity from public.ingredient_batches where ingredient_id=$1",
          [ingredientId],
        );
        assert.deepEqual(
          new Map(rows.map(({ id, ...balance }) => [id, balance])),
          new Map([
            [batchId, { expiry_date: future, quantity: 4 }],
            [childId, { expiry_date: future, quantity: 2 }],
            [alreadyDatedId, { expiry_date: earlier, quantity: 3 }],
          ]),
        );
      },
    );
    await t.test(
      "expired disposals keep tenant-scoped waste history and retry once",
      async () => {
        const expiredBatch = randomUUID();
        const freshBatch = randomUUID();
        const expiredPreparedBatch = randomUUID();
        const requestId = randomUUID();
        await asUser(ownerA);
        const component = await rpc("ks_save_component", [
          {
            name: "Waste history test prep",
            recipes: [{ ingredientId: ingredient, quantity: 1 }],
          },
        ]);
        await db.exec("reset role");
        await db.query(
          `insert into public.ingredient_batches(id, company_id, ingredient_id, quantity, received_date, expiry_date, use_by)
        values ($1,$2,$3,5,$4::date-3,$4::date-1,null),
               ($5,$2,$3,7,$4::date,$4::date+3,null),
               ($6,$2,$7,3,$4::date,null,now()-interval '1 minute')`,
          [
            expiredBatch,
            companyA,
            ingredient,
            date,
            freshBatch,
            expiredPreparedBatch,
            component,
          ],
        );

        const dispose = (id, request = randomUUID()) =>
          rpc("ks_dispose_expired_batch", [id, request]);
        await asUser(ownerB);
        assert.equal(await dispose(expiredBatch), false);
        await asUser(ownerA);
        assert.equal(await dispose(freshBatch), false);
        assert.equal(await dispose(expiredBatch, requestId), true);
        assert.equal(await dispose(expiredBatch, requestId), true);
        assert.equal(await dispose(expiredPreparedBatch), true);
        assert.equal(await dispose(expiredBatch), false);

        const history = await db.query(
          "select * from public.ks_waste_history(1)",
        );
        const disposals = history.rows.filter((record) =>
          [expiredBatch, expiredPreparedBatch].includes(record.batch_id),
        );
        assert.equal(disposals.length, 2);
        for (const record of disposals) {
          assert.equal(record.reason, "Expired");
          assert.equal(record.recorded_by, "Owner A");
          assert.equal(
            Number(record.quantity),
            record.batch_id === expiredBatch ? 5 : 3,
          );
        }
        assert.equal(
          await scalar(
            "select quantity::int from public.ingredient_batches where id=$1",
            [freshBatch],
          ),
          7,
        );
        await db.exec("reset role");
        await db.query(
          `update public.stock_movements
           set created_at = ($3::date::timestamp at time zone 'Asia/Kuala_Lumpur')
             - case when batch_id = $2 then interval '1 minute' else interval '0' end
           where batch_id in ($1,$2)`,
          [expiredBatch, expiredPreparedBatch, date],
        );
        await asUser(ownerA);
        const searchWaste = (name, reason, from, to) =>
          db.query(
            "select batch_id from public.ks_search_waste_history(1,$1,$2,$3,$4)",
            [name, reason, from, to],
          );
        assert.deepEqual(
          (await searchWaste("hIsToRy TeSt", "EXPIRED", null, null)).rows,
          [{ batch_id: expiredPreparedBatch }],
        );
        assert.deepEqual(
          (await searchWaste("history test", "not recorded", null, null)).rows,
          [],
        );
        assert.deepEqual(
          (await searchWaste("history test", "Expired", date, date)).rows,
          [],
        );
        assert.ok(
          (await searchWaste(null, "Expired", date, date)).rows.some(
            (record) => record.batch_id === expiredBatch,
          ),
        );
        await asUser(ownerB);
        assert.equal(
          await scalar(
            "select count(*)::int from public.ks_waste_history(1) where batch_id=$1",
            [expiredBatch],
          ),
          0,
        );
        assert.deepEqual(
          (await searchWaste("history test", "Expired", null, null)).rows,
          [],
        );
        await asUser();
        await assert.rejects(
          db.query("select * from public.ks_waste_history(1)"),
          /permission denied/,
        );
      },
    );
    await t.test(
      "menu promo discounts use effective prices and AI suggestions stay owner-controlled",
      async () => {
        await asUser(ownerA);
        const promoIngredient = await rpc("ks_save_ingredient", [
          {
            name: "Promo test ingredient",
            supplierId: supplier,
            unit: "g",
            unitAmount: 1,
            currentStock: 0,
            minimumStock: 0,
          },
        ]);
        await db.exec("reset role");
        await db.query(
          `insert into public.ingredient_batches(company_id,ingredient_id,quantity,received_date,expiry_date)
           values ($1,$2,500,$3::date,$4::date)`,
          [companyA, promoIngredient, date, future],
        );
        await asUser(ownerA);
        await rpc("ks_set_kitchen_open", [true]);
        const promoDish = await rpc("ks_save_menu", [
          {
            name: "Promo dish",
            category: "Main Course",
            priceCents: 1001,
            discountPercent: 20,
            available: true,
            recipes: [{ ingredientId: promoIngredient, quantity: 1 }],
          },
        ]);
        const dishInput = {
          id: promoDish,
          name: "Promo dish",
          category: "Main Course",
          priceCents: 1001,
          available: true,
          recipes: [{ ingredientId: promoIngredient, quantity: 1 }],
        };
        let workspace = await rpc("ks_workspace");
        let savedDish = workspace.menu.find((item) => item.id === promoDish);
        assert.equal(savedDish.price_cents, 1001);
        assert.equal(savedDish.discount_percent, 20);
        assert.equal(savedDish.suggested_discount_percent, null);
        let catalog = (await rpc("ks_catalog")).find(
          (entry) => entry.id === companyA,
        );
        let catalogDish = catalog.menu.find((item) => item.id === promoDish);
        assert.equal(catalogDish.priceCents, 801);
        assert.equal(catalogDish.originalPriceCents, 1001);
        assert.equal(catalogDish.discountPercent, 20);
        await assert.rejects(
          rpc("ks_save_menu", [{ ...dishInput, discountPercent: 91 }]),
          /Promo discount/,
        );

        const promoToken =
          randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
        await rpc("ks_invite_employee", [
          "promo-employee@example.test",
          "Promo Employee",
          "",
          promoToken,
        ]);
        const promoEmployee = await addUser("promo-employee@example.test", {
          signup_kind: "employee",
          invite_token: promoToken,
          role: "owner",
        });
        await asUser(promoEmployee);
        assert.equal(await rpc("ks_bootstrap"), companyA);
        assert.equal((await rpc("ks_workspace")).role, "employee");
        await assert.rejects(
          rpc("ks_save_menu", [{ ...dishInput, discountPercent: 50 }]),
          /access denied/,
        );
        await assert.rejects(
          rpc("ks_suggest_menu_discount", [promoDish, 91]),
          /Suggested discount/,
        );
        await assert.rejects(
          rpc("ks_suggest_menu_discount", [randomUUID(), 25]),
          /Menu item not found/,
        );
        await rpc("ks_suggest_menu_discount", [promoDish, 35]);
        savedDish = (await rpc("ks_workspace")).menu.find(
          (item) => item.id === promoDish,
        );
        assert.equal(savedDish.discount_percent, 20);
        assert.equal(savedDish.suggested_discount_percent, 35);
        assert.equal(savedDish.suggested_discount_by, promoEmployee);
        assert.ok(savedDish.suggested_discount_at);
        catalogDish = (await rpc("ks_catalog"))
          .find((entry) => entry.id === companyA)
          .menu.find((item) => item.id === promoDish);
        assert.equal(catalogDish.priceCents, 801);

        await asUser(ownerA);
        await rpc("ks_save_menu", [{ ...dishInput, discountPercent: 20 }]);
        savedDish = (await rpc("ks_workspace")).menu.find(
          (item) => item.id === promoDish,
        );
        assert.equal(savedDish.discount_percent, 20);
        assert.equal(savedDish.suggested_discount_percent, null);
        assert.equal(savedDish.suggested_discount_at, null);
        assert.equal(savedDish.suggested_discount_by, null);

        const promoGuest =
          randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
        const promoOrder = randomUUID();
        await asUser();
        await rpc("ks_place_order", [
          promoOrder,
          promoGuest,
          {
            restaurantId: companyA,
            fulfilment: "pickup",
            address: "",
            tableNumber: "",
            lines: [{ itemId: promoDish, quantity: 2, priceCents: 1 }],
            subtotalCents: 1,
          },
        ]);
        const placedOrder = (
          await rpc("ks_customer_orders", [promoGuest])
        ).find((order) => order.id === promoOrder);
        assert.equal(placedOrder.subtotalCents, 1602);
        assert.equal(placedOrder.serviceCents, 80);
        assert.equal(placedOrder.totalCents, 1682);
        assert.equal(placedOrder.discountCents, 400);
        assert.equal(placedOrder.lines[0].priceCents, 801);
        assert.equal(placedOrder.lines[0].originalPriceCents, 1001);
        assert.equal(placedOrder.lines[0].discountPercent, 20);
        assert.equal(placedOrder.lines[0].discountCents, 400);

        await asUser(ownerA);
        for (const status of ["CONFIRMED", "PREPARING", "READY", "COMPLETED"])
          await rpc("ks_order_status", [promoOrder, status]);
        const promoInvoice = await rpc("ks_order_invoice", [
          promoOrder,
          null,
          true,
        ]);
        assert.equal(promoInvoice.subtotalCents, 1602);
        assert.equal(promoInvoice.serviceCents, 80);
        assert.equal(promoInvoice.totalCents, 1682);
        assert.equal(promoInvoice.discountCents, 400);
        assert.equal(promoInvoice.lines[0].priceCents, 801);
        assert.equal(promoInvoice.lines[0].originalPriceCents, 1001);
        assert.equal(promoInvoice.lines[0].discountPercent, 20);
        assert.equal(promoInvoice.lines[0].discountCents, 400);

        await rpc("ks_save_menu", [{ ...dishInput, discountPercent: 50 }]);
        await asUser();
        catalog = (await rpc("ks_catalog")).find(
          (entry) => entry.id === companyA,
        );
        catalogDish = catalog.menu.find((item) => item.id === promoDish);
        assert.equal(catalogDish.priceCents, 501);
        assert.equal(catalogDish.originalPriceCents, 1001);
        assert.equal(catalogDish.discountPercent, 50);
        const unchangedOrder = (
          await rpc("ks_customer_orders", [promoGuest])
        ).find((order) => order.id === promoOrder);
        assert.equal(unchangedOrder.subtotalCents, 1602);
        assert.equal(unchangedOrder.discountCents, 400);
        assert.equal(unchangedOrder.lines[0].priceCents, 801);
        assert.equal(unchangedOrder.lines[0].originalPriceCents, 1001);
        assert.equal(unchangedOrder.lines[0].discountPercent, 20);
        assert.equal(unchangedOrder.lines[0].discountCents, 400);
        assert.equal(unchangedOrder.totalCents, 1682);

        await asUser(ownerA);
        const unchangedInvoice = await rpc("ks_order_invoice", [
          promoOrder,
          null,
          true,
        ]);
        assert.equal(unchangedInvoice.subtotalCents, 1602);
        assert.equal(unchangedInvoice.discountCents, 400);
        assert.equal(unchangedInvoice.lines[0].priceCents, 801);
        assert.equal(unchangedInvoice.lines[0].originalPriceCents, 1001);
        assert.equal(unchangedInvoice.lines[0].discountPercent, 20);
        assert.equal(unchangedInvoice.lines[0].discountCents, 400);

        await rpc("ks_save_menu", [{ ...dishInput, discountPercent: 0 }]);
        await asUser();
        const regularGuest =
          randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
        const regularOrder = randomUUID();
        const verifiedCustomer = randomUUID();
        await db.exec("reset role");
        await db.query(
          "insert into auth.users(id,phone,phone_confirmed_at) values($1,'60123456789',now())",
          [verifiedCustomer],
        );
        await asUser(verifiedCustomer);
        await rpc("ks_place_order", [
          regularOrder,
          regularGuest,
          {
            restaurantId: companyA,
            fulfilment: "pickup",
            address: "",
            tableNumber: "",
            lines: [{ itemId: promoDish, quantity: 1, priceCents: 1 }],
            subtotalCents: 1,
          },
        ]);
        const regularPlacedOrder = (
          await rpc("ks_customer_orders", [regularGuest])
        ).find((order) => order.id === regularOrder);
        assert.equal(regularPlacedOrder.subtotalCents, 1001);
        const otherDevice = "e".repeat(64);
        assert.ok(
          (await rpc("ks_customer_orders", [otherDevice])).some(
            (row) => row.id === regularOrder,
          ),
        );
        for (const stranger of [ownerB, null]) {
          await asUser(stranger);
          assert.ok(
            !(await rpc("ks_customer_orders", [otherDevice])).some(
              (row) => row.id === regularOrder,
            ),
          );
        }
        await asUser(verifiedCustomer);
        assert.equal(regularPlacedOrder.discountCents, 0);
        assert.equal(regularPlacedOrder.lines[0].priceCents, 1001);
        assert.equal(regularPlacedOrder.lines[0].originalPriceCents, 1001);
        assert.equal(regularPlacedOrder.lines[0].discountPercent, 0);
        assert.equal(regularPlacedOrder.lines[0].discountCents, 0);
        await asUser(ownerA);
        for (const status of ["CONFIRMED", "PREPARING", "READY", "COMPLETED"])
          await rpc("ks_order_status", [regularOrder, status]);
        const regularInvoice = await rpc("ks_order_invoice", [
          regularOrder,
          null,
          true,
        ]);
        assert.equal(regularInvoice.subtotalCents, 1001);
        assert.equal(regularInvoice.discountCents, 0);
        assert.equal(regularInvoice.lines[0].priceCents, 1001);
        assert.equal(regularInvoice.lines[0].originalPriceCents, 1001);
        assert.equal(regularInvoice.lines[0].discountPercent, 0);
        assert.equal(regularInvoice.lines[0].discountCents, 0);

        await rpc("ks_employee_status", [promoEmployee, false]);
      },
    );

    await t.test(
      "promo serving limits cap the promo price and return quota when cancelled",
      async () => {
        await asUser(ownerA);
        const quotaIngredient = await rpc("ks_save_ingredient", [
          {
            name: "Promo quota ingredient",
            supplierId: supplier,
            unit: "g",
            unitAmount: 1,
            currentStock: 0,
            minimumStock: 0,
          },
        ]);
        await db.exec("reset role");
        await db.query(
          `insert into public.ingredient_batches(company_id,ingredient_id,quantity,received_date,expiry_date)
           values ($1,$2,5000,$3::date,$4::date)`,
          [companyA, quotaIngredient, date, future],
        );
        await asUser(ownerA);
        await rpc("ks_set_kitchen_open", [true]);
        const quotaDish = await rpc("ks_save_menu", [
          {
            name: "Quota dish",
            category: "Main Course",
            priceCents: 1001,
            discountPercent: 20,
            promoServings: 2,
            available: true,
            recipes: [{ ingredientId: quotaIngredient, quantity: 1 }],
          },
        ]);
        const quotaInput = {
          id: quotaDish,
          name: "Quota dish",
          category: "Main Course",
          priceCents: 1001,
          available: true,
          recipes: [{ ingredientId: quotaIngredient, quantity: 1 }],
        };
        let quotaDishRow = (await rpc("ks_workspace")).menu.find(
          (item) => item.id === quotaDish,
        );
        assert.equal(quotaDishRow.promo_servings_limit, 2);
        assert.equal(quotaDishRow.promo_servings_used, 0);
        let quotaCatalog = (await rpc("ks_catalog"))
          .find((entry) => entry.id === companyA)
          .menu.find((item) => item.id === quotaDish);
        assert.equal(quotaCatalog.promoServingsLeft, 2);

        const quotaGuest =
          randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
        const quotaOrder = randomUUID();
        await asUser();
        await rpc("ks_place_order", [
          quotaOrder,
          quotaGuest,
          {
            restaurantId: companyA,
            fulfilment: "pickup",
            address: "",
            tableNumber: "",
            lines: [{ itemId: quotaDish, quantity: 5 }],
          },
        ]);
        const quotaPlaced = (
          await rpc("ks_customer_orders", [quotaGuest])
        ).find((order) => order.id === quotaOrder);
        assert.equal(quotaPlaced.subtotalCents, 2 * 801 + 3 * 1001);
        assert.equal(quotaPlaced.discountCents, 2 * 200);
        assert.equal(quotaPlaced.lines.length, 2);
        assert.equal(quotaPlaced.lines[0].quantity, 2);
        assert.equal(quotaPlaced.lines[0].priceCents, 801);
        assert.equal(quotaPlaced.lines[1].quantity, 3);
        assert.equal(quotaPlaced.lines[1].priceCents, 1001);
        quotaCatalog = (await rpc("ks_catalog"))
          .find((entry) => entry.id === companyA)
          .menu.find((item) => item.id === quotaDish);
        assert.equal(quotaCatalog.promoServingsLeft, 0);

        const secondGuest =
          randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
        const secondOrder = randomUUID();
        await rpc("ks_place_order", [
          secondOrder,
          secondGuest,
          {
            restaurantId: companyA,
            fulfilment: "pickup",
            address: "",
            tableNumber: "",
            lines: [{ itemId: quotaDish, quantity: 1 }],
          },
        ]);
        const secondPlaced = (
          await rpc("ks_customer_orders", [secondGuest])
        ).find((order) => order.id === secondOrder);
        assert.equal(secondPlaced.subtotalCents, 1001);
        assert.equal(secondPlaced.discountCents, 0);
        assert.equal(secondPlaced.lines.length, 1);
        assert.equal(secondPlaced.lines[0].priceCents, 1001);

        await asUser(ownerA);
        await rpc("ks_order_status", [quotaOrder, "CANCELLED"]);
        quotaDishRow = (await rpc("ks_workspace")).menu.find(
          (item) => item.id === quotaDish,
        );
        assert.equal(quotaDishRow.promo_servings_used, 0);
        quotaCatalog = (await rpc("ks_catalog"))
          .find((entry) => entry.id === companyA)
          .menu.find((item) => item.id === quotaDish);
        assert.equal(quotaCatalog.promoServingsLeft, 2);

        const reuseGuest =
          randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
        const reuseOrder = randomUUID();
        await asUser();
        await rpc("ks_place_order", [
          reuseOrder,
          reuseGuest,
          {
            restaurantId: companyA,
            fulfilment: "pickup",
            address: "",
            tableNumber: "",
            lines: [{ itemId: quotaDish, quantity: 5 }],
          },
        ]);
        await asUser(ownerA);
        quotaDishRow = (await rpc("ks_workspace")).menu.find(
          (item) => item.id === quotaDish,
        );
        assert.equal(quotaDishRow.promo_servings_used, 2);
        await rpc("ks_save_menu", [
          { ...quotaInput, discountPercent: 20, promoServings: 5 },
        ]);
        quotaDishRow = (await rpc("ks_workspace")).menu.find(
          (item) => item.id === quotaDish,
        );
        assert.equal(quotaDishRow.promo_servings_limit, 5);
        assert.equal(quotaDishRow.promo_servings_used, 2);
        quotaCatalog = (await rpc("ks_catalog"))
          .find((entry) => entry.id === companyA)
          .menu.find((item) => item.id === quotaDish);
        assert.equal(quotaCatalog.promoServingsLeft, 3);

        await rpc("ks_save_menu", [
          { ...quotaInput, discountPercent: 10, promoServings: 5 },
        ]);
        quotaDishRow = (await rpc("ks_workspace")).menu.find(
          (item) => item.id === quotaDish,
        );
        assert.equal(quotaDishRow.promo_servings_used, 0);
        quotaCatalog = (await rpc("ks_catalog"))
          .find((entry) => entry.id === companyA)
          .menu.find((item) => item.id === quotaDish);
        assert.equal(quotaCatalog.promoServingsLeft, 5);

        await rpc("ks_save_menu", [
          { ...quotaInput, discountPercent: 0, promoServings: 5 },
        ]);
        quotaDishRow = (await rpc("ks_workspace")).menu.find(
          (item) => item.id === quotaDish,
        );
        assert.equal(quotaDishRow.promo_servings_limit, null);
        await assert.rejects(
          rpc("ks_save_menu", [
            { ...quotaInput, discountPercent: 20, promoServings: 0 },
          ]),
          /Promo serving limit/,
        );

        await asUser();
        const suggestionTarget = randomUUID();
        await assert.rejects(
          rpc("ks_suggest_menu_discount", [suggestionTarget, 20, 3]),
          /permission denied/,
        );
        await asUser(ownerA);
        await rpc("ks_suggest_menu_discount", [quotaDish, 25, 4]);
        quotaDishRow = (await rpc("ks_workspace")).menu.find(
          (item) => item.id === quotaDish,
        );
        assert.equal(quotaDishRow.suggested_discount_percent, 25);
        assert.equal(quotaDishRow.suggested_promo_servings, 4);
        await rpc("ks_save_menu", [{ ...quotaInput, discountPercent: 20 }]);
        quotaDishRow = (await rpc("ks_workspace")).menu.find(
          (item) => item.id === quotaDish,
        );
        assert.equal(quotaDishRow.suggested_promo_servings, null);
      },
    );
    await t.test(
      "batch promos replace safely, reserve the chosen batch and preserve mixed tickets",
      async () => {
        await asUser(ownerA);
        const chicken = await rpc("ks_save_ingredient", [
          {
            name: "Batch promo chicken",
            supplierId: supplier,
            unit: "pcs",
            unitAmount: 1,
            currentStock: 0,
            minimumStock: 0,
          },
        ]);
        const [first, second, third] = [
          randomUUID(),
          randomUUID(),
          randomUUID(),
        ];
        await db.exec("reset role");
        await db.query(
          `insert into public.ingredient_batches(company_id,ingredient_id,id,quantity,received_date,expiry_date)
        values ($1,$2,$3,10,$6::date,$6::date),($1,$2,$4,10,$6::date,$7::date),($1,$2,$5,10,$6::date,$7::date+1)`,
          [companyA, chicken, first, second, third, date, future],
        );
        await asUser(ownerA);
        const dish = {
          name: "Batch promo test",
          category: "Main Course",
          priceCents: 1000,
          available: true,
          remainingQuantity: null,
          recipes: [{ ingredientId: chicken, quantity: 1 }],
        };
        const id = await rpc("ks_save_menu", [dish]);
        const item = async () =>
          (await rpc("ks_workspace")).menu.find((m) => m.id === id);
        const suggest = (batch, qty, at = null) =>
          rpc("ks_suggest_menu_discount", [id, 30, qty, batch, at]);
        const activate = (qty, at, active = null) =>
          rpc("ks_save_menu", [
            {
              ...dish,
              id,
              discountPercent: 30,
              promoServings: qty,
              applyBatchSuggestion: true,
              expectedSuggestionAt: at,
              expectedActiveBatchId: active,
            },
          ]);
        const a = await suggest(first, 2);
        await assert.rejects(suggest(second, 10), /changed/);
        const b = await suggest(second, 10, a.at);
        await assert.rejects(suggest(third, 1, a.at), /changed/);
        await assert.rejects(activate(2, a.at), /changed/);
        assert.equal((await item()).suggested_batch.batchId, second);
        await activate(10, b.at);
        assert.equal((await item()).promo_batch.batchId, second);
        const makeOrder = async (quantity) => {
          await asUser();
          const orderId = randomUUID();
          await rpc("ks_place_order", [
            orderId,
            randomUUID().replaceAll("-", "").repeat(2),
            {
              restaurantId: companyA,
              fulfilment: "pickup",
              address: "",
              tableNumber: "",
              lines: [{ itemId: id, quantity }],
            },
          ]);
          await asUser(ownerA);
          return orderId;
        };
        await asUser();
        await assert.rejects(
          rpc("ks_place_order", [
            randomUUID(),
            randomUUID().replaceAll("-", "").repeat(2),
            {
              restaurantId: companyA,
              fulfilment: "pickup",
              address: "",
              tableNumber: "",
              lines: [{ itemId: id, quantity: 1, quotedCents: 1000 }],
            },
          ]),
          /price changed/,
        );
        await asUser(ownerA);
        assert.equal((await item()).promo_servings_used, 0);
        const ticket = await makeOrder(12);
        const pending = (await rpc("ks_workspace")).orders.find(
          (o) => o.id === ticket,
        );
        assert.equal(pending.promoBatches[0].batchId, second);
        assert.equal(pending.promoBatches[0].quantity, 10);
        assert.equal(pending.promoBatches[0].servings, 10);
        assert.equal((await item()).batch_promo_left, 0);
        await db.exec("reset role");
        await assert.rejects(
          db.query(
            "update public.ingredient_batches set quantity=quantity-1 where id=$1",
            [second],
          ),
          /reserved/,
        );
        await asUser(ownerA);
        const c = await suggest(third, 3);
        assert.equal((await item()).promo_batch_id, second);
        await activate(3, c.at, second);
        const another = await makeOrder(1);
        await rpc("ks_order_status", [ticket, "CONFIRMED"]);
        const balance = async (bid) =>
          Number(
            await scalar(
              "select quantity from public.ingredient_batches where id=$1",
              [bid],
            ),
          );
        assert.equal(await balance(first), 8);
        assert.equal(await balance(second), 0);
        assert.equal(await balance(third), 10);
        await rpc("ks_order_status", [ticket, "CANCELLED"]);
        assert.equal(await balance(first), 10);
        assert.equal(await balance(second), 10);
        assert.equal((await item()).promo_servings_used, 1);
        await rpc("ks_order_status", [another, "REJECTED"]);
        assert.equal((await item()).promo_servings_used, 0);
        const pendingId = await makeOrder(1);
        await db.exec("reset role");
        await db.query(
          "update public.ingredient_batches set received_date=$1::date-5,expiry_date=$1::date-1 where id=$2",
          [date, third],
        );
        await asUser(ownerA);
        assert.equal((await item()).batch_promo_left, 0);
        const catalog = (await rpc("ks_catalog"))
          .find((c) => c.id === companyA)
          .menu.find((m) => m.id === id);
        assert.equal(catalog.discountPercent, 0);
        assert.equal(catalog.priceCents, 1000);
        await assert.rejects(
          rpc("ks_order_status", [pendingId, "CONFIRMED"]),
          /expired or insufficient/,
        );
        assert.equal(await balance(first), 10);
        await rpc("ks_order_status", [pendingId, "REJECTED"]);
        const regular = await makeOrder(1);
        const plain = (await rpc("ks_workspace")).orders.find(
          (o) => o.id === regular,
        );
        assert.equal(plain.promoBatches, null);
        assert.equal(plain.lines[0].priceCents, 1000);
        await rpc("ks_order_status", [regular, "REJECTED"]);
        await assert.rejects(suggest(third, 1), /unavailable/);
        await assert.rejects(suggest(randomUUID(), 1), /unavailable/);
      },
    );
  },
);
