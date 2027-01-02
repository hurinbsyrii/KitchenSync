import { z } from "zod";
import { checkoutPaymentMethods } from "@/lib/restaurant-payment";
import {
  defaultMenuImage,
  defaultRestaurantImage,
  maxMenuImageLength,
} from "@/lib/menu-image";

const name = z.string().trim().min(1).max(120);
const email = z.email().max(254);
const password = z.string().min(8).max(128);
const quantity = z.number().finite().min(0).max(1_000_000_000);
const id = z.uuid();
const tableDetailsSchema = z.object({
  capacity: z.int32().positive(),
  area: z.string().trim().max(60).optional(),
});
export const tableCreateSchema = tableDetailsSchema
  .partial({ capacity: true })
  .extend({
    label: z.string().trim().min(1).max(20),
  });
export const tableUpdateSchema = tableDetailsSchema.extend({ id });
const image = z
  .string()
  .max(maxMenuImageLength)
  .regex(
    /^(?:\/images\/[a-zA-Z0-9/_.-]+|data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2})$/,
  );
export const registerSchema = z.object({
  companyName: name,
  registrationNumber: name,
  ownerName: name,
  email,
  password,
  terms: z.literal(true),
});
export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(128),
});
export const forgotPasswordSchema = z.object({ email });
export const changePasswordSchema = z.object({
  newPassword: password,
});
export const resetPasswordSchema = changePasswordSchema.extend({
  credential: z.union([
    z.strictObject({ tokenHash: z.string().min(1).max(512) }),
    z.strictObject({ code: z.string().min(1).max(512) }),
  ]),
});
export const employeeSchema = z.object({
  fullName: name,
  email,
  phone: z.string().trim().max(30),
});
const employeePicture = z
  .string()
  .max(maxMenuImageLength)
  .regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/);
export const employeeCreationSchema = employeeSchema.extend({
  password,
  profilePicture: employeePicture.optional(),
});
export const employeeDetailsSchema = employeeSchema
  .omit({ email: true })
  .extend({
    id,
    profilePicture: employeePicture.nullable(),
  });
export const inviteSignupSchema = z.object({
  token: z.string().regex(/^[0-9a-f]{64}$/),
  email,
  password,
});
export const profileSchema = z.object({
  name,
  phone: z.string().max(30),
  address: z.string().max(500),
});
export const supplierSchema = z.object({
  id: id.optional(),
  name,
  contactPerson: z.string().trim().max(120),
  phone: z.string().max(30),
  email: z.union([email, z.literal("")]),
  address: z.string().max(500),
});
export const unitSchema = z
  .string()
  .trim()
  .refine(
    (val) =>
      ["kg", "g", "litre", "l", "ml", "pcs", "pack"].includes(val) ||
      /^part \([^()]{1,60}\)$/.test(val),
    "Use kg, g, ml, l, pcs, pack, or part with a part name.",
  );
export const ingredientSchema = z.object({
  id: id.optional(),
  name,
  unit: unitSchema,
  unitAmount: quantity.positive(),
  minimumStock: quantity,
  currentStock: quantity,
  supplierId: id,
});
export const companySchema = z.object({
  name,
  address: z.string().max(500),
  description: z.string().max(1000),
  cuisine: z.enum(["Local", "Western", "Asian", "Drinks"]),
  image: image.default(defaultRestaurantImage),
  published: z.boolean(),
});
export const kitchenStatusSchema = z.object({ open: z.boolean() });
export const menuPricingSettingsSchema = z.strictObject({
  overheadPercent: z.number().min(0).max(100).multipleOf(0.01),
  profitMarginPercent: z.number().min(0).max(99.99).multipleOf(0.01),
});
export const traceOrderActionSchema = z.discriminatedUnion("action", [
  z.strictObject({
    requestId: id,
    orderId: id,
    action: z.literal("complete_portion"),
    itemId: id,
    expectedCompleted: z.number().int().min(0).max(99),
  }),
  z.strictObject({
    requestId: id,
    orderId: id,
    action: z.literal("complete_order"),
  }),
  z.strictObject({ requestId: id, orderId: id, action: z.literal("ready") }),
]);
export const menuSchema = z.object({
  expectedSuggestionAt: z.iso.datetime({ offset: true }).nullable().optional(),
  expectedActiveBatchId: id.nullable().optional(),
  applyBatchSuggestion: z.boolean().optional(),
  id: id.optional(),
  name,
  description: z.string().max(1000),
  category: z.enum(["Main Course", "Snacks", "Drinks", "Dessert"]),
  image: image.default(defaultMenuImage),
  priceCents: z.number().int().min(0).max(10000000),
  discountPercent: z.number().int().min(0).max(90).optional(),
  promoServings: z.number().int().min(1).max(10000).nullable().optional(),
  remainingQuantity: z.number().int().min(0).max(1000000).nullable(),
  available: z.boolean(),
  recipes: z
    .array(z.object({ ingredientId: id, quantity: quantity.positive() }))
    .min(1)
    .max(100),
});
export const restaurantPaymentSchema = z
  .object({
    bankName: z.string().trim().max(120),
    accountName: z.string().trim().max(120),
    accountNumber: z
      .string()
      .trim()
      .regex(/^(?:[0-9][0-9 -]{1,38}[0-9])?$/),
    qrImage: z
      .string()
      .refine(
        (value) =>
          value === "" ||
          (value.startsWith("data:") && image.safeParse(value).success),
        "Upload a valid QR image.",
      ),
  })
  .refine(
    ({ bankName, accountName, accountNumber }) =>
      [bankName, accountName, accountNumber].every(Boolean) ||
      [bankName, accountName, accountNumber].every((field) => !field),
    {
      message:
        "Enter the bank name, account holder, and account number together.",
    },
  );

const extraChargeSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a charge name.").max(40),
    type: z.enum(["percent", "fixed"]),
    value: z.coerce.number().finite().positive("Enter a value above 0."),
  })
  .refine(
    ({ type, value }) => (type === "percent" ? value <= 100 : value <= 1000),
    {
      message:
        "Percentage charges must be 100% or less, and fixed charges RM1,000 or less.",
    },
  );

export const restaurantChargesSchema = z.object({
  serviceRate: z.coerce
    .number()
    .finite()
    .min(0, "Service charge cannot be negative.")
    .max(100, "Service charge must be 100% or less."),
  extras: z.array(extraChargeSchema).default([]),
});

export const orderSchema = z
  .object({
    id,
    restaurantId: id,
    fulfilment: z.enum(["delivery", "pickup", "dine-in"]),
    address: z.string().max(500),
    tableNumber: z.string().max(30),
    tableCode: id.optional(),
    tableVisitId: id.optional(),
    customerName: z.string().max(120).default("Guest"),
    paymentMethod: z.enum(checkoutPaymentMethods).optional(),
    lines: z
      .array(
        z.object({
          itemId: id,
          quantity: z.number().int().min(1).max(99),
          quotedCents: z.number().int().nonnegative().optional(),
        }),
      )
      .min(1)
      .max(50),
  })
  .superRefine((value, ctx) => {
    if (value.fulfilment === "delivery" && value.address.trim().length < 10)
      ctx.addIssue({
        code: "custom",
        message: "Enter a complete delivery address.",
        path: ["address"],
      });
    if (
      value.fulfilment === "dine-in" &&
      !value.tableCode &&
      !value.tableNumber.trim()
    )
      ctx.addIssue({
        code: "custom",
        message: "Enter your table number.",
        path: ["tableNumber"],
      });
    if (
      new Set(value.lines.map((line) => line.itemId)).size !==
      value.lines.length
    )
      ctx.addIssue({
        code: "custom",
        message: "Combine duplicate menu items.",
        path: ["lines"],
      });
  });
const stockConversionSchema = z.object({
  sourceQuantity: quantity.positive(),
  parts: z
    .array(
      z.object({
        partName: z
          .string()
          .trim()
          .min(1)
          .max(60)
          .regex(/^[^()]+$/, "Part name cannot contain parentheses."),
        quantity: quantity.positive(),
        unitPrice: quantity,
      }),
    )
    .min(1)
    .max(24)
    .refine(
      (parts) =>
        new Set(
          parts.map((part) => part.partName.replace(/\s+/g, " ").toLowerCase()),
        ).size === parts.length,
      "Combine duplicate part names.",
    ),
});
export const receiptInputSchema = z.object({
  id,
  receipt: z.object({
    receipt_number: z.string().max(300),
    supplier_id: id.optional(),
    supplier: z.string().max(120),
    purchase_date: z.string().max(10),
    currency: z.string().regex(/^[A-Z]{3}$/),
    total_amount: z.string().max(30),
  }),
  items: z
    .array(
      z.object({
        id,
        ingredient_name: name,
        ingredient_id: id.optional(),
        receipt_item_name: z.string().trim().min(1).max(300).optional(),
        supplier: name,
        quantity: z.string().max(30),
        unit: unitSchema,
        unit_price: z.string().max(30),
        total_price: z.number().nullable(),
        received_date: z.string().max(10),
        expiry_date: z.string().max(10),
        conversion: stockConversionSchema.optional(),
      }),
    )
    .min(1)
    .max(150),
  notes: z.string().max(2000),
});
export const recipeDeductionSchema = z
  .object({
    requestId: id,
    lines: z
      .array(
        z.object({
          itemId: id,
          quantity: z.number().int().min(1).max(99),
        }),
      )
      .min(1)
      .max(50),
  })
  .superRefine((value, ctx) => {
    if (
      new Set(value.lines.map((line) => line.itemId)).size !==
      value.lines.length
    )
      ctx.addIssue({
        code: "custom",
        message: "Combine duplicate menu items.",
        path: ["lines"],
      });
  });

const recipeLines = z
  .array(z.object({ ingredientId: id, quantity: quantity.positive() }))
  .min(1)
  .max(100)
  .refine(
    (rows) => new Set(rows.map((r) => r.ingredientId)).size === rows.length,
    "Combine duplicate ingredients",
  );
export const componentSchema = z.object({
  id: id.optional(),
  name,
  recipes: recipeLines,
});
export const preparationSchema = z.object({
  requestId: id,
  componentId: id,
  portions: quantity.positive(),
  expectedPortions: quantity.positive(),
  useBy: z.iso.datetime({ offset: true }),
  ingredients: recipeLines,
});
export const preparedAdjustmentSchema = z.object({
  requestId: id,
  batchId: id,
  quantity,
  reason: z.enum(["waste", "correction"]),
  note: z.string().trim().min(1).max(500),
});
export const splitPreparationSchema = stockConversionSchema
  .extend({
    requestId: id,
    sourceIngredientId: id,
    sourceBatchId: id.optional(),
    useBy: z.iso.datetime({ offset: true }).optional(),
  })
  .refine((value) => Boolean(value.sourceBatchId || value.useBy), {
    message: "Choose a source batch or enter a use-by time.",
  });
