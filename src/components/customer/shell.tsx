"use client";

import { LoadingIndicator } from "@/components/loading-indicator";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, Coffee, ShoppingCart, UserRound } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { IdentityGate } from "./identity-gate";
import { CompletedVisit } from "./completed-visit";
import { useCustomer, tableHref } from "./store-runtime";

export function CustomerShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const {
    cartCount,
    ready,
    error,
    table,
    tableCode,
    tableError,
    identity,
    completedVisitOrders,
  } = useCustomer();
  const [entryChecked, setEntryChecked] = useState(false);
  const [entered, setEntered] = useState(false);
  const welcomeRoute =
    pathname === "/customer" || pathname.startsWith("/customer/restaurants/");
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        setEntered(sessionStorage.getItem("ks-customer-entry-v2") === "yes");
      } catch {
        setEntered(false);
      }
      setEntryChecked(true);
    });
    return () => {
      active = false;
    };
  }, []);
  function finishEntry() {
    try {
      sessionStorage.setItem("ks-customer-entry-v2", "yes");
    } catch {}
    setEntered(true);
  }
  const menuHref = table
    ? tableHref(`/customer/restaurants/${table.restaurantId}`, tableCode)
    : "/customer";
  return (
    <div className="ks-customer">
      <a href="#customer-main" className="ks-customer-skip">
        Skip to content
      </a>
      <header className="ks-customer-header">
        <div className="ks-header-inner">
          <Link href={menuHref} className="ks-logo">
            <span className="ks-logo-mark">
              <Coffee size={24} strokeWidth={1.8} aria-hidden="true" />
            </span>
            <span className="ks-logo-wordmark">
              KitchenSync<span className="ks-logo-period">.</span>
              <small>GOOD FOOD, A LITTLE CLOSER</small>
            </span>
          </Link>
          <nav className="ks-main-nav" aria-label="Customer navigation">
            <Link
              href={menuHref}
              aria-current={
                pathname.startsWith("/customer/restaurants/")
                  ? "page"
                  : undefined
              }
            >
              <Coffee size={17} strokeWidth={1.9} aria-hidden="true" />
              <span>Menu</span>
            </Link>
            <Link
              href={tableHref("/customer/orders", tableCode)}
              aria-current={
                pathname.startsWith("/customer/orders") ? "page" : undefined
              }
            >
              <ClipboardList size={17} strokeWidth={1.9} aria-hidden="true" />
              <span>Orders</span>
            </Link>
          </nav>
          <div className="ks-customer-header-actions">
            <Link
              href={tableHref("/customer/cart", tableCode)}
              className="ks-header-icon ks-header-cart"
              aria-label={`Cart, ${ready ? cartCount : 0} items`}
              aria-current={pathname === "/customer/cart" ? "page" : undefined}
            >
              <ShoppingCart size={20} strokeWidth={1.9} aria-hidden="true" />
              <span className="ks-action-label">Cart</span>
              {ready && cartCount > 0 && (
                <span className="ks-cart-badge">{cartCount}</span>
              )}
            </Link>
            <div className="ks-profile-wrap">
              <Link
                href={tableHref("/customer/account", tableCode)}
                className="ks-header-icon ks-header-account"
                aria-label="Customer account"
                aria-current={
                  pathname === "/customer/account" ? "page" : undefined
                }
              >
                <UserRound size={20} strokeWidth={1.9} aria-hidden="true" />
                <span className="ks-action-label">Account</span>
              </Link>
            </div>
          </div>
        </div>
      </header>
      <main id="customer-main" className="ks-main">
        {error && (
          <p className="ks-error" role="alert">
            {error}
          </p>
        )}
        {tableError ? (
          <p className="ks-error" role="alert">
            {tableError}
          </p>
        ) : tableCode && !table ? (
          <LoadingIndicator />
        ) : (
          children
        )}
      </main>
      {completedVisitOrders.length > 0 && <CompletedVisit />}
      {ready &&
        entryChecked &&
        welcomeRoute &&
        !tableError &&
        (!tableCode || table) &&
        (!entered || !identity) && (
          <IdentityGate tableLabel={table?.label} onContinue={finishEntry} />
        )}
      <footer className="ks-customer-footer">
        <span>KitchenSync · Good food, a little closer.</span>
        <span>Made for good food.</span>
      </footer>
    </div>
  );
}
