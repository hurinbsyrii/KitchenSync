"use client";

import { ExpirySettings } from "./expiry-settings";
import { RestaurantPaymentSettings } from "@/components/restaurant-payment-settings";
import { RestaurantChargeSettingsCard } from "@/components/restaurant-charge-settings";
import { RestaurantMenuPricingSettings } from "@/components/restaurant-menu-pricing-settings";
import { LoadingIndicator } from "@/components/loading-indicator";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  defaultRestaurantImage,
  menuImageTypes,
  prepareMenuImage,
} from "@/lib/menu-image";
import {
  Boxes,
  ClipboardList,
  Coffee,
  ImagePlus,
  LayoutDashboard,
  QrCode,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  BellRing,
  X,
} from "lucide-react";
import WorkspaceSidebar from "./workspace-sidebar";
import DashboardAnalytics from "./dashboard-analytics";
import TeamDirectory from "./team-directory";
import { TableOrdering } from "./table-ordering";
import { api } from "@/lib/backend/client";
import { useOrderSound } from "@/lib/use-order-sound";
import { pendingOrderStatus, type Workspace } from "@/lib/backend/types";
import WorkspaceOrders, { type OrderView } from "./workspace-orders";
import { useWorkspaceNotifications } from "./workspace-notifications";
import { workspaceOrdersHref } from "./workspace-nav";
import "@/app/employees/new/employee.css";
import "./workspace-dashboard.css";
import "@/components/workspace-modern.css";

type Tab = "overview" | "orders" | "tables" | "settings" | "team";
const sections = [
  { id: "overview", label: "Dashboard", icon: LayoutDashboard },
  { id: "orders", label: "Orders", icon: ClipboardList },
  { id: "tables", label: "Table QR codes", icon: QrCode, ownerOnly: true },
  {
    id: "settings",
    label: "Restaurant settings",
    icon: SlidersHorizontal,
    ownerOnly: true,
  },
  { id: "team", label: "Team", icon: Users, ownerOnly: true },
] satisfies {
  id: Tab;
  label: string;
  icon: typeof Boxes;
  ownerOnly?: boolean;
}[];

