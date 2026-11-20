"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/backend/client";
import type { Account } from "@/lib/backend/types";
import {
  Boxes,
  Coffee,
  House,
  Leaf,
  LogOut,
  ShieldCheck,
  Users,
  Utensils,
  ClipboardList,
  QrCode,
  Settings,
  ListChecks,
} from "lucide-react";
import "./workspace-sidebar.css";
import "./workspace-modern.css";

export default function WorkspaceSidebar({
  active,
  section = "overview",
}: {
  section?: string;
  active:
    | "dashboard"
    | "team"
    | "inventory"
    | "ingredient"
    | "deduction"
    | "menu"
    | "preparation"
    | "trace-orders";
}) {
  const router = useRouter();
  const [isOwner, setIsOwner] = useState(false);
  const [isEmployee, setIsEmployee] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const logoutLock = useRef(false);

  useEffect(() => {
    let active = true;
    let requestNumber = 0;
    function refreshRole() {
      const currentRequest = ++requestNumber;
      void api<Account>("account")
        .then(({ user, membership }) => {
          if (active && currentRequest === requestNumber) {
            setSignedIn(!!user);
            setIsOwner(membership?.role === "owner");
            setIsEmployee(!!user && membership?.role === "employee");
          }
        })
        .catch(() => {
          if (active && currentRequest === requestNumber) {
            setSignedIn(false);
            setIsOwner(false);
            setIsEmployee(false);
          }
        });
    }
    refreshRole();
    window.addEventListener("focus", refreshRole);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshRole);
    };
  }, []);

  async function logout() {
    if (logoutLock.current) return;
    logoutLock.current = true;
    setLoggingOut(true);
    setLogoutError("");
    try {
      await api("auth/logout", {});
      setSignedIn(false);
      setIsOwner(false);
      setIsEmployee(false);
      router.replace("/");
      router.refresh();
    } catch (error) {
      setLogoutError(
        error instanceof Error
          ? error.message
          : "Could not log out. Please try again.",
      );
    } finally {
      logoutLock.current = false;
      setLoggingOut(false);
    }
  }

  return (
    <aside className="workspace-sidebar" aria-label="Workspace navigation">
      <Link href="/dashboard" className="workspace-brand">
        <Coffee size={30} strokeWidth={1.4} />
        <span>
          KitchenSync<span className="workspace-dot">.</span>
          <small>A LITTLE MORE IN SYNC.</small>
        </span>
      </Link>
      <p className="workspace-label">YOUR WORKSPACE</p>
      <nav aria-label="Workspace">
        <Link
          href="/dashboard"
          aria-current={
            active === "dashboard" && section === "overview"
              ? "page"
              : undefined
          }
        >
          <House size={18} />
          Dashboard
        </Link>
        <Link
          href="/dashboard?tab=orders"
          aria-current={
            active === "dashboard" && section === "orders" ? "page" : undefined
          }
        >
          <ClipboardList size={18} />
          Orders
        </Link>
        {isEmployee && (
          <Link
            href="/trace-orders"
            aria-current={active === "trace-orders" ? "page" : undefined}
          >
            <ListChecks size={18} />
            Trace Orders
          </Link>
        )}
        <Link
          href="/dashboard?tab=expiry"
          aria-current={
            active === "dashboard" && section === "expiry" ? "page" : undefined
          }
        >
          <Boxes size={18} />
          Stock &amp; expiry
        </Link>
        <Link
          href="/ingredient/setup"
          aria-current={
            active === "ingredient" || active === "deduction"
              ? "page"
              : undefined
          }
        >
          <Boxes size={18} />
          Suppliers &amp; ingredients
        </Link>
        <Link
          href="/preparation"
          aria-current={active === "preparation" ? "page" : undefined}
        >
          <Utensils size={18} /> Kitchen preparation
        </Link>
        <Link
          href="/menu"
          aria-current={active === "menu" ? "page" : undefined}
        >
          <Utensils size={18} />
          Menu &amp; recipes
        </Link>
        <Link
          href="/inventory"
          aria-current={active === "inventory" ? "page" : undefined}
        >
          <Leaf size={18} />
          Receive stock
        </Link>
        {isOwner && (
          <Link
            href="/employees/new"
            aria-current={active === "team" ? "page" : undefined}
          >
            <Users size={18} />
            Team
          </Link>
        )}
        {isOwner && (
          <>
            <Link
              href="/dashboard?tab=tables"
              aria-current={
                active === "dashboard" && section === "tables"
                  ? "page"
                  : undefined
              }
            >
              <QrCode size={18} />
              Table QR codes
            </Link>
            <Link
              href="/dashboard?tab=settings"
              aria-current={
                active === "dashboard" && section === "settings"
                  ? "page"
                  : undefined
              }
            >
              <Settings size={18} />
              Restaurant settings
            </Link>
          </>
        )}
        {signedIn && (
          <button
            type="button"
            className="workspace-logout"
            onClick={logout}
            disabled={loggingOut}
          >
            <LogOut size={18} />
            {loggingOut ? "Logging out…" : "Log out"}
          </button>
        )}
      </nav>
      {logoutError && (
        <p className="workspace-logout-error" role="alert">
          {logoutError}
        </p>
      )}
      <div className="workspace-sidebar-note">
        <Coffee size={27} strokeWidth={1.2} />
        <p>A smoother shift starts here.</p>
        <span>Suppliers → recipes → stock → orders</span>
      </div>
      <div className="workspace-person">
        <ShieldCheck size={19} />
        <span>
          Kitchen workspace<small>KitchenSync</small>
        </span>
      </div>
    </aside>
  );
}
