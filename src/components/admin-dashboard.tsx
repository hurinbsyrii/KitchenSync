"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight } from "@carbon/icons-react";
import {
  Activity,
  Bell,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronsUpDown,
  Clock,
  Download,
  KeyRound,
  LayoutGrid,
  LogOut,
  MapPin,
  MessageSquare,
  PanelLeft,
  Search,
  ShieldCheck,
  Users,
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
import AdminCompanyMap from "@/components/admin-company-map";
import AdminSelect from "@/components/admin-select";
import { api } from "@/lib/backend/client";
import type {
  AdminCompanyRow,
  AdminDashboardData,
  AdminFeedbackRow,
} from "@/lib/backend/admin-dashboard";
import "./admin-dashboard.css";

type AdminView =
  | "overview"
  | "performance"
  | "map"
  | "companies"
  | "owners"
  | "approvals"
  | "feedback";

type DayKey = "today" | "weekend" | "avg";

type ModalState =
  | { kind: "none" }
  | { kind: "kpi"; key: "users" | "companies" | "approvals" | "feedback" }
  | { kind: "company"; id: string }
  | { kind: "peak" }
  | { kind: "hour"; label: string }
  | { kind: "feedback"; id: string }
  | { kind: "password" };

const VIEW_META: Record<AdminView, [string, string]> = {
  overview: [
    "Dashboard",
    "System users, peak load, companies, and support in one place.",
  ],
  performance: [
    "Peak hours",
    "Busiest times across all restaurants based on recent activity.",
  ],
  map: ["Map view", "Live company locations across Malaysia."],
  companies: [
    "Companies",
    "Manage registered companies and inspect active user counts.",
  ],
  owners: ["Owners & users", "Manage owner and staff system accounts."],
  approvals: ["Approvals", "Review and publish draft company registrations."],
  feedback: [
    "Feedback",
    "Customer support messages submitted by system users.",
  ],
};

function formatDateTime(iso: string | null) {
  if (!iso) return "Never";
  return new Date(iso).toLocaleString("en-MY", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function downloadCsv(filename: string, rows: (string | number)[][]) {
  const csv = rows
    .map((row) =>
      row.map((val) => `"${String(val).replace(/"/g, '""')}"`).join(","),
    )
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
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
  const [dayKey, setDayKey] = useState<DayKey>("today");
  const [search, setSearch] = useState("");
  const [companySearch, setCompanySearch] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [approvalSearch, setApprovalSearch] = useState("");
  const [feedbackSearch, setFeedbackSearch] = useState("");
  const [coStatusFilter, setCoStatusFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [userCompanyFilter, setUserCompanyFilter] = useState("all");
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>([]);
  const [fbFilter, setFbFilter] = useState("all");
  const [mapStateFilter, setMapStateFilter] = useState("all");
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);

  const [modal, setModal] = useState<ModalState>({ kind: "none" });
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [accountOpen, setAccountOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [readIds, setReadIds] = useState<string[]>([]);
  const [signingOut, setSigningOut] = useState(false);

  const [fbReply, setFbReply] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwStatus, setPwStatus] = useState("");
  const [pwError, setPwError] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);

  const accountWrapRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      if (
        accountWrapRef.current &&
        !accountWrapRef.current.contains(e.target as Node)
      ) {
        setAccountOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "Escape") {
        setAccountOpen(false);
        setNotifOpen(false);
        setModal({ kind: "none" });
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(""), 2400);
  };

  const activePeak = data.peakHours[dayKey];
  const activeBreakdown = data.peakBreakdown[dayKey];
  const peakUnit = dayKey === "avg" ? "events a day" : "events";
  const peakChartData = activePeak.labels.map((label, i) => ({
    label,
    events: activePeak.counts[i] ?? 0,
  }));

  const unreadCount = data.notifications.filter(
    (n) => !readIds.includes(n.id),
  ).length;
  const hasUrgentUnread = data.notifications.some(
    (n) => !readIds.includes(n.id) && n.urgent,
  );

  const filteredCompanies = useMemo(() => {
    const q = (companySearch || search).trim().toLowerCase();
    return data.companies.filter((c) => {
      if (coStatusFilter === "published" && !c.published) return false;
      if (coStatusFilter === "draft" && c.published) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.ownerName.toLowerCase().includes(q) ||
        c.ownerEmail.toLowerCase().includes(q) ||
        c.state.toLowerCase().includes(q) ||
        c.registrationNumber.toLowerCase().includes(q)
      );
    });
  }, [data.companies, companySearch, search, coStatusFilter]);

  const filteredUsers = useMemo(() => {
    const q = (userSearch || search).trim().toLowerCase();
    return data.users.filter((u) => {
      if (roleFilter !== "all" && u.role !== roleFilter) return false;
      if (userCompanyFilter !== "all" && u.companyId !== userCompanyFilter)
        return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.companyName.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
      );
    });
  }, [data.users, userSearch, search, roleFilter, userCompanyFilter]);

  const groupedUsers = useMemo(() => {
    const groups = new Map<
      string,
      {
        companyId: string;
        companyName: string;
        initials: string;
        state: string;
        published: boolean;
        users: typeof filteredUsers;
      }
    >();
    const coById = new Map(data.companies.map((c) => [c.id, c]));
    for (const u of filteredUsers) {
      const existing = groups.get(u.companyId);
      if (existing) {
        existing.users.push(u);
      } else {
        const co = coById.get(u.companyId);
        groups.set(u.companyId, {
          companyId: u.companyId,
          companyName: co?.name ?? u.companyName,
          initials: co?.initials ?? "KS",
          state: co?.state ?? "-",
          published: co?.published ?? false,
          users: [u],
        });
      }
    }
    return [...groups.values()]
      .map((g) => ({
        ...g,
        users: [...g.users].sort((a, b) => {
          if (a.role !== b.role) return a.role === "owner" ? -1 : 1;
          return a.name.localeCompare(b.name);
        }),
      }))
      .sort((a, b) => a.companyName.localeCompare(b.companyName));
  }, [filteredUsers, data.companies]);

  const draftCompanies = useMemo(() => {
    const q = approvalSearch.trim().toLowerCase();
    return data.companies.filter((c) => {
      if (c.published) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.ownerName.toLowerCase().includes(q) ||
        c.registrationNumber.toLowerCase().includes(q)
      );
    });
  }, [data.companies, approvalSearch]);

  const filteredFeedback = useMemo(() => {
    const q = feedbackSearch.trim().toLowerCase();
    return data.feedback.filter((f) => {
      if (fbFilter !== "all" && f.status !== fbFilter) return false;
      if (!q) return true;
      return (
        f.companyName.toLowerCase().includes(q) ||
        f.senderName.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q) ||
        f.message.toLowerCase().includes(q)
      );
    });
  }, [data.feedback, fbFilter, feedbackSearch]);

  function exportAllAnalyticsCsv() {
    const rows: (string | number)[][] = [
      ["KitchenSync Admin Analytics Snapshot"],
      ["Generated At", data.generatedAt],
      [],
      ["SUMMARY"],
      ["Total Users", data.totals.totalUsers],
      ["Active Users", data.totals.activeUsers],
      ["Disabled Users", data.totals.disabledUsers],
      ["Owners", data.totals.owners],
      ["Staff", data.totals.staff],
      ["Companies", data.totals.companies],
      ["Published Companies", data.totals.publishedCompanies],
      ["Draft Companies", data.totals.draftCompanies],
      ["Open Feedback Tickets", data.totals.openFeedback],
      ["Total Recorded Events", data.totals.totalEvents],
      [],
      ["COMPANIES"],
      [
        "Company",
        "Registration No.",
        "Owner",
        "Email",
        "State",
        "Total Users",
        "Active Users",
        "Status",
      ],
      ...data.companies.map((c) => [
        c.name,
        c.registrationNumber,
        c.ownerName,
        c.ownerEmail,
        c.state,
        c.usersCount,
        c.activeUsersCount,
        c.published ? "Published" : "Draft",
      ]),
      [],
      ["USERS"],
      ["Name", "Email", "Company", "Role", "Last Sign In", "Status"],
      ...data.users.map((u) => [
        u.name,
        u.email,
        u.companyName,
        u.role,
        formatDateTime(u.lastSignInAt),
        u.active ? "Active" : "Disabled",
      ]),
      [],
      ["PEAK HOURS"],
      ["Hour", "Today", "Weekend", "7-day avg"],
      ...data.peakHours.today.labels.map((label, i) => [
        label,
        data.peakHours.today.counts[i] ?? 0,
        data.peakHours.weekend.counts[i] ?? 0,
        data.peakHours.avg.counts[i] ?? 0,
      ]),
      [],
      ["REGIONAL SPREAD"],
      ["State", "Companies", "Users"],
      ...data.regions.map((r) => [r.state, r.count, r.users]),
    ];
    downloadCsv("kitchensync-admin-analytics.csv", rows);
    showToast("Analytics CSV exported");
  }

  function exportCompaniesCsv() {
    downloadCsv("kitchensync-companies.csv", [
      [
        "Company",
        "Registration No.",
        "Owner",
        "Email",
        "State",
        "Total Users",
        "Active Users",
        "Status",
      ],
      ...filteredCompanies.map((c) => [
        c.name,
        c.registrationNumber,
        c.ownerName,
        c.ownerEmail,
        c.state,
        c.usersCount,
        c.activeUsersCount,
        c.published ? "Published" : "Draft",
      ]),
    ]);
    showToast("Companies CSV exported");
  }

  function exportUsersCsv() {
    downloadCsv("kitchensync-users.csv", [
      ["Name", "Email", "Company", "Role", "Last Sign In", "Status"],
      ...filteredUsers.map((u) => [
        u.name,
        u.email,
        u.companyName,
        u.role,
        formatDateTime(u.lastSignInAt),
        u.active ? "Active" : "Disabled",
      ]),
    ]);
    showToast("Users CSV exported");
  }

  function exportPeakHoursCsv() {
    downloadCsv("kitchensync-peak-hours.csv", [
      [
        `Breakdown (${dayKey === "today" ? "Today" : dayKey === "weekend" ? "Weekend" : "7-day avg"})`,
        "Customer Orders",
        "Stock Receipts",
        "Stock Updates",
        "Total",
      ],
      ...activeBreakdown.rows.map((r) => [
        r.label,
        r.orders,
        r.receipts,
        r.stock,
        r.total,
      ]),
      [],
      ["Hour", "Today", "Weekend", "7-day avg"],
      ...data.peakHours.today.labels.map((label, i) => [
        label,
        data.peakHours.today.counts[i] ?? 0,
        data.peakHours.weekend.counts[i] ?? 0,
        data.peakHours.avg.counts[i] ?? 0,
      ]),
      [],
      ["Day", ...data.heatmap.hours],
      ...data.heatmap.days.map((day, di) => [
        day,
        ...(data.heatmap.cells[di] ?? []),
      ]),
    ]);
    showToast("Peak hours CSV exported");
  }

  function exportFeedbackCsv() {
    downloadCsv("kitchensync-feedback.csv", [
      [
        "Company",
        "Sender",
        "Role",
        "Category",
        "Message",
        "Status",
        "Admin Reply",
        "Created At",
      ],
      ...filteredFeedback.map((f) => [
        f.companyName,
        f.senderName,
        f.senderRole,
        f.category,
        f.message,
        f.status,
        f.adminReply,
        formatDateTime(f.createdAt),
      ]),
    ]);
    showToast("Feedback CSV exported");
  }

  const mapCompanies = useMemo(
    () =>
      data.companies.filter(
        (c) => mapStateFilter === "all" || c.state === mapStateFilter,
      ),
    [data.companies, mapStateFilter],
  );

  const selectedCompany: AdminCompanyRow | undefined =
    modal.kind === "company"
      ? data.companies.find((c) => c.id === modal.id)
      : undefined;

  const selectedFeedback: AdminFeedbackRow | undefined =
    modal.kind === "feedback"
      ? data.feedback.find((f) => f.id === modal.id)
      : undefined;

  async function togglePublish(co: AdminCompanyRow) {
    setBusyKey(co.id);
    try {
      const res = await fetch("/api/admin/companies/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId: co.id, published: !co.published }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Update failed.");
      showToast(`${co.name} · ${co.published ? "Draft" : "Published"}`);
      router.refresh();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Update failed.");
    } finally {
      setBusyKey(null);
    }
  }

  async function updateFeedbackStatus(
    id: string,
    status: "open" | "progress" | "resolved",
  ) {
    setBusyKey(id);
    try {
      const res = await fetch("/api/admin/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status, adminReply: fbReply }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Update failed.");
      showToast(`Ticket marked ${status}`);
      setModal({ kind: "none" });
      router.refresh();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Update failed.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      setPwStatus("Password must be at least 8 characters.");
      setPwError(true);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwStatus("Passwords do not match.");
      setPwError(true);
      return;
    }
    setPwBusy(true);
    setPwStatus("");
    setPwError(false);
    try {
      const res = await api<{ ok: boolean; message: string }>(
        "auth/change-password",
        { newPassword },
      );
      setPwStatus(res.message || "Password updated.");
      setNewPassword("");
      setConfirmPassword("");
    } catch (error) {
      setPwStatus(
        error instanceof Error ? error.message : "Could not update password.",
      );
      setPwError(true);
    } finally {
      setPwBusy(false);
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await api("auth/logout", {});
      router.replace("/login");
      router.refresh();
    } catch {
      showToast("Could not log out.");
      setSigningOut(false);
    }
  }

  function navBtn(
    target: AdminView,
    label: string,
    icon: ReactNode,
    badge?: number,
    urgent?: boolean,
  ) {
    return (
      <button
        type="button"
        className="ks-admin-nav-btn"
        aria-current={view === target ? "page" : undefined}
        onClick={() => setView(target)}
      >
        <span className="ks-admin-nav-icon">{icon}</span>
        <span className="ks-admin-nav-text">{label}</span>
        {badge !== undefined && badge > 0 && (
          <span className={`ks-admin-badge ${urgent ? "urgent" : ""}`}>
            {badge}
          </span>
        )}
      </button>
    );
  }

  const maxCompanyUsers = Math.max(
    1,
    ...data.companies.map((c) => c.usersCount),
  );
  const maxRegionCount = Math.max(1, ...data.regions.map((r) => r.count));
  const [title, subtitle] = VIEW_META[view];
  const heatColors = ["#edf1eb", "#cfe0c9", "#98bd91", "#426b47", "#243b27"];

  const renderHeatmap = () => (
    <div className="ks-admin-heat">
      <div />
      {data.heatmap.hours.map((h) => (
        <div key={h} className="ks-admin-heat-axis">
          {h}
        </div>
      ))}
      {data.heatmap.days.map((day, di) => (
        <div key={day} style={{ display: "contents" }}>
          <div className="ks-admin-heat-lbl">{day}</div>
          {data.heatmap.hours.map((h, hi) => {
            const count = data.heatmap.cells[di]?.[hi] ?? 0;
            const level =
              count === 0
                ? 0
                : Math.min(4, Math.ceil((count / data.heatmap.max) * 4));
            return (
              <div
                key={`${day}-${h}`}
                className="ks-admin-heat-cell"
                style={{ background: heatColors[level] }}
                title={`${day} ${h}: ${count} events`}
              />
            );
          })}
        </div>
      ))}
    </div>
  );

  const renderModal = () => {
    if (modal.kind === "none") return null;

    if (modal.kind === "password") {
      return (
        <div
          className="ks-admin-backdrop"
          onClick={() => setModal({ kind: "none" })}
        >
          <div
            className="ks-admin-modal"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ks-admin-modal-head">
              <div>
                <h3>Change password</h3>
                <span>{adminEmail}</span>
              </div>
              <button
                type="button"
                className="ks-admin-modal-close"
                onClick={() => setModal({ kind: "none" })}
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleChangePassword}>
              <div className="ks-admin-modal-body">
                <label className="ks-admin-field">
                  New password
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    minLength={8}
                    required
                  />
                </label>
                <label className="ks-admin-field">
                  Confirm password
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    minLength={8}
                    required
                  />
                </label>
                {pwStatus && (
                  <p
                    className={`ks-admin-pw-status ${pwError ? "is-error" : ""}`}
                  >
                    {pwStatus}
                  </p>
                )}
              </div>
              <div className="ks-admin-modal-foot">
                <button
                  type="button"
                  className="ks-admin-btn"
                  onClick={() => setModal({ kind: "none" })}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={pwBusy}
                  className="ks-admin-btn ks-admin-btn-primary"
                >
                  {pwBusy ? "Saving…" : "Save password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      );
    }

    let mTitle = "";
    let mSub = "";
    let mBody: ReactNode = null;
    let mFoot: ReactNode = (
      <button
        type="button"
        className="ks-admin-btn"
        onClick={() => setModal({ kind: "none" })}
      >
        Close
      </button>
    );

    if (modal.kind === "kpi") {
      if (modal.key === "users") {
        mTitle = "System Users";
        mSub = "Owners, staff and Telegram customers, each counted once";
        mBody = (
          <div className="ks-admin-detail-grid">
            <div className="ks-admin-detail-stat">
              <small>Total Users</small>
              <strong>{data.totals.totalUsers}</strong>
            </div>
            <div className="ks-admin-detail-stat">
              <small>Active Users</small>
              <strong>{data.totals.activeUsers}</strong>
            </div>
            <div className="ks-admin-detail-stat">
              <small>Owners</small>
              <strong>{data.totals.owners}</strong>
            </div>
            <div className="ks-admin-detail-stat">
              <small>Staff</small>
              <strong>{data.totals.staff}</strong>
            </div>
            <div className="ks-admin-detail-stat">
              <small>Customers</small>
              <strong>{data.totals.customers}</strong>
            </div>
          </div>
        );
      } else if (modal.key === "companies") {
        mTitle = "Registered Companies";
        mSub = "Multi-tenant directory";
        mBody = (
          <div className="ks-admin-detail-grid">
            <div className="ks-admin-detail-stat">
              <small>Total</small>
              <strong>{data.totals.companies}</strong>
            </div>
            <div className="ks-admin-detail-stat">
              <small>Published (Live)</small>
              <strong>{data.totals.publishedCompanies}</strong>
            </div>
            <div className="ks-admin-detail-stat">
              <small>Draft</small>
              <strong>{data.totals.draftCompanies}</strong>
            </div>
            <div className="ks-admin-detail-stat">
              <small>Kitchen Open</small>
              <strong>{data.totals.openKitchens}</strong>
            </div>
          </div>
        );
      } else if (modal.key === "approvals") {
        mTitle = "Draft Companies";
        mSub = `${data.totals.draftCompanies} pending publish`;
        mBody = (
          <p style={{ margin: 0, fontSize: 13.5, color: "#626b65" }}>
            {data.totals.draftCompanies > 0
              ? `${data.totals.draftCompanies} registered company awaiting publish.`
              : "All registered companies are currently published."}
          </p>
        );
      } else {
        mTitle = "Support Feedback";
        mSub = data.feedbackReady ? "Support inbox" : "Migration required";
        mBody = (
          <div className="ks-admin-detail-grid">
            <div className="ks-admin-detail-stat">
              <small>Open Tickets</small>
              <strong>{data.totals.openFeedback}</strong>
            </div>
            <div className="ks-admin-detail-stat">
              <small>Total Tickets</small>
              <strong>{data.feedback.length}</strong>
            </div>
          </div>
        );
      }
    } else if (modal.kind === "peak") {
      mTitle = "Peak Hours";
      mSub = `${activePeak.totalEvents} ${peakUnit}`;
      mBody = (
        <dl className="ks-admin-kv">
          {peakChartData.map((p) => (
            <div key={p.label} className="ks-admin-kv-row">
              <span>{p.label}</span>
              <strong>
                {p.events} {peakUnit}
              </strong>
            </div>
          ))}
        </dl>
      );
    } else if (modal.kind === "hour") {
      const row = activeBreakdown.rows.find((r) => r.label === modal.label);
      if (row) {
        mTitle = `${row.label} Activity`;
        mSub = `${dayKey === "today" ? "Today" : dayKey === "weekend" ? "Weekend" : "7-day avg"} breakdown`;
        mBody = (
          <div className="ks-admin-detail-grid">
            <div className="ks-admin-detail-stat">
              <small>Total</small>
              <strong>{row.total}</strong>
            </div>
            <div className="ks-admin-detail-stat">
              <small>Customer orders</small>
              <strong>{row.orders}</strong>
            </div>
            <div className="ks-admin-detail-stat">
              <small>Stock receipts</small>
              <strong>{row.receipts}</strong>
            </div>
            <div className="ks-admin-detail-stat">
              <small>Stock updates</small>
              <strong>{row.stock}</strong>
            </div>
          </div>
        );
      }
    } else if (modal.kind === "company" && selectedCompany) {
      mTitle = selectedCompany.name;
      mSub = `Registration No. ${selectedCompany.registrationNumber}`;
      mBody = (
        <>
          <div className="ks-admin-detail-grid">
            <div className="ks-admin-detail-stat">
              <small>Total Users</small>
              <strong>{selectedCompany.usersCount}</strong>
            </div>
            <div className="ks-admin-detail-stat">
              <small>Active Users</small>
              <strong>{selectedCompany.activeUsersCount}</strong>
            </div>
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
              <span>State</span>
              <strong>{selectedCompany.state}</strong>
            </div>
            <div className="ks-admin-kv-row">
              <span>Address</span>
              <strong style={{ maxWidth: 220, textAlign: "right" }}>
                {selectedCompany.address}
              </strong>
            </div>
            <div className="ks-admin-kv-row">
              <span>Status</span>
              <span
                className={`ks-admin-status ${selectedCompany.published ? "published" : "draft"}`}
              >
                {selectedCompany.published ? "Published (Live)" : "Draft"}
              </span>
            </div>
          </dl>
        </>
      );
      mFoot = (
        <>
          <button
            type="button"
            className="ks-admin-btn"
            onClick={() => setModal({ kind: "none" })}
          >
            Close
          </button>
          <button
            type="button"
            disabled={busyKey === selectedCompany.id}
            className={`ks-admin-btn ${selectedCompany.published ? "ks-admin-btn-danger" : "ks-admin-btn-hunter"}`}
            onClick={() => togglePublish(selectedCompany)}
          >
            {busyKey === selectedCompany.id
              ? "Saving…"
              : selectedCompany.published
                ? "Unpublish"
                : "Approve & Publish"}
          </button>
        </>
      );
    } else if (modal.kind === "feedback" && selectedFeedback) {
      mTitle = `${selectedFeedback.category} Feedback`;
      mSub = `${selectedFeedback.senderName} · ${selectedFeedback.companyName}`;
      mBody = (
        <>
          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}>
            {selectedFeedback.message}
          </p>
          <label className="ks-admin-field">
            Admin Reply
            <textarea
              rows={3}
              value={fbReply}
              onChange={(e) => setFbReply(e.target.value)}
            />
          </label>
        </>
      );
      mFoot = (
        <>
          <button
            type="button"
            className="ks-admin-btn"
            disabled={busyKey === selectedFeedback.id}
            onClick={() =>
              updateFeedbackStatus(selectedFeedback.id, "progress")
            }
          >
            In Progress
          </button>
          <button
            type="button"
            className="ks-admin-btn ks-admin-btn-primary"
            disabled={busyKey === selectedFeedback.id}
            onClick={() =>
              updateFeedbackStatus(selectedFeedback.id, "resolved")
            }
          >
            Resolve
          </button>
        </>
      );
    }

    return (
      <div
        className="ks-admin-backdrop"
        onClick={() => setModal({ kind: "none" })}
      >
        <div
          className="ks-admin-modal"
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="ks-admin-modal-head">
            <div>
              <h3>{mTitle}</h3>
              <span>{mSub}</span>
            </div>
            <button
              type="button"
              className="ks-admin-modal-close"
              onClick={() => setModal({ kind: "none" })}
            >
              <X size={16} />
            </button>
          </div>
          <div className="ks-admin-modal-body">{mBody}</div>
          <div className="ks-admin-modal-foot">{mFoot}</div>
        </div>
      </div>
    );
  };

  return (
    <div className="ks-admin-shell">
      {/* Sidebar */}
      <aside
        className={`ks-admin-sidebar ${collapsed ? "is-collapsed" : ""}`}
        aria-label="System Admin Navigation"
      >
        <div className="ks-admin-side-head">
          <BrandLogo tagline="System Admin" />
          <button
            type="button"
            className="ks-admin-collapse"
            aria-label="Toggle sidebar"
            onClick={() => setCollapsed((v) => !v)}
          >
            <PanelLeft size={15} />
          </button>
        </div>

        <div className="ks-admin-side-search">
          <Search size={14} />
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Search pages..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && search.trim()) setView("companies");
            }}
          />
          <kbd>⌘K</kbd>
        </div>

        <nav>
          <div className="ks-admin-nav-group">
            <p className="ks-admin-nav-label">Main</p>
            {navBtn("overview", "Dashboard", <LayoutGrid size={17} />)}
            {navBtn("performance", "Peak hours", <Activity size={17} />)}
            {navBtn("map", "Map view", <MapPin size={17} />)}
          </div>
          <div className="ks-admin-nav-group">
            <p className="ks-admin-nav-label">Users</p>
            {navBtn(
              "companies",
              "Companies",
              <Building2 size={17} />,
              data.totals.companies,
            )}
            {navBtn("owners", "Owners & users", <Users size={17} />)}
            {navBtn(
              "approvals",
              "Approvals",
              <CheckCircle2 size={17} />,
              data.totals.draftCompanies,
              true,
            )}
          </div>
          <div className="ks-admin-nav-group">
            <p className="ks-admin-nav-label">Support</p>
            {navBtn(
              "feedback",
              "Feedback",
              <MessageSquare size={17} />,
              data.totals.openFeedback,
              true,
            )}
          </div>
        </nav>

        <div className="ks-admin-account-wrap" ref={accountWrapRef}>
          {accountOpen && (
            <div className="ks-admin-account-menu" role="menu">
              <p>System Admin</p>
              <button
                type="button"
                role="menuitem"
                className="ks-admin-menu-item"
                onClick={() => {
                  setAccountOpen(false);
                  setPwStatus("");
                  setPwError(false);
                  setNewPassword("");
                  setConfirmPassword("");
                  setModal({ kind: "password" });
                }}
              >
                <KeyRound size={15} /> Change password
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={signingOut}
                className="ks-admin-menu-item"
                onClick={() => {
                  setAccountOpen(false);
                  void handleSignOut();
                }}
              >
                <LogOut size={15} /> {signingOut ? "Logging out…" : "Log out"}
              </button>
            </div>
          )}
          <button
            type="button"
            className="ks-admin-account"
            aria-expanded={accountOpen}
            onClick={() => setAccountOpen((v) => !v)}
          >
            <span className="ks-admin-avatar">KS</span>
            <span className="ks-admin-account-text">
              <strong>System Admin</strong>
              <small>{adminEmail}</small>
            </span>
            <ChevronsUpDown size={15} className="ks-admin-account-chevron" />
          </button>
        </div>
      </aside>

      {/* Main Rounded Panel */}
      <div className="ks-admin-panel">
        <header className="ks-admin-topbar">
          <div className="ks-admin-heading">
            <h1>{title}</h1>
            <p>{subtitle}</p>
          </div>
          <div className="ks-admin-role-badge">
            <ShieldCheck size={16} /> KitchenSync Admin
          </div>
        </header>

        <main className="ks-admin-content">
          {view === "overview" && (
            <>
              {/* Kept Today / Weekend / 7-day avg tabs */}
              <div className="ks-admin-range-bar">
                <div className="ks-admin-range" role="tablist">
                  <button
                    type="button"
                    className={dayKey === "today" ? "is-active" : ""}
                    onClick={() => setDayKey("today")}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    className={dayKey === "weekend" ? "is-active" : ""}
                    onClick={() => setDayKey("weekend")}
                  >
                    Weekend
                  </button>
                  <button
                    type="button"
                    className={dayKey === "avg" ? "is-active" : ""}
                    onClick={() => setDayKey("avg")}
                  >
                    7-day avg
                  </button>
                </div>
                <span className="ks-admin-range-note">
                  {activePeak.totalEvents
                    ? `Peak activity: ${activePeak.peakLabel} (${activePeak.peakCount} ${peakUnit})`
                    : dayKey === "today"
                      ? "No activity yet today"
                      : "No activity in this period"}
                </span>
                <button
                  type="button"
                  className="ks-admin-btn ks-admin-btn-primary"
                  style={{ marginLeft: "auto" }}
                  onClick={exportAllAnalyticsCsv}
                >
                  <Download size={15} /> Export CSV
                </button>
              </div>

              {/* Classic BEFORE layout: 4 KPI cards */}
              <div className="ks-admin-kpis">
                <button
                  type="button"
                  className="ks-admin-kpi is-hero"
                  onClick={() => setModal({ kind: "kpi", key: "users" })}
                >
                  <div className="ks-admin-kpi-top">
                    <span className="ks-admin-kpi-icon">
                      <Users size={16} />
                    </span>
                  </div>
                  <div>
                    <div className="ks-admin-kpi-label">Total Users</div>
                    <div className="ks-admin-kpi-val">
                      {data.totals.totalUsers}
                    </div>
                    <span className="ks-admin-chip">
                      {data.totals.activeUsers} active
                    </span>
                  </div>
                </button>

                <div
                  role="button"
                  tabIndex={0}
                  className="ks-admin-kpi"
                  onClick={() => setModal({ kind: "kpi", key: "companies" })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter")
                      setModal({ kind: "kpi", key: "companies" });
                  }}
                >
                  <div className="ks-admin-kpi-top">
                    <span className="ks-admin-kpi-icon">
                      <Building2 size={16} />
                    </span>
                    <button
                      type="button"
                      className="ks-admin-corner"
                      aria-label="Open Companies"
                      onClick={(e) => {
                        e.stopPropagation();
                        setView("companies");
                      }}
                    >
                      <ArrowUpRight size={16} />
                    </button>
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
                </div>

                <div
                  role="button"
                  tabIndex={0}
                  className="ks-admin-kpi is-orange"
                  onClick={() => setModal({ kind: "kpi", key: "approvals" })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter")
                      setModal({ kind: "kpi", key: "approvals" });
                  }}
                >
                  <div className="ks-admin-kpi-top">
                    <span className="ks-admin-kpi-icon">
                      <Clock size={16} />
                    </span>
                    <button
                      type="button"
                      className="ks-admin-corner"
                      aria-label="Open Approvals"
                      onClick={(e) => {
                        e.stopPropagation();
                        setView("approvals");
                      }}
                    >
                      <ArrowUpRight size={16} />
                    </button>
                  </div>
                  <div>
                    <div className="ks-admin-kpi-label">Approvals</div>
                    <div className="ks-admin-kpi-val">
                      {data.totals.draftCompanies}
                    </div>
                    <span
                      className={`ks-admin-chip ${data.totals.draftCompanies > 0 ? "warn" : ""}`}
                    >
                      {data.totals.draftCompanies > 0 ? "Review" : "Clear"}
                    </span>
                  </div>
                </div>

                <div
                  role="button"
                  tabIndex={0}
                  className="ks-admin-kpi"
                  onClick={() => setModal({ kind: "kpi", key: "feedback" })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter")
                      setModal({ kind: "kpi", key: "feedback" });
                  }}
                >
                  <div className="ks-admin-kpi-top">
                    <span className="ks-admin-kpi-icon">
                      <MessageSquare size={16} />
                    </span>
                    <button
                      type="button"
                      className="ks-admin-corner"
                      aria-label="Open Feedback"
                      onClick={(e) => {
                        e.stopPropagation();
                        setView("feedback");
                      }}
                    >
                      <ArrowUpRight size={16} />
                    </button>
                  </div>
                  <div>
                    <div className="ks-admin-kpi-label">Feedback</div>
                    <div className="ks-admin-kpi-val">
                      {data.totals.openFeedback}
                    </div>
                    <span className="ks-admin-chip">Open tickets</span>
                  </div>
                </div>
              </div>

              {/* Middle 2-col: Peak Hours + Users per Company */}
              <div className="ks-admin-mid">
                <div
                  className="ks-admin-card is-clickable"
                  onClick={() => setModal({ kind: "peak" })}
                >
                  <div className="ks-admin-card-head">
                    <div className="ks-admin-card-title">
                      <span className="ks-admin-card-icon">
                        <Activity size={14} />
                      </span>
                      <h2>Peak Hours (System Activity)</h2>
                    </div>
                    <span className="ks-admin-chip">
                      {activePeak.totalEvents} {peakUnit}
                    </span>
                  </div>
                  <div className="ks-admin-chart-wrap">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={peakChartData}>
                        <defs>
                          <linearGradient
                            id="ksPeakGrad"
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
                          width={34}
                        />
                        <Tooltip />
                        <Area
                          type="monotone"
                          dataKey="events"
                          stroke="#243b27"
                          strokeWidth={2.4}
                          fill="url(#ksPeakGrad)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="ks-admin-card">
                  <div className="ks-admin-card-head">
                    <div className="ks-admin-card-title">
                      <span className="ks-admin-card-icon">
                        <Users size={14} />
                      </span>
                      <h2>Users per Company</h2>
                    </div>
                    <button
                      type="button"
                      className="ks-admin-link"
                      onClick={() => setView("owners")}
                    >
                      All →
                    </button>
                  </div>
                  <div className="ks-admin-bars">
                    {data.companies.map((c, idx) => (
                      <div
                        key={c.id}
                        className="ks-admin-bar-row"
                        onClick={() => setModal({ kind: "company", id: c.id })}
                      >
                        <div className="ks-admin-bar-meta">
                          <strong>{c.name}</strong>
                          <span>
                            {c.activeUsersCount}/{c.usersCount} users
                          </span>
                        </div>
                        <div className="ks-admin-bar-track">
                          <div
                            className="ks-admin-bar-fill"
                            style={{
                              width: `${(c.usersCount / maxCompanyUsers) * 100}%`,
                              background: idx === 0 ? "#243b27" : "#426b47",
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Bottom 2-col: Regional Spread + Feedback */}
              <div className="ks-admin-equal">
                <div className="ks-admin-card">
                  <div className="ks-admin-card-head">
                    <div className="ks-admin-card-title">
                      <span className="ks-admin-card-icon">
                        <MapPin size={14} />
                      </span>
                      <h2>Regional Spread</h2>
                    </div>
                    <button
                      type="button"
                      className="ks-admin-link"
                      onClick={() => setView("map")}
                    >
                      Map →
                    </button>
                  </div>
                  <div className="ks-admin-bars">
                    {data.regions.map((r, i) => (
                      <div
                        key={r.state}
                        className="ks-admin-bar-row"
                        onClick={() => {
                          setMapStateFilter(r.state);
                          setView("map");
                        }}
                      >
                        <div className="ks-admin-bar-meta">
                          <strong>{r.state}</strong>
                          <span>
                            {r.count} {r.count === 1 ? "company" : "companies"}{" "}
                            · {r.users} users
                          </span>
                        </div>
                        <div className="ks-admin-bar-track">
                          <div
                            className="ks-admin-bar-fill"
                            style={{
                              width: `${(r.count / maxRegionCount) * 100}%`,
                              background: i === 0 ? "#243b27" : "#426b47",
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="ks-admin-card">
                  <div className="ks-admin-card-head">
                    <div className="ks-admin-card-title">
                      <span className="ks-admin-card-icon">
                        <MessageSquare size={14} />
                      </span>
                      <h2>Recent Feedback</h2>
                    </div>
                    <button
                      type="button"
                      className="ks-admin-link"
                      onClick={() => setView("feedback")}
                    >
                      Inbox →
                    </button>
                  </div>
                  {data.feedback.length ? (
                    <div className="ks-admin-fb-list">
                      {data.feedback.slice(0, 3).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          className="ks-admin-fb-item"
                          onClick={() => {
                            setFbReply(f.adminReply);
                            setModal({ kind: "feedback", id: f.id });
                          }}
                        >
                          <div className="ks-admin-fb-top">
                            <strong>{f.companyName}</strong>
                            <span className={`ks-admin-status ${f.status}`}>
                              {f.status}
                            </span>
                          </div>
                          <span style={{ fontSize: 12.5, color: "#464e46" }}>
                            {f.message}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p style={{ margin: 0, fontSize: 13, color: "#6b7067" }}>
                      {data.feedbackReady
                        ? "No feedback tickets submitted yet."
                        : "Apply migration 202612260001_support_feedback.sql in Supabase to enable live feedback."}
                    </p>
                  )}
                </div>
              </div>
            </>
          )}

          {view === "performance" && (
            <>
              <div className="ks-admin-range-bar">
                <div className="ks-admin-range" role="tablist">
                  <button
                    type="button"
                    className={dayKey === "today" ? "is-active" : ""}
                    onClick={() => setDayKey("today")}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    className={dayKey === "weekend" ? "is-active" : ""}
                    onClick={() => setDayKey("weekend")}
                  >
                    Weekend
                  </button>
                  <button
                    type="button"
                    className={dayKey === "avg" ? "is-active" : ""}
                    onClick={() => setDayKey("avg")}
                  >
                    7-day avg
                  </button>
                </div>
                <span className="ks-admin-range-note">
                  {activeBreakdown.rows.reduce((sum, r) => sum + r.total, 0)}{" "}
                  activities shown (
                  {dayKey === "today"
                    ? "Today"
                    : dayKey === "weekend"
                      ? "Weekend"
                      : "7-day avg"}
                  ) · {data.totals.totalEvents} all-time
                </span>
                <button
                  type="button"
                  className="ks-admin-btn ks-admin-btn-primary"
                  style={{ marginLeft: "auto" }}
                  onClick={exportPeakHoursCsv}
                >
                  <Download size={15} /> Export CSV
                </button>
              </div>
              <div className="ks-admin-maint-strip">
                <div className="ks-admin-maint-card">
                  <div>
                    <small>Best time for maintenance (least activity)</small>
                    <strong>{activeBreakdown.quietestLabel}</strong>
                  </div>
                  <span className="ks-admin-status published">
                    {activeBreakdown.quietestCount}{" "}
                    {activeBreakdown.quietestCount === 1
                      ? "activity"
                      : "activities"}
                  </span>
                </div>
                <div className="ks-admin-maint-card is-busy">
                  <div>
                    <small>Busiest hour (avoid maintenance)</small>
                    <strong>{activeBreakdown.busiestLabel}</strong>
                  </div>
                  <span className="ks-admin-status progress">
                    {activeBreakdown.busiestCount}{" "}
                    {activeBreakdown.busiestCount === 1
                      ? "activity"
                      : "activities"}
                  </span>
                </div>
              </div>

              <div className="ks-admin-equal" style={{ marginBottom: 14 }}>
                <div className="ks-admin-card">
                  <div className="ks-admin-card-head">
                    <h2>Activity Distribution</h2>
                    <div className="ks-admin-chart-legend">
                      <span>
                        <i style={{ background: "#243b27" }} /> Customer orders
                      </span>
                      <span>
                        <i style={{ background: "#426b47" }} /> Stock receipts
                      </span>
                      <span>
                        <i style={{ background: "#dd8e58" }} /> Stock updates
                      </span>
                    </div>
                  </div>
                  <div className="ks-admin-chart-wrap">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={activeBreakdown.rows}>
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
                          allowDecimals={false}
                          tick={{ fontSize: 11, fill: "#85897f" }}
                          axisLine={false}
                          tickLine={false}
                          width={34}
                        />
                        <Tooltip />
                        <Bar
                          dataKey="orders"
                          stackId="activity"
                          name="Customer orders"
                          fill="#243b27"
                          radius={[0, 0, 0, 0]}
                        />
                        <Bar
                          dataKey="receipts"
                          stackId="activity"
                          name="Stock receipts"
                          fill="#426b47"
                          radius={[0, 0, 0, 0]}
                        />
                        <Bar
                          dataKey="stock"
                          stackId="activity"
                          name="Stock updates"
                          fill="#dd8e58"
                          radius={[5, 5, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className="ks-admin-card">
                  <div className="ks-admin-card-head">
                    <h2>Weekly Heatmap</h2>
                  </div>
                  {renderHeatmap()}
                </div>
              </div>

              <div className="ks-admin-card">
                <div className="ks-admin-card-head">
                  <h2>Activity Breakdown by Hour</h2>
                  <div className="ks-admin-chart-legend">
                    <span>
                      <i style={{ background: "#243b27" }} /> Orders
                    </span>
                    <span>
                      <i style={{ background: "#426b47" }} /> Receipts
                    </span>
                    <span>
                      <i style={{ background: "#dd8e58" }} /> Stock updates
                    </span>
                  </div>
                </div>
                <div className="ks-admin-breakdown-list">
                  {activeBreakdown.rows.map((row) => {
                    const max = Math.max(1, activeBreakdown.busiestCount);
                    const ratio =
                      activeBreakdown.busiestCount > 0
                        ? row.total / activeBreakdown.busiestCount
                        : 0;
                    const badge =
                      row.total === 0 || ratio <= 0.25
                        ? { cls: "published", label: "Best time" }
                        : ratio >= 0.7
                          ? { cls: "disabled", label: "Peak (avoid)" }
                          : { cls: "open", label: "Moderate" };
                    return (
                      <button
                        key={row.label}
                        type="button"
                        className="ks-admin-breakdown-row"
                        onClick={() =>
                          setModal({ kind: "hour", label: row.label })
                        }
                      >
                        <strong className="ks-admin-breakdown-time">
                          {row.label}
                        </strong>
                        <div className="ks-admin-stacked-track">
                          {row.orders > 0 && (
                            <span
                              style={{
                                width: `${(row.orders / max) * 100}%`,
                                background: "#243b27",
                              }}
                            />
                          )}
                          {row.receipts > 0 && (
                            <span
                              style={{
                                width: `${(row.receipts / max) * 100}%`,
                                background: "#426b47",
                              }}
                            />
                          )}
                          {row.stock > 0 && (
                            <span
                              style={{
                                width: `${(row.stock / max) * 100}%`,
                                background: "#dd8e58",
                              }}
                            />
                          )}
                        </div>
                        <span className="ks-admin-breakdown-total">
                          {row.total}
                        </span>
                        <span className={`ks-admin-status ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {view === "map" && (
            <div className="ks-admin-card">
              <div className="ks-admin-card-head">
                <h2>Company Locations</h2>
                <AdminSelect
                  ariaLabel="Filter map by state"
                  value={mapStateFilter}
                  onChange={setMapStateFilter}
                  searchPlaceholder="Search states"
                  options={[
                    {
                      value: "all",
                      label: "All states",
                      meta: data.companies.length,
                    },
                    ...data.regions.map((r) => ({
                      value: r.state,
                      label: r.state,
                      meta: r.count,
                    })),
                  ]}
                />
              </div>
              <AdminCompanyMap
                companies={mapCompanies}
                selectedPinId={selectedPinId}
                onSelectPin={(id) => setSelectedPinId(id)}
                onOpenDetails={(id) => setModal({ kind: "company", id })}
              />
            </div>
          )}

          {view === "companies" && (
            <div className="ks-admin-card">
              <div className="ks-admin-toolbar">
                <div className="ks-admin-search-input">
                  <Search size={15} aria-hidden="true" />
                  <input
                    type="text"
                    value={companySearch}
                    onChange={(e) => setCompanySearch(e.target.value)}
                    placeholder="Search companies, owners, reg no..."
                    aria-label="Search companies"
                  />
                  {companySearch && (
                    <button
                      type="button"
                      className="ks-admin-search-clear"
                      aria-label="Clear search"
                      onClick={() => setCompanySearch("")}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
                <AdminSelect
                  ariaLabel="Filter companies by status"
                  value={coStatusFilter}
                  onChange={setCoStatusFilter}
                  searchable={false}
                  options={[
                    {
                      value: "all",
                      label: "All status",
                      meta: data.companies.length,
                    },
                    {
                      value: "published",
                      label: "Published",
                      meta: data.totals.publishedCompanies,
                    },
                    {
                      value: "draft",
                      label: "Draft",
                      meta: data.totals.draftCompanies,
                    },
                  ]}
                />
                <button
                  type="button"
                  className="ks-admin-btn ks-admin-btn-primary"
                  style={{ marginLeft: "auto" }}
                  onClick={exportCompaniesCsv}
                >
                  <Download size={15} /> Export CSV
                </button>
              </div>
              <div className="ks-admin-table-wrap">
                <table className="ks-admin-table">
                  <thead>
                    <tr>
                      <th>Company</th>
                      <th>Owner</th>
                      <th>State</th>
                      <th>Users</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCompanies.map((c) => (
                      <tr
                        key={c.id}
                        className="is-row-click"
                        onClick={() => setModal({ kind: "company", id: c.id })}
                      >
                        <td>
                          <div className="ks-admin-co">
                            <span
                              className={`ks-admin-mono ${c.published ? "dark" : ""}`}
                            >
                              {c.initials}
                            </span>
                            <strong>{c.name}</strong>
                          </div>
                        </td>
                        <td>{c.ownerName}</td>
                        <td>{c.state}</td>
                        <td>
                          <strong>{c.usersCount}</strong> ({c.activeUsersCount}{" "}
                          active)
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
          )}

          {view === "owners" && (
            <div className="ks-admin-card">
              <div className="ks-admin-toolbar">
                <div className="ks-admin-search-input">
                  <Search size={15} aria-hidden="true" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search users, emails, companies..."
                    aria-label="Search users"
                  />
                  {userSearch && (
                    <button
                      type="button"
                      className="ks-admin-search-clear"
                      aria-label="Clear search"
                      onClick={() => setUserSearch("")}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
                <AdminSelect
                  ariaLabel="Filter users by company"
                  value={userCompanyFilter}
                  onChange={setUserCompanyFilter}
                  searchPlaceholder="Search companies"
                  searchable
                  options={[
                    {
                      value: "all",
                      label: "All companies",
                      meta: data.totals.totalUsers,
                    },
                    ...data.companies.map((c) => ({
                      value: c.id,
                      label: c.name,
                      meta: c.usersCount,
                    })),
                  ]}
                />
                <AdminSelect
                  ariaLabel="Filter users by role"
                  value={roleFilter}
                  onChange={setRoleFilter}
                  searchable={false}
                  options={[
                    {
                      value: "all",
                      label: "All roles",
                      meta: data.totals.totalUsers,
                    },
                    {
                      value: "owner",
                      label: "Owner",
                      meta: data.totals.owners,
                    },
                    {
                      value: "employee",
                      label: "Staff",
                      meta: data.totals.staff,
                    },
                  ]}
                />
                <button
                  type="button"
                  className="ks-admin-btn ks-admin-btn-primary"
                  style={{ marginLeft: "auto" }}
                  onClick={exportUsersCsv}
                >
                  <Download size={15} /> Export CSV
                </button>
              </div>
              {groupedUsers.length ? (
                <div className="ks-admin-user-groups">
                  {groupedUsers.map((group) => {
                    const isCollapsed = collapsedGroups.includes(
                      group.companyId,
                    );
                    const activeCount = group.users.filter(
                      (u) => u.active,
                    ).length;
                    return (
                      <section
                        key={group.companyId}
                        className="ks-admin-user-group"
                      >
                        <button
                          type="button"
                          className="ks-admin-user-group-head"
                          aria-expanded={!isCollapsed}
                          onClick={() =>
                            setCollapsedGroups((prev) =>
                              prev.includes(group.companyId)
                                ? prev.filter((id) => id !== group.companyId)
                                : [...prev, group.companyId],
                            )
                          }
                        >
                          <div className="ks-admin-user-group-left">
                            <span
                              className={`ks-admin-mono ${group.published ? "dark" : ""}`}
                            >
                              {group.initials}
                            </span>
                            <div className="ks-admin-user-group-title">
                              <strong>{group.companyName}</strong>
                              <span>{group.state}</span>
                            </div>
                          </div>
                          <div className="ks-admin-user-group-right">
                            <span className="ks-admin-chip">
                              {activeCount}/{group.users.length} active
                            </span>
                            <ChevronDown
                              size={16}
                              aria-hidden="true"
                              className={`ks-admin-group-chevron ${!isCollapsed ? "is-open" : ""}`}
                            />
                          </div>
                        </button>
                        {!isCollapsed && (
                          <div className="ks-admin-table-wrap">
                            <table className="ks-admin-table">
                              <thead>
                                <tr>
                                  <th>Name</th>
                                  <th>Email</th>
                                  <th>Role</th>
                                  <th>Last sign in</th>
                                  <th>Status</th>
                                </tr>
                              </thead>
                              <tbody>
                                {group.users.map((u) => {
                                  const key = `${u.userId}:${u.companyId}`;
                                  return (
                                    <tr key={key}>
                                      <td>
                                        <strong>{u.name}</strong>
                                      </td>
                                      <td>{u.email}</td>
                                      <td
                                        style={{ textTransform: "capitalize" }}
                                      >
                                        {u.role}
                                      </td>
                                      <td style={{ color: "#6b7067" }}>
                                        {formatDateTime(u.lastSignInAt)}
                                      </td>
                                      <td>
                                        <span
                                          className={`ks-admin-status ${u.active ? "active" : "disabled"}`}
                                        >
                                          {u.active ? "Active" : "Disabled"}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: 13, color: "#6b7067" }}>
                  No users match your search.
                </p>
              )}
            </div>
          )}

          {view === "approvals" && (
            <div className="ks-admin-card">
              <div className="ks-admin-toolbar">
                <div className="ks-admin-search-input">
                  <Search size={15} aria-hidden="true" />
                  <input
                    type="text"
                    value={approvalSearch}
                    onChange={(e) => setApprovalSearch(e.target.value)}
                    placeholder="Search pending companies..."
                    aria-label="Search pending companies"
                  />
                  {approvalSearch && (
                    <button
                      type="button"
                      className="ks-admin-search-clear"
                      aria-label="Clear search"
                      onClick={() => setApprovalSearch("")}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>
              <div className="ks-admin-table-wrap">
                <table className="ks-admin-table">
                  <thead>
                    <tr>
                      <th>Company</th>
                      <th>Registration No.</th>
                      <th>Owner</th>
                      <th>Users</th>
                      <th style={{ textAlign: "right" }}>Decision</th>
                    </tr>
                  </thead>
                  <tbody>
                    {draftCompanies.length ? (
                      draftCompanies.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <strong>{c.name}</strong>
                          </td>
                          <td style={{ fontFamily: "monospace" }}>
                            {c.registrationNumber}
                          </td>
                          <td>{c.ownerName}</td>
                          <td>{c.usersCount}</td>
                          <td style={{ textAlign: "right" }}>
                            <button
                              type="button"
                              disabled={busyKey === c.id}
                              className="ks-admin-btn ks-admin-btn-sm ks-admin-btn-hunter"
                              onClick={() => togglePublish(c)}
                            >
                              Publish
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
                          All registered companies are published.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {view === "feedback" && (
            <div className="ks-admin-card">
              <div className="ks-admin-toolbar">
                <div className="ks-admin-search-input">
                  <Search size={15} aria-hidden="true" />
                  <input
                    type="text"
                    value={feedbackSearch}
                    onChange={(e) => setFeedbackSearch(e.target.value)}
                    placeholder="Search feedback, senders, companies..."
                    aria-label="Search feedback"
                  />
                  {feedbackSearch && (
                    <button
                      type="button"
                      className="ks-admin-search-clear"
                      aria-label="Clear search"
                      onClick={() => setFeedbackSearch("")}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
                <AdminSelect
                  ariaLabel="Filter feedback by status"
                  value={fbFilter}
                  onChange={setFbFilter}
                  searchPlaceholder="Search status"
                  options={[
                    {
                      value: "all",
                      label: "All status",
                      meta: data.feedback.length,
                    },
                    {
                      value: "open",
                      label: "Open",
                      meta: data.feedback.filter((f) => f.status === "open")
                        .length,
                    },
                    {
                      value: "progress",
                      label: "In progress",
                      meta: data.feedback.filter((f) => f.status === "progress")
                        .length,
                    },
                    {
                      value: "resolved",
                      label: "Resolved",
                      meta: data.feedback.filter((f) => f.status === "resolved")
                        .length,
                    },
                  ]}
                />
                <button
                  type="button"
                  className="ks-admin-btn ks-admin-btn-primary"
                  style={{ marginLeft: "auto" }}
                  onClick={exportFeedbackCsv}
                >
                  <Download size={15} /> Export CSV
                </button>
              </div>
              {filteredFeedback.length ? (
                <div className="ks-admin-fb-list">
                  {filteredFeedback.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className="ks-admin-fb-item"
                      onClick={() => {
                        setFbReply(f.adminReply);
                        setModal({ kind: "feedback", id: f.id });
                      }}
                    >
                      <div className="ks-admin-fb-top">
                        <strong>{f.companyName}</strong>
                        <span className={`ks-admin-status ${f.status}`}>
                          {f.status}
                        </span>
                      </div>
                      <span style={{ fontSize: 13 }}>{f.message}</span>
                      <span style={{ fontSize: 11.5, color: "#6b7067" }}>
                        {f.senderName} ({f.senderRole}) · {f.category} ·{" "}
                        {formatDateTime(f.createdAt)}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: 13, color: "#6b7067" }}>
                  {data.feedbackReady
                    ? "No feedback tickets found."
                    : "Apply supabase/migrations/202612260001_support_feedback.sql in Supabase to enable live feedback tickets."}
                </p>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="ks-admin-bottom-nav" aria-label="Mobile Navigation">
        <button
          type="button"
          className={view === "overview" ? "is-active" : ""}
          onClick={() => setView("overview")}
        >
          Home
        </button>
        <button
          type="button"
          className={view === "performance" ? "is-active" : ""}
          onClick={() => setView("performance")}
        >
          Peak
        </button>
        <button
          type="button"
          className={view === "map" ? "is-active" : ""}
          onClick={() => setView("map")}
        >
          Map
        </button>
        <button
          type="button"
          className={view === "companies" ? "is-active" : ""}
          onClick={() => setView("companies")}
        >
          Companies
        </button>
        <button
          type="button"
          className={view === "feedback" ? "is-active" : ""}
          onClick={() => setView("feedback")}
        >
          Support
        </button>
      </nav>

      {/* Floating Notification Bell (kept!) */}
      <div className="ks-admin-notif-wrap">
        <button
          type="button"
          className="ks-admin-notif-fab"
          aria-label="Open notifications"
          onClick={() => setNotifOpen((v) => !v)}
        >
          <Bell size={22} />
          {unreadCount > 0 && (
            <span
              className="ks-admin-notif-badge"
              data-urgent={hasUrgentUnread ? "true" : "false"}
            >
              {unreadCount}
            </span>
          )}
        </button>
      </div>
      {notifOpen && (
        <>
          <div
            className="ks-admin-notif-backdrop"
            onClick={() => setNotifOpen(false)}
          />
          <div
            className="ks-admin-notif-dialog"
            role="dialog"
            aria-label="Notifications"
          >
            <div className="ks-admin-notif-head">
              <h2>Notifications</h2>
              <button
                type="button"
                className="ks-admin-link"
                onClick={() => setReadIds(data.notifications.map((n) => n.id))}
              >
                Mark all read
              </button>
              <button
                type="button"
                className="ks-admin-modal-close"
                aria-label="Close notifications"
                onClick={() => setNotifOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="ks-admin-notif-body">
              {data.notifications.map((n) => {
                const unread = !readIds.includes(n.id);
                return (
                  <button
                    key={n.id}
                    type="button"
                    className={`ks-admin-notif-row ${unread ? "unread" : ""}`}
                    onClick={() => {
                      setReadIds((prev) =>
                        prev.includes(n.id) ? prev : [...prev, n.id],
                      );
                      setNotifOpen(false);
                      setView(n.target);
                    }}
                  >
                    <strong>
                      {n.title}
                      {unread && n.urgent && (
                        <i className="ks-admin-notif-dot" />
                      )}
                    </strong>
                    <span>{n.detail}</span>
                    <small>{n.time}</small>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      {renderModal()}

      {toast && (
        <div role="status" className="ks-admin-toast">
          {toast}
        </div>
      )}
    </div>
  );
}
