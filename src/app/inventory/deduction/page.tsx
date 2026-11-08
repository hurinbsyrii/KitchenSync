import type { Metadata } from "next";
import IngredientSetup from "@/app/ingredient/setup/setup";
import { protectPage } from "@/lib/backend/server";
import "../../employees/new/employee.css";
import "../../ingredient/setup/setup.css";

export const metadata: Metadata = {
  title: "Ingredient and supplier setup | KitchenSync",
};

export default async function AutomaticIngredientsDeductionRoute() {
  await protectPage();
  return <IngredientSetup />;
}
