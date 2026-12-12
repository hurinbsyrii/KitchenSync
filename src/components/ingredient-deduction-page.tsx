"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Search, SlidersHorizontal } from "lucide-react";
import WorkspaceSidebar from "@/components/workspace-sidebar";

type RecipeIngredient = {
  ingredientId: string;
  qtyPerServing: number;
};

type Recipe = {
  id: string;
  name: string;
  ingredients: RecipeIngredient[];
};

type StockItem = {
  id: string;
  name: string;
  stock: number;
  minStock: number;
  unit: string;
};

type OrderLine = {
  menuId: string;
  servings: number;
};

type ConfirmedOrder = {
  id: string;
  customer: string;
  confirmedAt: string;
  deducted: boolean;
  deductedAt: string | null;
  transactionId: string | null;
  items: OrderLine[];
};

type DeductionMovement = {
  name: string;
  deducted: number;
  unit: string;
};

type StockTransaction = {
  id: string;
  orderId: string;
  timestamp: string;
  customer: string;
  deductions: DeductionMovement[];
};

type OrderFilter = "all" | "pending" | "deducted";

const RECIPES: Record<string, Recipe> = {
  "chicken-chop": {
    id: "chicken-chop",
    name: "Chicken Chop",
    ingredients: [
      { ingredientId: "ing-chicken", qtyPerServing: 220 },
      { ingredientId: "ing-pepper-sauce", qtyPerServing: 45 },
      { ingredientId: "ing-potato-fries", qtyPerServing: 120 },
      { ingredientId: "ing-cooking-oil", qtyPerServing: 15 },
    ],
  },
  "spaghetti-carbonara": {
    id: "spaghetti-carbonara",
    name: "Spaghetti Carbonara",
    ingredients: [
      { ingredientId: "ing-spaghetti", qtyPerServing: 140 },
      { ingredientId: "ing-cooking-cream", qtyPerServing: 95 },
      { ingredientId: "ing-beef-bacon", qtyPerServing: 60 },
      { ingredientId: "ing-parmesan", qtyPerServing: 20 },
    ],
  },
  "iced-lemon-tea": {
    id: "iced-lemon-tea",
    name: "Iced Lemon Tea",
    ingredients: [
      { ingredientId: "ing-black-tea", qtyPerServing: 12 },
      { ingredientId: "ing-fresh-lemon", qtyPerServing: 1 },
      { ingredientId: "ing-sugar-syrup", qtyPerServing: 30 },
    ],
  },
  "golden-fries": {
    id: "golden-fries",
    name: "Golden Fries",
    ingredients: [
      { ingredientId: "ing-potato-fries", qtyPerServing: 180 },
      { ingredientId: "ing-cooking-oil", qtyPerServing: 25 },
    ],
  },
  "chocolate-brownie": {
    id: "chocolate-brownie",
    name: "Chocolate Brownie",
    ingredients: [
      { ingredientId: "ing-dark-choc", qtyPerServing: 85 },
      { ingredientId: "ing-vanilla-scoop", qtyPerServing: 1 },
    ],
  },
};

function getInitialInventory(): StockItem[] {
  return [
    {
      id: "ing-chicken",
      name: "Boneless Chicken Thigh",
      stock: 620,
      minStock: 600,
      unit: "g",
    },
    {
      id: "ing-pepper-sauce",
      name: "Black Pepper Sauce",
      stock: 950,
      minStock: 250,
      unit: "ml",
    },
    {
      id: "ing-potato-fries",
      name: "Potato Shoestring",
      stock: 3000,
      minStock: 800,
      unit: "g",
    },
    {
      id: "ing-cooking-oil",
      name: "Culinary Oil",
      stock: 1800,
      minStock: 400,
      unit: "ml",
    },
    {
      id: "ing-spaghetti",
      name: "Durum Spaghetti",
      stock: 2100,
      minStock: 500,
      unit: "g",
    },
    {
      id: "ing-cooking-cream",
      name: "Culinary Cream",
      stock: 1200,
      minStock: 350,
      unit: "ml",
    },
    {
      id: "ing-beef-bacon",
      name: "Smoked Beef Bacon",
      stock: 180,
      minStock: 200,
      unit: "g",
    },
    {
      id: "ing-parmesan",
      name: "Grated Parmesan",
      stock: 450,
      minStock: 100,
      unit: "g",
    },
    {
      id: "ing-black-tea",
      name: "Ceylon Tea Leaves",
      stock: 500,
      minStock: 100,
      unit: "g",
    },
    {
      id: "ing-fresh-lemon",
      name: "Fresh Lemon",
      stock: 32,
      minStock: 10,
      unit: "pcs",
    },
    {
      id: "ing-sugar-syrup",
      name: "Cane Sugar Syrup",
      stock: 1100,
      minStock: 250,
      unit: "ml",
    },
    {
      id: "ing-dark-choc",
      name: "Dark Chocolate",
      stock: 0,
      minStock: 200,
      unit: "g",
    },
    {
      id: "ing-vanilla-scoop",
      name: "Vanilla Ice Cream Scoop",
      stock: 24,
      minStock: 6,
      unit: "pcs",
    },
  ];
}

