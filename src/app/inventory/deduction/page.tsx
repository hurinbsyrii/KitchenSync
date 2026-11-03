import type { Metadata } from "next";
import IngredientDeductionPage from "@/components/ingredient-deduction-page";
import "./deduction.css";

export const metadata: Metadata = {
  title: "Automatic ingredients deduction | KitchenSync",
};

export default function AutomaticIngredientsDeductionRoute() {
  return <IngredientDeductionPage />;
}
