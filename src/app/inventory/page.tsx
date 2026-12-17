import type { Metadata } from "next";
import IngredientSetup from "@/app/ingredient/setup/setup";
import { protectPage } from "@/lib/backend/server";
import "../employees/new/employee.css";
import "../ingredient/setup/setup.css";
import "@/components/workspace-dashboard.css";

export const metadata: Metadata = { title: "Inventory | KitchenSync" };

export default async function Inventory({
  searchParams,
}: {
  searchParams: Promise<{ ingredient?: string; batch?: string; view?: string }>;
}) {
  await protectPage();
  const { ingredient, batch, view } = await searchParams;
  const focusedIngredientId =
    typeof ingredient === "string" && ingredient.length <= 128
      ? ingredient
      : undefined;
  const focusedBatchId =
    typeof batch === "string" && batch.length <= 128 ? batch : undefined;
  return (
    <IngredientSetup
      key={JSON.stringify([focusedIngredientId, focusedBatchId, view])}
      focusedIngredientId={focusedIngredientId}
      focusedBatchId={focusedBatchId}
      showKitchenUsage={view === "usage"}
    />
  );
}
