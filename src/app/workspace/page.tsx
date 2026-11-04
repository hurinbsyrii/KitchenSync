import { protectPage } from "@/lib/backend/server";
import { redirect } from "next/navigation";
export default async function WorkspacePage() {
  await protectPage();
  redirect("/dashboard");
}
