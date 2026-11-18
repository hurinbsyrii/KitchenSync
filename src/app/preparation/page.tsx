import type { Metadata } from "next";
import PreparationPage from "@/components/preparation-page";
import { protectPage } from "@/lib/backend/server";

export const metadata: Metadata = {
  title: "Kitchen preparation | KitchenSync",
};
export default async function Preparation() {
  await protectPage();
  return <PreparationPage />;
}
