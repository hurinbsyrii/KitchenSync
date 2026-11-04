import { protectPage } from "@/lib/backend/server";
import EmployeeInvitePage from "@/components/employee-invite-page";
import "../new/employee.css";

export default async function EmployeeInvite() {
  await protectPage(true);
  return <EmployeeInvitePage />;
}
