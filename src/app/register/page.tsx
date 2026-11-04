import RegistrationPage from "@/components/registration-page";
import type { Metadata } from "next";
import { redirectSignedIn } from "@/lib/backend/server";

export const metadata: Metadata = {
  title: "Register your business | KitchenSync",
};

export default async function Register() {
  await redirectSignedIn();
  return <RegistrationPage />;
}
