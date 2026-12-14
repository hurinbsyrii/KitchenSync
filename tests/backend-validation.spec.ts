import { test, expect } from "@playwright/test";
import {
  orderSchema,
  ingredientSchema,
  menuSchema,
  registerSchema,
  forgotPasswordSchema,
  changePasswordSchema,
  splitPreparationSchema,
  employeeCreationSchema,
  kitchenStatusSchema,
  traceOrderActionSchema,
} from "../src/lib/backend/validation";
import { createEmployee } from "../src/lib/backend/create-employee";
import {
  ForgotPasswordError,
  buildTemporaryPasswordEmail,
  generateTemporaryPassword,
  resetPasswordWithTemporaryEmail,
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

test("forgot password validates inputs, generates strong temporary passwords, and resets via email", async () => {
  expect(
    forgotPasswordSchema.safeParse({ email: "owner@example.com" }).success,
  ).toBe(true);
  expect(
    forgotPasswordSchema.safeParse({ email: "not-an-email" }).success,
  ).toBe(false);
  expect(changePasswordSchema.safeParse({ newPassword: "short" }).success).toBe(
    false,
  );
  expect(
    changePasswordSchema.safeParse({ newPassword: "NewSecurePassword1!" })
      .success,
  ).toBe(true);

  const generated = new Set<string>();
  for (let i = 0; i < 10; i += 1) {
    const temp = generateTemporaryPassword();
    expect(temp.length).toBeGreaterThanOrEqual(12);
    expect(/[A-Z]/.test(temp)).toBe(true);
    expect(/[a-z]/.test(temp)).toBe(true);
    expect(/[0-9]/.test(temp)).toBe(true);
    expect(/[^A-Za-z0-9]/.test(temp)).toBe(true);
    generated.add(temp);
  }
  expect(generated.size).toBe(10);

  const emailContent = buildTemporaryPasswordEmail({
    temporaryPassword: "TempPass99!abc",
    loginUrl: "http://localhost:3000/login",
  });
  expect(emailContent.text).toContain("TempPass99!abc");
  expect(emailContent.html).toContain("TempPass99!abc");
  expect(emailContent.html).toContain("http://localhost:3000/login");

  const calls: string[] = [];
  let sentPassword = "";
  let updatedPassword = "";
  let updatedMetadata: Record<string, unknown> | undefined;
  const cooldowns = new Map<string, number>();

  const mockAdmin = {
    auth: {
      admin: {
        listUsers: async () => ({
          data: {
            users: [
              {
                id: "user-123",
                email: "chef@example.com",
                email_confirmed_at: "2026-11-01T00:00:00Z",
                user_metadata: { full_name: "Chef" },
              },
              {
                id: "user-unconfirmed",
                email: "pending@example.com",
                email_confirmed_at: null,
                confirmed_at: null,
              },
            ],
            nextPage: null,
          },
          error: null,
        }),
        updateUserById: async (
          uid: string,
          attrs: { password: string; user_metadata?: Record<string, unknown> },
        ) => {
          calls.push(`update:${uid}`);
          updatedPassword = attrs.password;
          updatedMetadata = attrs.user_metadata;
          return { data: { user: { id: uid } }, error: null };
        },
      },
    },
  } as unknown as SupabaseClient;

  // Resets confirmed user, sends email before updating password, sets must_change_password
  const okResult = await resetPasswordWithTemporaryEmail({
    admin: mockAdmin,
    email: "  Chef@Example.com  ",
    cooldowns,
    now: () => 1_000,
    sendEmail: async ({ to, temporaryPassword }) => {
      calls.push(`email:${to}`);
      sentPassword = temporaryPassword;
    },
  });
  expect(okResult.ok).toBe(true);
  expect(calls).toEqual(["email:chef@example.com", "update:user-123"]);
  expect(sentPassword).toBe(updatedPassword);
  expect(sentPassword.length).toBeGreaterThanOrEqual(12);
  expect(updatedMetadata).toMatchObject({
    full_name: "Chef",
    must_change_password: true,
  });

  // Cooldown blocks rapid repeat requests for the same email
  await expect(
    resetPasswordWithTemporaryEmail({
      admin: mockAdmin,
      email: "chef@example.com",
      cooldowns,
      now: () => 30_000,
      sendEmail: async () => {
        throw new Error("Should not send during cooldown");
      },
    }),
  ).rejects.toBeInstanceOf(ForgotPasswordError);

  // Unknown or unconfirmed emails still return the generic message without sending
  calls.length = 0;
  const unknownResult = await resetPasswordWithTemporaryEmail({
    admin: mockAdmin,
    email: "missing@example.com",
    cooldowns,
    now: () => 1_000,
    sendEmail: async () => {
      calls.push("unexpected-email");
    },
  });
  expect(unknownResult.ok).toBe(true);
  expect(calls).toEqual([]);

  const unconfirmedResult = await resetPasswordWithTemporaryEmail({
    admin: mockAdmin,
    email: "pending@example.com",
    cooldowns,
    now: () => 1_000,
    sendEmail: async () => {
      calls.push("unexpected-email");
    },
  });
  expect(unconfirmedResult.ok).toBe(true);
  expect(calls).toEqual([]);

  // Email delivery failure prevents password overwrite
  await expect(
    resetPasswordWithTemporaryEmail({
      admin: mockAdmin,
      email: "chef@example.com",
      cooldowns,
      now: () => 100_000,
      sendEmail: async () => {
        throw new Error("SMTP error");
      },
    }),
  ).rejects.toThrow("SMTP error");
  expect(calls).toEqual([]);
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
