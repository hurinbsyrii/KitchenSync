import { protectPage } from "@/lib/backend/server";
import type { Metadata } from "next";
import InventoryPage from "@/components/inventory-page";
import "../inventory.css";

export const metadata: Metadata = { title: "Receive stock | KitchenSync" };

export default async function Inventory() {
  await protectPage(false);
  return <InventoryPage />;
}
