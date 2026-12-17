import type { Metadata } from "next";
import IngredientSetup from "@/app/ingredient/setup/setup";
import { protectPage } from "@/lib/backend/server";
import "../employees/new/employee.css";
import "../ingredient/setup/setup.css";

export const metadata: Metadata = { title: "Suppliers | KitchenSync" };

export default async function Suppliers() {
  await protectPage();
  return <IngredientSetup view="suppliers" />;
}
