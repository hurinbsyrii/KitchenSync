import { redirect } from "next/navigation";

export default async function IngredientSetupPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; ingredient?: string }>;
}) {
  const { tab, ingredient } = await searchParams;
  if (tab === "suppliers") redirect("/suppliers");
  redirect(
    typeof ingredient === "string" && ingredient.length <= 128
      ? `/inventory?ingredient=${encodeURIComponent(ingredient)}`
      : "/inventory",
  );
}
