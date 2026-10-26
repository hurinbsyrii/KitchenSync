import RegistrationPage from "@/components/registration-page";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Register your business | KitchenSync",
};

export default function Register() {
  return <RegistrationPage />;
}