function getInitialOrders(): ConfirmedOrder[] {
  return [
    {
      id: "ORD-1042",
      customer: "Aisyah Rahman · Table 04",
      confirmedAt: "10:08 PM",
      deducted: false,
      deductedAt: null,
      transactionId: null,
      items: [
        { menuId: "chicken-chop", servings: 2 },
        { menuId: "spaghetti-carbonara", servings: 1 },
        { menuId: "iced-lemon-tea", servings: 3 },
      ],
    },
    {
      id: "ORD-1043",
      customer: "Daniel Lim · Takeaway",
      confirmedAt: "10:12 PM",
      deducted: false,
      deductedAt: null,
      transactionId: null,
      items: [
        { menuId: "golden-fries", servings: 2 },
        { menuId: "iced-lemon-tea", servings: 2 },
      ],
    },
    {
      id: "ORD-1041",
      customer: "Nurul Izzah · Table 09",
      confirmedAt: "09:54 PM",
      deducted: true,
      deductedAt: "09:54 PM",
      transactionId: "TXN-8801",
      items: [
        { menuId: "chicken-chop", servings: 1 },
        { menuId: "iced-lemon-tea", servings: 1 },
      ],
    },
  ];
}

function getInitialTransactions(): StockTransaction[] {
  return [
    {
      id: "TXN-8801",
      orderId: "ORD-1041",
      timestamp: "09:54 PM",
      customer: "Nurul Izzah · Table 09",
      deductions: [
        { name: "Boneless Chicken Thigh", deducted: 220, unit: "g" },
        { name: "Black Pepper Sauce", deducted: 45, unit: "ml" },
        { name: "Potato Shoestring", deducted: 120, unit: "g" },
        { name: "Culinary Oil", deducted: 15, unit: "ml" },
        { name: "Ceylon Tea Leaves", deducted: 12, unit: "g" },
        { name: "Fresh Lemon", deducted: 1, unit: "pcs" },
        { name: "Cane Sugar Syrup", deducted: 30, unit: "ml" },
      ],
    },
  ];
}

function renderStatusBox(stockAmount: number, minStockAmount: number) {
  if (stockAmount <= 0) {
    return (
      <span className="deduction-status-box deduction-status-out-of-stock">
        OUT OF STOCK
      </span>
    );
  }
  if (stockAmount <= minStockAmount) {
    return (
      <span className="deduction-status-box deduction-status-low">LOW</span>
    );
  }
  return (
    <span className="deduction-status-box deduction-status-in-stock">
      IN STOCK
    </span>
  );
}

