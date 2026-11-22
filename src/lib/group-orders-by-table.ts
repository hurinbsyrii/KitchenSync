type TableOrder = {
  id: string;
  restaurantId?: string;
  fulfilment: "dine-in" | "pickup" | "delivery";
  tableNumber?: string;
};

export function groupOrdersByTable<T extends TableOrder>(orders: T[]) {
  const groups = new Map<string, { key: string; label: string; orders: T[] }>();

  for (const order of orders) {
    const table = order.tableNumber?.trim();
    // Only an identified dine-in table can combine independent orders.
    const key =
      order.fulfilment === "dine-in" && table
        ? JSON.stringify([order.restaurantId ?? "", table])
        : `order:${order.id}`;
    const existing = groups.get(key);
    if (existing) {
      existing.orders.push(order);
    } else {
      const label =
        order.fulfilment === "dine-in"
          ? table
            ? /^table\b/i.test(table)
              ? table
              : `Table ${table}`
            : "Unassigned table"
          : order.fulfilment === "pickup"
            ? "Pickup"
            : "Delivery";
      groups.set(key, { key, label, orders: [order] });
    }
  }

  return [...groups.values()];
}
