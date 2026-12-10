export type ExtraChargeType = "percent" | "fixed";

export type ExtraCharge = {
  name: string;
  type: ExtraChargeType;
  value: number;
};

export type RestaurantChargeSettings = {
  serviceRate: number;
  extras: ExtraCharge[];
};

export type OrderChargeLine = {
  name: string;
  type: ExtraChargeType;
  value: number;
  cents: number;
};

export const defaultChargeSettings: RestaurantChargeSettings = {
  serviceRate: 5,
  extras: [],
};

export const maxExtraCharges = 5;

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

export function normalizeChargeSettings(
  settings?: Partial<RestaurantChargeSettings> | null,
): RestaurantChargeSettings {
  const serviceRate =
    typeof settings?.serviceRate === "number" &&
    Number.isFinite(settings.serviceRate) &&
    settings.serviceRate >= 0 &&
    settings.serviceRate <= 100
      ? round2(settings.serviceRate)
      : defaultChargeSettings.serviceRate;
  const extras = Array.isArray(settings?.extras)
    ? settings.extras
        .filter(
          (item): item is ExtraCharge =>
            Boolean(item) &&
            typeof item.name === "string" &&
            item.name.trim().length > 0 &&
            (item.type === "percent" || item.type === "fixed") &&
            typeof item.value === "number" &&
            Number.isFinite(item.value) &&
            item.value > 0,
        )
        .slice(0, maxExtraCharges)
        .map((item) => ({
          name: item.name.trim().slice(0, 40),
          type: item.type,
          value: round2(item.value),
        }))
    : [];
  return { serviceRate, extras };
}

export function calculateOrderCharges(
  subtotalCents: number,
  settings?: Partial<RestaurantChargeSettings> | null,
): { lines: OrderChargeLine[]; totalChargesCents: number } {
  const { serviceRate, extras } = normalizeChargeSettings(settings);
  const lines: OrderChargeLine[] = [];

  if (serviceRate > 0) {
    lines.push({
      name: "Service charge",
      type: "percent",
      value: serviceRate,
      cents: Math.round((subtotalCents * serviceRate) / 100),
    });
  }

  for (const extra of extras) {
    lines.push({
      name: extra.name,
      type: extra.type,
      value: extra.value,
      cents:
        extra.type === "percent"
          ? Math.round((subtotalCents * extra.value) / 100)
          : Math.round(extra.value * 100),
    });
  }

  const totalChargesCents = lines.reduce((sum, line) => sum + line.cents, 0);
  return { lines, totalChargesCents };
}

export function formatPercent(value: number) {
  return Number.isInteger(value) ? `${value}%` : `${Number(value.toFixed(2))}%`;
}

export function formatChargeLabel(
  charge: Pick<OrderChargeLine, "name" | "type" | "value">,
) {
  return charge.type === "percent"
    ? `${charge.name} (${formatPercent(charge.value)})`
    : charge.name;
}

export function orderChargeBreakdown(order: {
  serviceCents: number;
  charges?: OrderChargeLine[] | null;
}): OrderChargeLine[] {
  if (Array.isArray(order.charges) && order.charges.length > 0) {
    return order.charges.filter((line) => line.cents > 0);
  }
  if (order.serviceCents > 0) {
    return [
      {
        name: "Service charge",
        type: "percent",
        value: 5,
        cents: order.serviceCents,
      },
    ];
  }
  return [];
}
