import type { Metadata } from "next";
import InventoryPurchasePage from "@/components/inventory-purchase-page";
import InventoryTabs from "@/components/inventory-tabs";
import WorkspaceSidebar from "@/components/workspace-sidebar";
import { protectPage } from "@/lib/backend/server";
import "../../employees/new/employee.css";
import "../../ingredient/setup/setup.css";
import "../inventory.css";

export const metadata: Metadata = {
  title: "AI Purchase Recommendations | KitchenSync",
};

export default async function PurchaseRecommendationsPage() {
  await protectPage();
  return (
    <div className="inventory-workspace">
      <WorkspaceSidebar active="inventory" />
      <div className="inventory-body">
        <header className="inventory-topbar">
          <div className="workspace-topbar-heading">
            <h1 className="workspace-topbar-title">Inventory</h1>
            <p className="workspace-topbar-subtitle">
              AI-assisted purchase planning from accepted order history.
            </p>
          </div>
        </header>
        <main id="inventory-main" className="inventory-main">
          <InventoryTabs active="purchase" />
          <InventoryPurchasePage />
        </main>
      </div>
    </div>
  );
}
