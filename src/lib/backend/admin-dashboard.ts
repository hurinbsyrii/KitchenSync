import "server-only";
import type { User } from "@supabase/supabase-js";
import {
  bucketHour,
  countPeople,
  getKlParts,
  HOUR_LABELS,
  HOUR_SLOTS,
  peakBreakdown,
  peakHours,
  type AdminActivityEvent,
  type AdminPeakBreakdown,
  type AdminPeakSeries,
} from "@/lib/admin-metrics";
import { createAdminClient } from "@/lib/supabase/admin";
import { telegramProvider } from "@/lib/telegram-identity";

export type AdminCompanyRow = {
  id: string;
  name: string;
  registrationNumber: string;
  address: string;
  state: string;
  cuisine: string;
  published: boolean;
  kitchenOpen: boolean;
  createdAt: string;
  ownerName: string;
  ownerEmail: string;
  usersCount: number;
  activeUsersCount: number;
  initials: string;
  mapX: number;
  mapY: number;
};

export type AdminUserRow = {
  userId: string;
  companyId: string;
  companyName: string;
  name: string;
  email: string;
  role: "owner" | "employee";
  active: boolean;
  lastSignInAt: string | null;
  createdAt: string;
};

export type AdminFeedbackRow = {
  id: string;
  companyName: string;
  senderName: string;
  senderRole: string;
  category: string;
  message: string;
  status: "open" | "progress" | "resolved";
  adminReply: string;
  createdAt: string;
};

export type AdminNotificationItem = {
  id: string;
  title: string;
  detail: string;
  time: string;
  urgent: boolean;
  target: "approvals" | "feedback" | "performance" | "companies";
};

export type AdminDashboardData = {
  generatedAt: string;
  feedbackReady: boolean;
  totals: {
    totalUsers: number;
    activeUsers: number;
    disabledUsers: number;
    owners: number;
    staff: number;
    customers: number;
    companies: number;
    publishedCompanies: number;
    draftCompanies: number;
    openKitchens: number;
    openFeedback: number;
    totalEvents: number;
  };
  companies: AdminCompanyRow[];
  users: AdminUserRow[];
  regions: { state: string; count: number; users: number }[];
  peakHours: {
    today: AdminPeakSeries;
    weekend: AdminPeakSeries;
    avg: AdminPeakSeries;
  };
  peakBreakdown: {
    today: AdminPeakBreakdown;
    weekend: AdminPeakBreakdown;
    avg: AdminPeakBreakdown;
  };
  heatmap: {
    days: string[];
    hours: string[];
    cells: number[][];
    max: number;
  };
  feedback: AdminFeedbackRow[];
  notifications: AdminNotificationItem[];
};

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function makeInitials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "KS";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function detectState(address: string): string {
  const lower = address.toLowerCase();
  if (
    lower.includes("kuala lumpur") ||
    lower.includes("bukit jalil") ||
    lower.includes("kampung baru")
  )
    return "Kuala Lumpur";
  if (
    lower.includes("selangor") ||
    lower.includes("petaling") ||
    lower.includes("shah alam") ||
    lower.includes("subang")
  )
    return "Selangor";
  if (
    lower.includes("pulau pinang") ||
    lower.includes("penang") ||
    lower.includes("george town")
  )
    return "Penang";
  if (lower.includes("melaka") || lower.includes("malacca")) return "Melaka";
  if (lower.includes("johor")) return "Johor";
  if (lower.includes("perak") || lower.includes("ipoh")) return "Perak";
  if (lower.includes("sabah")) return "Sabah";
  if (lower.includes("sarawak")) return "Sarawak";
  return "Other";
}

function stateCoords(state: string, idx: number): { x: number; y: number } {
  const base: Record<string, { x: number; y: number }> = {
    Penang: { x: 24, y: 24 },
    Perak: { x: 32, y: 36 },
    Selangor: { x: 34, y: 50 },
    "Kuala Lumpur": { x: 43, y: 53 },
    Melaka: { x: 56, y: 66 },
    Johor: { x: 74, y: 74 },
    Sabah: { x: 84, y: 24 },
    Sarawak: { x: 72, y: 42 },
    Other: { x: 50, y: 46 },
  };
  const anchor = base[state] ?? base.Other;
  const jitterX = ((idx % 3) - 1) * 5.5;
  const jitterY = (Math.floor(idx / 3) % 2) * 5 - 2;
  return {
    x: Math.min(90, Math.max(10, anchor.x + jitterX)),
    y: Math.min(82, Math.max(16, anchor.y + jitterY)),
  };
}

