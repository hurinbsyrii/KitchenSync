"use client";

import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { LoadingIndicator } from "@/components/loading-indicator";
import WorkspaceSidebar from "./workspace-sidebar";
import type { WorkspaceArea } from "./workspace-nav";
import "@/app/employees/new/employee.css";
import "./workspace-modern.css";

/* Which sidebar item a workspace URL belongs to (null = not a workspace page). */
function areaFor(pathname: string): WorkspaceArea | null {
  const at = (path: string) =>
    pathname === path || pathname.startsWith(`${path}/`);
  if (at("/inventory/receive")) return "receive";
  if (at("/inventory")) return "inventory";
  if (at("/suppliers")) return "suppliers";
  if (at("/ingredient")) return "inventory";
  if (at("/menu")) return "menu";
  if (at("/preparation")) return "preparation";
  if (at("/employees")) return "team";
  if (at("/dashboard") || at("/workspace") || at("/trace-orders")) {
    return "dashboard";
  }
  return null;
}

function Shell({ area, section }: { area: WorkspaceArea; section?: string }) {
  return (
    <div className="employee-workspace backend-workspace">
      <WorkspaceSidebar active={area} section={section} />
      <div className="employee-body">
        <main className="employee-main workspace-loading-main">
          <LoadingIndicator />
        </main>
      </div>
    </div>
  );
}

function DashboardShell() {
  const tab = useSearchParams().get("tab") ?? undefined;
  return <Shell area="dashboard" section={tab} />;
}

/* Route loading UI. On workspace pages it keeps the sidebar and content panel
   in place and only shows the spinner inside the panel, so moving between
   pages doesn't blank the whole screen. */
export default function WorkspaceLoading() {
  const area = areaFor(usePathname());
  if (!area) {
    return (
      <div className="app-page-loading">
        <LoadingIndicator />
      </div>
    );
  }
  if (area === "dashboard") {
    return (
      <Suspense fallback={<Shell area="dashboard" />}>
        <DashboardShell />
      </Suspense>
    );
  }
  return <Shell area={area} />;
}
