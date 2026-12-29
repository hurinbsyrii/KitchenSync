import { test, expect } from "@playwright/test";
import {
  orderSchema,
  ingredientSchema,
  menuSchema,
  registerSchema,
  forgotPasswordSchema,
  changePasswordSchema,
  resetPasswordSchema,
  splitPreparationSchema,
  employeeCreationSchema,
  kitchenStatusSchema,
  traceOrderActionSchema,
} from "../src/lib/backend/validation";
import { createEmployee } from "../src/lib/backend/create-employee";
import {
  requestPasswordReset,
  verifyPasswordRecovery,
} from "../src/lib/backend/forgot-password";
import { buildSplitPartDrafts } from "../src/lib/preparation-split";
import {
  convertRecipeQuantityToStock,
  convertStockQuantityToRecipe,
  recipeUnitOptions,
} from "../src/lib/recipe-units";
import { createCustomerVisitClient } from "../src/lib/backend/customer-visit";
import { isVisitToken } from "../src/lib/customer-visit";
import {
  calculateMenuPricing,
  evaluateMenuPrice,
  menuEffectivePriceCents,
  normalizeMenuDiscountPercent,
} from "../src/lib/menu-pricing";
import type { Workspace } from "../src/lib/backend/types";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const id = "11111111-1111-4111-8111-111111111111";
const item = "22222222-2222-4222-8222-222222222222";

test("trace actions validate request IDs, item snapshots, and distinct milestones", () => {
  const portion = {
    requestId: id,
    orderId: item,
    action: "complete_portion",
    itemId: id,
    expectedCompleted: 0,
  };
  expect(traceOrderActionSchema.safeParse(portion).success).toBe(true);
  for (const expectedCompleted of [-1, 0.5, 100, null, "0"])
    expect(
      traceOrderActionSchema.safeParse({ ...portion, expectedCompleted })
        .success,
    ).toBe(false);
  expect(
    traceOrderActionSchema.safeParse({ ...portion, requestId: "bad" }).success,
  ).toBe(false);
  expect(
    traceOrderActionSchema.safeParse({ ...portion, itemId: undefined }).success,
  ).toBe(false);
  for (const action of ["complete_order", "ready"]) {
    expect(
      traceOrderActionSchema.safeParse({ requestId: id, orderId: item, action })
        .success,
    ).toBe(true);
    expect(
      traceOrderActionSchema.safeParse({ ...portion, action }).success,
    ).toBe(false);
  }
  expect(
    traceOrderActionSchema.safeParse({ ...portion, companyId: id }).success,
  ).toBe(false);
});

test("customer visits require random opaque tokens, not phone numbers", () => {
  expect(isVisitToken("a".repeat(64))).toBe(true);
  for (const value of ["0123456789", "a".repeat(63), "g".repeat(64), "", null])
    expect(isVisitToken(value)).toBe(false);
});

