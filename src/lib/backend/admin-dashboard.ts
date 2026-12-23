import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

export type AdminCompanyRow = {
  id: string;
  name: string;
  registrationNumber: string;
  address: string;
  cuisine: string;
  published: boolean;
  kitchenOpen: boolean;
  createdAt: string;
  ownerName: string;
  ownerEmail: string;
  staffCount: number;
  menuCount: number;
  ingredientCount: number;
  supplierCount: number;
  receiptCount: number;
  ordersCount: number;
  completedOrders: number;
  revenueCents: number;
  wasteQty: number;
  stockInQty: number;
  wastePercent: number;
  initials: string;
};

export type AdminSeriesPoint = {
  label: string;
  revenue: number;
  orders: number;
};

export type AdminActivityItem = {
  id: string;
  time: string;
  actor: string;
  action: string;
  status: "published" | "completed" | "pending" | "draft";
};

export type AdminDashboardData = {
  generatedAt: string;
  totals: {
    gmvCents: number;
    orders: number;
    completedOrders: number;
    confirmedOrders: number;
    pendingOrders: number;
    cancelledOrders: number;
    rejectedOrders: number;
    companies: number;
    publishedCompanies: number;
    draftCompanies: number;
    openKitchens: number;
    staff: number;
    menuItems: number;
    ingredients: number;
    receipts: number;
    suppliers: number;
    totalWasteQty: number;
    totalStockInQty: number;
    wastePercent: number;
    completionRate: number;
    publishedRate: number;
    openKitchenRate: number;
    avgOrderCents: number;
  };
  companies: AdminCompanyRow[];
  cuisineShare: {
    cuisine: string;
    revenueCents: number;
    orders: number;
    percent: number;
  }[];
  series: {
    all: AdminSeriesPoint[];
    "30d": AdminSeriesPoint[];
    "7d": AdminSeriesPoint[];
  };
  monthlyOrders: { label: string; orders: number; revenueCents: number }[];
  activity: AdminActivityItem[];
};

function makeInitials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "KS";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function dayKey(date: Date) {
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" });
}

function shortDayLabel(isoDay: string) {
  const d = new Date(`${isoDay}T00:00:00+08:00`);
  return d.toLocaleDateString("en-MY", { day: "2-digit", month: "short" });
}

function shortMonthLabel(ym: string) {
  const d = new Date(`${ym}-01T00:00:00+08:00`);
  return d.toLocaleDateString("en-MY", { month: "short" });
}

const revenueStatuses = new Set([
  "CONFIRMED",
  "PREPARING",
  "READY",
  "COMPLETED",
]);

