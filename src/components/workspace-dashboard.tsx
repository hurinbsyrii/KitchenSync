"use client";
import { LoadingIndicator } from "@/components/loading-indicator";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import Image from "next/image";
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
import { WorkflowHint } from "./workspace-guide";
import WorkspaceSidebar from "./workspace-sidebar";
import WorkspaceSearch from "./workspace-search";
import DashboardAnalytics from "./dashboard-analytics";
import TeamDirectory from "./team-directory";
import { TableOrdering } from "./table-ordering";
import { api } from "@/lib/backend/client";
import { useOrderSound } from "@/lib/use-order-sound";
import type { Workspace, Batch } from "@/lib/backend/types";
import { formatUnitDisplay } from "@/lib/units";
import WorkspaceOrders, {
  pendingOrderStatus,
  type OrderView,
} from "./workspace-orders";
import "@/app/employees/new/employee.css";
import "./workspace-dashboard.css";
import "@/components/workspace-modern.css";

type Tab = "overview" | "orders" | "tables" | "settings" | "team" | "expiry";
const sections = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "orders", label: "Orders", icon: ClipboardList },
  { id: "expiry", label: "Stock & expiry", icon: Boxes },
  { id: "tables", label: "Table QR codes", icon: QrCode, ownerOnly: true },
  {
    id: "settings",
    label: "Settings",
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
  initialOrderView = "active",
  currentUserId,
}: {
  initialTab?: Tab;
  initialTable?: string;
  initialOrderView?: OrderView;
  currentUserId?: string;
}) {
  const [data, setData] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>(initialTab);
  const [orderView, setOrderView] = useState<OrderView>(initialOrderView);
  const [orderTable, setOrderTable] = useState(initialTable);
  const [busy, setBusy] = useState(false);
  const [newOrderCount, setNewOrderCount] = useState(0);
  const [accountRevision, setAccountRevision] = useState(0);
  const { playOrderSound } = useOrderSound();
  const knownPendingOrderIds = useRef<Set<string> | null>(null);
  const kitchenTogglePending = useRef(false);
  const pendingOrders =
    data?.orders.filter((order) => order.status === pendingOrderStatus) ?? [];
  function openOrders() {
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
    const next = await api<Workspace>("workspace");
    updateWorkspace(next);
  }, [updateWorkspace]);
  useEffect(() => {
    let active = true;
    void api<Workspace>("workspace")
      .then((next) => {
        if (active) updateWorkspace(next);
      })
      .catch((error) => {
        if (active) setError(error.message);
      });
    const timer = setInterval(() => {
      void reload().catch((error) => setError(error.message));
    }, 10000);
    const onFocus = () => {
      void reload().catch((error) => setError(error.message));
    };
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [reload, updateWorkspace]);
  async function action(path: string, body: unknown) {
    if (busy) return false;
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
          <WorkspaceSearch role={data?.role} />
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
          {tab !== "team" && (
            <div className="dash-header">
              <div>
                <h1>
                  {tab === "overview"
                    ? data
                      ? greetingFor(new Date())
                      : "Dashboard"
                    : sections.find((section) => section.id === tab)?.label}
                </h1>
                <p>
                  {tab === "overview" && data
                    ? `${new Date().toLocaleDateString(undefined, {
                        weekday: "long",
                        day: "numeric",
                        month: "long",
                      })} · ${data.company.name}`
                    : tab === "orders"
                      ? "Manage dining tables and track orders through the kitchen."
                      : "Review orders, check stock, and manage your restaurant."}
                </p>
              </div>
              {data && (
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
                          await action("kitchen/status", {
                            open: !data.company.kitchen_open,
                          });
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
              )}
            </div>
          )}
          {busy && <LoadingIndicator />}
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
                <>
                  {pendingOrders.length > 0 && (
                    <div className="dash-strip" role="status">
                      <span>
                        <b>{pendingOrders.length}</b>{" "}
                        {pendingOrders.length === 1
                          ? "order is waiting"
                          : "orders are waiting"}
                      </span>
                      <button type="button" onClick={openOrders}>
                        Review →
                      </button>
                    </div>
                  )}
                  {data.role === "owner" && !data.company.published && (
                    <div className="dash-strip dash-strip-quiet">
                      <span>Finish setup to start taking orders</span>
                      <button type="button" onClick={() => setTab("settings")}>
                        Continue setup →
                      </button>
                    </div>
                  )}
                  <DashboardAnalytics data={data} />
                </>
              )}
              {tab === "orders" && (
                <WorkspaceOrders
                  orders={data.orders}
                  tables={data.tables}
                  selectedTable={orderTable}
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
                />
              )}
              {tab === "expiry" && (
                <StockExpiryTable data={data} busy={busy} action={action} />
              )}
              {tab === "tables" && data.role === "owner" && (
                <TableOrdering published={data.company.published} />
              )}
              {tab === "settings" && data.role === "owner" && (
                <CompanySettings data={data} reload={reload} />
              )}
              {tab === "team" && data.role === "owner" && (
                <TeamDirectory
                  members={data.employees}
                  currentUserId={currentUserId}
                  busy={busy}
                  onAccessChange={(id, active) =>
                    void action("employees/status", { id, active })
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
const stockTimeZone = "Asia/Kuala_Lumpur";
const stockDay = new Intl.DateTimeFormat("en-CA", { timeZone: stockTimeZone });
const stockDate = new Intl.DateTimeFormat("en-MY", {
  timeZone: stockTimeZone,
  dateStyle: "medium",
});
const stockDateTime = new Intl.DateTimeFormat("en-MY", {
  timeZone: stockTimeZone,
  dateStyle: "medium",
  timeStyle: "short",
});

type WasteAction = (path: string, body: unknown) => Promise<boolean>;

function StockExpiryTable({
  data,
  busy,
  action,
}: {
  data: Workspace;
  busy: boolean;
  action: WasteAction;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const today = Date.parse(stockDay.format(now));
  const ingredients = new Map(data.ingredients.map((item) => [item.id, item]));

  return (
    <section className="backend-card stock-expiry">
      <h2 id="stock-expiry-heading">
        Stock batches and waste ({data.batches.length})
      </h2>
      <p>
        Check expiry dates and record discarded stock.
        {data.batches.length > 0 && (
          <span className="stock-expiry-scroll-hint">
            Scroll sideways to see all columns.
          </span>
        )}
      </p>
      {data.batches.length > 0 ? (
        <div
          className="stock-expiry-scroll"
          role="region"
          aria-labelledby="stock-expiry-heading"
          tabIndex={0}
        >
          <table className="stock-expiry-table" aria-label="Stock batches">
            <thead>
              <tr>
                <th scope="col">Ingredient</th>
                <th scope="col">Remaining</th>
                <th scope="col">Expiry / use by</th>
                <th scope="col">Status</th>
                <th scope="col">Discard stock</th>
              </tr>
            </thead>
            <tbody>
              {data.batches.map((batch) => {
                const ingredient = ingredients.get(batch.ingredient_id);
                return (
                  <WasteRow
                    key={batch.id}
                    batch={batch}
                    name={ingredient?.name || "Ingredient"}
                    unit={ingredient?.unit}
                    now={now}
                    today={today}
                    busy={busy}
                    action={action}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="stock-expiry-empty">No stock batches to display.</p>
      )}
    </section>
  );
}

function stockExpiryStatus(batch: Batch, now: number, today: number) {
  if (batch.use_by) {
    return Date.parse(batch.use_by) <= now ? "Expired" : "Available";
  }
  if (!batch.expiry_date) return "Date unknown";
  const daysLeft = (Date.parse(batch.expiry_date) - today) / 86400000;
  if (daysLeft < 0) return "Expired";
  if (daysLeft <= 3) return "Expiring soon";
  return "Available";
}

function WasteRow({
  batch: b,
  name,
  unit,
  now,
  today,
  busy,
  action,
}: {
  batch: Batch;
  name: string;
  unit?: string;
  now: number;
  today: number;
  busy: boolean;
  action: WasteAction;
}) {
  const request = useRef<string | null>(null);
  const locked = useRef(false);
  const status = stockExpiryStatus(b, now, today);
  const expiry = b.use_by ?? b.expiry_date;

  return (
    <tr data-status={status}>
      <th scope="row">
        <span className="stock-expiry-name">
          <span className="stock-expiry-icon" aria-hidden="true">
            <Boxes size={17} />
          </span>
          <span>
            {name}
            <span className="stock-expiry-detail">
              {b.use_by ? "Prepared stock" : "Raw stock"}
            </span>
          </span>
        </span>
      </th>
      <td className="stock-expiry-quantity">
        <strong>{b.quantity}</strong>{" "}
        <span>{b.use_by ? "portions" : formatUnitDisplay(unit)}</span>
      </td>
      <td className="stock-expiry-date">
        {expiry ? (
          <time dateTime={expiry}>
            {b.use_by
              ? `${stockDateTime.format(Date.parse(expiry))} MYT`
              : stockDate.format(Date.parse(expiry))}
          </time>
        ) : (
          <span className="stock-expiry-detail">Opening balance</span>
        )}
      </td>
      <td>
        <span className="stock-expiry-status">{status}</span>
      </td>
      <td>
        {b.use_by ? (
          <Link href="/preparation" className="stock-expiry-manage">
            Manage prepared stock
          </Link>
        ) : (
          <form
            className="stock-expiry-discard"
            onSubmit={async (event) => {
              event.preventDefault();
              if (locked.current || busy) return;
              const form = event.currentTarget;
              const values = new FormData(form);
              if (!window.confirm("Record this quantity as discarded stock?"))
                return;
              locked.current = true;
              request.current ??= crypto.randomUUID();
              try {
                if (
                  await action("waste", {
                    id: b.id,
                    quantity: Number(values.get("quantity")),
                    requestId: request.current,
                  })
                ) {
                  request.current = null;
                  form.reset();
                }
              } finally {
                locked.current = false;
              }
            }}
          >
            <input
              aria-label={`Discard quantity for ${name}`}
              name="quantity"
              type="number"
              step="0.0001"
              min="0.0001"
              max={b.quantity}
              required
              disabled={busy}
              onChange={() => {
                request.current = null;
              }}
            />
            <button type="submit" disabled={busy}>
              Record waste
            </button>
          </form>
        )}
      </td>
    </tr>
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
    <form ref={formRef} className="backend-card" onSubmit={submit}>
      <WorkflowHint
        step="STEP 5 OF 5 · PUBLISH"
        title="Make your restaurant ready for customers"
      >
        <p>
          Review your restaurant details below. Before publishing, save an
          available menu item with a recipe and receive stock for its
          ingredients.
        </p>
        <p>
          After saving, open your public menu from Overview. Use Orders to
          review incoming orders; accepting an order deducts recipe stock
          automatically.
        </p>
      </WorkflowHint>
      <h2>Restaurant settings</h2>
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
      <p>
        Customers can order available menu items with saved recipes. Payment is
        cash; the service charge is 5%.
      </p>
      <button type="submit" disabled={busy}>
        {busy ? "Loading…" : "Save settings"}
      </button>
      <p role="status">{message}</p>
    </form>
  );
}
