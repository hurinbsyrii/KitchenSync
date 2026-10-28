import type { Metadata } from "next";
import EmployeeAccountPage from "@/components/employee-account-page";
import "./employee.css";

export const metadata: Metadata = {
  title: "Add an employee | KitchenSync",
};

export default function NewEmployee() {
  return <EmployeeAccountPage />;
}
