"use client";

import Link from "next/link";
import BrandLogo from "@/components/brand-logo";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "@/lib/backend/client";
import type { Account } from "@/lib/backend/types";
import { ChevronSort, Logout } from "@carbon/icons-react";
import { navForRole, type WorkspaceArea } from "./workspace-nav";
import "./workspace-sidebar.css";
import "./workspace-modern.css";

type SignedInUser = {
  email: string;
  name: string;
  role: string | null;
};

function initialsFor(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : name[0];
  return (letters || "?").toUpperCase();
}

function roleLabel(role: string | null) {
  if (role === "owner") return "Owner";
  if (role === "employee") return "Team member";
  return "Signed in";
}

export default function WorkspaceSidebar({
  active,
  section = "overview",
}: {
  section?: string;
  active: WorkspaceArea;
}) {
  const router = useRouter();
  const [user, setUser] = useState<SignedInUser | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const logoutLock = useRef(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    let active = true;
    let requestNumber = 0;
    function refreshRole() {
      const currentRequest = ++requestNumber;
      void api<Account>("account")
        .then(({ user, membership, profile }) => {
          if (!active || currentRequest !== requestNumber) return;
          setUser(
            user
              ? {
                  email: user.email,
                  name: profile?.full_name?.trim() || user.email.split("@")[0],
                  role: membership?.role ?? null,
                }
              : null,
          );
        })
        .catch(() => {
          if (active && currentRequest === requestNumber) setUser(null);
        });
    }
    refreshRole();
    window.addEventListener("focus", refreshRole);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshRole);
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (!accountRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  async function logout() {
    if (logoutLock.current) return;
    logoutLock.current = true;
    setLoggingOut(true);
    setLogoutError("");
    try {
      await api("auth/logout", {});
      setUser(null);
      setMenuOpen(false);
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

  const groups = navForRole(user?.role);

  return (
    <aside className="workspace-sidebar" aria-label="Workspace navigation">
      <Link href="/dashboard" className="workspace-brand">
        <BrandLogo className="workspace-brand-logo" tagline={false} />
      </Link>
      <nav aria-label="Workspace" className="workspace-nav">
        {groups.map((group) => (
          <div className="workspace-nav-section" key={group.label}>
            <p className="workspace-nav-label">{group.label}</p>
            <ul>
              {group.items.map(({ href, label, icon: Icon, isCurrent }) => (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={
                      isCurrent(active, section) ? "page" : undefined
                    }
                  >
                    <Icon size={20} aria-hidden="true" />
                    <span>{label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      {logoutError && (
        <p className="workspace-logout-error" role="alert">
          {logoutError}
        </p>
      )}
      {user && (
        <div className="workspace-account" ref={accountRef}>
          {menuOpen && (
            <div className="workspace-account-menu" id={menuId}>
              <p>{roleLabel(user.role)}</p>
              <button
                type="button"
                className="workspace-logout"
                onClick={logout}
                disabled={loggingOut}
              >
                <Logout size={16} aria-hidden="true" />
                {loggingOut ? "Logging out…" : "Log out"}
              </button>
            </div>
          )}
          <button
            type="button"
            className="workspace-account-button"
            aria-expanded={menuOpen}
            aria-controls={menuOpen ? menuId : undefined}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span className="workspace-avatar" aria-hidden="true">
              {initialsFor(user.name)}
            </span>
            <span className="workspace-account-text">
              <strong>{user.name}</strong>
              <small>{user.email}</small>
            </span>
            <ChevronSort size={16} aria-hidden="true" />
            <span className="workspace-sr-only">Account menu</span>
          </button>
        </div>
      )}
    </aside>
  );
}
