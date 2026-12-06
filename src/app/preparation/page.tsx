import type { Metadata } from "next";
import PreparationPage from "@/components/preparation-page";
import { protectPage } from "@/lib/backend/server";

export const metadata: Metadata = {
  title: "Kitchen preparation | KitchenSync",
};
export default async function Preparation({
  searchParams,
}: {
  searchParams: Promise<{ ingredient?: string }>;
}) {
  await protectPage();
  const { ingredient } = await searchParams;
  const focusedIngredientId =
    typeof ingredient === "string" && ingredient.length <= 128
      ? ingredient
      : undefined;
  return (
    <PreparationPage
      key={focusedIngredientId}
      focusedIngredientId={focusedIngredientId}
    />
  );
}