export async function getAdminDashboardData(): Promise<AdminDashboardData> {
  const admin = createAdminClient();

  const [
    companiesRes,
    membershipsRes,
    profilesRes,
    ordersRes,
    menuRes,
    ingredientsRes,
    suppliersRes,
    receiptsRes,
    movementsRes,
    usersRes,
  ] = await Promise.all([
    admin
      .from("companies")
      .select(
        "id,name,registration_number,address,cuisine,published,kitchen_open,created_at",
      )
      .order("created_at", { ascending: false }),
    admin
      .from("company_memberships")
      .select("user_id,company_id,role,active,created_at"),
    admin.from("profiles").select("id,full_name"),
    admin
      .from("orders")
      .select("id,company_id,status,total_cents,created_at")
      .order("created_at", { ascending: false }),
    admin.from("menu_items").select("id,company_id"),
    admin.from("ingredients").select("id,company_id"),
    admin.from("suppliers").select("id,company_id"),
    admin
      .from("receipts")
      .select("id,company_id,confirmed_at")
      .order("confirmed_at", { ascending: false }),
    admin
      .from("stock_movements")
      .select("id,company_id,quantity,reason,created_at")
      .in("reason", ["waste", "receipt", "opening"]),
    admin.auth.admin.listUsers({ perPage: 200 }),
  ]);

  if (companiesRes.error) throw companiesRes.error;
  if (membershipsRes.error) throw membershipsRes.error;
  if (profilesRes.error) throw profilesRes.error;
  if (ordersRes.error) throw ordersRes.error;
  if (menuRes.error) throw menuRes.error;
  if (ingredientsRes.error) throw ingredientsRes.error;
  if (suppliersRes.error) throw suppliersRes.error;
  if (receiptsRes.error) throw receiptsRes.error;
  if (movementsRes.error) throw movementsRes.error;

  const companies = companiesRes.data ?? [];
  const memberships = membershipsRes.data ?? [];
  const profiles = new Map(
    (profilesRes.data ?? []).map((p) => [p.id, p.full_name || ""]),
  );
  const emails = new Map(
    (usersRes.data?.users ?? []).map((u) => [u.id, u.email || ""]),
  );
  const orders = ordersRes.data ?? [];
  const menuItems = menuRes.data ?? [];
  const ingredients = ingredientsRes.data ?? [];
  const suppliers = suppliersRes.data ?? [];
  const receipts = receiptsRes.data ?? [];
  const movements = movementsRes.data ?? [];

  const companyCuisine = new Map<string, string>();
  const companyMap = new Map<string, AdminCompanyRow>();

  for (const c of companies) {
    companyCuisine.set(c.id, c.cuisine || "Local");
    companyMap.set(c.id, {
      id: c.id,
      name: c.name,
      registrationNumber: c.registration_number,
      address: c.address || "—",
      cuisine: c.cuisine || "Local",
      published: Boolean(c.published),
      kitchenOpen: Boolean(c.kitchen_open),
      createdAt: c.created_at,
      ownerName: "—",
      ownerEmail: "—",
      staffCount: 0,
      menuCount: 0,
      ingredientCount: 0,
      supplierCount: 0,
      receiptCount: 0,
      ordersCount: 0,
      completedOrders: 0,
      revenueCents: 0,
      wasteQty: 0,
      stockInQty: 0,
      wastePercent: 0,
      initials: makeInitials(c.name),
    });
  }

  for (const m of memberships) {
    const row = companyMap.get(m.company_id);
    if (!row) continue;
    if (m.active) row.staffCount += 1;
    if (m.role === "owner") {
      row.ownerName = profiles.get(m.user_id) || "Owner";
      row.ownerEmail = emails.get(m.user_id) || "—";
    }
  }

  for (const item of menuItems) {
    const row = companyMap.get(item.company_id);
    if (row) row.menuCount += 1;
  }
  for (const ing of ingredients) {
    const row = companyMap.get(ing.company_id);
    if (row) row.ingredientCount += 1;
  }
  for (const sup of suppliers) {
    const row = companyMap.get(sup.company_id);
    if (row) row.supplierCount += 1;
  }
  for (const rec of receipts) {
    const row = companyMap.get(rec.company_id);
    if (row) row.receiptCount += 1;
  }

  let totalGmvCents = 0;
  let completedOrders = 0;
  let confirmedOrders = 0;
  let pendingOrders = 0;
  let cancelledOrders = 0;
  let rejectedOrders = 0;

  const cuisineTotals = new Map<
    string,
    { revenueCents: number; orders: number }
  >();
  for (const name of ["Local", "Western", "Asian", "Drinks"]) {
    cuisineTotals.set(name, { revenueCents: 0, orders: 0 });
  }

  const dailyAll = new Map<string, { revenue: number; orders: number }>();
  const monthlyMap = new Map<
    string,
    { revenueCents: number; orders: number }
  >();

  for (const o of orders) {
    const row = companyMap.get(o.company_id);
    const cents = Number(o.total_cents || 0);
    const isCountedRevenue = revenueStatuses.has(o.status);

    if (o.status === "COMPLETED") completedOrders += 1;
    else if (o.status === "CONFIRMED") confirmedOrders += 1;
    else if (o.status === "PENDING_CONFIRMATION") pendingOrders += 1;
    else if (o.status === "CANCELLED") cancelledOrders += 1;
    else if (o.status === "REJECTED") rejectedOrders += 1;

    if (row) {
      row.ordersCount += 1;
      if (o.status === "COMPLETED") row.completedOrders += 1;
      if (isCountedRevenue) row.revenueCents += cents;
    }

    if (isCountedRevenue) {
      totalGmvCents += cents;
      const cuisine = companyCuisine.get(o.company_id) || "Local";
      const bucket = cuisineTotals.get(cuisine) ?? {
        revenueCents: 0,
        orders: 0,
      };
      bucket.revenueCents += cents;
      bucket.orders += 1;
      cuisineTotals.set(cuisine, bucket);
    }

    const d = new Date(o.created_at);
    const dk = dayKey(d);
    const dBucket = dailyAll.get(dk) ?? { revenue: 0, orders: 0 };
    dBucket.orders += 1;
    if (isCountedRevenue) dBucket.revenue += cents / 100;
    dailyAll.set(dk, dBucket);

    const ym = dk.slice(0, 7);
    const mBucket = monthlyMap.get(ym) ?? { revenueCents: 0, orders: 0 };
    mBucket.orders += 1;
    if (isCountedRevenue) mBucket.revenueCents += cents;
    monthlyMap.set(ym, mBucket);
  }

  let totalWasteQty = 0;
  let totalStockInQty = 0;
  for (const mv of movements) {
    const row = companyMap.get(mv.company_id);
    const qty = Math.abs(Number(mv.quantity || 0));
    if (mv.reason === "waste") {
      totalWasteQty += qty;
      if (row) row.wasteQty += qty;
    } else if (mv.reason === "receipt" || mv.reason === "opening") {
      totalStockInQty += qty;
      if (row) row.stockInQty += qty;
    }
  }

  for (const row of companyMap.values()) {
    row.wastePercent =
      row.stockInQty > 0
        ? Number(
            Math.min(100, (row.wasteQty / row.stockInQty) * 100).toFixed(1),
          )
        : 0;
  }

  const companyRows = [...companyMap.values()].sort(
    (a, b) => b.revenueCents - a.revenueCents || b.ordersCount - a.ordersCount,
  );

  const publishedCompanies = companyRows.filter((c) => c.published).length;
  const openKitchens = companyRows.filter((c) => c.kitchenOpen).length;
  const activeOrdersDenominator =
    completedOrders +
    confirmedOrders +
    pendingOrders +
    cancelledOrders +
    rejectedOrders;
  const validRevenueOrders = completedOrders + confirmedOrders;

  const cuisineShare = [...cuisineTotals.entries()]
    .map(([cuisine, v]) => ({
      cuisine,
      revenueCents: v.revenueCents,
      orders: v.orders,
      percent:
        totalGmvCents > 0
          ? Math.round((v.revenueCents / totalGmvCents) * 100)
          : 0,
    }))
    .filter((c) => c.revenueCents > 0 || c.orders > 0);

  const sortedDays = [...dailyAll.keys()].sort();
  const buildSeries = (days: string[]): AdminSeriesPoint[] => {
    const slice = days.length ? days : [dayKey(new Date())];
    return slice.map((dk) => {
      const b = dailyAll.get(dk) ?? { revenue: 0, orders: 0 };
      return {
        label: shortDayLabel(dk),
        revenue: Math.round(b.revenue),
        orders: b.orders,
      };
    });
  };

  const now = new Date();
  const cutoff30 = dayKey(new Date(now.getTime() - 29 * 86400000));
  const cutoff7 = dayKey(new Date(now.getTime() - 6 * 86400000));

  const sortedMonths = [...monthlyMap.keys()].sort().slice(-6);
  const monthlyOrders = sortedMonths.map((ym) => {
    const b = monthlyMap.get(ym) ?? { revenueCents: 0, orders: 0 };
    return {
      label: shortMonthLabel(ym),
      orders: b.orders,
      revenueCents: b.revenueCents,
    };
  });

  // Build real recent activity feed from companies, receipts, and orders
  const activity: AdminActivityItem[] = [];
  for (const c of companies.slice(0, 6)) {
    activity.push({
      id: `co-${c.id}`,
      time: c.created_at,
      actor: companyMap.get(c.id)?.ownerName || "Owner",
      action: `Registered ${c.name}`,
      status: c.published ? "published" : "draft",
    });
  }
  for (const r of receipts.slice(0, 5)) {
    const cname = companyMap.get(r.company_id)?.name || "Company";
    activity.push({
      id: `rec-${r.id}`,
      time: r.confirmed_at,
      actor: cname,
      action: "Confirmed supplier receipt",
      status: "completed",
    });
  }
  for (const o of orders.slice(0, 5)) {
    const cname = companyMap.get(o.company_id)?.name || "Company";
    activity.push({
      id: `ord-${o.id}`,
      time: o.created_at,
      actor: cname,
      action: `Order ${o.status.toLowerCase().replaceAll("_", " ")}`,
      status:
        o.status === "COMPLETED" || o.status === "CONFIRMED"
          ? "completed"
          : o.status === "PENDING_CONFIRMATION"
            ? "pending"
            : "draft",
    });
  }
  activity.sort((a, b) => b.time.localeCompare(a.time));

  return {
    generatedAt: new Date().toISOString(),
    totals: {
      gmvCents: totalGmvCents,
      orders: orders.length,
      completedOrders,
      confirmedOrders,
      pendingOrders,
      cancelledOrders,
      rejectedOrders,
      companies: companyRows.length,
      publishedCompanies,
      draftCompanies: companyRows.length - publishedCompanies,
      openKitchens,
      staff: memberships.filter((m) => m.active).length,
      menuItems: menuItems.length,
      ingredients: ingredients.length,
      receipts: receipts.length,
      suppliers: suppliers.length,
      totalWasteQty: Number(totalWasteQty.toFixed(2)),
      totalStockInQty: Number(totalStockInQty.toFixed(2)),
      wastePercent:
        totalStockInQty > 0
          ? Number(
              Math.min(100, (totalWasteQty / totalStockInQty) * 100).toFixed(1),
            )
          : 0,
      completionRate:
        activeOrdersDenominator > 0
          ? Math.round((completedOrders / activeOrdersDenominator) * 100)
          : 0,
      publishedRate:
        companyRows.length > 0
          ? Math.round((publishedCompanies / companyRows.length) * 100)
          : 0,
      openKitchenRate:
        companyRows.length > 0
          ? Math.round((openKitchens / companyRows.length) * 100)
          : 0,
      avgOrderCents:
        validRevenueOrders > 0
          ? Math.round(totalGmvCents / validRevenueOrders)
          : 0,
    },
    companies: companyRows,
    cuisineShare,
    series: {
      all: buildSeries(sortedDays.slice(-14)),
      "30d": buildSeries(sortedDays.filter((d) => d >= cutoff30).slice(-14)),
      "7d": buildSeries(sortedDays.filter((d) => d >= cutoff7)),
    },
    monthlyOrders,
    activity: activity.slice(0, 12),
  };
}