test("customer history RPCs run without the workspace identity", async () => {
  const calls: { authorization: string | null; body: unknown }[] = [];
  const client = createCustomerVisitClient(
    "http://localhost:54321",
    "publishable-test-key",
    async (input, init) => {
      expect(String(input)).toContain("/rest/v1/rpc/ks_customer_orders");
      calls.push({
        authorization: new Headers(init?.headers).get("authorization"),
        body: JSON.parse(String(init?.body)),
      });
      return new Response("[]", {
        headers: { "content-type": "application/json" },
      });
    },
  );
  const { data, error } = await client.rpc("ks_customer_orders", {
    p_guest_key: "b".repeat(64),
  });
  expect(error).toBeNull();
  expect(data).toEqual([]);
  expect(calls).toEqual([
    {
      authorization: "Bearer publishable-test-key",
      body: { p_guest_key: "b".repeat(64) },
    },
  ]);
  expect((await client.auth.getSession()).data.session).toBeNull();
});
test("kitchen availability requires an explicit boolean", () => {
  expect(kitchenStatusSchema.parse({ open: false })).toEqual({ open: false });
  expect(kitchenStatusSchema.parse({ open: true })).toEqual({ open: true });
  for (const open of [undefined, null, "false", "true", 0, 1])
    expect(kitchenStatusSchema.safeParse({ open }).success).toBe(false);
});
test("checkout discards client prices and rejects invalid quantities", () => {
  const input = {
    id,
    restaurantId: id,
    fulfilment: "pickup",
    address: "",
    tableNumber: "",
    totalCents: 1,
    lines: [{ itemId: item, quantity: 2, priceCents: 1 }],
  };
  const parsed = orderSchema.parse(input);
  expect(parsed).not.toHaveProperty("totalCents");
  expect(parsed.lines[0]).not.toHaveProperty("priceCents");
  for (const quantity of [0, -1, 1.5, 100, Infinity])
    expect(
      orderSchema.safeParse({ ...input, lines: [{ itemId: item, quantity }] })
        .success,
    ).toBe(false);
});
test("checkout requires fulfilment details and unique items", () => {
  const input = {
    id,
    restaurantId: id,
    fulfilment: "pickup",
    address: "",
    tableNumber: "",
    lines: [{ itemId: item, quantity: 1 }],
  };
  expect(
    orderSchema.safeParse({ ...input, fulfilment: "delivery" }).success,
  ).toBe(false);
  expect(
    orderSchema.safeParse({ ...input, fulfilment: "dine-in" }).success,
  ).toBe(false);
  expect(
    orderSchema.safeParse({ ...input, lines: [...input.lines, ...input.lines] })
      .success,
  ).toBe(false);
});
test("stock and recipes reject invalid measurements", () => {
  const input = {
    name: "Flour",
    supplierId: id,
    unit: "g",
    unitAmount: 1,
    minimumStock: 1,
    currentStock: 1,
  };
  expect(ingredientSchema.safeParse(input).success).toBe(true);
  expect(ingredientSchema.safeParse({ ...input, unit: "l" }).success).toBe(
    true,
  );
  expect(
    ingredientSchema.safeParse({ ...input, unit: "part (drumstick)" }).success,
  ).toBe(true);
  expect(ingredientSchema.safeParse({ ...input, unit: "part" }).success).toBe(
    false,
  );
  expect(ingredientSchema.safeParse({ ...input, unit: "l" }).success).toBe(
    true,
  );
  expect(
    ingredientSchema.safeParse({ ...input, unit: "part (drumstick)" }).success,
  ).toBe(true);
  expect(ingredientSchema.safeParse({ ...input, unit: "part" }).success).toBe(
    false,
  );
  for (const currentStock of [-1, NaN, Infinity])
    expect(ingredientSchema.safeParse({ ...input, currentStock }).success).toBe(
      false,
    );
  expect(
    menuSchema.safeParse({
      name: "Bread",
      description: "",
      category: "Main Course",
      priceCents: 100,
      available: true,
      recipes: [],
    }).success,
  ).toBe(false);
  const promoDish = {
    name: "Bread",
    description: "",
    category: "Main Course",
    priceCents: 1001,
    available: true,
    remainingQuantity: null,
    recipes: [{ ingredientId: id, quantity: 1 }],
  };
  for (const discountPercent of [0, 35, 90])
    expect(
      menuSchema.safeParse({ ...promoDish, discountPercent }).success,
    ).toBe(true);
  for (const discountPercent of [-1, 1.5, 91, "20"])
    expect(
      menuSchema.safeParse({ ...promoDish, discountPercent }).success,
    ).toBe(false);
  expect(menuEffectivePriceCents(1000, 0)).toBe(1000);
  expect(menuEffectivePriceCents(1001, 20)).toBe(801);
  expect(menuEffectivePriceCents(1001, 50)).toBe(501);
  expect(menuEffectivePriceCents(1000, 90)).toBe(100);
  expect(normalizeMenuDiscountPercent(120)).toBe(90);
  expect(normalizeMenuDiscountPercent(-5)).toBe(0);
});
test("owner registration requires consent and complete business identity", () => {
  const input = {
    companyName: "Kitchen",
    registrationNumber: "TEST-1",
    ownerName: "Owner",
    email: "owner@example.test",
    password: "example-password",
    terms: true,
  };
  expect(registerSchema.safeParse(input).success).toBe(true);
  expect(registerSchema.safeParse({ ...input, terms: false }).success).toBe(
    false,
  );
  expect(registerSchema.safeParse({ ...input, companyName: " " }).success).toBe(
    false,
  );
});

test("employee creation validates the temporary password", () => {
  const employee = {
    fullName: "Employee",
    email: "employee@example.test",
    phone: "0123456789",
    password: "secret123",
  };
  expect(employeeCreationSchema.safeParse(employee).success).toBe(true);
  expect(
    employeeCreationSchema.safeParse({ ...employee, password: "short" })
      .success,
  ).toBe(false);
  expect(
    employeeCreationSchema.safeParse({ ...employee, email: "invalid" }).success,
  ).toBe(false);
});

