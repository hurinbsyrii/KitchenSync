"use client";

import Link from "next/link";
import Image from "next/image";
import BrandLogo from "@/components/brand-logo";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { api } from "@/lib/backend/client";
import type { Account } from "@/lib/backend/types";
import {
  ChevronSort,
  Logout,
  Password,
  SidePanelClose,
  SidePanelOpen,
} from "@carbon/icons-react";
import { Eye, EyeOff, X } from "lucide-react";
import {
  navForRole,
  workspaceOrdersHref,
  type WorkspaceArea,
} from "./workspace-nav";
import { useWorkspaceNotifications } from "./workspace-notifications";
import { useDialogBackdrop } from "@/lib/use-dialog-backdrop";
import WorkspaceSearch from "./workspace-search";
import "./workspace-sidebar.css";
import "./workspace-modern.css";

type SignedInUser = {
  email: string;
  name: string;
  role: string | null;
  profilePicture: string | null;
  mustChangePassword?: boolean;
};

/* Last known account, so every page's sidebar renders the right menu (owner
   sections included) straight away instead of popping them in after the
   account request finishes. The request still runs and refreshes it. */
const ACCOUNT_KEY = "ks-sidebar-account";
const ACCOUNT_EVENT = "ks-sidebar-account";
let cachedAccount: SignedInUser | null | undefined;

function readAccount(): SignedInUser | null {
  if (cachedAccount === undefined) {
    try {
      const raw = window.localStorage.getItem(ACCOUNT_KEY);
      cachedAccount = raw ? (JSON.parse(raw) as SignedInUser) : null;
    } catch {
      cachedAccount = null;
    }
  }
  return cachedAccount;
}

function subscribeAccount(onChange: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key !== ACCOUNT_KEY) return;
    cachedAccount = undefined;
    onChange();
  }
  window.addEventListener("storage", onStorage);
  window.addEventListener(ACCOUNT_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(ACCOUNT_EVENT, onChange);
  };
}

