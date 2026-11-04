import type { Metadata } from "next";
import EmployeeAccountPage from "@/components/employee-account-page";
import { protectPage } from "@/lib/backend/server";
import "./employee.css";

export const metadata: Metadata = {
  title: "Add an employee | KitchenSync",
};

export default async function NewEmployee() {
  await protectPage(true);
  return <EmployeeAccountPage />;
}
