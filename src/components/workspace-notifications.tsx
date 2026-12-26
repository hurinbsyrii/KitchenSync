"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { api, BackendRequestError } from "@/lib/backend/client";
import { pendingOrderStatus, type Workspace } from "@/lib/backend/types";
import StockReminderWidget from "./stock-reminder";

const workspacePaths = [
  "/dashboard",
  "/workspace",
  "/inventory",
  "/suppliers",
  "/menu",
  "/preparation",
  "/trace-orders",
  "/employees",
  "/support",
];

const NotificationsContext = createContext<{
  pendingOrderCount: number;
  refresh: () => Promise<Workspace>;
} | null>(null);

export function useWorkspaceNotifications() {
  const notifications = useContext(NotificationsContext);
  if (!notifications)
    throw new Error("Workspace notifications provider is missing.");
  return notifications;
}

export default function WorkspaceNotifications({
  children,
}: {
  children: ReactNode;
}) {
  const pathname = usePathname();
  const enabled = workspacePaths.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
  // These pages already refresh the workspace while open.
  const pollNotifications =
    enabled &&
    pathname !== "/inventory" &&
    !/^\/dashboard(?:\/|$)/.test(pathname);
  const [wasEnabled, setWasEnabled] = useState(enabled);
  const [data, setData] = useState<Workspace | null>(null);
  const requestState = useRef({ latest: 0 });

  if (enabled !== wasEnabled) {
    setWasEnabled(enabled);
    if (!enabled) setData(null);
  }

  const refresh = useCallback(async () => {
    const requests = requestState.current;
    const current = ++requests.latest;
    try {
      const workspace = await api<Workspace>("workspace");
      if (current === requests.latest) setData(workspace);
      return workspace;
    } catch (error) {
      if (
        current === requests.latest &&
        error instanceof BackendRequestError &&
        (error.status === 401 || error.status === 403)
      ) {
        setData(null);
      }
      throw error;
    }
  }, []);

  useEffect(() => {
    if (!pollNotifications) return;
    function poll() {
      void refresh().catch(() => {});
    }
    poll();
    window.addEventListener("focus", poll);
    const timer = window.setInterval(poll, 10000);
    return () => {
      window.removeEventListener("focus", poll);
      window.clearInterval(timer);
    };
  }, [pathname, pollNotifications, refresh]);

  useEffect(() => {
    if (!enabled) return;
    const requests = requestState.current;
    return () => {
      requests.latest++;
    };
  }, [enabled]);

  const pendingOrders =
    enabled && data
      ? data.orders.filter((order) => order.status === pendingOrderStatus)
      : [];

  return (
    <NotificationsContext.Provider
      value={{ pendingOrderCount: pendingOrders.length, refresh }}
    >
      {children}
      {enabled && data && (
        <StockReminderWidget
          data={data}
          pendingOrders={pendingOrders}
          refresh={refresh}
        />
      )}
    </NotificationsContext.Provider>
  );
}
