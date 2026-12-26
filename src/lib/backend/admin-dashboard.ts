import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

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

export type AdminPeakSeries = {
  labels: string[];
  counts: number[];
  peakLabel: string;
  peakCount: number;
  totalEvents: number;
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
  heatmap: {
    days: string[];
    hours: string[];
    cells: number[][];
    max: number;
  };
  feedback: AdminFeedbackRow[];
  notifications: AdminNotificationItem[];
};

const HOUR_SLOTS = [8, 10, 12, 14, 16, 18, 20, 22];
const HOUR_LABELS = [
  "8 AM",
  "10 AM",
  "12 PM",
  "2 PM",
  "4 PM",
  "6 PM",
  "8 PM",
  "10 PM",
];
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

function getKlParts(iso: string) {
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kuala_Lumpur",
    weekday: "short",
    hour: "2-digit",
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const hourNum = Number(get("hour")) % 24;
  const dayKey = `${get("year")}-${get("month")}-${get("day")}`;
  const weekdayMap: Record<string, number> = {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  };
  return {
    hour: hourNum,
    dayIdx: weekdayMap[get("weekday")] ?? 0,
    dayKey,
  };
}

function bucketHour(hour: number) {
  let best = 0;
  let diff = Infinity;
  for (let i = 0; i < HOUR_SLOTS.length; i++) {
    const d = Math.abs(hour - HOUR_SLOTS[i]);
    if (d < diff) {
      diff = d;
      best = i;
    }
  }
  return best;
}

function buildPeakSeries(counts: number[], divisor = 1): AdminPeakSeries {
  const scaled = counts.map((c) => Math.round(c / divisor));
  let maxIdx = 0;
  let maxVal = -1;
  scaled.forEach((v, i) => {
    if (v > maxVal) {
      maxVal = v;
      maxIdx = i;
    }
  });
  const total = scaled.reduce((a, b) => a + b, 0);
  return {
    labels: HOUR_LABELS,
    counts: scaled,
    peakLabel: maxVal > 0 ? HOUR_LABELS[maxIdx] : "—",
    peakCount: Math.max(0, maxVal),
    totalEvents: total,
  };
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
    usersRes,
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
    admin.from("orders").select("created_at").limit(1000),
    admin.from("receipts").select("confirmed_at").limit(1000),
    admin.from("stock_movements").select("created_at").limit(1000),
    admin.auth.admin.listUsers({ perPage: 200 }),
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
    (usersRes.data?.users ?? []).map((u) => [
      u.id,
      { email: u.email || "—", lastSignInAt: u.last_sign_in_at ?? null },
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
      address: c.address || "—",
      state,
      cuisine: c.cuisine || "Local",
      published: Boolean(c.published),
      kitchenOpen: Boolean(c.kitchen_open),
      createdAt: c.created_at,
      ownerName: "—",
      ownerEmail: "—",
      usersCount: 0,
      activeUsersCount: 0,
      initials: makeInitials(c.name),
      mapX: coords.x,
      mapY: coords.y,
    });
  }

  const userRows: AdminUserRow[] = [];
  let activeUsers = 0;
  let disabledUsers = 0;
  let owners = 0;
  let staff = 0;

  for (const m of memberships) {
    const co = companyMap.get(m.company_id);
    const auth = authUsers.get(m.user_id);
    const name = profiles.get(m.user_id) || auth?.email.split("@")[0] || "User";
    const email = auth?.email || "—";
    if (m.active) activeUsers += 1;
    else disabledUsers += 1;
    if (m.role === "owner") owners += 1;
    else staff += 1;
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
  const timestamps: string[] = [
    ...(ordersRes.data ?? []).map((o) => o.created_at),
    ...(receiptsRes.data ?? []).map((r) => r.confirmed_at),
    ...(movementsRes.data ?? []).map((m) => m.created_at),
  ].filter(Boolean);

  const todayKey = getKlParts(new Date().toISOString()).dayKey;
  const todayBuckets = Array(HOUR_SLOTS.length).fill(0) as number[];
  const weekendBuckets = Array(HOUR_SLOTS.length).fill(0) as number[];
  const allBuckets = Array(HOUR_SLOTS.length).fill(0) as number[];
  const heatCells: number[][] = Array.from({ length: 7 }, () =>
    Array(HOUR_SLOTS.length).fill(0),
  );
  const distinctDays = new Set<string>();

  for (const ts of timestamps) {
    const parts = getKlParts(ts);
    const hi = bucketHour(parts.hour);
    allBuckets[hi] += 1;
    heatCells[parts.dayIdx][hi] += 1;
    distinctDays.add(parts.dayKey);
    if (parts.dayKey === todayKey) todayBuckets[hi] += 1;
    if (parts.dayIdx === 5 || parts.dayIdx === 6) weekendBuckets[hi] += 1;
  }

  let heatMax = 0;
  for (const row of heatCells) {
    for (const v of row) {
      if (v > heatMax) heatMax = v;
    }
  }

  const daysDivisor = Math.max(1, Math.min(7, distinctDays.size || 1));
  const peakToday = buildPeakSeries(
    todayBuckets.some((v) => v > 0) ? todayBuckets : allBuckets,
    todayBuckets.some((v) => v > 0) ? 1 : daysDivisor,
  );
  const peakWeekend = buildPeakSeries(weekendBuckets, 1);
  const peakAvg = buildPeakSeries(allBuckets, daysDivisor);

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
    title: `Peak activity at ${peakAvg.peakLabel}`,
    detail: `${timestamps.length} real system events tracked across ${companyRows.length} companies.`,
    time: "Live",
    urgent: false,
    target: "performance",
  });
  notifications.push({
    id: "notif-companies",
    title: `${publishedCompanies} of ${companyRows.length} companies published`,
    detail: `${activeUsers} active user accounts across ${regions.length} regions.`,
    time: "Live",
    urgent: false,
    target: "companies",
  });

  return {
    generatedAt: new Date().toISOString(),
    feedbackReady,
    totals: {
      totalUsers: memberships.length,
      activeUsers,
      disabledUsers,
      owners,
      staff,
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
    peakHours: {
      today: peakToday,
      weekend: peakWeekend,
      avg: peakAvg,
    },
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