test("employee signup uses a separate session and links the invitation", async () => {
  const calls: string[] = [];
  let token = "";
  const owner = {
    rpc: async (name: string, args: { p_token: string }) => {
      calls.push(`owner:${name}`);
      token = args.p_token;
      return { error: null };
    },
  } as unknown as SupabaseClient;
  const employee = {
    auth: {
      signUp: async (input: {
        options: { data: { invite_token: string } };
      }) => {
        calls.push("employee:signUp");
        expect(input.options.data.invite_token).toBe(token);
        return { data: { session: {} }, error: null };
      },
    },
    rpc: async (name: string) => {
      calls.push(`employee:${name}`);
      return { data: "company-id", error: null };
    },
  } as unknown as SupabaseClient;
  const result = await createEmployee(
    owner,
    employee,
    {
      fullName: "Employee",
      email: "employee@example.test",
      phone: "1234567",
      password: "secret123",
    },
    "http://localhost:3000/auth/callback",
  );
  expect(result.status).toBe("created");
  expect(token).toMatch(/^[0-9a-f]{64}$/);
  expect(calls).toEqual([
    "owner:ks_invite_employee",
    "employee:signUp",
    "employee:ks_bootstrap",
  ]);
});

test("employee signup reports confirmation and incomplete membership honestly", async () => {
  const owner = {
    rpc: async () => ({ error: null }),
  } as unknown as SupabaseClient;
  const details = {
    fullName: "Employee",
    email: "employee@example.test",
    phone: "1234567",
    password: "secret123",
  };
  const noSession = {
    auth: { signUp: async () => ({ data: { session: null }, error: null }) },
  } as unknown as SupabaseClient;
  expect(
    (
      await createEmployee(
        owner,
        noSession,
        details,
        "http://localhost:3000/auth/callback",
      )
    ).status,
  ).toBe("pending_confirmation");
  const failedLink = {
    auth: { signUp: async () => ({ data: { session: {} }, error: null }) },
    rpc: async () => ({ data: null, error: new Error("Unavailable") }),
  } as unknown as SupabaseClient;
  expect(
    (
      await createEmployee(
        owner,
        failedLink,
        details,
        "http://localhost:3000/auth/callback",
      )
    ).status,
  ).toBe("pending_membership");
});

