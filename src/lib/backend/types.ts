import type { InventoryTransaction } from "@/lib/inventory";
import type { OrderChargeLine } from "@/lib/restaurant-charges";
import type { CustomerOrder } from "@/components/customer/store";
import type {
  CheckoutPaymentMethod,
  DiningBill,
} from "@/lib/restaurant-payment";

export type Supplier = {
  id: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
};
export type IngredientUnit =
  | "kg"
  | "g"
  | "litre"
  | "l"
  | "ml"
  | "pcs"
  | "pack"
  | "part"
  | `part (${string})`;

export type Ingredient = {
  id: string;
  name: string;
  unitAmount: number;
  unit: IngredientUnit;
  minimumStock: number;
  currentStock: number;
  kind?: "raw" | "prepared";
  availableStock?: number;
  supplierId: string;
};
export type ReceiptAlias = {
  supplierId: string;
  receiptItemName: string;
  ingredientId: string;
};
export type Company = {
  id: string;
  name: string;
  registration_number: string;
  address: string;
  description: string;
  cuisine: "Local" | "Western" | "Asian" | "Drinks";
  image: string;
  published: boolean;
  kitchen_open: boolean;
  menu_overhead_percent?: number;
  menu_profit_margin_percent?: number;
};
export type PromoBatch = {
  batchId: string;
  ingredient: string;
  expires: string | null;
  useBy: string | null;
  received: string;
};

export type PromoBatchInstruction = PromoBatch & {
  quantity: number;
  unit: string;
  dish: string;
  servings: number;
  expired: boolean | null;
};

export type SavedMenu = {
  suggested_batch?: PromoBatch | null;
  promo_batch?: PromoBatch | null;
  suggested_batch_id?: string | null;
  promo_batch_id?: string | null;
  batch_promo_left?: number | null;
  id: string;
  name: string;
  description: string;
  category: "Main Course" | "Snacks" | "Drinks" | "Dessert";
  price_cents: number;
  discount_percent: number;
  promo_servings_limit?: number | null;
  promo_servings_used?: number | null;
  suggested_discount_percent?: number | null;
  suggested_promo_servings?: number | null;
  suggested_discount_at?: string | null;
  suggested_discount_by?: string | null;
  available: boolean;
  sold_out?: boolean;
  remaining_quantity: number | null;
  available_quantity?: number;
  image: string;
  recipes: { ingredientId: string; quantity: number }[];
};
export type Batch = {
  id: string;
  ingredient_id: string;
  quantity: number;
  unit_price?: number;
  received_date: string;
  expiry_date: string | null;
  use_by?: string | null;
  preparation_id?: string | null;
  source_batch_id?: string | null;
};
export type RawSplitPreset = {
  sourceIngredientId: string;
  parts: { partName: string; ratio: number }[];
};
export type StockSplitSource = {
  id: string;
  sourceIngredientId: string;
  partName: string;
};
export type PreparationRecipe = {
  componentId: string;
  ingredientId: string;
  quantity: number;
};
export type PreparationRun = {
  id: string;
  component_id: string;
  portions: number;
  expected_portions: number;
  use_by: string;
  created_at: string;
  staff_name: string;
};
export type PreparationMovement = {
  id: string;
  ingredient_id: string;
  batch_id: string;
  quantity: number;
  reason: string;
  note: string;
  created_at: string;
  staff_name: string;
  preparation_id: string | null;
};
export type RestaurantTable = {
  id: string;
  label: string;
  active: boolean;
  capacity: number | null;
  area: string | null;
};

export type DiningTable = RestaurantTable & {
  visitId: string | null;
  pin?: string | null;
  status: "available" | "occupied" | "ready-to-clear";
  openOrders: number;
  awaitingPayment: number;
  billAmountCents?: number | null;
  billPaymentMethod?: CheckoutPaymentMethod | null;
};

export type CustomerTable = {
  restaurantId: string;
  label: string;
  visitId?: string | null;
  pinRequired?: boolean;
  accessGranted?: boolean;
  bill?: DiningBill;
};

export const pendingOrderStatus = "PENDING_CONFIRMATION";

export type WorkspaceOrder = CustomerOrder & {
  promoBatches?: PromoBatchInstruction[] | null;
  readyBy?: string | null;
  readyByName?: string | null;
  completedBy?: string | null;
  completedByName?: string | null;
};

export type Workspace = {
  preparationRecipes?: PreparationRecipe[];
  preparations?: PreparationRun[];
  preparedBatches?: Batch[];
  preparationMovements?: PreparationMovement[];
  splitPresets?: RawSplitPreset[];
  company: Company;
  role: "owner" | "employee";
  suppliers: Supplier[];
  ingredients: Ingredient[];
  receipts: InventoryTransaction[];
  menu: SavedMenu[];
  tables?: { label: string; active: boolean }[];
  orders: WorkspaceOrder[];
  batches: Batch[];
  employees: {
    id: string;
    name: string;
    email: string;
    role: string;
    active: boolean;
  }[];
};
export type EmployeeDetails = {
  fullName: string;
  phone: string;
  profilePicture: string | null;
};

export type Account = {
  user: { id: string; email: string; mustChangePassword?: boolean } | null;
  membership: { company_id: string; role: string } | null;
  profile: { full_name: string; phone: string; address: string } | null;
  profilePicture: string | null;
};

export type TraceOrder = {
  promoBatches?: PromoBatchInstruction[] | null;
  id: string;
  createdAt: string;
  tableNumber: string;
  fulfilment: "dine-in" | "pickup" | "delivery";
  status: string;
  stage: "pending" | "progress" | "completed" | "ready";
  preparationAvailable?: boolean;
  startedAt: string | null;
  completedAt: string | null;
  completedBy: string | null;
  kitchenCompletedByName?: string | null;
  handledBy?: string | null;
  handledByName?: string | null;
  readyBy?: string | null;
  readyByName?: string | null;
  orderCompletedBy?: string | null;
  orderCompletedByName?: string | null;
  subtotalCents: number;
  serviceCents: number;
  totalCents: number;
  charges?: OrderChargeLine[];
  lines: {
    id: string;
    itemId: string;
    name: string;
    quantity: number;
    priceCents: number;
    completedQuantity: number;
  }[];
};

export type TraceOrderAction = {
  requestId: string;
  orderId: string;
} & (
  | { action: "complete_portion"; itemId: string; expectedCompleted: number }
  | { action: "complete_order" | "ready" }
);

export type DashboardWasteEntry = {
  id: string;
  ingredient_name: string;
  batch_id: string;
  quantity: number;
  unit: string;
  reason: string | null;
  recorded_at: string;
  recorded_by: string | null;
};

export type DashboardReviewEntry = {
  id: string;
  order_id: string;
  menu_item_id: string | null;
  rating: number;
  comment: string;
  created_at: string;
};

export type DashboardInsights = {
  waste: DashboardWasteEntry[];
  reviews: DashboardReviewEntry[];
  diningTables: DiningTable[];
};