function greetingFor(now: Date) {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export default function WorkspaceDashboard({
  initialTab = "overview",
  initialTable,
  initialOrderId,
  initialOrderView = "active",
  currentUserId,
}: {
  initialTab?: Tab;
  initialTable?: string;
  initialOrderId?: string;
  initialOrderView?: OrderView;
  currentUserId?: string;
}) {
  const [data, setData] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>(initialTab);
  const [orderView, setOrderView] = useState<OrderView>(initialOrderView);
  const [orderTable, setOrderTable] = useState(initialTable);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string>("");
  const [newOrderCount, setNewOrderCount] = useState(0);
  const [accountRevision, setAccountRevision] = useState(0);
  const router = useRouter();
  const { playOrderSound } = useOrderSound();
  const { refresh } = useWorkspaceNotifications();
  const knownPendingOrderIds = useRef<Set<string> | null>(null);
  const workspaceRequests = useRef({ latest: 0 });
  const kitchenTogglePending = useRef(false);
  function openOrders() {
    if (initialOrderId) router.push(workspaceOrdersHref);
    setOrderView("active");
    setOrderTable(undefined);
    setTab("orders");
  }

  const updateWorkspace = useCallback(
    (next: Workspace) => {
      const pendingIds = new Set(
        next.orders
          .filter((order) => order.status === pendingOrderStatus)
          .map((order) => order.id),
      );
      if (knownPendingOrderIds.current) {
        const arrivals = [...pendingIds].filter(
          (id) => !knownPendingOrderIds.current?.has(id),
        ).length;
        if (arrivals) {
          setNewOrderCount((count) => count + arrivals);
          playOrderSound();
        }
      }
      knownPendingOrderIds.current = new Set([
        ...(knownPendingOrderIds.current ?? []),
        ...pendingIds,
      ]);
      setData(next);
      setError("");
    },
    [playOrderSound],
  );
  const reload = useCallback(async () => {
    const requests = workspaceRequests.current;
    const current = ++requests.latest;
    try {
      const next = await refresh();
      if (current === requests.latest) updateWorkspace(next);
    } catch (error) {
      if (current === requests.latest) throw error;
    }
  }, [refresh, updateWorkspace]);
  useEffect(() => {
    const requests = workspaceRequests.current;
    const poll = () => {
      void reload().catch((error) => setError(error.message));
    };
    poll();
    const timer = window.setInterval(poll, 10000);
    window.addEventListener("focus", poll);
    return () => {
      requests.latest++;
      window.clearInterval(timer);
      window.removeEventListener("focus", poll);
    };
  }, [reload]);
  async function action(path: string, body: unknown, label = "") {
    if (busy) return false;
    setBusyLabel(label);
    setBusy(true);
    setError("");
    try {
      await api(path, body);
      await reload();
      return true;
    } catch (error) {
      setError(error instanceof Error ? error.message : "Action failed.");
      return false;
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  }
  return (
    <div className="employee-workspace backend-workspace">
      <a className="employee-skip" href="#dashboard-main">
        Skip to main content
      </a>
      <WorkspaceSidebar
        active="dashboard"
        section={tab}
        accountRevision={accountRevision}
      />
      <div className="employee-body">
        <header className="employee-topbar">
          <div className="workspace-topbar-heading">
            <h1 className="workspace-topbar-title">
              {sections.find((section) => section.id === tab)?.label ??
                "Dashboard"}
            </h1>
            {tab !== "overview" && (
              <p className="workspace-topbar-subtitle">
                {tab === "orders"
                  ? "Manage dining tables and track orders through the kitchen."
                  : tab === "team"
                    ? "Manage employee accounts and workspace access."
                    : "Review orders, check stock, and manage your restaurant."}
              </p>
            )}
          </div>
          <span className="employee-owner-badge">
            <ShieldCheck size={14} />
            {data?.company.name || "Kitchen workspace"}
          </span>
        </header>
        <main className="employee-main backend-main" id="dashboard-main">
          {newOrderCount > 0 && (
            <div className="backend-order-notice" role="alert">
              <BellRing size={21} aria-hidden="true" />
              <div>
                <strong>
                  {newOrderCount} new customer{" "}
                  {newOrderCount === 1 ? "order" : "orders"}
                </strong>
                <span>Ready for your review.</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  openOrders();
                  setNewOrderCount(0);
                }}
              >
                View orders
              </button>
              <button
                type="button"
                className="backend-order-notice-dismiss"
                aria-label="Dismiss new order notification"
                onClick={() => setNewOrderCount(0)}
              >
                <X size={17} />
              </button>
            </div>
          )}
          {tab !== "team" && tab !== "overview" && data && (
            <div className="dash-header">
              <div />
              <div className="dash-header-actions">
                {data.role === "owner" && (
                  <button
                    type="button"
                    className="dash-publish-chip"
                    data-published={data.company.published}
                    onClick={() => setTab("settings")}
                  >
                    <span aria-hidden="true" />
                    {data.company.published ? "Published" : "Not published"}
                  </button>
                )}
                <div
                  className="dash-kitchen"
                  data-open={data.company.kitchen_open}
                  aria-live="polite"
                >
                  <span className="dash-kitchen-label">
                    {data.company.kitchen_open
                      ? "Kitchen open"
                      : "Kitchen closed"}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-label="Accept customer orders"
                    aria-checked={data.company.kitchen_open}
                    className="backend-kitchen-toggle"
                    disabled={busy}
                    onClick={async () => {
                      if (kitchenTogglePending.current) return;
                      kitchenTogglePending.current = true;
                      try {
                        await action(
                          "kitchen/status",
                          {
                            open: !data.company.kitchen_open,
                          },
                          data.company.kitchen_open
                            ? "Closing Kitchen"
                            : "Opening Kitchen",
                        );
                      } finally {
                        kitchenTogglePending.current = false;
                      }
                    }}
                  >
                    <span className="backend-kitchen-track" aria-hidden="true">
                      <span />
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}
          {busy && (
            <div className="dash-busy-indicator">
              <div className="dash-busy-card">
                <LoadingIndicator>
                  {busyLabel || "Loading…"}
                </LoadingIndicator>
              </div>
            </div>
          )}
          {error && (
            <p className="backend-message" role="alert">
              {error}
            </p>
          )}
          {!data ? (
            error ? (
              <div className="backend-actions">
                <button
                  onClick={() =>
                    void reload().catch((cause: Error) =>
                      setError(cause.message),
                    )
                  }
                >
                  Retry loading workspace
                </button>
              </div>
            ) : (
              <LoadingIndicator />
            )
          ) : (
            <>
              {tab === "overview" && (
                <div className="dash-overview-shell">
                  <div className="dash-hero-backdrop" aria-hidden="true">
                    <Image
                      key={data.company.image || defaultRestaurantImage}
                      src={data.company.image || defaultRestaurantImage}
                      alt=""
                      fill
                      unoptimized={Boolean(
                        data.company.image?.startsWith("data:"),
                      )}
                      sizes="100vw"
                      className="dash-hero-stage-photo"
                    />
                  </div>
                  <div className="dash-hero-stage">
                    <div className="dash-header">
                      <div>
                        <p className="dash-greeting">
                          {greetingFor(new Date())}
                        </p>
                        <p>
                          {`${new Date().toLocaleDateString(undefined, {
                            weekday: "long",
                            day: "numeric",
                            month: "long",
                          })} · ${data.company.name}`}
                        </p>
                      </div>
                      <div className="dash-header-actions">
                        {data.role === "owner" && (
                          <button
                            type="button"
                            className="dash-publish-chip"
                            data-published={data.company.published}
                            onClick={() => setTab("settings")}
                          >
                            <span aria-hidden="true" />
                            {data.company.published
                              ? "Published"
                              : "Not published"}
                          </button>
                        )}
                        <div
                          className="dash-kitchen"
                          data-open={data.company.kitchen_open}
                          aria-live="polite"
                        >
                          <span className="dash-kitchen-label">
                            {data.company.kitchen_open
                              ? "Kitchen open"
                              : "Kitchen closed"}
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-label="Accept customer orders"
                            aria-checked={data.company.kitchen_open}
                            className="backend-kitchen-toggle"
                            disabled={busy}
                            onClick={async () => {
                              if (kitchenTogglePending.current) return;
                              kitchenTogglePending.current = true;
                              try {
                                await action(
                                  "kitchen/status",
                                  {
                                    open: !data.company.kitchen_open,
                                  },
                                  data.company.kitchen_open
                                    ? "Closing Kitchen"
                                    : "Opening Kitchen",
                                );
                              } finally {
                                kitchenTogglePending.current = false;
                              }
                            }}
                          >
                            <span
                              className="backend-kitchen-track"
                              aria-hidden="true"
                            >
                              <span />
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                    {data.role === "owner" && !data.company.published && (
                      <div className="dash-strip dash-strip-quiet">
                        <span>Finish setup to start taking orders</span>
                        <button
                          type="button"
                          onClick={() => setTab("settings")}
                        >
                          Continue setup →
                        </button>
                      </div>
                    )}
                  </div>
                  <DashboardAnalytics data={data} onOpenOrders={openOrders} />
                </div>
              )}
              {tab === "orders" && (
                <WorkspaceOrders
                  orders={data.orders}
                  tables={data.tables}
                  selectedTable={orderTable}
                  initialOrderId={initialOrderId}
                  published={data.company.published}
                  role={data.role}
                  view={orderView}
                  onViewChange={setOrderView}
                  onTableChange={setOrderTable}
                  busy={busy}
                  onStatusChange={(id, status) =>
                    void action("orders/status", { id, status })
                  }
                  onConfirmPayment={(id) =>
                    void action("orders/payment", { id })
                  }
                  onConfirmTableBill={(visitId, amountCents) =>
                    void action("dining-tables/payment", {
                      visitId,
                      amountCents,
                    })
                  }
                />
              )}
              {tab === "tables" && data.role === "owner" && (
                <TableOrdering published={data.company.published} />
              )}
              {tab === "settings" && data.role === "owner" && (
                <div className="restaurant-settings-page">
                  <header className="restaurant-settings-heading">
                    <div>
                      <span>RESTAURANT</span>
                      <h1>Restaurant settings</h1>
                      <p>
                        Manage your public profile, menu pricing, order charges,
                        and payment details.
                      </p>
                    </div>
                    <span
                      className={`restaurant-settings-status${data.company.published ? "is-published" : ""}`}
                    >
                      <i />
                      {data.company.published ? "Published" : "Unpublished"}
                    </span>
                  </header>
                  <CompanySettings data={data} reload={reload} />
                  <RestaurantMenuPricingSettings
                    key={`menu-pricing-${data.company.id}`}
                    company={data.company}
                  />
                  <RestaurantChargeSettingsCard
                    key={`charges-${data.company.id}`}
                  />
                  <RestaurantPaymentSettings key={data.company.id} />
                  <ExpirySettings key={"expiry-" + data.company.id} />
                </div>
              )}
              {tab === "team" && data.role === "owner" && (
                <TeamDirectory
                  members={data.employees}
                  currentUserId={currentUserId}
                  busy={busy}
                  onAccessChange={(id, active, reason) =>
                    void action("employees/status", {
                      id,
                      active,
                      ...(reason ? { reason } : {}),
                    })
                  }
                  onNameChange={(id, name) => {
                    if (id === currentUserId)
                      setAccountRevision((revision) => revision + 1);
                    setData(
                      (current) =>
                        current && {
                          ...current,
                          employees: current.employees.map((employee) =>
                            employee.id === id
                              ? { ...employee, name }
                              : employee,
                          ),
                        },
                    );
                  }}
                />
              )}
            </>
          )}
          <footer className="employee-page-footer">
            <span>KitchenSync · Made for your everyday.</span>
            <span>
              <Coffee size={13} /> Better, together.
            </span>
          </footer>
        </main>
      </div>
    </div>
  );
}
function CompanySettings({
  data,
  reload,
}: {
  data: Workspace;
  reload: () => Promise<void>;
}) {
  const c = data.company;
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [customImage, setCustomImage] = useState<string | null>(null);
  const image = customImage ?? (c.image || defaultRestaurantImage);
  const formRef = useRef<HTMLFormElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState("");

  function notifyCatalogSync() {
    try {
      localStorage.setItem("ks-catalog-sync", crypto.randomUUID());
    } catch {}
  }

  async function persistCompanySettings(nextImage: string, notice: string) {
    const form = formRef.current;
    const f = form ? new FormData(form) : null;
    setBusy(true);
    try {
      await api("company", {
        name: (f?.get("name") as string) ?? c.name,
        address: (f?.get("address") as string) ?? c.address,
        description: (f?.get("description") as string) ?? c.description,
        cuisine: (f?.get("cuisine") as string) ?? c.cuisine,
        image: nextImage,
        published: f ? f.get("published") === "on" : c.published,
      });
      await reload();
      setCustomImage(null);
      notifyCatalogSync();
      setMessage(notice);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  async function choosePhoto(file: File) {
    setPreparingPhoto(true);
    setPhotoError("");
    setMessage("");
    try {
      const prepared = await prepareMenuImage(file);
      setCustomImage(prepared);
      await persistCompanySettings(prepared, "Restaurant photo updated.");
    } catch (error) {
      setPhotoError(
        error instanceof Error ? error.message : "Could not open this photo.",
      );
    } finally {
      setPreparingPhoto(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || preparingPhoto) return;
    await persistCompanySettings(image, "Restaurant settings saved.");
  }
  return (
    <form
      ref={formRef}
      className="backend-card restaurant-profile-settings"
      onSubmit={submit}
    >
      <div className="restaurant-settings-card-heading">
        <h2>Restaurant profile</h2>
        <p>
          These details appear on your restaurant page and in the customer
          catalog.
        </p>
      </div>
      <div className="backend-menu-photo">
        <Image
          key={image}
          src={image}
          width={160}
          height={120}
          unoptimized={image.startsWith("data:")}
          alt="Restaurant photo preview"
        />
        <div>
          <strong>Restaurant photo</strong>
          <p>
            Shown on your restaurant card and banner in the customer catalog.
            JPG, PNG, or WebP up to 10 MB.
          </p>
          <p>
            <strong>Recommended size:</strong> 1280 × 720 px (16:9 landscape
            ratio; center-cropped to 1030 × 285 px on the customer menu banner).
          </p>
          <input
            ref={photoInput}
            type="file"
            accept={menuImageTypes.join(",")}
            hidden
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void choosePhoto(file);
            }}
          />
          <div className="backend-actions">
            <button
              type="button"
              disabled={busy || preparingPhoto}
              onClick={() => photoInput.current?.click()}
            >
              <ImagePlus size={17} aria-hidden="true" />
              {image === defaultRestaurantImage ? "Add photo" : "Change photo"}
            </button>
            {image !== defaultRestaurantImage && (
              <button
                type="button"
                disabled={busy || preparingPhoto}
                onClick={() => {
                  setCustomImage(defaultRestaurantImage);
                  setPhotoError("");
                  setMessage("");
                  void persistCompanySettings(
                    defaultRestaurantImage,
                    "Default restaurant photo restored.",
                  );
                }}
              >
                Use default photo
              </button>
            )}
          </div>
          {preparingPhoto && <p role="status">Preparing photo…</p>}
          {photoError && <p role="alert">{photoError}</p>}
        </div>
      </div>
      <label>
        Restaurant name
        <input name="name" defaultValue={c.name} required maxLength={120} />
      </label>
      <label>
        Address
        <textarea name="address" defaultValue={c.address} maxLength={500} />
      </label>
      <label>
        Description
        <textarea
          name="description"
          defaultValue={c.description}
          maxLength={1000}
        />
      </label>
      <label>
        Cuisine
        <select name="cuisine" defaultValue={c.cuisine}>
          {["Local", "Western", "Asian", "Drinks"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <label>
        <input name="published" type="checkbox" defaultChecked={c.published} />
        Publish restaurant in the customer catalog
      </label>
      <button
        type="submit"
        className="workspace-pill"
        data-tone="filled"
        disabled={busy}
      >
        {busy ? "Loading…" : "Save settings"}
      </button>
      <p role="status">{message}</p>
    </form>
  );
}