async function listAllUsers(admin: ReturnType<typeof createAdminClient>) {
  const users: User[] = [];
  const perPage = 1000;
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < perPage) return users;
  }
}

export async function getAdminDashboardData(): Promise<AdminDashboardData> {
  const admin = createAdminClient();

  const [
    companiesRes,
    membershipsRes,
    profilesRes,
    ordersRes,
    receiptsRes,
    movementsRes,
    users,
    feedbackRes,
  ] = await Promise.all([
    admin
      .from("companies")
      .select(
        "id,name,registration_number,address,cuisine,published,kitchen_open,created_at",
      )
      .order("created_at", { ascending: false }),
    admin
      .from("company_memberships")
      .select("user_id,company_id,role,active,created_at")
      .order("created_at", { ascending: false }),
    admin.from("profiles").select("id,full_name"),
    admin
      .from("orders")
      .select("created_at")
      .order("created_at", { ascending: false })
      .limit(1000),
    admin
      .from("receipts")
      .select("confirmed_at")
      .order("confirmed_at", { ascending: false })
      .limit(1000),
    admin
      .from("stock_movements")
      .select("created_at")
      .order("created_at", { ascending: false })
      .limit(1000),
    listAllUsers(admin),
    admin
      .from("support_feedback")
      .select(
        "id,company_id,sender_name,sender_role,category,message,status,admin_reply,created_at",
      )
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  if (companiesRes.error) throw companiesRes.error;
  if (membershipsRes.error) throw membershipsRes.error;
  if (profilesRes.error) throw profilesRes.error;
  if (ordersRes.error) throw ordersRes.error;
  if (receiptsRes.error) throw receiptsRes.error;
  if (movementsRes.error) throw movementsRes.error;

  const companies = companiesRes.data ?? [];
  const memberships = membershipsRes.data ?? [];
  const profiles = new Map(
    (profilesRes.data ?? []).map((p) => [p.id, p.full_name || ""]),
  );
  const authUsers = new Map(
    users.map((u) => [
      u.id,
      { email: u.email || "-", lastSignInAt: u.last_sign_in_at ?? null },
    ]),
  );

  const stateCounters = new Map<string, number>();
  const companyMap = new Map<string, AdminCompanyRow>();
  for (const c of companies) {
    const state = detectState(c.address || "");
    const seen = stateCounters.get(state) ?? 0;
    stateCounters.set(state, seen + 1);
    const coords = stateCoords(state, seen);
    companyMap.set(c.id, {
      id: c.id,
      name: c.name,
      registrationNumber: c.registration_number,
      address: c.address || "-",
      state,
      cuisine: c.cuisine || "Local",
      published: Boolean(c.published),
      kitchenOpen: Boolean(c.kitchen_open),
      createdAt: c.created_at,
      ownerName: "-",
      ownerEmail: "-",
      usersCount: 0,
      activeUsersCount: 0,
      initials: makeInitials(c.name),
      mapX: coords.x,
      mapY: coords.y,
    });
  }

  const userRows: AdminUserRow[] = [];

  for (const m of memberships) {
    const co = companyMap.get(m.company_id);
    const auth = authUsers.get(m.user_id);
    const name = profiles.get(m.user_id) || auth?.email.split("@")[0] || "User";
    const email = auth?.email || "-";
    if (co) {
      co.usersCount += 1;
      if (m.active) co.activeUsersCount += 1;
      if (m.role === "owner") {
        co.ownerName = name;
        co.ownerEmail = email;
      }
    }
    userRows.push({
      userId: m.user_id,
      companyId: m.company_id,
      companyName: co?.name || "Unknown",
      name,
      email,
      role: m.role === "owner" ? "owner" : "employee",
      active: Boolean(m.active),
      lastSignInAt: auth?.lastSignInAt ?? null,
      createdAt: m.created_at,
    });
  }

  const people = countPeople(
    memberships,
    users
      .filter((user) => user.app_metadata.providers?.includes(telegramProvider))
      .map((user) => user.id),
  );

  const companyRows = [...companyMap.values()].sort(
    (a, b) => b.usersCount - a.usersCount || a.name.localeCompare(b.name),
  );

  // Regional spread from real addresses
  const regionMap = new Map<string, { count: number; users: number }>();
  for (const c of companyRows) {
    const b = regionMap.get(c.state) ?? { count: 0, users: 0 };
    b.count += 1;
    b.users += c.usersCount;
    regionMap.set(c.state, b);
  }
  const regions = [...regionMap.entries()]
    .map(([state, v]) => ({ state, count: v.count, users: v.users }))
    .sort((a, b) => b.count - a.count || b.users - a.users);

  // Real Peak Hours & Weekly Heatmap from orders + receipts + stock_movements
  const activityEvents: AdminActivityEvent[] = [
    ...(ordersRes.data ?? [])
      .filter((o) => Boolean(o.created_at))
      .map((o) => ({ timestamp: o.created_at, kind: "order" as const })),
    ...(receiptsRes.data ?? [])
      .filter((r) => Boolean(r.confirmed_at))
      .map((r) => ({ timestamp: r.confirmed_at, kind: "receipt" as const })),
    ...(movementsRes.data ?? [])
      .filter((m) => Boolean(m.created_at))
      .map((m) => ({ timestamp: m.created_at, kind: "stock" as const })),
  ];
  const timestamps = activityEvents.map((e) => e.timestamp);

  const heatCells: number[][] = Array.from({ length: 7 }, () =>
    Array(HOUR_SLOTS.length).fill(0),
  );

  for (const ts of timestamps) {
    const parts = getKlParts(ts);
    const hi = bucketHour(parts.hour);
    heatCells[parts.dayIdx][hi] += 1;
  }

  let heatMax = 0;
  for (const row of heatCells) {
    for (const v of row) {
      if (v > heatMax) heatMax = v;
    }
  }

  const peaks = peakHours(timestamps);
  const breakdowns = peakBreakdown(activityEvents);

  // Feedback (graceful if migration not applied yet)
  const feedbackReady = !feedbackRes.error;
  const feedbackRows: AdminFeedbackRow[] = feedbackReady
    ? (feedbackRes.data ?? []).map((f) => ({
        id: f.id,
        companyName:
          (f.company_id ? companyMap.get(f.company_id)?.name : null) ||
          "General",
        senderName: f.sender_name || "User",
        senderRole: f.sender_role || "owner",
        category: f.category || "Support",
        message: f.message,
        status:
          f.status === "progress" || f.status === "resolved"
            ? f.status
            : "open",
        adminReply: f.admin_reply || "",
        createdAt: f.created_at,
      }))
    : [];

  const publishedCompanies = companyRows.filter((c) => c.published).length;
  const draftCompanies = companyRows.length - publishedCompanies;
  const openKitchens = companyRows.filter((c) => c.kitchenOpen).length;
  const openFeedback = feedbackRows.filter(
    (f) => f.status !== "resolved",
  ).length;

  // Real notifications derived from live DB state
  const notifications: AdminNotificationItem[] = [];
  if (draftCompanies > 0) {
    notifications.push({
      id: "notif-drafts",
      title: `${draftCompanies} draft ${draftCompanies === 1 ? "company" : "companies"} pending publish`,
      detail: "Review in Approvals to make visible to customers.",
      time: "Live",
      urgent: true,
      target: "approvals",
    });
  }
  if (openFeedback > 0) {
    notifications.push({
      id: "notif-fb",
      title: `${openFeedback} open feedback ${openFeedback === 1 ? "ticket" : "tickets"}`,
      detail: "Users submitted support requests waiting for reply.",
      time: "Live",
      urgent: true,
      target: "feedback",
    });
  }
  notifications.push({
    id: "notif-peak",
    title: peaks.avg.totalEvents
      ? `Peak activity at ${peaks.avg.peakLabel} this week`
      : "No activity in the last 7 days",
    detail: `${timestamps.length} restaurant activities recorded across ${companyRows.length} companies.`,
    time: "Live",
    urgent: false,
    target: "performance",
  });
  notifications.push({
    id: "notif-companies",
    title: `${publishedCompanies} of ${companyRows.length} companies published`,
    detail: `${people.activeUsers} active users across ${regions.length} regions.`,
    time: "Live",
    urgent: false,
    target: "companies",
  });

  return {
    generatedAt: new Date().toISOString(),
    feedbackReady,
    totals: {
      ...people,
      companies: companyRows.length,
      publishedCompanies,
      draftCompanies,
      openKitchens,
      openFeedback,
      totalEvents: timestamps.length,
    },
    companies: companyRows,
    users: userRows,
    regions,
    peakHours: peaks,
    peakBreakdown: breakdowns,
    heatmap: {
      days: DAY_LABELS,
      hours: HOUR_LABELS,
      cells: heatCells,
      max: Math.max(1, heatMax),
    },
    feedback: feedbackRows,
    notifications,
  };
}
