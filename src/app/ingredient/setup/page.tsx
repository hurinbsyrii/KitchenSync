import { protectPage } from "@/lib/backend/server";
import type { Metadata } from "next";
import IngredientSetup from "./setup";
import "../../employees/new/employee.css";
import "./setup.css";

export const metadata: Metadata = {
  title: "Ingredient and supplier setup | KitchenSync",
};

export default async function IngredientSetupPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  await protectPage();
  const { tab } = await searchParams;
  return (
    <IngredientSetup
      key={tab ?? "ingredients"}
      initialTab={tab === "suppliers" ? "suppliers" : "ingredients"}
    />
  );
}
