import type { Metadata } from "next";
import MenuPage from "@/components/menu-page";
import { protectPage } from "@/lib/backend/server";

export const metadata: Metadata = { title: "Menu & recipes | KitchenSync" };

export default async function Menu({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  await protectPage();
  const { view } = await searchParams;
  return <MenuPage showComponentRecipes={view === "components"} />;
}