test("the isolated Supabase client sends the employee token for membership setup", async () => {
  const owner = {
    rpc: async () => ({ error: null }),
  } as unknown as SupabaseClient;
  let membershipAuthorization = "";
  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("/auth/v1/signup")) {
      return new Response(
        JSON.stringify({
          access_token: "employee-token",
          refresh_token: "employee-refresh-token",
          token_type: "bearer",
          expires_in: 3600,
          user: {
            id,
            aud: "authenticated",
            role: "authenticated",
            email: "employee@example.test",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/rest/v1/rpc/ks_bootstrap")) {
      membershipAuthorization =
        new Headers(init?.headers).get("authorization") ?? "";
      return new Response(JSON.stringify(id), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    throw new Error(`Unexpected mock endpoint: ${url}`);
  };
  const employee = createClient(
    "http://localhost:54321",
    "publishable-test-key",
    {
      global: { fetch: mockFetch },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
  const outcome = await createEmployee(
    owner,
    employee,
    {
      fullName: "Employee",
      email: "employee@example.test",
      phone: "1234567",
      password: "secret123",
    },
    "http://localhost:3000/auth/callback",
  );
  expect(outcome.status).toBe("created");
  expect(membershipAuthorization).toBe("Bearer employee-token");
});

test("menu pricing suggestion computes raw ingredient, prepared component, overhead, and profit margin", () => {
  const workspace = {
    ingredients: [
      {
        id: "raw-chicken",
        name: "Chicken",
        unit: "kg",
        unitAmount: 1,
        minimumStock: 2,
        currentStock: 10,
        supplierId: id,
        kind: "raw",
      },
      {
        id: "raw-rice",
        name: "Rice",
        unit: "kg",
        unitAmount: 1,
        minimumStock: 5,
        currentStock: 20,
        supplierId: id,
        kind: "raw",
      },
      {
        id: "prep-rice",
        name: "Cooked rice",
        unit: "pcs",
        unitAmount: 1,
        minimumStock: 0,
        currentStock: 30,
        supplierId: "",
        kind: "prepared",
      },
    ],
    preparationRecipes: [
      {
        componentId: "prep-rice",
        ingredientId: "raw-rice",
        quantity: 0.1,
      },
    ],
    batches: [
      {
        id: "b1",
        ingredient_id: "raw-chicken",
        quantity: 10,
        unit_price: 15,
        received_date: "2026-11-01",
        expiry_date: "2026-11-30",
      },
      {
        id: "b2",
        ingredient_id: "raw-rice",
        quantity: 20,
        unit_price: 5,
        received_date: "2026-11-01",
        expiry_date: "2026-11-30",
      },
    ],
    receipts: [],
  } as unknown as Workspace;

  const suggestion = calculateMenuPricing(
    workspace,
    [
      { ingredientId: "raw-chicken", quantity: 0.2 },
      { ingredientId: "prep-rice", quantity: 1 },
    ],
    "Main Course",
  );

  // Chicken: 0.2 kg * RM 15 = RM 3.00 (300c); Cooked rice: 0.1 kg * RM 5 = RM 0.50 (50c) -> 350c
  expect(suggestion.ingredientCostCents).toBe(350);
  expect(suggestion.kitchenOverheadCents).toBeGreaterThan(0);
  expect(suggestion.packagingCostCents).toBeGreaterThan(0);
  expect(suggestion.breakEvenCents).toBe(
    suggestion.ingredientCostCents +
      suggestion.kitchenOverheadCents +
      suggestion.packagingCostCents,
  );
  expect(suggestion.minimumProfitPriceCents).toBeGreaterThan(
    suggestion.breakEvenCents,
  );
  expect(suggestion.recommendedPriceCents).toBeGreaterThan(
    suggestion.minimumProfitPriceCents,
  );

  expect(evaluateMenuPrice(200, suggestion).status).toBe("below-cost");
  expect(
    evaluateMenuPrice(suggestion.breakEvenCents + 10, suggestion).status,
  ).toBe("below-minimum");
  expect(
    evaluateMenuPrice(suggestion.minimumProfitPriceCents, suggestion).status,
  ).toBe("profitable");
  expect(
    evaluateMenuPrice(suggestion.recommendedPriceCents, suggestion).status,
  ).toBe("optimal");

  const customPricing = calculateMenuPricing(
    {
      ...workspace,
      company: {
        ...workspace.company,
        menu_overhead_percent: 30,
        menu_profit_margin_percent: 50,
      },
    },
    [
      { ingredientId: "raw-chicken", quantity: 0.2 },
      { ingredientId: "prep-rice", quantity: 1 },
    ],
    "Main Course",
  );
  expect(customPricing.kitchenOverheadCents).toBe(105);
  expect(customPricing.breakEvenCents).toBe(535);
  expect(customPricing.minimumProfitPriceCents).toBe(1070);
  expect(evaluateMenuPrice(800, suggestion).status).toBe("profitable");
  expect(evaluateMenuPrice(800, customPricing).status).toBe("below-minimum");
});

test("forgot password requests a Supabase recovery link and verifies the recovery credential", async () => {
  expect(
    forgotPasswordSchema.safeParse({ email: "owner@example.com" }).success,
  ).toBe(true);
  expect(
    forgotPasswordSchema.safeParse({ email: "not-an-email" }).success,
  ).toBe(false);
  expect(changePasswordSchema.safeParse({ newPassword: "short" }).success).toBe(
    false,
  );
  const newPassword = "NewSecurePassword1!";
  expect(
    resetPasswordSchema.safeParse({
      newPassword,
      credential: { tokenHash: "token" },
    }).success,
  ).toBe(true);
  expect(
    resetPasswordSchema.safeParse({ newPassword, credential: { code: "code" } })
      .success,
  ).toBe(true);
  expect(
    resetPasswordSchema.safeParse({ newPassword, credential: {} }).success,
  ).toBe(false);
  expect(
    resetPasswordSchema.safeParse({
      newPassword,
      credential: { tokenHash: "token", code: "code" },
    }).success,
  ).toBe(false);

  const calls: unknown[] = [];
  const user = { id: "user-123" };
  const db = {
    auth: {
      resetPasswordForEmail: async (
        email: string,
        options: { redirectTo: string },
      ) => {
        calls.push({ email, options });
        return { error: null };
      },
      verifyOtp: async (options: unknown) => {
        calls.push(options);
        return { data: { user, session: {} }, error: null };
      },
      exchangeCodeForSession: async (code: string) => {
        calls.push(code);
        return { data: { user, session: {} }, error: null };
      },
    },
  } as unknown as SupabaseClient;
  const redirectTo = "https://kitchensync-k21.vercel.app/reset-password";
  const result = await requestPasswordReset(
    db,
    "  Chef@Example.com  ",
    redirectTo,
  );
  expect(result.ok).toBe(true);
  expect(result.message).toContain("link to reset your password");
  expect(calls).toEqual([
    { email: "chef@example.com", options: { redirectTo } },
  ]);
  expect(await verifyPasswordRecovery(db, { tokenHash: "token" })).toEqual(
    user,
  );
  expect(calls[1]).toEqual({ token_hash: "token", type: "recovery" });
  expect(await verifyPasswordRecovery(db, { code: "code" })).toEqual(user);
  expect(calls[2]).toBe("code");

  const rejected = new Error("Recovery token expired");
  const failed = {
    auth: {
      resetPasswordForEmail: async () => ({ error: rejected }),
      verifyOtp: async () => ({ error: rejected }),
    },
  } as unknown as SupabaseClient;
  await expect(
    requestPasswordReset(failed, "chef@example.com", redirectTo),
  ).rejects.toThrow(rejected);
  await expect(
    verifyPasswordRecovery(failed, { tokenHash: "expired" }),
  ).rejects.toThrow(rejected);
});

test("split preparation validates cut parts, allocates equal cost from kg receipts, and feeds menu pricing", () => {
  expect(
    splitPreparationSchema.safeParse({
      requestId: id,
      sourceIngredientId: item,
      sourceQuantity: 10,
      useBy: "2026-12-03T12:00:00+08:00",
      parts: [
        { partName: "drumstick", quantity: 10, unitPrice: 3 },
        { partName: "thigh", quantity: 10, unitPrice: 3 },
      ],
    }).success,
  ).toBe(true);

  expect(
    splitPreparationSchema.safeParse({
      requestId: id,
      sourceIngredientId: item,
      sourceQuantity: 10,
      useBy: "2026-12-03T12:00:00+08:00",
      parts: [
        { partName: "drumstick", quantity: 10, unitPrice: 3 },
        { partName: "Drumstick", quantity: 10, unitPrice: 3 },
      ],
    }).success,
  ).toBe(false);

  const wholeChickenId = "33333333-3333-4333-8333-333333333333";
  const drumstickCompId = "44444444-4444-4444-8444-444444444444";
  const ws = {
    company: { id, name: "Chicken House", cuisine: "Local" },
    role: "owner",
    suppliers: [],
    ingredients: [
      {
        id: wholeChickenId,
        name: "Whole Chicken",
        unit: "kg",
        unitAmount: 1,
        minimumStock: 0,
        currentStock: 10,
        availableStock: 10,
        supplierId: id,
        kind: "raw",
      },
      {
        id: drumstickCompId,
        name: "Whole Chicken · part (drumstick)",
        unit: "part (drumstick)",
        unitAmount: 1,
        minimumStock: 0,
        currentStock: 10,
        availableStock: 10,
        supplierId: "",
        kind: "prepared",
      },
    ],
    batches: [
      {
        id: "b-whole",
        ingredient_id: wholeChickenId,
        quantity: 10,
        unit_price: 12,
        received_date: "2026-12-01",
        expiry_date: "2026-12-10",
      },
    ],
    preparedBatches: [
      {
        id: "b-drum",
        ingredient_id: drumstickCompId,
        quantity: 10,
        unit_price: 3.5,
        received_date: "2026-12-01",
        expiry_date: null,
        use_by: "2026-12-03T12:00:00+08:00",
      },
    ],
    preparationRecipes: [
      {
        componentId: drumstickCompId,
        ingredientId: wholeChickenId,
        quantity: 0.25,
      },
    ],
    receipts: [],
  } as unknown as Workspace;

  const draft = buildSplitPartDrafts(ws, ws.ingredients[0], 10);
  expect(draft.totalCostCents).toBe(12000);
  expect(draft.rows).toHaveLength(4);
  expect(draft.rows[0].unitPrice).toBe("3.00");

  // Menu pricing prefers the actual stored per-part batch unit_price (RM 3.50 = 350c)
  const menuSuggestion = calculateMenuPricing(
    ws,
    [{ ingredientId: drumstickCompId, quantity: 1 }],
    "Main Course",
  );
  expect(menuSuggestion.ingredientCostCents).toBe(350);
  expect(menuSuggestion.lines[0].unitLabel).toBe("part (drumstick)");
});

test("menu recipe unit conversion lets kg stock like nuggets be sold in pcs or grams", () => {
  const nugget = {
    id: "55555555-5555-4555-8555-555555555555",
    name: "Nugget",
    unit: "kg",
    unitAmount: 1,
    minimumStock: 1,
    currentStock: 5,
    supplierId: id,
    kind: "raw",
  } as Workspace["ingredients"][number];

  expect(recipeUnitOptions(nugget)).toEqual(["kg", "g", "pcs"]);
  expect(convertRecipeQuantityToStock(7, "pcs", "kg", 50)).toBe(0.14);
  expect(convertStockQuantityToRecipe(0.14, "pcs", "kg", 50)).toBe(7);
  expect(convertRecipeQuantityToStock(250, "g", "kg", 0)).toBe(0.25);

  const ws = {
    company: { id, name: "Snack Bar", cuisine: "Snacks" },
    role: "owner",
    suppliers: [],
    ingredients: [nugget],
    batches: [
      {
        id: "b-nug",
        ingredient_id: nugget.id,
        quantity: 5,
        unit_price: 13,
        received_date: "2026-12-01",
        expiry_date: "2026-12-30",
      },
    ],
    receipts: [],
  } as unknown as Workspace;

  // 7 pcs at 50 pcs/kg = 0.14 kg * RM13 = RM1.82 (182 cents)
  const pricing = calculateMenuPricing(
    ws,
    [
      {
        ingredientId: nugget.id,
        quantity: convertRecipeQuantityToStock(7, "pcs", "kg", 50),
      },
    ],
    "Snacks",
  );
  expect(pricing.ingredientCostCents).toBe(182);
  expect(pricing.minimumProfitPriceCents).toBeLessThan(1000);
});

import {
  expiryEmailLines,
  expiryMessage,
  sampleExpiryMessage,
  type EmailBatch,
} from "../src/lib/expiry-email";
import { accountVisitId } from "../src/lib/customer-visit";

test("customer account visits bind an account ID and a fresh visit key", () => {
  const id = "00112233-4455-4677-8899-aabbccddeeff";
  const token = "9".repeat(64);
  expect(accountVisitId(id + "." + token)).toBe(id);
  expect(accountVisitId(token)).toBeNull();
  expect(accountVisitId(id + ".0123456789")).toBeNull();
  expect(accountVisitId(id + "." + token + ".extra")).toBeNull();
});

test("expiry digests respect Malaysia dates, per-recipient phases and the two-hour use-by threshold", () => {
  const now = Date.parse("2026-12-28T23:59:00Z");
  const raw: EmailBatch = {
    id: "batch-one",
    name: "Flour",
    unit: "g",
    quantity: 225,
    ingredient_id: "item",
    received_date: "2026-12-01",
    expiry_date: "2027-01-05",
  };
  const prepared = {
    ...raw,
    id: "batch-two",
    name: "Sauce",
    use_by: "2026-12-29T01:59:00Z",
  };
  const batches = [
    raw,
    prepared,
    { ...raw, quantity: 0 },
    { ...raw, expiry_date: null },
    { ...raw, expiry_date: "2026-12-28" },
    { ...raw, expiry_date: "2027-01-06" },
  ];
  const lines = expiryEmailLines(batches, true, now);
  expect(lines).toHaveLength(2);
  expect(lines[0].text).toContain("Sauce");
  expect(lines[1].key).toMatch(/:7$/);
  expect(expiryEmailLines([raw], true, now + 4 * 86400000)[0].key).toMatch(
    /:3$/,
  );
  expect(expiryEmailLines([raw], true, now + 6 * 86400000)[0].key).toMatch(
    /:1$/,
  );
  expect(
    expiryEmailLines([raw], true, Date.parse("2027-01-05T16:00:00Z")),
  ).toEqual([]);
  expect(expiryEmailLines(batches, false, now - 1)).toEqual([]);
  const urgent = expiryEmailLines(batches, false, now);
  expect(urgent).toHaveLength(1);
  expect(urgent[0].key).not.toBe(lines[0].key);
  expect(expiryEmailLines(batches, false, now + 7200000)).toEqual([]);
  const recipient = {
    id: "owner",
    email: "owner@example.test",
    sent: [lines[0].key],
  };
  const origin = "https://example.test";
  const message = expiryMessage("Demo", lines, recipient, true, origin);
  expect(message?.keys).toEqual([lines[1].key]);
  expect(message?.text).toContain("225 g");
  expect(message?.text).not.toContain("Sauce");
  expect(
    expiryMessage(
      "Demo",
      lines,
      { ...recipient, sent: lines.map((line) => line.key) },
      true,
      origin,
    ),
  ).toBeNull();
});

import { telegramIdentity } from "../src/lib/telegram-identity";

test("Telegram sign-in reads only the phone claim Supabase copies from the ID token", () => {
  // Shape stored by Supabase Auth for a custom OIDC provider.
  const user = (
    custom_claims?: Record<string, unknown>,
    extra: Record<string, unknown> = {},
    provider = "custom:telegram",
  ) =>
    ({
      identities: [
        {
          provider,
          identity_data: {
            sub: "987654321",
            name: "Aina",
            email_verified: false,
            phone_verified: false,
            ...(custom_claims && { custom_claims }),
            ...extra,
          },
        },
      ],
    }) as unknown as Parameters<typeof telegramIdentity>[0];
  const phone_number = "60123456789";
  const expected = { phone: "0123456789", name: "Aina" };
  expect(
    telegramIdentity(user({ phone_number, phone_number_verified: true })),
  ).toEqual(expected);
  expect(telegramIdentity(user({ phone_number }))).toEqual(expected);
  expect(
    telegramIdentity(user({ phone_number, phone_number_verified: false })),
  ).toBeNull();
  // Phone sharing declined, or the claim is missing from the allowlist.
  expect(telegramIdentity(user())).toBeNull();
  expect(telegramIdentity(user(undefined, { phone_number }))).toBeNull();
  expect(telegramIdentity(user({ phone_number: "971577777777" }))).toBeNull();
  expect(telegramIdentity(user({ phone_number }, {}, "google"))).toBeNull();
  expect(telegramIdentity(null)).toBeNull();
});

import {
  deliverExpiryEmails,
  type ExpiryMail,
} from "../src/lib/backend/expiry-delivery";

test("expiry delivery isolates failures, skips sent reminders and previews without sending", async () => {
  const now = Date.parse("2026-12-29T00:00:00Z");
  const sent: Record<string, string[]> = {};
  const rpc = async (name: string, args: Record<string, unknown>) => {
    const company = String(args.p_company);
    if (name === "ks_expiry_companies")
      return { data: ["broken", "one", "two"], error: null };
    if (name === "ks_record_expiry_delivery") {
      const key = company + args.p_user;
      sent[key] = [...(sent[key] ?? []), ...(args.p_keys as string[])];
      return { data: null, error: null };
    }
    if (company === "broken") return { data: null, error: { code: "XX000" } };
    return {
      data: {
        name: "Kitchen " + company,
        batches: [
          {
            id: "batch-" + company,
            name: "Flour " + company,
            unit: "g",
            quantity: 5,
            ingredient_id: "item",
            received_date: "2026-12-01",
            expiry_date: "2027-01-01",
          },
        ],
        recipients: ["owner", "staff"].map((id) => ({
          id,
          email: id + "@" + company + ".test",
          sent: sent[company + id] ?? [],
        })),
      },
      error: null,
    };
  };
  const db = { rpc } as unknown as Parameters<
    typeof deliverExpiryEmails
  >[0]["db"];
  const base = { db, daily: true, origin: "https://example.test", now };
  const mails: ExpiryMail[] = [];
  let reject = true;
  const send = async (mail: ExpiryMail) => {
    if (reject && mail.to === "owner@one.test")
      throw Object.assign(new Error("rejected"), { code: "EENVELOPE" });
    mails.push(mail);
    return "message-id";
  };
  expect(await deliverExpiryEmails(base)).toEqual({
    restaurants: 3,
    pending: 4,
    sent: 0,
    failed: 1,
  });
  expect(sent).toEqual({});
  expect(await deliverExpiryEmails({ ...base, send })).toEqual({
    restaurants: 3,
    pending: 4,
    sent: 3,
    failed: 2,
  });
  for (const mail of mails) {
    const company = mail.to.includes("one") ? "one" : "two";
    expect(mail.text).toContain("Flour " + company);
    expect(mail.text).not.toContain(
      "Flour " + (company === "one" ? "two" : "one"),
    );
  }
  // The retry run sends only the address that failed.
  reject = false;
  mails.length = 0;
  expect((await deliverExpiryEmails({ ...base, send })).sent).toBe(1);
  expect(mails.map((mail) => mail.to)).toEqual(["owner@one.test"]);
  expect((await deliverExpiryEmails({ ...base, send })).pending).toBe(0);
});

test("expiry email HTML escapes names, groups by urgency and caps long lists", () => {
  const now = Date.parse("2026-12-29T00:00:00Z");
  const batch = (index: number, name: string, expiry_date: string) => ({
    id: "batch-" + index,
    name,
    unit: "kg",
    quantity: 2,
    ingredient_id: "item",
    received_date: "2026-12-01",
    expiry_date,
  });
  const recipient = { id: "owner", email: "owner@example.test", sent: [] };
  const render = (batches: ReturnType<typeof batch>[]) =>
    expiryMessage(
      '<img src=x onerror="1"> & Co',
      expiryEmailLines(batches, true, now),
      recipient,
      true,
      "https://example.test",
    )!;
  const message = render([
    batch(1, "Milk", "2027-01-05"),
    batch(2, "<b>Beef</b>", "2026-12-30"),
  ]);
  expect(message.subject).toContain("2 batches expire within 7 days");
  expect(message.html).not.toContain("<img src=x");
  expect(message.html).not.toContain("<b>Beef");
  expect(message.html).toContain("&#60;b&#62;Beef");
  expect(message.html).toContain("Tomorrow");
  expect(message.html).not.toContain("Next 3 days");
  expect(message.html.indexOf("Use first")).toBeLessThan(
    message.html.indexOf("Later this week"),
  );
  expect(message.html).toContain('href="https://example.test/inventory"');
  const long = render(
    Array.from({ length: 70 }, (_, i) => batch(i, "Rice", "2027-01-01")),
  );
  expect(long.html).toContain("And 10 more in your inventory.");
  expect(long.keys).toHaveLength(70);
  // Gmail clips messages above roughly 102 KB.
  expect(Buffer.byteLength(long.html)).toBeLessThan(100_000);
});

test("the test email uses labelled sample stock in every urgency group", () => {
  const message = sampleExpiryMessage(
    "https://example.test",
    Date.parse("2026-12-29T17:00:00Z"),
  );
  expect(message.subject).toMatch(/^\[Test\] 4 batches/);
  for (const label of ["Today", "Tomorrow", "3 days left", "6 days left"])
    expect(message.html).toContain(label);
  expect(message.html).toContain("Sample restaurant");
});

import { countPeople, peakHours } from "../src/lib/admin-metrics";

test("admin peak hours never show older activity as today or the 7-day average", () => {
  const now = Date.parse("2026-12-29T17:30:00Z"); // 30 Dec, 1:30 AM in Malaysia
  const old = "2026-12-01T04:00:00Z";
  const quiet = peakHours([old, old], now);
  expect(quiet.today.totalEvents).toBe(0);
  expect(quiet.today.peakLabel).toBe("—");
  expect(quiet.avg.totalEvents).toBe(0);
  const busy = peakHours(
    [
      old,
      "2026-12-29T16:05:00Z", // today, just after midnight
      "2026-12-29T04:00:00Z", // yesterday, noon
      "2026-12-24T04:00:00Z", // first day in the window, noon
      "2026-12-23T15:59:00Z", // one minute before the window
    ],
    now,
  );
  expect(busy.today.totalEvents).toBe(1);
  expect(busy.avg.totalEvents).toBe(0.4);
  expect(busy.avg.peakLabel).toBe("12 PM");
  expect(busy.avg.peakCount).toBe(0.3);
});

test("admin totals count each person once and include Telegram customers", () => {
  const member = (user_id: string, role: string, active = true) => ({
    user_id,
    role,
    active,
  });
  expect(
    countPeople(
      [
        member("a", "owner"),
        member("a", "employee", false),
        member("b", "employee", false),
        member("c", "employee"),
      ],
      ["c", "d"],
    ),
  ).toEqual({
    totalUsers: 4,
    activeUsers: 3,
    disabledUsers: 1,
    owners: 1,
    staff: 2,
    customers: 1,
  });
});
