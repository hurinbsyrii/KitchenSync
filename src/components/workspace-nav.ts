import {
  Book,
  Chat,
  Dashboard,
  DeliveryParcel,
  DeliveryTruck,
  EventSchedule,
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
  | "suppliers"
  | "receive"
  | "menu"
  | "preparation"
  | "support";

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

export const workspaceOrdersHref = "/dashboard?tab=orders";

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
        href: workspaceOrdersHref,
        label: "Orders",
        icon: Receipt,
        isCurrent: dashboardTab("orders"),
      },
    ],
  },
  {
    label: "Kitchen",
    items: [
      {
        href: "/menu",
        label: "Menu & recipes",
        icon: Book,
        isCurrent: (area) => area === "menu",
      },
      {
        href: "/preparation",
        label: "Kitchen preparation",
        icon: Restaurant,
        isCurrent: (area) => area === "preparation",
      },
    ],
  },
  {
    label: "Stock",
    items: [
      {
        href: "/inventory",
        label: "Inventory",
        icon: EventSchedule,
        isCurrent: (area) => area === "inventory",
      },
      {
        href: "/suppliers",
        label: "Suppliers",
        icon: DeliveryTruck,
        isCurrent: (area) => area === "suppliers",
      },
      {
        href: "/inventory/receive",
        label: "Receive stock",
        icon: DeliveryParcel,
        isCurrent: (area) => area === "receive",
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
  {
    label: "Support",
    items: [
      {
        href: "/support",
        label: "Support & feedback",
        icon: Chat,
        isCurrent: (area) => area === "support",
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
