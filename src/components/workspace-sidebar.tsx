"use client";

import Link from "next/link";
import Image from "next/image";
import BrandLogo from "@/components/brand-logo";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { api } from "@/lib/backend/client";
import type { Account } from "@/lib/backend/types";
import {
  ChevronSort,
  Logout,
  SidePanelClose,
  SidePanelOpen,
} from "@carbon/icons-react";
import { navForRole, type WorkspaceArea } from "./workspace-nav";
import "./workspace-sidebar.css";
import "./workspace-modern.css";

type SignedInUser = {
  email: string;
  name: string;
  role: string | null;
  profilePicture: string | null;
};

/* Collapsed/expanded preference, remembered in this browser only. */
const COLLAPSE_KEY = "ks-sidebar-collapsed";
const COLLAPSE_EVENT = "ks-sidebar-collapse";

function readCollapsed() {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribeCollapsed(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(COLLAPSE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(COLLAPSE_EVENT, onChange);
  };
}

/* Between phone and full desktop widths the sidebar is always the rail. */
const RAIL_ONLY_QUERY = "(min-width: 641px) and (max-width: 1000px)";

function subscribeRailOnly(onChange: () => void) {
  const query = window.matchMedia(RAIL_ONLY_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function readRailOnly() {
  return window.matchMedia(RAIL_ONLY_QUERY).matches;
}

function writeCollapsed(value: boolean) {
  try {
    window.localStorage.setItem(COLLAPSE_KEY, value ? "1" : "0");
  } catch {
    // Storage can be unavailable (private mode); the toggle still works
    // for this page view through the event below.
  }
  window.dispatchEvent(new Event(COLLAPSE_EVENT));
}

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

function WorkspaceAvatar({
  name,
  picture,
}: {
  name: string;
  picture: string | null;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="workspace-avatar" aria-hidden="true">
      {picture && !failed ? (
        <Image
          src={picture}
          width={36}
          height={36}
          alt=""
          unoptimized
          onError={() => setFailed(true)}
        />
      ) : (
        initialsFor(name)
      )}
    </span>
  );
}

export default function WorkspaceSidebar({
  active,
  section = "overview",
  accountRevision = 0,
}: {
  section?: string;
  active: WorkspaceArea;
  accountRevision?: number;
}) {
  const router = useRouter();
  const [user, setUser] = useState<SignedInUser | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const logoutLock = useRef(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const storedCollapsed = useSyncExternalStore(
    subscribeCollapsed,
    readCollapsed,
    () => false,
  );
  const [sessionCollapsed, setSessionCollapsed] = useState<boolean | null>(
    null,
  );
  const railOnly = useSyncExternalStore(
    subscribeRailOnly,
    readRailOnly,
    () => false,
  );
  const collapsed = railOnly || (sessionCollapsed ?? storedCollapsed);

  function toggleCollapsed() {
    const next = !collapsed;
    setSessionCollapsed(next);
    setMenuOpen(false);
    writeCollapsed(next);
  }

  useEffect(() => {
    let active = true;
    let requestNumber = 0;
    function refreshAccount() {
      const currentRequest = ++requestNumber;
      void api<Account>("account")
        .then(({ user, membership, profile, profilePicture }) => {
          if (!active || currentRequest !== requestNumber) return;
          setUser(
            user
              ? {
                  email: user.email,
                  name: profile?.full_name?.trim() || user.email.split("@")[0],
                  role: membership?.role ?? null,
                  profilePicture: profilePicture ?? null,
                }
              : null,
          );
        })
        .catch(() => {
          if (active && currentRequest === requestNumber) setUser(null);
        });
    }
    refreshAccount();
    window.addEventListener("focus", refreshAccount);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshAccount);
    };
  }, [accountRevision]);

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
    <aside
      className={
        collapsed ? "workspace-sidebar is-collapsed" : "workspace-sidebar"
      }
      aria-label="Workspace navigation"
    >
      <div className="workspace-sidebar-head">
        <Link
          href="/dashboard"
          className="workspace-brand"
          aria-label="KitchenSync dashboard"
        >
          <BrandLogo className="workspace-brand-logo" tagline={false} />
        </Link>
        <button
          type="button"
          className="workspace-collapse"
          onClick={toggleCollapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? (
            <SidePanelOpen size={18} aria-hidden="true" />
          ) : (
            <SidePanelClose size={18} aria-hidden="true" />
          )}
        </button>
      </div>
      <nav aria-label="Workspace" className="workspace-nav">
        {groups.map((group) => (
          <div className="workspace-nav-section" key={group.label}>
            <p className="workspace-nav-label">{group.label}</p>
            <ul>
              {group.items.map(({ href, label, icon: Icon, isCurrent }) => (
                <li key={href}>
                  <Link
                    href={href}
                    title={collapsed ? label : undefined}
                    aria-current={
                      isCurrent(active, section) ? "page" : undefined
                    }
                  >
                    <span className="workspace-nav-icon">
                      <Icon size={18} aria-hidden="true" />
                    </span>
                    <span className="workspace-nav-text">{label}</span>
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
            <WorkspaceAvatar
              key={user.profilePicture}
              name={user.name}
              picture={user.profilePicture}
            />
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
