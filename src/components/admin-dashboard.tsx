"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  BarChart3,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  LayoutGrid,
  LogOut,
  Menu,
  PanelLeft,
  PieChart,
  Search,
  ShieldCheck,
  ShoppingCart,
  Wallet,
  X,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import BrandLogo from "@/components/brand-logo";
import { api } from "@/lib/backend/client";
import type {
  AdminCompanyRow,
  AdminDashboardData,
} from "@/lib/backend/admin-dashboard";
import "./admin-dashboard.css";

type AdminView =
  | "overview"
  | "analytics"
  | "companies"
  | "approvals"
  | "reports"
  | "logs";
type PeriodKey = "all" | "30d" | "7d";
type DrawerState =
  | { kind: "none" }
  | { kind: "kpi"; key: "gmv" | "orders" | "companies" | "draft" }
  | { kind: "company"; id: string }
  | { kind: "chart" }
  | { kind: "cuisine" }
  | { kind: "health" }
  | { kind: "account" };

const CUISINE_COLORS: Record<string, string> = {
  Local: "#243b27",
  Western: "#426b47",
  Asian: "#b5d0ae",
  Drinks: "#dd8e58",
};

function rm(cents: number) {
  return `RM ${(cents / 100).toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
function rmShort(cents: number) {
  return `RM ${Math.round(cents / 100).toLocaleString("en-MY")}`;
}
function fmt(n: number) {
  return n.toLocaleString("en-MY");
}
function formatShortTime(iso: string) {
  return new Date(iso).toLocaleString("en-MY", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function downloadCsv(filename: string, rows: (string | number)[][]) {
  const csv = rows
    .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function MiniRing({ pct, color }: { pct: number; color: string }) {
  const r = 24;
  const circ = 2 * Math.PI * r;
  return (
    <div className="ks-admin-ring">
      <svg viewBox="0 0 64 64" width={64} height={64} aria-hidden="true">
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke="#e6ebe4"
          strokeWidth="6"
        />
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={`${(Math.min(100, Math.max(0, pct)) / 100) * circ} ${circ}`}
          transform="rotate(-90 32 32)"
        />
      </svg>
      <span>{pct}%</span>
    </div>
  );
}

export default function AdminDashboard({
  data,
  adminEmail,
}: {
  data: AdminDashboardData;
  adminEmail: string;
}) {
  const router = useRouter();
  const [view, setView] = useState<AdminView>("overview");
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [period, setPeriod] = useState<PeriodKey>("all");
  const [metric, setMetric] = useState<"revenue" | "orders">("revenue");
  const [search, setSearch] = useState("");
  const [cuisineFilter, setCuisineFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [drawer, setDrawer] = useState<DrawerState>({ kind: "none" });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(""), 2400);
  };

  const seriesData = data.series[period];
  const filteredCompanies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.companies.filter((c) => {
      if (cuisineFilter !== "all" && c.cuisine !== cuisineFilter) return false;
      if (statusFilter === "published" && !c.published) return false;
      if (statusFilter === "draft" && c.published) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.ownerName.toLowerCase().includes(q) ||
        c.registrationNumber.toLowerCase().includes(q) ||
        c.ownerEmail.toLowerCase().includes(q)
      );
    });
  }, [data.companies, search, cuisineFilter, statusFilter]);

  const draftCompanies = useMemo(
    () => data.companies.filter((c) => !c.published),
    [data.companies],
  );

  const selectedCompany: AdminCompanyRow | undefined =
    drawer.kind === "company"
      ? data.companies.find((c) => c.id === drawer.id)
      : undefined;

  async function togglePublish(company: AdminCompanyRow) {
    setBusyId(company.id);
    try {
      const res = await fetch("/api/admin/companies/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId: company.id,
          published: !company.published,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Update failed.");
      showToast(
        `${company.name} · ${company.published ? "Unpublished" : "Published"}`,
      );
      router.refresh();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Update failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await api("auth/logout", {});
      router.replace("/login");
      router.refresh();
    } catch {
      showToast("Could not sign out.");
      setSigningOut(false);
    }
  }

  function exportCompaniesCsv() {
    const rows: (string | number)[][] = [
      [
        "Company",
        "Registration No",
        "Owner",
        "Email",
        "Cuisine",
        "Staff",
        "Menu Items",
        "Ingredients",
        "Receipts",
        "Orders",
        "Revenue (RM)",
        "Waste %",
        "Published",
      ],
      ...data.companies.map((c) => [
        c.name,
        c.registrationNumber,
        c.ownerName,
        c.ownerEmail,
        c.cuisine,
        c.staffCount,
        c.menuCount,
        c.ingredientCount,
        c.receiptCount,
        c.ordersCount,
        (c.revenueCents / 100).toFixed(2),
        c.wastePercent,
        c.published ? "Published" : "Draft",
      ]),
    ];
    downloadCsv("kitchensync-companies-report.csv", rows);
    showToast("CSV downloaded");
  }

  function exportCuisineCsv() {
    const rows: (string | number)[][] = [
      ["Cuisine", "Orders", "Revenue (RM)", "Share %"],
      ...data.cuisineShare.map((c) => [
        c.cuisine,
        c.orders,
        (c.revenueCents / 100).toFixed(2),
        c.percent,
      ]),
    ];
    downloadCsv("kitchensync-cuisine-report.csv", rows);
    showToast("CSV downloaded");
  }

  function exportWasteCsv() {
    const rows: (string | number)[][] = [
      ["Company", "Stock In Qty", "Waste Qty", "Waste %"],
      ...data.companies.map((c) => [
        c.name,
        c.stockInQty,
        c.wasteQty,
        c.wastePercent,
      ]),
    ];
    downloadCsv("kitchensync-waste-report.csv", rows);
    showToast("CSV downloaded");
  }

  function navButton(
    target: AdminView,
    label: string,
    icon: ReactNode,
    badge?: number,
    badgeTone?: "green",
  ) {
    return (
      <button
        type="button"
        className="ks-admin-nav-btn"
        aria-current={view === target ? "page" : undefined}
        onClick={() => {
          setView(target);
          setMobileOpen(false);
        }}
      >
        <span className="ks-admin-nav-icon">{icon}</span>
        <span className="ks-admin-nav-text">{label}</span>
        {badge !== undefined && badge > 0 && (
          <span
            className={`ks-admin-badge${badgeTone === "green" ? " green" : ""}`}
          >
            {badge}
          </span>
        )}
      </button>
    );
  }

  /* Donut SVG arcs */
  const donutRadius = 60;
  const donutCirc = 2 * Math.PI * donutRadius;
  const donutTotal = data.totals.gmvCents || 1;
  const donutSlices = data.cuisineShare.map((s, idx) => {
    const prevSum = data.cuisineShare
      .slice(0, idx)
      .reduce((acc, item) => acc + item.revenueCents, 0);
    const len = (s.revenueCents / donutTotal) * donutCirc;
    const offset = (prevSum / donutTotal) * donutCirc;
    return (
      <circle
        key={s.cuisine}
        cx="79"
        cy="79"
        r={donutRadius}
        fill="none"
        stroke={CUISINE_COLORS[s.cuisine] ?? "#426b47"}
        strokeWidth="20"
        strokeDasharray={`${len} ${donutCirc - len}`}
        strokeDashoffset={-offset}
        transform="rotate(-90 79 79)"
      />
    );
  });

  /* Drawer content */
  const renderDrawerContent = () => {
    if (drawer.kind === "none") return null;

    if (drawer.kind === "kpi") {
      if (drawer.key === "gmv") {
        return {
          title: "Platform GMV (Gross Merchandise Value)",
          subtitle: "Total sales across all restaurants",
          body: (
            <>
              <div className="ks-admin-explainer">
                <strong>What is GMV?</strong>
                Gross Merchandise Value is the total value of all customer food
                orders placed across every registered restaurant on KitchenSync.
                This counts Confirmed, Preparing, Ready, and Completed orders.
                Note: GMV is the restaurants&apos; combined sales, not
                KitchenSync&apos;s own profit or fees.
              </div>
              <div className="ks-admin-detail-grid">
                <div className="ks-admin-detail-stat">
                  <small>Total GMV</small>
                  <strong>{rm(data.totals.gmvCents)}</strong>
                </div>
                <div className="ks-admin-detail-stat">
                  <small>Avg Order Value (AOV)</small>
                  <strong>{rm(data.totals.avgOrderCents)}</strong>
                </div>
              </div>
              <div className="ks-admin-term-item">
                <strong>Average Order Value (AOV)</strong>
                Total GMV divided by the number of valid revenue orders — shows
                how much a customer spends per order on average.
              </div>
              <dl className="ks-admin-kv">
                {data.companies.map((c) => (
                  <div className="ks-admin-kv-row" key={c.id}>
                    <span>{c.name}</span>
                    <strong>{rm(c.revenueCents)}</strong>
                  </div>
                ))}
              </dl>
            </>
          ),
          foot: (
            <>
              <button
                type="button"
                className="ks-admin-btn"
                onClick={() => setDrawer({ kind: "none" })}
              >
                Close
              </button>
              <button
                type="button"
                className="ks-admin-btn ks-admin-btn-primary"
                onClick={exportCompaniesCsv}
              >
                CSV ↓
              </button>
            </>
          ),
        };
      }
      if (drawer.key === "orders") {
        return {
          title: "Orders Breakdown",
          subtitle: `${fmt(data.totals.orders)} total orders`,
          body: (
            <>
              <div className="ks-admin-explainer">
                <strong>What does Orders mean?</strong>
                Every customer order submitted across all restaurants on
                KitchenSync, grouped by its current kitchen status.
              </div>
              <div className="ks-admin-detail-grid">
                <div className="ks-admin-detail-stat">
                  <small>Completed</small>
                  <strong>{data.totals.completedOrders}</strong>
                </div>
                <div className="ks-admin-detail-stat">
                  <small>Confirmed</small>
                  <strong>{data.totals.confirmedOrders}</strong>
                </div>
                <div className="ks-admin-detail-stat">
                  <small>Pending Confirmation</small>
                  <strong>{data.totals.pendingOrders}</strong>
                </div>
                <div className="ks-admin-detail-stat">
                  <small>Cancelled / Rejected</small>
                  <strong>
                    {data.totals.cancelledOrders + data.totals.rejectedOrders}
                  </strong>
                </div>
              </div>
              <div className="ks-admin-term-list">
                <div className="ks-admin-term-item">
                  <strong>Completed ({data.totals.completionRate}%)</strong>
                  Orders finished and handed over to the customer.
                </div>
                <div className="ks-admin-term-item">
                  <strong>Confirmed</strong>
                  Accepted by the restaurant and currently in kitchen workflow.
                </div>
                <div className="ks-admin-term-item">
                  <strong>Pending Confirmation</strong>
                  Waiting for the restaurant staff to accept or reject.
                </div>
                <div className="ks-admin-term-item">
                  <strong>Cancelled / Rejected</strong>
                  Orders that did not proceed (excluded from GMV).
                </div>
              </div>
            </>
          ),
        };
      }
      if (drawer.key === "companies") {
        return {
          title: "Registered Companies (Tenants)",
          subtitle: "Multi-tenant platform directory",
          body: (
            <>
              <div className="ks-admin-explainer">
                <strong>What is a Company / Tenant?</strong>
                Each restaurant business registered on KitchenSync is a separate
                tenant. Owners can only see their own company data, while you as
                System Admin can oversee all of them here.
              </div>
              <div className="ks-admin-detail-grid">
                <div className="ks-admin-detail-stat">
                  <small>Total Registered</small>
                  <strong>{data.totals.companies}</strong>
                </div>
                <div className="ks-admin-detail-stat">
                  <small>Published (Live)</small>
                  <strong>{data.totals.publishedCompanies}</strong>
                </div>
                <div className="ks-admin-detail-stat">
                  <small>Kitchen Open Now</small>
                  <strong>{data.totals.openKitchens}</strong>
                </div>
                <div className="ks-admin-detail-stat">
                  <small>Active Staff Users</small>
                  <strong>{data.totals.staff}</strong>
                </div>
              </div>
              <div className="ks-admin-term-list">
                <div className="ks-admin-term-item">
                  <strong>Published (Live)</strong>
                  Visible to customers and able to receive online orders.
                </div>
                <div className="ks-admin-term-item">
                  <strong>Kitchen Open</strong>
                  Restaurants currently switched open to accept new orders.
                </div>
                <div className="ks-admin-term-item">
                  <strong>Active Staff</strong>
                  Total active owner and employee accounts across all companies.
                </div>
              </div>
            </>
          ),
          foot: (
            <>
              <button
                type="button"
                className="ks-admin-btn"
                onClick={() => setDrawer({ kind: "none" })}
              >
                Close
              </button>
              <button
                type="button"
                className="ks-admin-btn ks-admin-btn-primary"
                onClick={() => {
                  setDrawer({ kind: "none" });
                  setView("companies");
                }}
              >
                View All
              </button>
            </>
          ),
        };
      }
      return {
        title: "Draft (Unpublished) Companies",
        subtitle: `${draftCompanies.length} not live yet`,
        body: (
          <>
            <div className="ks-admin-explainer">
              <strong>What does Draft mean?</strong>
              A Draft company has registered on KitchenSync but is not yet
              visible to customers. It stays hidden until its setup is ready and
              an admin publishes it.
            </div>
            {draftCompanies.length ? (
              <div className="ks-admin-feed">
                {draftCompanies.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="ks-admin-feed-item"
                    onClick={() => setDrawer({ kind: "company", id: c.id })}
                  >
                    <span className="ks-admin-mono">{c.initials}</span>
                    <strong>{c.name}</strong>
                    <span className="ks-admin-status draft">Draft</span>
                  </button>
                ))}
              </div>
            ) : (
              <p style={{ margin: 0, color: "#6b7067", fontSize: 13 }}>
                All registered companies are currently published and live.
              </p>
            )}
          </>
        ),
      };
    }

    if (drawer.kind === "company" && selectedCompany) {
      return {
        title: selectedCompany.name,
        subtitle: `Reg ${selectedCompany.registrationNumber}`,
        body: (
          <>
            <div className="ks-admin-explainer">
              <strong>Company Status</strong>
              {selectedCompany.published
                ? "Published (Live): customers can browse this restaurant's menu and place orders."
                : "Draft: hidden from customers until you click Publish below."}
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <span style={{ fontSize: 12, color: "#6b7067" }}>Status</span>
              <span
                className={`ks-admin-status ${selectedCompany.published ? "published" : "draft"}`}
              >
                {selectedCompany.published ? "Published" : "Draft"}
              </span>
            </div>
            <div className="ks-admin-detail-grid">
              <div className="ks-admin-detail-stat">
                <small>Company Revenue</small>
                <strong>{rmShort(selectedCompany.revenueCents)}</strong>
              </div>
              <div className="ks-admin-detail-stat">
                <small>Total Orders</small>
                <strong>{selectedCompany.ordersCount}</strong>
              </div>
              <div className="ks-admin-detail-stat">
                <small>Active Staff</small>
                <strong>{selectedCompany.staffCount}</strong>
              </div>
              <div className="ks-admin-detail-stat">
                <small>Waste Rate</small>
                <strong>{selectedCompany.wastePercent}%</strong>
              </div>
            </div>
            <div className="ks-admin-term-item">
              <strong>Waste Rate ({selectedCompany.wastePercent}%)</strong>
              Share of received/opening stock recorded as wasted (
              {selectedCompany.wasteQty} wasted out of{" "}
              {selectedCompany.stockInQty} stocked in). Lower is better.
            </div>
            <dl className="ks-admin-kv">
              <div className="ks-admin-kv-row">
                <span>Owner</span>
                <strong>{selectedCompany.ownerName}</strong>
              </div>
              <div className="ks-admin-kv-row">
                <span>Email</span>
                <strong>{selectedCompany.ownerEmail}</strong>
              </div>
              <div className="ks-admin-kv-row">
                <span>Cuisine</span>
                <strong>{selectedCompany.cuisine}</strong>
              </div>
              <div className="ks-admin-kv-row">
                <span>Menu Items</span>
                <strong>{selectedCompany.menuCount}</strong>
              </div>
              <div className="ks-admin-kv-row">
                <span>Ingredients</span>
                <strong>{selectedCompany.ingredientCount}</strong>
              </div>
              <div className="ks-admin-kv-row">
                <span>Receipts Scanned</span>
                <strong>{selectedCompany.receiptCount}</strong>
              </div>
              <div className="ks-admin-kv-row">
                <span>Suppliers</span>
                <strong>{selectedCompany.supplierCount}</strong>
              </div>
              <div className="ks-admin-kv-row">
                <span>Address</span>
                <strong style={{ maxWidth: 210, textAlign: "right" }}>
                  {selectedCompany.address}
                </strong>
              </div>
            </dl>
          </>
        ),
        foot: (
          <>
            <button
              type="button"
              className="ks-admin-btn"
              onClick={() => setDrawer({ kind: "none" })}
            >
              Close
            </button>
            <button
              type="button"
              disabled={busyId === selectedCompany.id}
              className={`ks-admin-btn ${selectedCompany.published ? "ks-admin-btn-danger" : "ks-admin-btn-hunter"}`}
              onClick={() => togglePublish(selectedCompany)}
            >
              {busyId === selectedCompany.id
                ? "Saving…"
                : selectedCompany.published
                  ? "Unpublish"
                  : "Publish"}
            </button>
          </>
        ),
      };
    }

    if (drawer.kind === "chart") {
      return {
        title:
          metric === "revenue" ? "Daily Revenue Trend" : "Daily Orders Trend",
        subtitle: `Filter: ${period === "all" ? "All Time" : period === "30d" ? "Last 30 Days" : "Last 7 Days"}`,
        body: (
          <>
            <div className="ks-admin-explainer">
              <strong>
                What is {metric === "revenue" ? "Revenue" : "Orders"} Trend?
              </strong>
              {metric === "revenue"
                ? "Shows combined daily sales (GMV) from all restaurants. Only Confirmed, Preparing, Ready, and Completed orders are included."
                : "Shows total daily customer orders placed across all registered restaurants, including pending and cancelled orders."}
            </div>
            <dl className="ks-admin-kv">
              {seriesData.map((p) => (
                <div className="ks-admin-kv-row" key={p.label}>
                  <span>{p.label}</span>
                  <strong>
                    {metric === "revenue"
                      ? `RM ${fmt(p.revenue)}`
                      : `${fmt(p.orders)} orders`}
                  </strong>
                </div>
              ))}
            </dl>
          </>
        ),
      };
    }

    if (drawer.kind === "cuisine") {
      return {
        title: "Cuisine GMV Share",
        subtitle: "Sales split by restaurant category",
        body: (
          <>
            <div className="ks-admin-explainer">
              <strong>What does Cuisine Share show?</strong>
              The percentage of total platform GMV generated by each restaurant
              cuisine category (Local, Western, Asian, Drinks). Helps identify
              which food categories drive the most demand.
            </div>
            <div className="ks-admin-bars">
              {data.cuisineShare.map((c) => (
                <div key={c.cuisine}>
                  <div className="ks-admin-bar-meta">
                    <strong>
                      {c.cuisine} ({c.orders} orders)
                    </strong>
                    <span>
                      {rmShort(c.revenueCents)} ({c.percent}%)
                    </span>
                  </div>
                  <div className="ks-admin-bar-track">
                    <div
                      className="ks-admin-bar-fill"
                      style={{
                        width: `${c.percent}%`,
                        background: CUISINE_COLORS[c.cuisine] ?? "#426b47",
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </>
        ),
        foot: (
          <>
            <button
              type="button"
              className="ks-admin-btn"
              onClick={() => setDrawer({ kind: "none" })}
            >
              Close
            </button>
            <button
              type="button"
              className="ks-admin-btn ks-admin-btn-primary"
              onClick={exportCuisineCsv}
            >
              CSV ↓
            </button>
          </>
        ),
      };
    }

    if (drawer.kind === "health") {
      return {
        title: "Platform Health",
        subtitle: "Overall operational check across all tenants",
        body: (
          <>
            <div className="ks-admin-explainer">
              <strong>What is Platform Health?</strong>
              A quick &ldquo;is everything running smoothly?&rdquo; summary
              calculated live from all companies, orders, and stock movement
              records in your Supabase database.
            </div>
            <div className="ks-admin-detail-grid">
              <div className="ks-admin-detail-stat">
                <small>Published Rate</small>
                <strong>{data.totals.publishedRate}%</strong>
              </div>
              <div className="ks-admin-detail-stat">
                <small>Kitchen Open Rate</small>
                <strong>{data.totals.openKitchenRate}%</strong>
              </div>
              <div className="ks-admin-detail-stat">
                <small>Completion Rate</small>
                <strong>{data.totals.completionRate}%</strong>
              </div>
              <div className="ks-admin-detail-stat">
                <small>Waste Rate</small>
                <strong>{data.totals.wastePercent}%</strong>
              </div>
            </div>
            <div className="ks-admin-term-list">
              <div className="ks-admin-term-item">
                <strong>Published Rate (Live)</strong>
                Percentage of registered companies that are published and
                visible to customers ({data.totals.publishedCompanies} of{" "}
                {data.totals.companies}).
              </div>
              <div className="ks-admin-term-item">
                <strong>Kitchen Open Rate</strong>
                Percentage of restaurants currently switched open to accept
                incoming orders ({data.totals.openKitchens} of{" "}
                {data.totals.companies}).
              </div>
              <div className="ks-admin-term-item">
                <strong>Completion Rate (Done)</strong>
                Percentage of all placed orders that reached Completed status (
                {data.totals.completedOrders} of {data.totals.orders}).
              </div>
              <div className="ks-admin-term-item">
                <strong>Waste Rate</strong>
                Percentage of stocked-in ingredients recorded as wasted across
                all kitchens ({data.totals.totalWasteQty} wasted vs{" "}
                {data.totals.totalStockInQty} stocked in). Lower is better.
              </div>
            </div>
          </>
        ),
      };
    }

    return {
      title: "System Admin Account",
      subtitle: "Cross-tenant administrator access",
      body: (
        <>
          <div className="ks-admin-explainer">
            <strong>What is System Admin scope?</strong>
            Unlike restaurant owners (who can only manage their own company),
            System Admin can view all registered companies, publish or unpublish
            them, monitor platform health, and export combined reports.
          </div>
          <dl className="ks-admin-kv">
            <div className="ks-admin-kv-row">
              <span>Email</span>
              <strong>{adminEmail}</strong>
            </div>
            <div className="ks-admin-kv-row">
              <span>Role</span>
              <strong>System Admin</strong>
            </div>
            <div className="ks-admin-kv-row">
              <span>Access Scope</span>
              <strong>All Registered Companies</strong>
            </div>
          </dl>
        </>
      ),
      foot: (
        <>
          <button
            type="button"
            className="ks-admin-btn"
            onClick={() => setDrawer({ kind: "none" })}
          >
            Close
          </button>
          <button
            type="button"
            disabled={signingOut}
            className="ks-admin-btn ks-admin-btn-danger"
            onClick={handleSignOut}
          >
            <LogOut size={14} />
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </>
      ),
    };
  };

  const drawerContent = renderDrawerContent();

  return (
    <div className="ks-admin-shell">
      {/* Sidebar */}
      <aside
        className={`ks-admin-sidebar${collapsed ? " is-collapsed" : ""}${mobileOpen ? " is-mobile-open" : ""}`}
        aria-label="System Admin Navigation"
      >
        <div className="ks-admin-side-head">
          <BrandLogo tagline="Admin" />
          <button
            type="button"
            className="ks-admin-collapse"
            aria-label="Toggle sidebar"
            onClick={() => setCollapsed((v) => !v)}
          >
            <PanelLeft size={15} />
          </button>
        </div>

        <nav>
          <div className="ks-admin-nav-group">
            <p className="ks-admin-nav-label">Platform</p>
            {navButton("overview", "Dashboard", <LayoutGrid size={17} />)}
            {navButton("analytics", "Analytics", <BarChart3 size={17} />)}
            {navButton(
              "companies",
              "Companies",
              <Building2 size={17} />,
              data.totals.companies,
              "green",
            )}
            {navButton(
              "approvals",
              "Approvals",
              <CheckCircle2 size={17} />,
              data.totals.draftCompanies,
            )}
          </div>

          <div className="ks-admin-nav-group">
            <p className="ks-admin-nav-label">Control</p>
            {navButton("reports", "Reports", <FileText size={17} />)}
            {navButton("logs", "Logs", <ShieldCheck size={17} />)}
          </div>
        </nav>

        <div className="ks-admin-note">
          <div className="ks-admin-note-pill">
            <span className="ks-admin-pulse" /> All Tenants
          </div>
          <button
            type="button"
            className="ks-admin-note-btn"
            onClick={exportCompaniesCsv}
          >
            Export CSV →
          </button>
        </div>

        <button
          type="button"
          className="ks-admin-account"
          onClick={() => setDrawer({ kind: "account" })}
        >
          <span className="ks-admin-avatar">KS</span>
          <span className="ks-admin-account-text">
            <strong>System Admin</strong>
            <small>{adminEmail}</small>
          </span>
        </button>
      </aside>

      {/* Main Panel */}
      <div className="ks-admin-panel">
        <header className="ks-admin-topbar">
          <button
            type="button"
            className="ks-admin-icon-btn ks-admin-mobile-btn"
            aria-label="Open menu"
            onClick={() => setMobileOpen((v) => !v)}
          >
            <Menu size={17} />
          </button>

          <div className="ks-admin-search">
            <Search size={15} />
            <input
              type="text"
              placeholder="Search companies..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && search.trim()) setView("companies");
              }}
            />
          </div>

          <div className="ks-admin-top-right">
            <label className="ks-admin-pill">
              <Calendar size={14} />
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value as PeriodKey)}
                aria-label="Period"
              >
                <option value="all">All Time</option>
                <option value="30d">Last 30d</option>
                <option value="7d">Last 7d</option>
              </select>
            </label>
            <button
              type="button"
              className="ks-admin-btn"
              disabled={signingOut}
              onClick={handleSignOut}
            >
              <LogOut size={14} />
              Sign out
            </button>
          </div>
        </header>

        <main className="ks-admin-content">
          {view === "overview" && (
            <>
              <div className="ks-admin-head">
                <h1>Admin Dashboard</h1>
                <div className="ks-admin-actions">
                  <button
                    type="button"
                    className="ks-admin-btn"
                    onClick={() => setView("companies")}
                  >
                    Companies
                  </button>
                  <button
                    type="button"
                    className="ks-admin-btn ks-admin-btn-primary"
                    onClick={exportCompaniesCsv}
                  >
                    <Download size={14} /> Export CSV
                  </button>
                </div>
              </div>

              <div className="ks-admin-kpis">
                <button
                  type="button"
                  className="ks-admin-kpi is-hero"
                  onClick={() => setDrawer({ kind: "kpi", key: "gmv" })}
                >
                  <div className="ks-admin-kpi-top">
                    <span className="ks-admin-kpi-icon">
                      <Wallet size={16} />
                    </span>
                    <span className="ks-admin-expand">↗</span>
                  </div>
                  <div>
                    <div className="ks-admin-kpi-label">GMV</div>
                    <div className="ks-admin-kpi-val">
                      {rmShort(data.totals.gmvCents)}
                    </div>
                    <span className="ks-admin-chip">Live DB</span>
                  </div>
                </button>

                <button
                  type="button"
                  className="ks-admin-kpi"
                  onClick={() => setDrawer({ kind: "kpi", key: "orders" })}
                >
                  <div className="ks-admin-kpi-top">
                    <span className="ks-admin-kpi-icon">
                      <ShoppingCart size={16} />
                    </span>
                    <span className="ks-admin-expand">↗</span>
                  </div>
                  <div>
                    <div className="ks-admin-kpi-label">Orders</div>
                    <div className="ks-admin-kpi-val">
                      {fmt(data.totals.orders)}
                    </div>
                    <span className="ks-admin-chip">
                      {data.totals.completionRate}% done
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  className="ks-admin-kpi"
                  onClick={() => setDrawer({ kind: "kpi", key: "companies" })}
                >
                  <div className="ks-admin-kpi-top">
                    <span className="ks-admin-kpi-icon">
                      <Building2 size={16} />
                    </span>
                    <span className="ks-admin-expand">↗</span>
                  </div>
                  <div>
                    <div className="ks-admin-kpi-label">Companies</div>
                    <div className="ks-admin-kpi-val">
                      {data.totals.companies}
                    </div>
                    <span className="ks-admin-chip">
                      {data.totals.publishedCompanies} live
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  className="ks-admin-kpi is-orange"
                  onClick={() => setDrawer({ kind: "kpi", key: "draft" })}
                >
                  <div className="ks-admin-kpi-top">
                    <span className="ks-admin-kpi-icon">
                      <Clock size={16} />
                    </span>
                    <span className="ks-admin-expand">↗</span>
                  </div>
                  <div>
                    <div className="ks-admin-kpi-label">Drafts</div>
                    <div className="ks-admin-kpi-val">
                      {data.totals.draftCompanies}
                    </div>
                    <span
                      className={`ks-admin-chip${data.totals.draftCompanies > 0 ? " warn" : ""}`}
                    >
                      {data.totals.draftCompanies > 0 ? "Review" : "Clear"}
                    </span>
                  </div>
                </button>
              </div>

              <div className="ks-admin-mid">
                <div
                  className="ks-admin-card is-clickable"
                  onClick={() => setDrawer({ kind: "chart" })}
                >
                  <div className="ks-admin-card-head">
                    <div className="ks-admin-card-title">
                      <span className="ks-admin-card-icon">
                        <Activity size={14} />
                      </span>
                      <h2>{metric === "revenue" ? "Revenue" : "Orders"}</h2>
                    </div>
                    <div
                      style={{ display: "flex", alignItems: "center", gap: 8 }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="ks-admin-seg">
                        <button
                          type="button"
                          className={metric === "revenue" ? "is-active" : ""}
                          onClick={() => setMetric("revenue")}
                        >
                          Revenue
                        </button>
                        <button
                          type="button"
                          className={metric === "orders" ? "is-active" : ""}
                          onClick={() => setMetric("orders")}
                        >
                          Orders
                        </button>
                      </div>
                      <button
                        type="button"
                        className="ks-admin-expand"
                        style={{ border: 0 }}
                        onClick={() => setDrawer({ kind: "chart" })}
                      >
                        ↗
                      </button>
                    </div>
                  </div>
                  <div className="ks-admin-chart-wrap">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={seriesData}>
                        <defs>
                          <linearGradient
                            id="ksAdminGrad"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="0%"
                              stopColor="#426b47"
                              stopOpacity={0.28}
                            />
                            <stop
                              offset="100%"
                              stopColor="#426b47"
                              stopOpacity={0.01}
                            />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray="3 4"
                          stroke="#ecefe9"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 11, fill: "#85897f" }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fontSize: 11, fill: "#85897f" }}
                          axisLine={false}
                          tickLine={false}
                          width={46}
                        />
                        <Tooltip />
                        <Area
                          type="monotone"
                          dataKey={metric}
                          stroke="#243b27"
                          strokeWidth={2.4}
                          fill="url(#ksAdminGrad)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div
                  className="ks-admin-card is-clickable"
                  onClick={() => setDrawer({ kind: "cuisine" })}
                >
                  <div className="ks-admin-card-head">
                    <div className="ks-admin-card-title">
                      <span className="ks-admin-card-icon">
                        <PieChart size={14} />
                      </span>
                      <h2>Cuisine</h2>
                    </div>
                    <span className="ks-admin-expand">↗</span>
                  </div>
                  <div className="ks-admin-donut-wrap">
                    <div className="ks-admin-donut-box">
                      <svg viewBox="0 0 158 158" width={158} height={158}>
                        {donutSlices}
                      </svg>
                      <div className="ks-admin-donut-center">
                        <strong>
                          {(data.totals.gmvCents / 100000).toFixed(1)}K
                        </strong>
                        <span>RM</span>
                      </div>
                    </div>
                    <ul className="ks-admin-legend">
                      {data.cuisineShare.length ? (
                        data.cuisineShare.map((s) => (
                          <li key={s.cuisine}>
                            <i
                              style={{
                                background:
                                  CUISINE_COLORS[s.cuisine] ?? "#426b47",
                              }}
                            />
                            <span>{s.cuisine}</span>
                            <b>{s.percent}%</b>
                          </li>
                        ))
                      ) : (
                        <li style={{ color: "#85897f" }}>No sales yet</li>
                      )}
                    </ul>
                  </div>
                </div>
              </div>

              <div className="ks-admin-bot">
                <div className="ks-admin-card">
                  <div className="ks-admin-card-head">
                    <div className="ks-admin-card-title">
                      <span className="ks-admin-card-icon">
                        <Building2 size={14} />
                      </span>
                      <h2>Top Companies</h2>
                    </div>
                    <button
                      type="button"
                      className="ks-admin-link"
                      onClick={() => setView("companies")}
                    >
                      All →
                    </button>
                  </div>
                  <div className="ks-admin-table-wrap">
                    <table className="ks-admin-table">
                      <thead>
                        <tr>
                          <th>Company</th>
                          <th>Orders</th>
                          <th>Revenue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.companies.slice(0, 4).map((c) => (
                          <tr
                            key={c.id}
                            className="is-row-click"
                            onClick={() =>
                              setDrawer({ kind: "company", id: c.id })
                            }
                          >
                            <td>
                              <div className="ks-admin-co">
                                <span
                                  className={`ks-admin-mono${c.published ? " dark" : ""}`}
                                >
                                  {c.initials}
                                </span>
                                <strong>{c.name}</strong>
                              </div>
                            </td>
                            <td>{c.ordersCount}</td>
                            <td style={{ fontWeight: 600 }}>
                              {rmShort(c.revenueCents)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="ks-admin-card">
                  <div className="ks-admin-card-head">
                    <div className="ks-admin-card-title">
                      <span className="ks-admin-card-icon">
                        <CheckCircle2 size={14} />
                      </span>
                      <h2>Registrations</h2>
                    </div>
                    <button
                      type="button"
                      className="ks-admin-link"
                      onClick={() => setView("approvals")}
                    >
                      Review →
                    </button>
                  </div>
                  <div className="ks-admin-feed">
                    {data.companies.slice(0, 4).map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className="ks-admin-feed-item"
                        onClick={() => setDrawer({ kind: "company", id: c.id })}
                      >
                        <span className="ks-admin-mono">{c.initials}</span>
                        <strong>{c.name}</strong>
                        <span
                          className={`ks-admin-status ${c.published ? "published" : "draft"}`}
                        >
                          {c.published ? "Live" : "Draft"}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  className="ks-admin-card is-clickable"
                  onClick={() => setDrawer({ kind: "health" })}
                >
                  <div className="ks-admin-card-head">
                    <div className="ks-admin-card-title">
                      <span className="ks-admin-card-icon">
                        <ShieldCheck size={14} />
                      </span>
                      <h2>Health</h2>
                    </div>
                    <span className="ks-admin-expand">↗</span>
                  </div>
                  <div className="ks-admin-gauges">
                    <div className="ks-admin-gauge">
                      <MiniRing pct={data.totals.publishedRate} color="#243b27" />
                      <strong>Live</strong>
                    </div>
                    <div className="ks-admin-gauge">
                      <MiniRing
                        pct={data.totals.completionRate}
                        color="#426b47"
                      />
                      <strong>Done</strong>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {view === "companies" && (
            <>
              <div className="ks-admin-head">
                <h1>Companies</h1>
                <button
                  type="button"
                  className="ks-admin-btn ks-admin-btn-primary"
                  onClick={exportCompaniesCsv}
                >
                  <Download size={14} /> CSV
                </button>
              </div>
              <div className="ks-admin-card">
                <div className="ks-admin-toolbar">
                  <select
                    className="ks-admin-select"
                    value={cuisineFilter}
                    onChange={(e) => setCuisineFilter(e.target.value)}
                  >
                    <option value="all">All Cuisines</option>
                    <option value="Local">Local</option>
                    <option value="Western">Western</option>
                    <option value="Asian">Asian</option>
                    <option value="Drinks">Drinks</option>
                  </select>
                  <select
                    className="ks-admin-select"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                  >
                    <option value="all">All Status</option>
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                  </select>
                  <span
                    style={{
                      marginLeft: "auto",
                      fontSize: 12,
                      color: "#6b7067",
                    }}
                  >
                    {filteredCompanies.length} / {data.companies.length}
                  </span>
                </div>
                <div className="ks-admin-table-wrap">
                  <table className="ks-admin-table">
                    <thead>
                      <tr>
                        <th>Company</th>
                        <th>Owner</th>
                        <th>Cuisine</th>
                        <th>Orders</th>
                        <th>Revenue</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCompanies.map((c) => (
                        <tr
                          key={c.id}
                          className="is-row-click"
                          onClick={() =>
                            setDrawer({ kind: "company", id: c.id })
                          }
                        >
                          <td>
                            <div className="ks-admin-co">
                              <span
                                className={`ks-admin-mono${c.published ? " dark" : ""}`}
                              >
                                {c.initials}
                              </span>
                              <strong>{c.name}</strong>
                            </div>
                          </td>
                          <td>{c.ownerName}</td>
                          <td>{c.cuisine}</td>
                          <td>{c.ordersCount}</td>
                          <td style={{ fontWeight: 600 }}>
                            {rmShort(c.revenueCents)}
                          </td>
                          <td>
                            <span
                              className={`ks-admin-status ${c.published ? "published" : "draft"}`}
                            >
                              {c.published ? "Published" : "Draft"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {view === "approvals" && (
            <>
              <div className="ks-admin-head">
                <h1>Approvals</h1>
              </div>
              <div className="ks-admin-card">
                <div className="ks-admin-table-wrap">
                  <table className="ks-admin-table">
                    <thead>
                      <tr>
                        <th>Company</th>
                        <th>Reg No</th>
                        <th>Owner</th>
                        <th>Status</th>
                        <th style={{ textAlign: "right" }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {draftCompanies.length ? (
                        draftCompanies.map((c) => (
                          <tr
                            key={c.id}
                            className="is-row-click"
                            onClick={() =>
                              setDrawer({ kind: "company", id: c.id })
                            }
                          >
                            <td>
                              <strong>{c.name}</strong>
                            </td>
                            <td style={{ fontFamily: "monospace" }}>
                              {c.registrationNumber}
                            </td>
                            <td>{c.ownerName}</td>
                            <td>
                              <span className="ks-admin-status draft">
                                Draft
                              </span>
                            </td>
                            <td
                              style={{ textAlign: "right" }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                disabled={busyId === c.id}
                                className="ks-admin-btn ks-admin-btn-sm ks-admin-btn-hunter"
                                onClick={() => togglePublish(c)}
                              >
                                {busyId === c.id ? "Saving…" : "Publish"}
                              </button>
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td
                            colSpan={5}
                            style={{
                              textAlign: "center",
                              color: "#6b7067",
                              padding: 28,
                            }}
                          >
                            All companies are published.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {view === "analytics" && (
            <>
              <div className="ks-admin-head">
                <h1>Analytics</h1>
              </div>
              <div className="ks-admin-mid">
                <div className="ks-admin-card">
                  <div className="ks-admin-card-head">
                    <h2>Monthly Orders</h2>
                  </div>
                  <div className="ks-admin-chart-wrap">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.monthlyOrders}>
                        <CartesianGrid
                          strokeDasharray="3 4"
                          stroke="#ecefe9"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 11, fill: "#85897f" }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fontSize: 11, fill: "#85897f" }}
                          axisLine={false}
                          tickLine={false}
                          width={40}
                        />
                        <Tooltip />
                        <Bar
                          dataKey="orders"
                          fill="#426b47"
                          radius={[6, 6, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="ks-admin-card">
                  <div className="ks-admin-card-head">
                    <h2>Benchmarks</h2>
                  </div>
                  <div className="ks-admin-bars">
                    <div>
                      <div className="ks-admin-bar-meta">
                        <strong>Published</strong>
                        <span>{data.totals.publishedRate}%</span>
                      </div>
                      <div className="ks-admin-bar-track">
                        <div
                          className="ks-admin-bar-fill"
                          style={{
                            width: `${data.totals.publishedRate}%`,
                            background: "#243b27",
                          }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="ks-admin-bar-meta">
                        <strong>Kitchen Open</strong>
                        <span>{data.totals.openKitchenRate}%</span>
                      </div>
                      <div className="ks-admin-bar-track">
                        <div
                          className="ks-admin-bar-fill"
                          style={{ width: `${data.totals.openKitchenRate}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="ks-admin-bar-meta">
                        <strong>Completed Orders</strong>
                        <span>{data.totals.completionRate}%</span>
                      </div>
                      <div className="ks-admin-bar-track">
                        <div
                          className="ks-admin-bar-fill"
                          style={{
                            width: `${data.totals.completionRate}%`,
                            background: "#7aa37d",
                          }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="ks-admin-bar-meta">
                        <strong>Waste Rate</strong>
                        <span>{data.totals.wastePercent}%</span>
                      </div>
                      <div className="ks-admin-bar-track">
                        <div
                          className="ks-admin-bar-fill"
                          style={{
                            width: `${Math.min(100, data.totals.wastePercent)}%`,
                            background: "#dd8e58",
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {view === "reports" && (
            <>
              <div className="ks-admin-head">
                <h1>Reports</h1>
              </div>
              <div className="ks-admin-ring-row">
                <button
                  type="button"
                  className="ks-admin-ring-card"
                  onClick={() => setDrawer({ kind: "health" })}
                >
                  <MiniRing pct={data.totals.publishedRate} color="#243b27" />
                  <strong>Live</strong>
                </button>
                <button
                  type="button"
                  className="ks-admin-ring-card"
                  onClick={() => setDrawer({ kind: "health" })}
                >
                  <MiniRing pct={data.totals.openKitchenRate} color="#426b47" />
                  <strong>Open</strong>
                </button>
                <button
                  type="button"
                  className="ks-admin-ring-card"
                  onClick={() => setDrawer({ kind: "health" })}
                >
                  <MiniRing pct={data.totals.completionRate} color="#7aa37d" />
                  <strong>Done</strong>
                </button>
                <button
                  type="button"
                  className="ks-admin-ring-card"
                  onClick={() => setDrawer({ kind: "health" })}
                >
                  <MiniRing
                    pct={Math.round(data.totals.wastePercent)}
                    color="#dd8e58"
                  />
                  <strong>Waste</strong>
                </button>
              </div>
              <div className="ks-admin-card">
                <div className="ks-admin-card-head">
                  <h2>Live Exports</h2>
                </div>
                <div className="ks-admin-table-wrap">
                  <table className="ks-admin-table">
                    <thead>
                      <tr>
                        <th>Report</th>
                        <th>Records</th>
                        <th style={{ textAlign: "right" }}>Download</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>
                          <strong>Companies Directory</strong>
                        </td>
                        <td>{data.totals.companies}</td>
                        <td style={{ textAlign: "right" }}>
                          <button
                            type="button"
                            className="ks-admin-btn ks-admin-btn-sm"
                            onClick={exportCompaniesCsv}
                          >
                            CSV ↓
                          </button>
                        </td>
                      </tr>
                      <tr>
                        <td>
                          <strong>Cuisine GMV Share</strong>
                        </td>
                        <td>{data.cuisineShare.length}</td>
                        <td style={{ textAlign: "right" }}>
                          <button
                            type="button"
                            className="ks-admin-btn ks-admin-btn-sm"
                            onClick={exportCuisineCsv}
                          >
                            CSV ↓
                          </button>
                        </td>
                      </tr>
                      <tr>
                        <td>
                          <strong>Inventory & Waste</strong>
                        </td>
                        <td>{data.totals.ingredients}</td>
                        <td style={{ textAlign: "right" }}>
                          <button
                            type="button"
                            className="ks-admin-btn ks-admin-btn-sm"
                            onClick={exportWasteCsv}
                          >
                            CSV ↓
                          </button>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {view === "logs" && (
            <>
              <div className="ks-admin-head">
                <h1>Logs</h1>
              </div>
              <div className="ks-admin-card">
                <div className="ks-admin-table-wrap">
                  <table className="ks-admin-table">
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Actor</th>
                        <th>Action</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.activity.map((item) => (
                        <tr key={item.id}>
                          <td style={{ color: "#6b7067", whiteSpace: "nowrap" }}>
                            {formatShortTime(item.time)}
                          </td>
                          <td style={{ fontWeight: 600 }}>{item.actor}</td>
                          <td>{item.action}</td>
                          <td>
                            <span className={`ks-admin-status ${item.status}`}>
                              {item.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </main>
      </div>

      {/* Click-to-expand Slide-over Drawer */}
      {drawerContent && (
        <>
          <div
            className="ks-admin-backdrop"
            onClick={() => setDrawer({ kind: "none" })}
          />
          <aside className="ks-admin-drawer" aria-label="Details">
            <div className="ks-admin-drawer-head">
              <div>
                <h3>{drawerContent.title}</h3>
                <span>{drawerContent.subtitle}</span>
              </div>
              <button
                type="button"
                className="ks-admin-icon-btn"
                aria-label="Close details"
                onClick={() => setDrawer({ kind: "none" })}
              >
                <X size={16} />
              </button>
            </div>
            <div className="ks-admin-drawer-body">{drawerContent.body}</div>
            <div className="ks-admin-drawer-foot">
              {drawerContent.foot ?? (
                <button
                  type="button"
                  className="ks-admin-btn"
                  onClick={() => setDrawer({ kind: "none" })}
                >
                  Close
                </button>
              )}
            </div>
          </aside>
        </>
      )}

      {toast && (
        <div role="status" className="ks-admin-toast">
          {toast}
        </div>
      )}
    </div>
  );
}
