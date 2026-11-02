import type { Metadata } from "next";
import IngredientSetup from "./setup";
import "../../employees/new/employee.css";
import "./setup.css";

export const metadata: Metadata = {
  title: "Ingredient and supplier setup | KitchenSync",
};

export default function IngredientSetupPage() {
  return <IngredientSetup />;
}
