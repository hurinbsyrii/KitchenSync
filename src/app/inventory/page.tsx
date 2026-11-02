import type { Metadata } from "next";
import InventoryPage from "@/components/inventory-page";
import "./inventory.css";

export const metadata: Metadata = { title: "Inventory update | KitchenSync" };

export default function Inventory() {
  return <InventoryPage />;
}
