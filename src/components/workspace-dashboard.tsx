"use client";
import { LoadingIndicator } from "@/components/loading-indicator";
import { InvoiceDownload } from "@/components/invoice-download";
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
  ChevronRight,
  ClipboardList,
  Coffee,
  ImagePlus,
  LayoutDashboard,
  QrCode,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  Utensils,
  BellRing,
  Power,
  X,
} from "lucide-react";
import { WorkspaceGuide, WorkflowHint } from "./workspace-guide";
import WorkspaceSidebar from "./workspace-sidebar";
import { TableOrdering } from "./table-ordering";
import { api } from "@/lib/backend/client";
import type { Workspace, Batch } from "@/lib/backend/types";
import { formatMoney } from "./customer/catalog";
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

const pendingStatus = "PENDING_CONFIRMATION";
export default function WorkspaceDashboard({
  initialTab = "overview",
}: {
  initialTab?: Tab;
}) {
  const [data, setData] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>(initialTab);
  const [busy, setBusy] = useState(false);
  const [newOrderCount, setNewOrderCount] = useState(0);
  const knownPendingOrderIds = useRef<Set<string> | null>(null);
  const kitchenTogglePending = useRef(false);
  const pendingOrders =
    data?.orders.filter((order) => order.status === pendingStatus) ?? [];
  const updateWorkspace = useCallback((next: Workspace) => {
    const pendingIds = new Set(
      next.orders
        .filter((order) => order.status === pendingStatus)
        .map((order) => order.id),
    );
    if (knownPendingOrderIds.current) {
      const arrivals = [...pendingIds].filter(
        (id) => !knownPendingOrderIds.current?.has(id),
      ).length;
      if (arrivals) setNewOrderCount((count) => count + arrivals);
    }
    knownPendingOrderIds.current = new Set([
      ...(knownPendingOrderIds.current ?? []),
      ...pendingIds,
    ]);
    setData(next);
    setError("");
  }, []);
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
      <WorkspaceSidebar active="dashboard" section={tab} />
      <div className="employee-body">
        <header className="employee-topbar">
          <nav aria-label="Breadcrumb">
            <span>Workspace</span>
            <ChevronRight size={13} />
            <strong>Dashboard</strong>
          </nav>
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
                  setTab("orders");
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
          <div className="employee-heading backend-heading">
            <div>
              <p className="employee-eyebrow">YOUR KITCHEN AT A GLANCE</p>
              <h1>
                {sections.find((section) => section.id === tab)?.label ===
                "Overview"
                  ? "Your kitchen, at a glance"
                  : sections.find((section) => section.id === tab)?.label}
              </h1>
              <p>Review orders, check stock, and manage your restaurant.</p>
            </div>
            <span className="employee-heading-icon">
              <LayoutDashboard size={28} strokeWidth={1.3} />
            </span>
          </div>
          {data && (
            <section
              className="backend-kitchen-status"
              data-open={data.company.kitchen_open}
              aria-label="Kitchen availability"
            >
              <span className="backend-kitchen-icon" aria-hidden="true">
                <Power size={22} />
              </span>
              <div className="backend-kitchen-copy" aria-live="polite">
                <strong>
                  {data.company.kitchen_open
                    ? "Kitchen open"
                    : "Kitchen closed"}
                </strong>
                <p>
                  {data.company.kitchen_open
                    ? "Accepting new customer orders."
                    : "New orders are paused. You can still process existing orders."}
                </p>
              </div>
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
                <span className="backend-kitchen-track" aria-hidden="true">
                  <span />
                </span>
                {data.company.kitchen_open ? "ON" : "OFF"}
              </button>
            </section>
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
                  <div className="backend-grid backend-stats">
                    {[
                      {
                        label: "Pending orders",
                        value: pendingOrders.length,
                        icon: ClipboardList,
                      },
                      {
                        label: "Menu items",
                        value: data.menu.length,
                        icon: Utensils,
                      },
                      {
                        label: "Ingredients",
                        value: data.ingredients.length,
                        icon: Boxes,
                      },
                      {
                        label: "Low stock",
                        value: data.ingredients.filter(
                          (i) => i.currentStock <= i.minimumStock,
                        ).length,
                        icon: SlidersHorizontal,
                      },
                    ].map(({ label, value, icon: Icon }) => (
                      <section
                        className="backend-card backend-stat-card"
                        key={label}
                      >
                        <span className="employee-section-icon">
                          <Icon size={20} strokeWidth={1.5} />
                        </span>
                        <div>
                          <p>{label}</p>
                          <strong className="backend-stock">{value}</strong>
                        </div>
                      </section>
                    ))}
                  </div>
                  <div className="shift-overview">
                    <section className="backend-card shift-priority">
                      <span className="modern-eyebrow">TODAY’S PRIORITY</span>
                      <h2>
                        {pendingOrders.length
                          ? `${pendingOrders.length} orders need your attention`
                          : "Ready for your next order"}
                      </h2>
                      <p>
                        {pendingOrders.length
                          ? "Review incoming orders and confirm what your kitchen can prepare. Stock updates when you accept."
                          : "Keep your menu available and your stock up to date for a smooth service."}
                      </p>
                      <div className="backend-actions">
                        <button onClick={() => setTab("orders")}>
                          Open orders →
                        </button>
                        <Link href="/inventory">Receive stock</Link>
                      </div>
                    </section>
                    <section className="backend-card">
                      <span className="modern-eyebrow">RESTAURANT STATUS</span>
                      <h2>
                        {data.company.published
                          ? "You’re visible to customers"
                          : "Your restaurant is unpublished"}
                      </h2>
                      <p>
                        {data.menu.filter((item) => item.available).length}{" "}
                        available dishes · {data.suppliers.length} suppliers
                      </p>
                      <div className="backend-actions">
                        {data.role === "owner" && (
                          <button onClick={() => setTab("settings")}>
                            {data.company.published
                              ? "Manage restaurant"
                              : "Review & publish"}{" "}
                            →
                          </button>
                        )}
                      </div>
                    </section>
                  </div>
                  {data.role === "owner" && (
                    <details
                      className="modern-setup"
                      open={!data.company.published}
                    >
                      <summary>
                        Restaurant setup{" "}
                        <span>Follow your progress and revisit each step</span>
                      </summary>
                      <WorkspaceGuide data={data} />
                    </details>
                  )}
                  <section className="backend-card backend-quick-actions">
                    <h2>Quick actions</h2>
                    <div className="backend-actions">
                      <button onClick={() => setTab("orders")}>
                        <ClipboardList size={17} /> Review orders
                      </button>
                      <Link href="/inventory">
                        <Boxes size={17} /> Receive stock
                      </Link>
                      {data.role === "owner" && (
                        <>
                          <Link href="/menu">
                            <Utensils size={17} /> Edit menu
                          </Link>
                          <button onClick={() => setTab("tables")}>
                            <QrCode size={17} /> Get table QR codes
                          </button>
                          <Link href="/ingredient/setup">
                            Manage ingredients
                          </Link>
                        </>
                      )}
                      {data.company.published ? (
                        <Link href={`/customer/restaurants/${data.company.id}`}>
                          View public menu
                        </Link>
                      ) : (
                        data.role === "owner" && (
                          <button onClick={() => setTab("settings")}>
                            Set up public menu
                          </button>
                        )
                      )}
                    </div>
                  </section>
                  <section className="backend-card">
                    <h2>Stock on hand</h2>
                    {data.ingredients.length > 0 && (
                      <table className="backend-stock-table">
                        <thead>
                          <tr>
                            <th>Ingredient</th>
                            <th>Quantity</th>
                            <th>Minimum</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.ingredients.map((i) => (
                            <tr key={i.id}>
                              <td>{i.name}</td>
                              <td>
                                {i.kind === "prepared"
                                  ? (i.availableStock ?? i.currentStock)
                                  : i.currentStock}{" "}
                                {i.kind === "prepared"
                                  ? "portions available"
                                  : i.unit}
                              </td>
                              <td>
                                {i.minimumStock} {i.unit}
                              </td>
                              <td>
                                {i.currentStock <= i.minimumStock
                                  ? "Low stock — restock soon"
                                  : "In stock"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    {!data.ingredients.length && (
                      <p>
                        Add suppliers and ingredients, or confirm a purchase
                        receipt to receive your first stock.
                      </p>
                    )}
                  </section>
                  <Forecast />
                </>
              )}
              {tab === "orders" && (
                <section className="backend-card">
                  <h2>Customer orders</h2>
                  <p>
                    Review pending orders first. Accepting an order updates your
                    stock.
                  </p>
                  {pendingOrders.length > 0 && (
                    <div className="backend-pending-orders" role="status">
                      <BellRing size={22} aria-hidden="true" />
                      <div>
                        <strong>
                          {pendingOrders.length}{" "}
                          {pendingOrders.length === 1
                            ? "order needs"
                            : "orders need"}{" "}
                          your review
                        </strong>
                        <span>
                          New customer orders appear below for acceptance.
                        </span>
                      </div>
                    </div>
                  )}
                  {!data.orders.length && (
                    <p>
                      No orders yet. Publish your restaurant and menu to start
                      receiving orders.
                    </p>
                  )}
                  {[
                    ...pendingOrders,
                    ...data.orders.filter(
                      (order) => order.status !== pendingStatus,
                    ),
                  ].map((order) => (
                    <article className="backend-card" key={order.id}>
                      <strong>
                        #{order.id.slice(0, 8)}{" "}
                        <span
                          className="backend-order-status"
                          data-status={order.status}
                        >
                          {order.status === pendingStatus
                            ? "Pending"
                            : order.status.toLowerCase()}
                        </span>
                      </strong>
                      <p>
                        {order.fulfilment}{" "}
                        {order.tableNumber && `· Table ${order.tableNumber}`} ·{" "}
                        {formatMoney(order.totalCents)}
                      </p>
                      <p>
                        {order.lines
                          .map((l) => `${l.quantity} × ${l.name}`)
                          .join(", ")}
                      </p>
                      <p>{order.address}</p>
                      <p className="backend-caption">
                        {new Date(order.createdAt).toLocaleString()}
                      </p>
                      {order.status === "COMPLETED" && (
                        <InvoiceDownload orderId={order.id} workspace />
                      )}
                      {data.role === "employee" &&
                      ["CONFIRMED", "PREPARING", "READY"].includes(
                        order.status,
                      ) ? (
                        <div className="backend-actions">
                          <Link href="/trace-orders">Trace order</Link>
                        </div>
                      ) : (
                        ["CONFIRMED", "PREPARING", "READY"].includes(
                          order.status,
                        ) && (
                          <button
                            disabled={busy}
                            onClick={() =>
                              action("orders/status", {
                                id: order.id,
                                status:
                                  order.status === "CONFIRMED"
                                    ? "PREPARING"
                                    : order.status === "PREPARING"
                                      ? "READY"
                                      : "COMPLETED",
                              })
                            }
                          >
                            {order.status === "CONFIRMED"
                              ? "Start preparing"
                              : order.status === "PREPARING"
                                ? "Mark ready"
                                : "Complete order"}
                          </button>
                        )
                      )}
                      {order.status === "PENDING_CONFIRMATION" && (
                        <div className="backend-actions">
                          <button
                            disabled={busy}
                            onClick={() =>
                              action("orders/status", {
                                id: order.id,
                                status: "CONFIRMED",
                              })
                            }
                          >
                            Accept order
                          </button>
                          <button
                            disabled={busy}
                            onClick={() =>
                              action("orders/status", {
                                id: order.id,
                                status: "REJECTED",
                              })
                            }
                          >
                            Reject order
                          </button>
                        </div>
                      )}
                    </article>
                  ))}
                </section>
              )}
              {tab === "expiry" && (
                <section className="backend-card">
                  <h2>Stock batches and waste</h2>
                  <p>
                    Check the expiry date before using a batch. Record discarded
                    stock here.
                  </p>
                  <table>
                    <thead>
                      <tr>
                        <th>Ingredient</th>
                        <th>Remaining</th>
                        <th>Expiry</th>
                        <th>Discard stock</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.batches.map((b) => (
                        <WasteRow
                          key={b.id}
                          batch={b}
                          name={
                            data.ingredients.find(
                              (i) => i.id === b.ingredient_id,
                            )?.name || "Ingredient"
                          }
                          busy={busy}
                          action={action}
                        />
                      ))}
                    </tbody>
                  </table>
                </section>
              )}
              {tab === "tables" && data.role === "owner" && (
                <TableOrdering published={data.company.published} />
              )}
              {tab === "settings" && data.role === "owner" && (
                <CompanySettings data={data} reload={reload} />
              )}
              {tab === "team" && data.role === "owner" && (
                <section className="backend-card">
                  <h2>Your team</h2>
                  <Link href="/employees/invite">Invite an employee</Link>
                  <table>
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Email</th>
                        <th>Role</th>
                        <th>Access</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.employees.map((e) => (
                        <tr key={e.id}>
                          <td>{e.name}</td>
                          <td>{e.email}</td>
                          <td>{e.role}</td>
                          <td>
                            {e.role === "employee" ? (
                              <button
                                disabled={busy}
                                onClick={() =>
                                  action("employees/status", {
                                    id: e.id,
                                    active: !e.active,
                                  })
                                }
                              >
                                {e.active ? "Deactivate" : "Reactivate"}
                              </button>
                            ) : (
                              "Active"
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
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
function WasteRow({
  batch: b,
  name,
  busy,
  action,
}: {
  batch: Batch;
  name: string;
  busy: boolean;
  action: (path: string, body: unknown) => Promise<boolean>;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  const request = useRef<string | null>(null);
  const locked = useRef(false);
  return (
    <tr>
      <td>{name}</td>
      <td>{b.quantity}</td>
      <td>
        {b.use_by
          ? `${new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", dateStyle: "medium", timeStyle: "short" }).format(new Date(b.use_by))} MYT${Date.parse(b.use_by) <= now ? " — Expired" : ""}`
          : b.expiry_date || "Opening balance — date unknown"}
        {b.expiry_date &&
          Number(b.quantity) > 0 &&
          (() => {
            const today = new Intl.DateTimeFormat("en-CA", {
              timeZone: "Asia/Kuala_Lumpur",
            }).format(new Date());
            const days = Math.round(
              (Date.parse(b.expiry_date) - Date.parse(today)) / 86400000,
            );
            return days < 0
              ? " — Expired"
              : days <= 3
                ? " — Expiring soon"
                : "";
          })()}
      </td>
      <td>
        {b.use_by ? (
          <Link href="/preparation">Manage prepared stock</Link>
        ) : (
          <form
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
              aria-label="Discard quantity"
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
            <button disabled={busy}>Record waste</button>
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
  const [image, setImage] = useState(c.image || defaultRestaurantImage);
  const photoInput = useRef<HTMLInputElement>(null);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState("");

  async function choosePhoto(file: File) {
    setPreparingPhoto(true);
    setPhotoError("");
    setMessage("");
    try {
      setImage(await prepareMenuImage(file));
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
    const f = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await api("company", {
        name: f.get("name"),
        address: f.get("address"),
        description: f.get("description"),
        cuisine: f.get("cuisine"),
        image,
        published: f.get("published") === "on",
      });
      await reload();
      setMessage("Restaurant settings saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="backend-card" onSubmit={submit}>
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
          src={image}
          width={160}
          height={120}
          alt="Restaurant photo preview"
        />
        <div>
          <strong>Restaurant photo</strong>
          <p>
            Shown on your restaurant card and banner in the customer catalog.
            JPG, PNG, or WebP up to 10 MB.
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
                  setImage(defaultRestaurantImage);
                  setPhotoError("");
                  setMessage("");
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
function Forecast() {
  const [data, setData] = useState<{
    days: number;
    orders: number;
    items: {
      name: string;
      unit: string;
      daily: number;
      nextSevenDays: number;
    }[];
  } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<NonNullable<typeof data>>("forecast")
      .then(setData)
      .catch((error) => setError(error.message));
  }, []);
  return (
    <section className="backend-card">
      <h2>Ingredient demand estimate</h2>
      <p>
        A simple daily average from accepted orders over the last{" "}
        {data?.days || 28} days, including days with no sales. This is a
        baseline for planning, not a trained prediction.
      </p>
      {error && <p role="alert">{error}</p>}
      {data && !data.orders && (
        <p>Accept orders to build your sales history.</p>
      )}
      {data && data.orders > 0 && (
        <table>
          <thead>
            <tr>
              <th>Ingredient</th>
              <th>Average per day</th>
              <th>Next 7 days</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((i, index) => (
              <tr key={index}>
                <td>{i.name}</td>
                <td>
                  {i.daily.toFixed(2)} {i.unit}
                </td>
                <td>
                  {i.nextSevenDays.toFixed(2)} {i.unit}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
