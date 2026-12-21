import Link from "next/link";
import { History, PackageCheck } from "lucide-react";
import "./inventory-tabs.css";

export default function InventoryTabs({
  active,
}: {
  active: "stock" | "purchase" | "waste";
}) {
  return (
    <nav className="inventory-section-tabs" aria-label="Inventory sections">
      <Link
        href="/inventory"
        aria-current={active === "stock" ? "page" : undefined}
      >
        <PackageCheck size={16} aria-hidden="true" />
        Stock
      </Link>
      <Link
        href="/inventory/waste-history"
        aria-current={active === "waste" ? "page" : undefined}
      >
        <History size={16} aria-hidden="true" />
        Waste History
      </Link>
    </nav>
  );
}
