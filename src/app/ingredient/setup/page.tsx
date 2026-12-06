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
  searchParams: Promise<{ tab?: string; ingredient?: string }>;
}) {
  await protectPage();
  const { tab, ingredient } = await searchParams;
  const focusedIngredientId =
    tab !== "suppliers" &&
    typeof ingredient === "string" &&
    ingredient.length <= 128
      ? ingredient
      : undefined;
  return (
    <IngredientSetup
      key={JSON.stringify([tab, focusedIngredientId])}
      initialTab={tab === "suppliers" ? "suppliers" : "ingredients"}
      focusedIngredientId={focusedIngredientId}
    />
  );
}