function writeAccount(user: SignedInUser | null) {
  const current = cachedAccount;
  if (JSON.stringify(current ?? null) === JSON.stringify(user)) return;
  cachedAccount = user;
  try {
    if (user) window.localStorage.setItem(ACCOUNT_KEY, JSON.stringify(user));
    else window.localStorage.removeItem(ACCOUNT_KEY);
  } catch {
    // Storage can be unavailable; the in-memory copy still covers navigation.
  }
  window.dispatchEvent(new Event(ACCOUNT_EVENT));
}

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
  const { pendingOrderCount } = useWorkspaceNotifications();
  const user = useSyncExternalStore(subscribeAccount, readAccount, () => null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<{
    left: number;
    bottom: number;
    width: number;
  } | null>(null);
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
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
          writeAccount(
            user
              ? {
                  email: user.email,
                  name: profile?.full_name?.trim() || user.email.split("@")[0],
                  role: membership?.role ?? null,
                  profilePicture: profilePicture ?? null,
                  mustChangePassword: Boolean(user.mustChangePassword),
                }
              : null,
          );
        })
        .catch(() => {
          if (active && currentRequest === requestNumber) writeAccount(null);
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

  // On the side rail the sidebar clips overflow (it animates its width), so a
  // 200px menu inside the 76px rail gets cut off. Pin the menu to the viewport,
  // just above the account button, so nothing can clip or cover it.
  useLayoutEffect(() => {
    if (!menuOpen) return;
    const query = window.matchMedia("(min-width: 641px)");
    function place() {
      const anchor = accountRef.current;
      if (!anchor || !query.matches) {
        setMenuPosition(null);
        return;
      }
      const rect = anchor.getBoundingClientRect();
      setMenuPosition({
        left: rect.left,
        bottom: window.innerHeight - rect.top + 6,
        width: Math.max(rect.width, 200),
      });
    }
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [menuOpen]);

  async function logout() {
    if (logoutLock.current) return;
    logoutLock.current = true;
    setLoggingOut(true);
    setLogoutError("");
    try {
      await api("auth/logout", {});
      writeAccount(null);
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
      data-lenis-prevent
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
      <div className="workspace-sidebar-search">
        <WorkspaceSearch role={user?.role} />
      </div>
      <nav aria-label="Workspace" className="workspace-nav">
        {groups.map((group) => (
          <div className="workspace-nav-section" key={group.label}>
            <p className="workspace-nav-label">{group.label}</p>
            <ul>
              {group.items.map(({ href, label, icon: Icon, isCurrent }) => {
                const count =
                  href === workspaceOrdersHref ? pendingOrderCount : 0;
                const accessibleLabel = count
                  ? `${label}, ${count} ${count === 1 ? "order needs" : "orders need"} review`
                  : label;
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      title={collapsed ? accessibleLabel : undefined}
                      aria-label={count ? accessibleLabel : undefined}
                      aria-current={
                        isCurrent(active, section) ? "page" : undefined
                      }
                    >
                      <span className="workspace-nav-icon">
                        <Icon size={18} aria-hidden="true" />
                      </span>
                      <span className="workspace-nav-text">{label}</span>
                      {count > 0 && (
                        <span
                          className="workspace-order-count"
                          aria-hidden="true"
                        >
                          {count > 99 ? "99+" : count}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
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
            <div
              className="workspace-account-menu"
              id={menuId}
              data-pinned={menuPosition ? "" : undefined}
              style={menuPosition ?? undefined}
            >
              <p>
                {roleLabel(user.role)}
                {user.mustChangePassword && " · Temp password"}
              </p>
              <button
                type="button"
                className="workspace-logout"
                onClick={() => {
                  setMenuOpen(false);
                  setPasswordDialogOpen(true);
                }}
              >
                <Password size={16} aria-hidden="true" />
                Change password
              </button>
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
      <ChangePasswordDialog
        open={passwordDialogOpen}
        mustChangePassword={Boolean(user?.mustChangePassword)}
        onClose={() => setPasswordDialogOpen(false)}
        onChanged={() => {
          const current = readAccount();
          if (current) writeAccount({ ...current, mustChangePassword: false });
        }}
      />
    </aside>
  );
}

function ChangePasswordDialog({
  open,
  mustChangePassword,
  onClose,
  onChanged,
}: {
  open: boolean;
  mustChangePassword: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const fieldId = useId();
  const backdrop = useDialogBackdrop(onClose);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [isError, setIsError] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function handleClose() {
    setNewPassword("");
    setConfirmPassword("");
    setStatus("");
    setIsError(false);
    setShowPassword(false);
    onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      className="workspace-password-dialog"
      aria-labelledby={headingId}
      onCancel={handleClose}
      onClose={handleClose}
      {...backdrop}
    >
      <div className="workspace-password-head">
        <h2 id={headingId}>Change password</h2>
        <button
          type="button"
          className="workspace-password-close"
          onClick={handleClose}
          aria-label="Close change password dialog"
        >
          <X size={18} />
        </button>
      </div>
      <p className="workspace-password-copy">
        {mustChangePassword
          ? "You signed in with a temporary password. Set a new personal password of at least 8 characters."
          : "Enter a new password of at least 8 characters for your KitchenSync account."}
      </p>
      <form
        className="workspace-password-form"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          if (newPassword.length < 8) {
            setStatus("Use at least 8 characters for your new password.");
            setIsError(true);
            return;
          }
          if (newPassword !== confirmPassword) {
            setStatus("Passwords do not match.");
            setIsError(true);
            return;
          }
          setBusy(true);
          setStatus("");
          setIsError(false);
          try {
            const res = await api<{ ok: boolean; message: string }>(
              "auth/change-password",
              { newPassword },
            );
            setStatus(res.message);
            setIsError(false);
            setNewPassword("");
            setConfirmPassword("");
            onChanged();
          } catch (error) {
            setStatus(
              error instanceof Error
                ? error.message
                : "Could not update password.",
            );
            setIsError(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label htmlFor={`${fieldId}-new`}>
          New password
          <div className="workspace-password-input-wrap">
            <input
              id={`${fieldId}-new`}
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => {
                setNewPassword(event.target.value);
                setStatus("");
              }}
              minLength={8}
              maxLength={128}
              placeholder="At least 8 characters"
              required
            />
            <button
              type="button"
              className="workspace-password-eye"
              aria-label={showPassword ? "Hide password" : "Show password"}
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </label>
        <label htmlFor={`${fieldId}-confirm`}>
          Confirm new password
          <input
            id={`${fieldId}-confirm`}
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              setStatus("");
            }}
            minLength={8}
            maxLength={128}
            placeholder="Re-enter your new password"
            required
          />
        </label>
        {status && (
          <p
            role={isError ? "alert" : "status"}
            className={
              isError
                ? "workspace-password-status is-error"
                : "workspace-password-status"
            }
          >
            {status}
          </p>
        )}
        <div className="workspace-password-actions">
          <button
            type="button"
            className="workspace-password-cancel"
            onClick={handleClose}
          >
            Close
          </button>
          <button
            type="submit"
            className="workspace-password-save"
            disabled={busy}
          >
            {busy ? "Saving…" : "Update password"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
