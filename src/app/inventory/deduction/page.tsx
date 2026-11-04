import type { Metadata } from "next";
import IngredientDeductionPage from "@/components/ingredient-deduction-page";
import { protectPage } from "@/lib/backend/server";
import "./deduction.css";

export const metadata: Metadata = {
  title: "Automatic ingredients deduction | KitchenSync",
};

export default async function AutomaticIngredientsDeductionRoute() {
  await protectPage();
  return <IngredientDeductionPage />;
}
