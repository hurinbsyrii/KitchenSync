"use client";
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
  defaultMenuImage,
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
} from "lucide-react";
import WorkspaceSidebar from "./workspace-sidebar";
import { TableOrdering } from "./table-ordering";
import { api } from "@/lib/backend/client";
import type { Workspace, SavedMenu, Batch } from "@/lib/backend/types";
import { formatMoney } from "./customer/catalog";
import "@/app/employees/new/employee.css";
import "./workspace-dashboard.css";

type Tab =
  "overview" | "orders" | "menu" | "tables" | "settings" | "team" | "expiry";
const sections = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "orders", label: "Orders", icon: ClipboardList },
  { id: "expiry", label: "Stock & expiry", icon: Boxes },
  { id: "menu", label: "Menu", icon: Utensils, ownerOnly: true },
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
  const pendingOrders =
    data?.orders.filter((order) => order.status === pendingStatus) ?? [];
  const reload = useCallback(async () => {
    const next = await api<Workspace>("workspace");
    setData(next);
    setError("");
  }, []);
  useEffect(() => {
    let active = true;
    void api<Workspace>("workspace")
      .then((next) => {
        if (active) setData(next);
      })
      .catch((error) => {
        if (active) setError(error.message);
      });
    const timer = setInterval(() => {
      void reload().catch((error) => setError(error.message));
    }, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [reload]);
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
      <WorkspaceSidebar active="dashboard" />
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
          <div className="employee-heading backend-heading">
            <div>
              <p className="employee-eyebrow">YOUR KITCHEN AT A GLANCE</p>
              <h1>Restaurant dashboard</h1>
              <p>Review orders, check stock, and manage your restaurant.</p>
            </div>
            <span className="employee-heading-icon">
              <LayoutDashboard size={28} strokeWidth={1.3} />
            </span>
          </div>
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
              <p role="status">Loading workspace…</p>
            )
          ) : (
            <>
              <nav className="backend-tabs" aria-label="Workspace sections">
                {sections
                  .filter(
                    (section) => !section.ownerOnly || data.role === "owner",
                  )
                  .map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      aria-pressed={tab === id}
                      onClick={() => setTab(id)}
                    >
                      <Icon size={17} aria-hidden="true" />
                      {label}
                      {id === "orders" && pendingOrders.length > 0 && (
                        <span
                          className="backend-count"
                          aria-label={`${pendingOrders.length} pending`}
                        >
                          {pendingOrders.length}
                        </span>
                      )}
                    </button>
                  ))}
              </nav>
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
                          <button onClick={() => setTab("menu")}>
                            <Utensils size={17} /> Edit menu
                          </button>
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
                          </tr>
                        </thead>
                        <tbody>
                          {data.ingredients.map((i) => (
                            <tr key={i.id}>
                              <td>{i.name}</td>
                              <td>
                                {i.currentStock} {i.unit}
                              </td>
                              <td>
                                {i.minimumStock} {i.unit}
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
              {tab === "menu" && data.role === "owner" && (
                <MenuEditor data={data} reload={reload} />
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
  const request = useRef<string | null>(null);
  const locked = useRef(false);
  return (
    <tr>
      <td>{name}</td>
      <td>{b.quantity}</td>
      <td>{b.expiry_date || "Opening balance — date unknown"}</td>
      <td>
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
        deliveryFeeCents: Math.round(Number(f.get("delivery")) * 100),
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
        Delivery fee (MYR)
        <input
          name="delivery"
          type="number"
          min="0"
          max="1000"
          step="0.01"
          defaultValue={c.delivery_fee_cents / 100}
        />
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
        Save settings
      </button>
      <p role="status">{message}</p>
    </form>
  );
}
function MenuEditor({
  data,
  reload,
}: {
  data: Workspace;
  reload: () => Promise<void>;
}) {
  const [selected, setSelected] = useState<SavedMenu | null>(null);
  const [version, setVersion] = useState(0);
  return (
    <>
      <section className="backend-card">
        <h2>Menu and recipes</h2>
        <p>
          Recipe quantities use each ingredient’s displayed unit. For example,
          enter 0.2 for 200 g when the ingredient unit is kg.
        </p>
        <div
          className="backend-actions backend-menu-picker"
          role="group"
          aria-label="Choose a menu item"
        >
          <button
            aria-pressed={!selected}
            onClick={() => {
              setSelected(null);
              setVersion((v) => v + 1);
            }}
          >
            New menu item
          </button>
          {data.menu.map((m) => (
            <button
              key={m.id}
              aria-pressed={selected?.id === m.id}
              onClick={() => {
                setSelected(m);
                setVersion((v) => v + 1);
              }}
            >
              <span>{m.name}</span>
              <span>
                {formatMoney(m.price_cents)}
                {m.available ? "" : " · Unavailable"}
              </span>
            </button>
          ))}
        </div>
      </section>
      <MenuForm key={version} selected={selected} data={data} reload={reload} />
    </>
  );
}
function MenuForm({
  selected,
  data,
  reload,
}: {
  selected: SavedMenu | null;
  data: Workspace;
  reload: () => Promise<void>;
}) {
  const [recipes, setRecipes] = useState(
    selected?.recipes || [{ ingredientId: "", quantity: 1 }],
  );
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [id, setId] = useState(selected?.id);
  const [image, setImage] = useState(selected?.image || defaultMenuImage);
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
    setBusy(true);
    const f = new FormData(event.currentTarget);
    try {
      const result = await api<{ id: string }>("menu", {
        id,
        name: f.get("name"),
        description: f.get("description"),
        category: f.get("category"),
        priceCents: Math.round(Number(f.get("price")) * 100),
        available: f.get("available") === "on",
        image,
        recipes,
      });
      setId(result.id);
      await reload();
      setMessage("Menu item and recipe saved.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not save menu.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="backend-card" onSubmit={submit}>
      <h2>{selected ? "Edit" : "New"} menu item</h2>
      <div className="backend-menu-photo">
        {image !== defaultMenuImage && (
          <Image
            src={image}
            width={160}
            height={120}
            alt="Menu photo preview"
          />
        )}
        <div>
          <strong>Menu photo</strong>
          <p>Optional. JPG, PNG, or WebP up to 10 MB.</p>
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
          <button
            type="button"
            disabled={busy || preparingPhoto}
            onClick={() => photoInput.current?.click()}
          >
            <ImagePlus size={17} aria-hidden="true" />
            {image === defaultMenuImage ? "Add photo" : "Change photo"}
          </button>
          {preparingPhoto && <p role="status">Preparing photo…</p>}
          {photoError && <p role="alert">{photoError}</p>}
        </div>
      </div>
      <label>
        Name
        <input
          name="name"
          required
          maxLength={120}
          defaultValue={selected?.name}
        />
      </label>
      <label>
        Description
        <textarea
          name="description"
          maxLength={1000}
          defaultValue={selected?.description}
        />
      </label>
      <div className="backend-grid">
        <label>
          Price (MYR)
          <input
            name="price"
            type="number"
            required
            min="0"
            max="100000"
            step="0.01"
            defaultValue={(selected?.price_cents || 0) / 100}
          />
        </label>
        <label>
          Category
          <select name="category" defaultValue={selected?.category}>
            {["Main Course", "Snacks", "Drinks", "Dessert"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      </div>
      <h2>Ingredients per serving</h2>
      {recipes.map((r, index) => (
        <div className="backend-recipe" key={index}>
          <select
            aria-label={`Recipe ingredient ${index + 1}`}
            required
            value={r.ingredientId}
            onChange={(event) =>
              setRecipes((rows) =>
                rows.map((v, i) =>
                  i === index ? { ...v, ingredientId: event.target.value } : v,
                ),
              )
            }
          >
            <option value="">Choose ingredient</option>
            {data.ingredients.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} ({i.unit})
              </option>
            ))}
          </select>
          <input
            aria-label={`Quantity per serving ${index + 1}`}
            type="number"
            min="0.0001"
            step="0.0001"
            max="1000000000"
            required
            value={r.quantity}
            onChange={(event) =>
              setRecipes((rows) =>
                rows.map((v, i) =>
                  i === index
                    ? { ...v, quantity: Number(event.target.value) }
                    : v,
                ),
              )
            }
          />
          <button
            type="button"
            onClick={() =>
              setRecipes((rows) => rows.filter((_, i) => i !== index))
            }
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          setRecipes((rows) => [...rows, { ingredientId: "", quantity: 1 }])
        }
      >
        Add ingredient
      </button>
      <label>
        <input
          name="available"
          type="checkbox"
          defaultChecked={selected?.available}
        />
        Available to order
      </label>
      <button
        type="submit"
        disabled={busy || preparingPhoto || !recipes.length}
      >
        Save menu item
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
