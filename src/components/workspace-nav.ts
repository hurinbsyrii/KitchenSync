import {
  Book,
  Dashboard,
  DeliveryParcel,
  DeliveryTruck,
  EventSchedule,
  ListChecked,
  QrCode,
  Receipt,
  Restaurant,
  Settings,
  UserMultiple,
  type CarbonIconType,
} from "@carbon/icons-react";

export type WorkspaceArea =
  | "dashboard"
  | "team"
  | "inventory"
  | "ingredient"
  | "deduction"
  | "menu"
  | "preparation"
  | "trace-orders";

export type WorkspaceNavItem = {
  href: string;
  label: string;
  icon: CarbonIconType;
  /** Who sees it; omitted means everyone signed in. */
  only?: "owner" | "employee";
  isCurrent: (area: WorkspaceArea, section: string) => boolean;
};

export type WorkspaceNavGroup = {
  label: string;
  items: WorkspaceNavItem[];
};

const dashboardTab = (tab: string) => (area: WorkspaceArea, section: string) =>
  area === "dashboard" && section === tab;

/** Every page in the kitchen workspace, grouped as the sidebar shows them. */
export const workspaceNav: WorkspaceNavGroup[] = [
  {
    label: "Main",
    items: [
      {
        href: "/dashboard",
        label: "Dashboard",
        icon: Dashboard,
        isCurrent: dashboardTab("overview"),
      },
      {
        href: "/dashboard?tab=orders",
        label: "Orders",
        icon: Receipt,
        isCurrent: dashboardTab("orders"),
      },
      {
        href: "/trace-orders",
        label: "Trace orders",
        icon: ListChecked,
        only: "employee",
        isCurrent: (area) => area === "trace-orders",
      },
    ],
  },
  {
    label: "Kitchen",
    items: [
      {
        href: "/preparation",
        label: "Kitchen preparation",
        icon: Restaurant,
        isCurrent: (area) => area === "preparation",
      },
      {
        href: "/menu",
        label: "Menu & recipes",
        icon: Book,
        isCurrent: (area) => area === "menu",
      },
    ],
  },
  {
    label: "Stock",
    items: [
      {
        href: "/dashboard?tab=expiry",
        label: "Stock & expiry",
        icon: EventSchedule,
        isCurrent: dashboardTab("expiry"),
      },
      {
        href: "/ingredient/setup",
        label: "Suppliers & ingredients",
        icon: DeliveryTruck,
        isCurrent: (area) => area === "ingredient" || area === "deduction",
      },
      {
        href: "/inventory",
        label: "Receive stock",
        icon: DeliveryParcel,
        isCurrent: (area) => area === "inventory",
      },
    ],
  },
  {
    label: "Manage",
    items: [
      {
        href: "/dashboard?tab=team",
        label: "Team",
        icon: UserMultiple,
        only: "owner",
        isCurrent: (area, section) =>
          area === "team" || dashboardTab("team")(area, section),
      },
      {
        href: "/dashboard?tab=tables",
        label: "Table QR codes",
        icon: QrCode,
        only: "owner",
        isCurrent: dashboardTab("tables"),
      },
      {
        href: "/dashboard?tab=settings",
        label: "Restaurant settings",
        icon: Settings,
        only: "owner",
        isCurrent: dashboardTab("settings"),
      },
    ],
  },
];

/** Groups filtered to what this role may see; empty groups are dropped. */
export function navForRole(role: string | null | undefined) {
  return workspaceNav
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !item.only || item.only === role),
    }))
    .filter((group) => group.items.length > 0);
}