export default function IngredientDeductionPage() {
  const [inventory, setInventory] = useState<StockItem[]>(getInitialInventory);
  const [orders, setOrders] = useState<ConfirmedOrder[]>(getInitialOrders);
  const [transactions, setTransactions] = useState<StockTransaction[]>(
    getInitialTransactions,
  );
  const [selectedOrderId, setSelectedOrderId] = useState<string>("ORD-1042");
  const [filter, setFilter] = useState<OrderFilter>("all");
  const [orderSearch, setOrderSearch] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const filterWrapRef = useRef<HTMLDivElement>(null);
  const filterTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!filterOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (!filterWrapRef.current?.contains(event.target as Node)) {
        setFilterOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setFilterOpen(false);
        filterTriggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [filterOpen]);
  const [simDish, setSimDish] = useState<string>("chicken-chop");
  const [simServings, setSimServings] = useState<number>(2);
  const [banner, setBanner] = useState<{
    type: "success" | "warn" | "error";
    text: string;
  } | null>(null);
  const [txnCounter, setTxnCounter] = useState<number>(8802);
  const [orderCounter, setOrderCounter] = useState<number>(1044);

  const selectedOrder =
    orders.find((o) => o.id === selectedOrderId) ?? orders[0];

  function computeOrderDeductions(
    order: ConfirmedOrder,
    currentInv: StockItem[],
  ) {
    const map = new Map<
      string,
      {
        ingredientId: string;
        name: string;
        unit: string;
        currentStock: number;
        minStock: number;
        totalRequired: number;
        formulas: string[];
      }
    >();

    for (const line of order.items) {
      const recipe = RECIPES[line.menuId];
      if (!recipe) continue;
      for (const req of recipe.ingredients) {
        const ing = currentInv.find((i) => i.id === req.ingredientId);
        if (!ing) continue;
        const lineRequired = req.qtyPerServing * line.servings;
        const existing = map.get(ing.id) ?? {
          ingredientId: ing.id,
          name: ing.name,
          unit: ing.unit,
          currentStock: ing.stock,
          minStock: ing.minStock,
          totalRequired: 0,
          formulas: [],
        };
        existing.totalRequired += lineRequired;
        existing.formulas.push(
          `${req.qtyPerServing}${ing.unit} × ${line.servings}`,
        );
        map.set(ing.id, existing);
      }
    }

    return Array.from(map.values());
  }

  function changeServings(menuId: string, delta: number) {
    if (!selectedOrder || selectedOrder.deducted) return;
    setOrders((prev) =>
      prev.map((order) => {
        if (order.id !== selectedOrder.id) return order;
        return {
          ...order,
          items: order.items.map((item) => {
            if (item.menuId !== menuId) return item;
            const next = Math.max(1, Math.min(30, item.servings + delta));
            return { ...item, servings: next };
          }),
        };
      }),
    );
  }

  function executeDeductionForOrder(orderId: string) {
    const order = orders.find((o) => o.id === orderId);
    if (!order || order.deducted) return;

    const aggregated = computeOrderDeductions(order, inventory);
    const shortage = aggregated.find(
      (row) => row.currentStock < row.totalRequired,
    );
    if (shortage) {
      setBanner({
        type: "error",
        text: `Insufficient stock: ${shortage.name} requires ${shortage.totalRequired}${shortage.unit}, available ${shortage.currentStock}${shortage.unit}.`,
      });
      return;
    }

    const nowStr = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    const txnId = `TXN-${txnCounter}`;
    setTxnCounter((c) => c + 1);

    const reqMap = new Map(
      aggregated.map((r) => [r.ingredientId, r.totalRequired]),
    );
    setInventory((prev) =>
      prev.map((item) => {
        const deduct = reqMap.get(item.id) ?? 0;
        return deduct ? { ...item, stock: item.stock - deduct } : item;
      }),
    );

    const txnDeductions: DeductionMovement[] = aggregated.map((r) => ({
      name: r.name,
      deducted: r.totalRequired,
      unit: r.unit,
    }));

    setOrders((prev) =>
      prev.map((o) =>
        o.id === order.id
          ? {
              ...o,
              deducted: true,
              deductedAt: nowStr,
              transactionId: txnId,
            }
          : o,
      ),
    );

    setTransactions((prev) => [
      {
        id: txnId,
        orderId: order.id,
        timestamp: nowStr,
        customer: order.customer,
        deductions: txnDeductions,
      },
      ...prev,
    ]);

    setBanner({
      type: "success",
      text: `Stock deducted (${txnId}): ${txnDeductions.length} ingredients deducted for ${order.id}.`,
    });
  }

  function handleDeductAllPending() {
    const pending = orders.filter((o) => !o.deducted);
    if (pending.length === 0) {
      setBanner({
        type: "warn",
        text: "All confirmed orders have already been deducted.",
      });
      return;
    }

    let nextInv = [...inventory];
    let nextTxnCounter = txnCounter;
    const nowStr = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    const newTxns: StockTransaction[] = [];
    const updatedOrderIds = new Map<string, string>();

    for (const order of pending) {
      const aggregated = computeOrderDeductions(order, nextInv);
      const shortage = aggregated.find(
        (row) => row.currentStock < row.totalRequired,
      );
      if (shortage) continue;

      const txnId = `TXN-${nextTxnCounter++}`;
      const reqMap = new Map(
        aggregated.map((r) => [r.ingredientId, r.totalRequired]),
      );
      nextInv = nextInv.map((item) => {
        const deduct = reqMap.get(item.id) ?? 0;
        return deduct ? { ...item, stock: item.stock - deduct } : item;
      });

      updatedOrderIds.set(order.id, txnId);
      newTxns.unshift({
        id: txnId,
        orderId: order.id,
        timestamp: nowStr,
        customer: order.customer,
        deductions: aggregated.map((r) => ({
          name: r.name,
          deducted: r.totalRequired,
          unit: r.unit,
        })),
      });
    }

    if (updatedOrderIds.size === 0) {
      setBanner({
        type: "error",
        text: "Unable to process pending orders due to insufficient ingredient stock.",
      });
      return;
    }

    setInventory(nextInv);
    setTxnCounter(nextTxnCounter);
    setOrders((prev) =>
      prev.map((o) => {
        const txnId = updatedOrderIds.get(o.id);
        return txnId
          ? { ...o, deducted: true, deductedAt: nowStr, transactionId: txnId }
          : o;
      }),
    );
    setTransactions((prev) => [...newTxns, ...prev]);
    setBanner({
      type: "success",
      text: `Processed ${updatedOrderIds.size} pending order(s).`,
    });
  }

  function handleAddConfirmedOrder() {
    const newId = `ORD-${orderCounter}`;
    setOrderCounter((c) => c + 1);
    const nowStr = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    const safeServings = Math.max(1, Math.min(25, simServings || 1));

    const newOrder: ConfirmedOrder = {
      id: newId,
      customer: "Walk-in · Counter",
      confirmedAt: nowStr,
      deducted: false,
      deductedAt: null,
      transactionId: null,
      items: [{ menuId: simDish, servings: safeServings }],
    };

    setOrders((prev) => [newOrder, ...prev]);
    setSelectedOrderId(newId);
  }

  function handleRestockAll() {
    setInventory((prev) =>
      prev.map((item) => ({
        ...item,
        stock: item.stock + item.minStock * 2,
      })),
    );
  }

  function handleResetData() {
    setInventory(getInitialInventory());
    setOrders(getInitialOrders());
    setTransactions(getInitialTransactions());
    setSelectedOrderId("ORD-1042");
    setBanner(null);
  }

  const pendingCount = orders.filter((o) => !o.deducted).length;
  const deductedCount = orders.filter((o) => o.deducted).length;
  const totalSelectedServings = selectedOrder
    ? selectedOrder.items.reduce((sum, i) => sum + i.servings, 0)
    : 0;
  const totalMovements = transactions.reduce(
    (sum, t) => sum + t.deductions.length,
    0,
  );
  const orderQuery = orderSearch.trim().toLowerCase();
  const activeFilterCount = filter !== "all" ? 1 : 0;
  const filteredOrders = orders.filter((o) => {
    if (filter === "pending" && o.deducted) return false;
    if (filter === "deducted" && !o.deducted) return false;
    if (orderQuery) {
      const haystack = [
        o.id,
        o.customer,
        o.confirmedAt,
        ...o.items.map((item) => RECIPES[item.menuId]?.name ?? item.menuId),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(orderQuery)) return false;
    }
    return true;
  });
  const aggregatedRows = selectedOrder
    ? computeOrderDeductions(selectedOrder, inventory)
    : [];

  return (
    <div className="deduction-workspace">
      <WorkspaceSidebar active="deduction" />

      <div className="deduction-body">
        <header className="deduction-topbar">
          <h1 className="workspace-topbar-title">
            Suppliers &amp; ingredients
          </h1>
          <div className="deduction-topbar-actions">
            <button
              type="button"
              className="deduction-btn deduction-btn-subtle"
              onClick={handleResetData}
            >
              Reset Data
            </button>
          </div>
        </header>

        <main className="deduction-main">
          <p role="note">
            This page uses sample data and does not change database stock. For
            real orders and stock deductions, use the{" "}
            <Link href="/dashboard">dashboard</Link>.
          </p>
          <div className="deduction-heading">
            <div>
              <h1>
                Automatic <em>ingredients deduction.</em>
              </h1>
            </div>
            <button
              type="button"
              className="deduction-btn deduction-btn-primary"
              onClick={handleDeductAllPending}
            >
              Process All Pending Orders
            </button>
          </div>

          <section className="deduction-kpi-grid" aria-label="Summary metrics">
            <div className="deduction-kpi-card">
              <div>
                <small>Confirmed Orders</small>
                <strong>{orders.length}</strong>
                <span className="deduction-kpi-sub">
                  {pendingCount} pending · {deductedCount} deducted
                </span>
              </div>
            </div>
            <div className="deduction-kpi-card">
              <div>
                <small>Selected Order Servings</small>
                <strong>{totalSelectedServings}</strong>
                <span className="deduction-kpi-sub">
                  {selectedOrder
                    ? `${selectedOrder.items.length} menu items`
                    : "—"}
                </span>
              </div>
            </div>
            <div className="deduction-kpi-card">
              <div>
                <small>Stock Transactions</small>
                <strong>{transactions.length}</strong>
                <span className="deduction-kpi-sub">
                  {totalMovements} movements logged
                </span>
              </div>
            </div>
          </section>

          {banner && (
            <div
              className={`deduction-banner deduction-banner-${banner.type}`}
              role="status"
              aria-live="polite"
            >
              <span>{banner.text}</span>
              <button
                type="button"
                className="deduction-btn deduction-btn-subtle"
                onClick={() => setBanner(null)}
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="deduction-workspace-grid">
            <section className="deduction-card deduction-card-orders">
              <div className="deduction-card-heading">
                <h2>Confirmed Orders</h2>
                <span className="deduction-badge">{orders.length} Orders</span>
              </div>

              <div className="deduction-card-content">
                <div className="deduction-order-toolbar">
                  <div
                    className="deduction-filter-dropdown"
                    ref={filterWrapRef}
                  >
                    <button
                      ref={filterTriggerRef}
                      type="button"
                      className="deduction-filter-trigger"
                      aria-expanded={filterOpen}
                      aria-controls="deduction-filter-stack"
                      aria-label={
                        activeFilterCount > 0
                          ? `Filters (${activeFilterCount} active)`
                          : "Filters"
                      }
                      data-active={activeFilterCount > 0 || undefined}
                      onClick={() => setFilterOpen((open) => !open)}
                    >
                      <SlidersHorizontal size={14} aria-hidden="true" />
                      <span>Filters</span>
                      {activeFilterCount > 0 && (
                        <span className="deduction-filter-active-badge">
                          {activeFilterCount}
                        </span>
                      )}
                      <ChevronDown
                        size={14}
                        className="deduction-filter-chevron"
                        aria-hidden="true"
                      />
                    </button>
                    {filterOpen && (
                      <div
                        id="deduction-filter-stack"
                        className="deduction-filter-stack"
                        role="region"
                        aria-label="Filter confirmed orders"
                      >
                        <div className="deduction-filter-card">
                          <p className="deduction-filter-card-title">Status</p>
                          <div className="deduction-filter-bar" role="tablist">
                            {(["all", "pending", "deducted"] as const).map(
                              (tab) => (
                                <button
                                  key={tab}
                                  type="button"
                                  className={`deduction-filter-chip ${filter === tab ? "active" : ""}`}
                                  onClick={() => setFilter(tab)}
                                >
                                  {tab === "all"
                                    ? "All"
                                    : tab === "pending"
                                      ? "Pending"
                                      : "Deducted"}
                                </button>
                              ),
                            )}
                          </div>
                        </div>

                        {activeFilterCount > 0 && (
                          <div className="deduction-filter-card deduction-filter-card-footer">
                            <span>1 filter active</span>
                            <button
                              type="button"
                              className="deduction-filter-reset"
                              onClick={() => setFilter("all")}
                            >
                              Reset
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <label className="deduction-order-search">
                    <Search size={14} aria-hidden="true" />
                    <input
                      type="search"
                      aria-label="Search confirmed orders"
                      placeholder="Search order ID, table, or dish…"
                      value={orderSearch}
                      onChange={(event) => setOrderSearch(event.target.value)}
                    />
                  </label>
                </div>

                <div className="deduction-order-list">
                  {filteredOrders.length === 0 && (
                    <p className="deduction-order-empty">
                      No confirmed orders match your search or filter.
                    </p>
                  )}
                  {filteredOrders.map((order) => {
                    const isSelected = order.id === selectedOrder?.id;
                    const orderServings = order.items.reduce(
                      (s, i) => s + i.servings,
                      0,
                    );
                    return (
                      <button
                        key={order.id}
                        type="button"
                        className={`deduction-order-item ${isSelected ? "is-selected" : ""}`}
                        onClick={() => setSelectedOrderId(order.id)}
                      >
                        <div className="deduction-order-top">
                          <span className="deduction-order-id">{order.id}</span>
                          {order.deducted ? (
                            <span className="deduction-status-box deduction-status-in-stock">
                              DEDUCTED
                            </span>
                          ) : (
                            <span className="deduction-status-box deduction-status-low">
                              PENDING
                            </span>
                          )}
                        </div>
                        <div className="deduction-order-meta">
                          <span>{order.customer}</span>
                          <span>·</span>
                          <span>{orderServings} servings</span>
                        </div>
                        <div className="deduction-dishes-preview">
                          {order.items.map((item) => (
                            <span
                              key={item.menuId}
                              className="deduction-dish-pill"
                            >
                              {RECIPES[item.menuId]?.name ?? item.menuId} ×
                              {item.servings}
                            </span>
                          ))}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="deduction-simulator-box">
                  <span className="deduction-section-label">
                    New Confirmed Order
                  </span>
                  <div className="deduction-sim-row">
                    <select
                      className="deduction-input"
                      aria-label="Menu item"
                      value={simDish}
                      onChange={(e) => setSimDish(e.target.value)}
                    >
                      {Object.values(RECIPES).map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      className="deduction-input"
                      min={1}
                      max={25}
                      value={simServings}
                      aria-label="Servings"
                      onChange={(e) =>
                        setSimServings(parseInt(e.target.value, 10) || 1)
                      }
                    />
                    <button
                      type="button"
                      className="deduction-btn deduction-btn-light"
                      onClick={handleAddConfirmedOrder}
                    >
                      + Add
                    </button>
                  </div>
                </div>
              </div>
            </section>

            <section className="deduction-card">
              <div className="deduction-card-heading">
                <h2>Order Recipe &amp; Stock Deduction</h2>
                {selectedOrder &&
                  (selectedOrder.deducted ? (
                    <span className="deduction-status-box deduction-status-in-stock">
                      DEDUCTED · {selectedOrder.transactionId}
                    </span>
                  ) : (
                    <span className="deduction-status-box deduction-status-low">
                      PENDING
                    </span>
                  ))}
              </div>

              {selectedOrder && (
                <div className="deduction-card-content">
                  <div className="deduction-order-banner">
                    <div>
                      <h3>
                        {selectedOrder.id} · {selectedOrder.customer}
                      </h3>
                      <p>Confirmed at {selectedOrder.confirmedAt}</p>
                    </div>
                    <span className="deduction-badge">
                      {selectedOrder.deducted
                        ? "1x Deduction Completed"
                        : "Ready for Deduction"}
                    </span>
                  </div>

                  <div>
                    <span className="deduction-section-label">
                      Ordered Menu Items &amp; Servings
                    </span>
                    <div className="deduction-servings-list">
                      {selectedOrder.items.map((line) => {
                        const recipe = RECIPES[line.menuId];
                        if (!recipe) return null;
                        return (
                          <div
                            key={line.menuId}
                            className="deduction-recipe-card"
                          >
                            <div className="deduction-recipe-header">
                              <strong>{recipe.name}</strong>
                              <div className="deduction-stepper">
                                <span>Servings</span>
                                <button
                                  type="button"
                                  className="deduction-stepper-btn"
                                  disabled={selectedOrder.deducted}
                                  onClick={() =>
                                    changeServings(line.menuId, -1)
                                  }
                                >
                                  −
                                </button>
                                <strong>{line.servings}</strong>
                                <button
                                  type="button"
                                  className="deduction-stepper-btn"
                                  disabled={selectedOrder.deducted}
                                  onClick={() => changeServings(line.menuId, 1)}
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <span className="deduction-section-label">
                      Ingredient Deduction Summary
                    </span>
                    <div className="deduction-table-wrap">
                      <table className="deduction-table">
                        <thead>
                          <tr>
                            <th>Ingredient</th>
                            <th>Recipe × Servings</th>
                            <th className="deduction-num-col">Current Stock</th>
                            <th className="deduction-num-col">Deduction</th>
                            <th className="deduction-num-col">Remaining</th>
                            <th className="deduction-status-col">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {aggregatedRows.map((row) => {
                            const projected = selectedOrder.deducted
                              ? row.currentStock
                              : row.currentStock - row.totalRequired;
                            return (
                              <tr key={row.ingredientId}>
                                <td>
                                  <strong>{row.name}</strong>
                                </td>
                                <td style={{ color: "var(--ink-muted)" }}>
                                  {row.formulas.join(" + ")}
                                </td>
                                <td className="deduction-num-col">
                                  {row.currentStock} {row.unit}
                                </td>
                                <td className="deduction-num-col deduction-amount">
                                  −{row.totalRequired} {row.unit}
                                </td>
                                <td className="deduction-num-col">
                                  <strong>
                                    {projected} {row.unit}
                                  </strong>
                                </td>
                                <td className="deduction-status-col">
                                  {renderStatusBox(projected, row.minStock)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="deduction-action-bar">
                    <div className="deduction-guard-note">
                      {selectedOrder.deducted ? (
                        <>
                          Deducted under{" "}
                          <strong>{selectedOrder.transactionId}</strong> at{" "}
                          {selectedOrder.deductedAt}.
                        </>
                      ) : (
                        <>
                          {aggregatedRows.length} ingredients ready to deduct
                          for <strong>{selectedOrder.id}</strong>.
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      className="deduction-btn deduction-btn-primary"
                      disabled={selectedOrder.deducted}
                      onClick={() => executeDeductionForOrder(selectedOrder.id)}
                    >
                      {selectedOrder.deducted
                        ? "Already Deducted"
                        : "Confirm & Deduct Stock"}
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>

          <div className="deduction-lower-grid">
            <section className="deduction-card">
              <div className="deduction-card-heading">
                <h2>Live Inventory</h2>
                <button
                  type="button"
                  className="deduction-btn deduction-btn-subtle"
                  onClick={handleRestockAll}
                >
                  + Restock All
                </button>
              </div>
              <div className="deduction-card-content">
                <div className="deduction-stock-grid">
                  {inventory.map((item) => (
                    <div key={item.id} className="deduction-stock-tile">
                      <div className="deduction-stock-info">
                        <strong>{item.name}</strong>
                        <small>
                          Min {item.minStock} {item.unit}
                        </small>
                      </div>
                      <div className="deduction-stock-qty">
                        <span className="deduction-qty-value">
                          {item.stock} {item.unit}
                        </span>
                        {renderStatusBox(item.stock, item.minStock)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className="deduction-card">
              <div className="deduction-card-heading">
                <h2>Stock Transactions</h2>
                <span className="deduction-badge">
                  {transactions.length} Transactions
                </span>
              </div>
              <div className="deduction-card-content">
                <div className="deduction-txn-list">
                  {transactions.map((txn) => (
                    <div key={txn.id} className="deduction-txn-entry">
                      <div className="deduction-txn-header">
                        <div className="deduction-txn-left">
                          <span className="deduction-txn-id">{txn.id}</span>
                          <span className="deduction-txn-meta">
                            {txn.timestamp} · {txn.customer}
                          </span>
                        </div>
                        <span className="deduction-status-box deduction-status-in-stock">
                          {txn.orderId}
                        </span>
                      </div>
                      <div className="deduction-txn-grid">
                        {txn.deductions.map((d) => (
                          <div key={d.name} className="deduction-txn-item">
                            <span className="deduction-txn-name">{d.name}</span>
                            <span className="deduction-txn-qty">
                              −{d.deducted} {d.unit}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
